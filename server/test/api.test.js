// API tests for the audit findings. Needs a MongoDB server:
//   TEST_MONGO_URI=mongodb://127.0.0.1:27017/teamflow_test npm test
// The database is dropped before and after the run.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'test-secret';
process.env.API_RATE_LIMIT = '100000';

const mongoose = require('mongoose');
const app = require('../src/app');
const User = require('../src/models/User');

const URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/teamflow_test';
let server;
let base;
const u = {};
let project, task, other;

async function call(who, method, url, body, raw) {
  const headers = who ? { Authorization: `Bearer ${who.token}` } : {};
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + url, {
    method,
    headers,
    body: body instanceof FormData ? body : body && JSON.stringify(body),
  });
  const text = raw ? await res.text() : await res.json().catch(() => null);
  return { status: res.status, body: text, headers: res.headers };
}

async function signUp(name) {
  const email = `${name}@example.com`;
  await call(null, 'POST', '/auth/register', { name, email, password: 'secret123' });
  const res = await call(null, 'POST', '/auth/login', { email, password: 'secret123' });
  return { id: res.body.user.id, token: res.body.accessToken, email };
}

const newTask = async (who, projectId, title, extra = {}) =>
  (await call(who, 'POST', '/tasks', { project: projectId, title, ...extra })).body.task;
const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

before(async () => {
  await mongoose.connect(URI);
  await mongoose.connection.db.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  for (const name of ['owner', 'viewer', 'padmin', 'outsider', 'reviewer']) u[name] = await signUp(name);
  project = (await call(u.owner, 'POST', '/projects', {
    name: 'P',
    members: [
      { user: u.viewer.id, role: 'viewer' },
      { user: u.padmin.id, role: 'admin' },
      { user: u.reviewer.id, role: 'member' },
    ],
  })).body;
  task = await newTask(u.owner, project._id, 'secret task');
  other = (await call(u.outsider, 'POST', '/projects', { name: 'Theirs' })).body;
});

after(async () => {
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
  server.close();
});

test('TF-01 task list is limited to the caller', async () => {
  const res = await call(u.outsider, 'GET', '/tasks');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, []);
  assert.equal((await call(u.owner, 'GET', '/tasks')).body.length, 1);
});

test('TF-02 outsiders cannot read an RCA through PUT', async () => {
  const rca = (await call(u.owner, 'POST', '/rca', { task: task._id, title: 'private' })).body;
  assert.equal((await call(u.outsider, 'PUT', `/rca/${rca._id}`, {})).status, 403);
  assert.equal((await call(u.outsider, 'PUT', `/rca/${rca._id}`)).status, 403);
  assert.equal((await call(u.outsider, 'GET', `/activity?entityType=rca&entityId=${rca._id}`)).status, 403);
});

test('TF-03 activity is authorised on every path', async () => {
  assert.equal((await call(u.outsider, 'GET', '/activity')).status, 400);
  assert.equal((await call(u.outsider, 'GET', '/activity?entityType=task')).status, 400);
  assert.equal((await call(u.outsider, 'GET', `/activity?entityType=task&entityId=${task._id}`)).status, 403);
  assert.equal((await call(u.outsider, 'GET', `/activity?project=${project._id}`)).status, 403);
  assert.equal((await call(u.viewer, 'GET', `/activity?entityType=task&entityId=${task._id}`)).status, 200);
});

test('TF-04 a task cannot be linked or listed by outsiders', async () => {
  const link = await call(u.outsider, 'POST', '/project-task-links', { projectId: other._id, taskId: task._id });
  assert.equal(link.status, 403);
  assert.equal((await call(u.outsider, 'GET', `/project-task-links?task=${task._id}`)).status, 403);
});

test('TF-05 submit on create starts the review', async () => {
  const res = await call(u.owner, 'POST', '/rca', {
    task: task._id, title: 'R', reviewers: [u.reviewer.id], submit: true,
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.status, 'submitted');
});

test('TF-12 a rejected RCA can be revised and resubmitted', async () => {
  const rca = (await call(u.owner, 'POST', '/rca', {
    task: task._id, title: 'R2', reviewers: [u.reviewer.id], submit: true,
  })).body;
  const rejected = await call(u.reviewer, 'PUT', `/rca/${rca._id}`, {
    reviewDecision: { decision: 'rejected', comment: 'more detail' },
  });
  assert.equal(rejected.body.status, 'draft');
  const edited = await call(u.owner, 'PUT', `/rca/${rca._id}`, { title: 'R2 better' });
  assert.equal(edited.body.title, 'R2 better');
  const again = await call(u.owner, 'PUT', `/rca/${rca._id}`, { submit: true });
  assert.equal(again.body.status, 'submitted');
  assert.equal(again.body.reviews.length, 0);
  assert.equal((await call(u.owner, 'PUT', `/rca/${rca._id}`, { title: 'x' })).status, 409);
});

test('TF-06 uploads are filtered, private and sent as downloads', async () => {
  const form = (name, content) => {
    const f = new FormData();
    f.append('file', new Blob([content]), name);
    return f;
  };
  assert.equal((await call(u.owner, 'POST', '/uploads', form('x.html', '<script>'))).status, 400);
  const up = await call(u.owner, 'POST', '/uploads', form('notes.txt', 'hello'));
  assert.equal(up.status, 201);
  const attachment = { url: up.body.url, name: 'notes.txt' };
  // someone else cannot claim the file by attaching its URL
  const theirs = await newTask(u.outsider, other._id, 'mine');
  const steal = await call(u.outsider, 'PUT', `/tasks/${theirs._id}`, { attachments: [attachment] });
  assert.equal(steal.status, 400);
  const attached = await call(u.owner, 'PUT', `/tasks/${task._id}`, { attachments: [attachment] });
  assert.equal(attached.status, 200);

  const got = await call(u.viewer, 'GET', up.body.url, undefined, true);
  assert.equal(got.status, 200);
  assert.equal(got.body, 'hello');
  assert.match(got.headers.get('content-disposition'), /^attachment/);
  assert.equal((await call(u.outsider, 'GET', up.body.url, undefined, true)).status, 404);
  assert.equal((await fetch(base + up.body.url)).status, 401);
  assert.equal((await fetch(base.replace('/api', '') + up.body.url)).status, 404);
});

test('TF-07 user search is escaped and limited to colleagues', async () => {
  assert.equal((await call(u.owner, 'GET', '/users?search=(')).status, 200);
  const mine = (await call(u.owner, 'GET', '/users')).body;
  assert.ok(!mine.some((x) => x.email === u.outsider.email));
  assert.ok(mine.every((x) => x.role === undefined));
  assert.equal((await call(u.owner, 'GET', '/users?search=outsid')).body.length, 0);
  assert.equal((await call(u.owner, 'GET', `/users?search=${u.outsider.email}`)).body.length, 1);
});

test('TF-10 and TF-11 blocks enforces, rejects cycles and duplicates, can be removed', async () => {
  const a = await newTask(u.owner, project._id, 'A');
  const b = await newTask(u.owner, project._id, 'B');
  const added = await call(u.owner, 'POST', `/tasks/${a._id}/dependencies`, { blocks: b._id });
  assert.equal(added.status, 200);
  await call(u.owner, 'POST', `/tasks/${a._id}/dependencies`, { blocks: b._id });
  const seen = (await call(u.owner, 'GET', `/tasks/${b._id}`)).body;
  assert.equal(seen.blockedBy.length, 1);
  const done = await call(u.owner, 'PUT', `/tasks/${b._id}`, { status: 'done' });
  assert.equal(done.body.reason, 'OPEN_BLOCKERS');
  const cycle = await call(u.owner, 'POST', `/tasks/${a._id}/dependencies`, { blockedBy: b._id });
  assert.equal(cycle.body.reason, 'CIRCULAR_DEPENDENCY');
  const cycle2 = await call(u.owner, 'POST', `/tasks/${b._id}/dependencies`, { blocks: a._id });
  assert.equal(cycle2.body.reason, 'CIRCULAR_DEPENDENCY');
  const theirs = await newTask(u.outsider, other._id, 'foreign');
  assert.equal((await call(u.owner, 'POST', `/tasks/${a._id}/dependencies`, { blockedBy: theirs._id })).status, 400);
  const removed = await call(u.owner, 'DELETE', `/tasks/${b._id}/dependencies/${a._id}?type=blockedBy`);
  assert.equal(removed.body.task.blockedBy.length, 0);
  assert.equal((await call(u.owner, 'PUT', `/tasks/${b._id}`, { status: 'done' })).status, 200);
});

test('TF-13 deleting linked tasks and projects leaves nothing broken', async () => {
  const p2 = (await call(u.owner, 'POST', '/projects', { name: 'second' })).body;
  const doomed = await newTask(u.owner, project._id, 'doomed');
  await call(u.owner, 'POST', '/project-task-links', { projectId: p2._id, taskId: doomed._id });
  await call(u.owner, 'DELETE', `/tasks/${doomed._id}`);
  const list = await call(u.owner, 'GET', `/tasks?project=${p2._id}`);
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 0);
  await newTask(u.owner, p2._id, 'inside');
  await call(u.owner, 'DELETE', `/projects/${p2._id}`);
  assert.equal(await mongoose.model('Task').countDocuments({ project: p2._id }), 0);
});

test('TF-14 task updates keep names', async () => {
  await call(u.viewer, 'POST', `/tasks/${task._id}/comments`, { body: 'hi' });
  const res = await call(u.owner, 'PUT', `/tasks/${task._id}`, { priority: 'high' });
  assert.equal(res.body.project.name, 'P');
  assert.equal(res.body.comments[0].author.name, 'viewer');
});

test('TF-15 theme is only returned once chosen', async () => {
  const url = `/preferences/${project._id}`;
  await call(u.owner, 'PUT', url, { viewPreference: 'list' });
  assert.equal((await call(u.owner, 'GET', url)).body.theme, null);
  await call(u.owner, 'PUT', url, { theme: 'light' });
  assert.equal((await call(u.owner, 'GET', url)).body.theme, 'light');
});

test('TF-17 project admins manage members, only the owner deletes', async () => {
  const members = [{ user: u.viewer.id, role: 'viewer' }, { user: u.reviewer.id, role: 'member' }, { user: u.padmin.id, role: 'admin' }];
  const res = await call(u.padmin, 'PUT', `/projects/${project._id}/members`, { members });
  assert.equal(res.status, 200);
  assert.ok(res.body.members.some((m) => m.user === u.owner.id && m.role === 'admin'));
  assert.equal((await call(u.viewer, 'PUT', `/projects/${project._id}/members`, { members })).status, 403);
  assert.equal((await call(u.padmin, 'DELETE', `/projects/${project._id}`)).status, 403);
});

test('TF-18 different status changes each notify', async () => {
  const t = await newTask(u.owner, project._id, 'noisy', { assignee: u.reviewer.id });
  for (const status of ['in_progress', 'done', 'in_progress']) {
    await call(u.owner, 'PUT', `/tasks/${t._id}`, { status });
    await settle();
  }
  const list = (await call(u.reviewer, 'GET', '/notifications')).body;
  assert.equal(list.filter((n) => n.entityId === t._id && n.type === 'task_status_change').length, 3);
});

test('TF-19 export applies filters and neutralises formulas', async () => {
  await newTask(u.owner, project._id, '=HYPERLINK("x")', { priority: 'low' });
  const res = await call(u.owner, 'GET', `/analytics/export?project=${project._id}&priority=low`, undefined, true);
  assert.equal(res.body.trim().split('\n').length, 2);
  assert.ok(res.body.includes(`"'=HYPERLINK(""x"")"`));
  const none = await call(u.owner, 'GET', `/analytics/export?project=${project._id}&search=zzz`, undefined, true);
  assert.equal(none.body.trim().split('\n').length, 1);
});

test('TF-20 overdue uses calendar days; project reports are not empty', async () => {
  const p = (await call(u.owner, 'POST', '/projects', { name: 'dates' })).body;
  await newTask(u.owner, p._id, 'due', { dueDate: '2026-12-30', assignee: u.owner.id });
  await newTask(u.owner, p._id, 'finished', { status: 'done' });
  const same = (await call(u.owner, 'GET', `/analytics/summary?project=${p._id}&today=2026-12-30`)).body;
  assert.equal(same.overdueTaskCount, 0);
  assert.equal(same.workloadByAssignee.length, 1);
  assert.equal(same.velocityLast8Weeks.length, 1);
  assert.ok(same.velocityLast8Weeks[0].isoYear);
  const next = (await call(u.owner, 'GET', `/analytics/summary?project=${p._id}&today=2026-12-31`)).body;
  assert.equal(next.overdueTaskCount, 1);
});

test('a deleted account loses access at once', async () => {
  const temp = await signUp('temp');
  await User.deleteOne({ _id: temp.id });
  assert.equal((await call(temp, 'GET', '/projects')).status, 401);
});

test('task edits cannot rewrite comments', async () => {
  const t = await newTask(u.owner, project._id, 'talk', {
    comments: [{ author: u.viewer.id, body: 'forged' }],
  });
  assert.equal(t.comments.length, 0);
  await call(u.viewer, 'POST', `/tasks/${t._id}/comments`, { body: 'real' });
  const res = await call(u.owner, 'PUT', `/tasks/${t._id}`, { comments: [], priority: 'low' });
  assert.equal(res.body.comments.length, 1);
  assert.equal(res.body.comments[0].body, 'real');
});

test('viewers can read an RCA but not take part', async () => {
  const rca = (await call(u.owner, 'POST', '/rca', { task: task._id, title: 'readable' })).body;
  assert.equal((await call(u.viewer, 'GET', `/rca/${rca._id}`)).status, 200);
  assert.equal((await call(u.viewer, 'GET', `/activity?entityType=rca&entityId=${rca._id}`)).status, 200);
  assert.equal((await call(u.viewer, 'POST', `/rca/${rca._id}/comments`, { body: 'x' })).status, 403);
  assert.equal((await call(u.viewer, 'PUT', `/rca/${rca._id}`, { title: 'x' })).status, 403);
  assert.equal((await call(u.outsider, 'GET', `/rca/${rca._id}`)).status, 403);
});

test('a linked task is readable, not writable, from the other project', async () => {
  const guest = await signUp('guest');
  const p = (await call(u.owner, 'POST', '/projects', {
    name: 'guests', members: [{ user: guest.id, role: 'member' }],
  })).body;
  const t = await newTask(u.owner, project._id, 'shared');
  assert.equal((await call(guest, 'GET', `/tasks/${t._id}`)).status, 403);
  await call(u.owner, 'POST', '/project-task-links', { projectId: p._id, taskId: t._id });
  const open = await call(guest, 'GET', `/tasks/${t._id}`);
  assert.equal(open.status, 200);
  assert.equal(open.body.canEdit, false);
  assert.equal(open.body.canComment, false);
  assert.equal((await call(guest, 'GET', `/tasks?project=${p._id}`)).body[0].canEdit, false);
  assert.equal((await call(guest, 'GET', `/activity?entityType=task&entityId=${t._id}`)).status, 200);
  assert.equal((await call(guest, 'PUT', `/tasks/${t._id}`, { priority: 'low' })).status, 403);
  assert.equal((await call(guest, 'POST', `/tasks/${t._id}/comments`, { body: 'x' })).status, 403);
  assert.equal((await call(guest, 'GET', `/tasks/${t._id}/subtasks`)).status, 403);
});

// Keep last: it exhausts the login limit for this IP.
test('TF-08 login rejects operators and is rate limited', async () => {
  const res = await call(null, 'POST', '/auth/login', { email: { $ne: null }, password: 'secret123' });
  assert.equal(res.status, 400);
  let status;
  for (let i = 0; i < 12; i++) {
    status = (await call(null, 'POST', '/auth/login', { email: 'no@x.com', password: 'bad' })).status;
  }
  assert.equal(status, 429);
});
