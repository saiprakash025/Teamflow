// server/src/routes/tasks.js
const express = require('express');
const Task = require('../models/Task');
const Project = require('../models/Project');
const ProjectTaskLink = require('../models/ProjectTaskLink');
const TaskRelation = require('../models/TaskRelation');
const { requireAuth } = require('../middleware/auth');
const { emitNotification } = require('../events');
const { logActivity } = require('../utils/activity');
const {
  isValidId,
  getAccessibleProjectIds,
  canEditTask,
  canViewProject,
} = require('../utils/permissions');
const { blockerIds, blockedIds, createsCycle } = require('../utils/dependencies');
const { checkAttachments } = require('../utils/attachments');
const { cleanUpTaskReferences } = require('../utils/cascade');
const { taskAccess } = require('../utils/taskAccess');

const router = express.Router();


// Dependency summaries. A task the caller may not see keeps its id (so the
// dependency can still be removed) but not its title.
async function summarise(ids, task, user) {
  const found = await Task.find({ _id: { $in: ids } }).select('title status project');
  const linked = new Set(
    (await ProjectTaskLink.find({ project: task.project, task: { $in: ids } }).distinct('task')).map(String)
  );
  const projects = await Project.find({ _id: { $in: found.map((t) => t.project) } });
  const visible = new Set(projects.filter((p) => canViewProject(p, user)).map((p) => String(p._id)));

  return found.map((t) => {
    const show = visible.has(String(t.project)) || linked.has(String(t._id));
    return { _id: t._id, status: t.status, title: show ? t.title : 'Task in another project' };
  });
}

// The full task as the client displays it. Every write returns this shape, so the
// client never replaces names with bare ids.
async function presentTask(id, user) {
  const task = await Task.findById(id)
    .populate('assignee', 'name email')
    .populate('mentions', 'name email')
    .populate('comments.author', 'name email');
  if (!task) return null;

  const view = task.toObject();
  const projectId = task.project;
  const scope = { _id: task._id, project: projectId };
  view.blockedBy = await summarise(await blockerIds(task._id), scope, user);
  view.blocks = await summarise(await blockedIds(task._id), scope, user);
  view.project = await Project.findById(projectId).select('name');
  const { canComment, canEdit } = await taskAccess(task, user);
  view.canComment = canComment;
  view.canEdit = canEdit;
  delete view.parent;
  if (task.parent && canComment) {
    view.parent = await Task.findOne({ _id: task.parent, project: projectId }).select('title');
  }
  return view;
}

// A parent must be another task in the same project and must not create a loop.
async function parentError(parentId, taskId, projectId) {
  if (!isValidId(parentId)) return 'Invalid parent task';
  const seen = new Set();
  let currentId = parentId;
  while (currentId && !seen.has(String(currentId))) {
    if (taskId && String(currentId) === String(taskId)) return 'A task cannot be its own ancestor';
    seen.add(String(currentId));
    const current = await Task.findById(currentId).select('parent project');
    if (!current || String(current.project) !== String(projectId)) return 'Invalid parent task';
    currentId = current.parent;
  }
  return null;
}

//  list tasks
// Optional paging: ?page=1&limit=50 (the total is returned in X-Total-Count).
router.get('/', requireAuth, async (req, res) => {
  try {
    const { project, status, assignee } = req.query;

    if ((project && !isValidId(project)) || (assignee && !isValidId(assignee))) {
      return res.status(400).json({ message: 'Invalid project or assignee' });
    }

    if (project) {
      const projectDoc = await Project.findById(project);
      if (!projectDoc) {
        return res.status(400).json({ message: 'Invalid project' });
      }
      if (!canViewProject(projectDoc, req.user)) {
        return res.status(403).json({ message: 'Not allowed to view tasks for this project' });
      }
    }

    // Without a project, only tasks from the caller's own projects are returned.
    const filter = {
      project: project || { $in: await getAccessibleProjectIds(req.user.userId) },
    };
    if (status) filter.status = String(status);
    if (assignee) filter.assignee = assignee;

    //Direct tasks
    const allTasks = await Task.find(filter)
      .populate('assignee', 'name email')
      .populate('project', 'name');

    if (project) {
      const linkedIds = await ProjectTaskLink.find({ project }).distinct('task');
      const linkedFilter = { ...filter, _id: { $in: linkedIds } };
      delete linkedFilter.project;
      const linkedTasks = await Task.find(linkedFilter)
        .populate('assignee', 'name email')
        .populate('project', 'name');

      // Merge direct + linked, avoiding duplicates by _id and skipping orphans
      const seen = new Set(allTasks.map((t) => t._id.toString()));
      const homes = await Project.find({ _id: { $in: linkedTasks.map((t) => t.project?._id) } });
      const editable = new Set(
        homes.filter((p) => canEditTask(p, req.user)).map((p) => String(p._id))
      );
      linkedTasks.forEach((t) => {
        if (t.project && !seen.has(t._id.toString())) {
          allTasks.push({ ...t.toObject(), canEdit: editable.has(String(t.project._id)) });
          seen.add(t._id.toString());
        }
      });
    }

    allTasks.sort((a, b) => {
      const da = a.dueDate || a.createdAt;
      const db = b.dueDate || b.createdAt;
      return da - db;
    });

    res.set('X-Total-Count', String(allTasks.length));
    const limit = Math.min(Number(req.query.limit) || 0, 200);
    if (limit > 0) {
      const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
      return res.json(allTasks.slice((page - 1) * limit, page * limit));
    }

    res.json(allTasks);
  } catch (err) {
    console.error('List tasks error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

//  create task
router.post('/', requireAuth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const {
      title,
      description,
      status,
      priority,
      assignee,
      dueDate,
      project,
      attachments,
      parent,
    } = req.body;

    if (!title || !project) {
      return res.status(400).json({ message: 'Title and project are required' });
    }
    if (!isValidId(project) || (assignee && !isValidId(assignee))) {
      return res.status(400).json({ message: 'Invalid project or assignee' });
    }

    //  ensure project exists
    const projectDoc = await Project.findById(project);
    if (!projectDoc) {
      return res.status(400).json({ message: 'Invalid project' });
    }

    if (!canEditTask(projectDoc, req.user)) {
      return res.status(403).json({ message: 'Not allowed to create tasks in this project' });
    }

    if (parent) {
      const problem = await parentError(parent, null, project);
      if (problem) return res.status(400).json({ message: problem });
    }

    const files = await checkAttachments(attachments || [], [], userId);
    if (!files) {
      return res.status(400).json({ message: 'Invalid attachment' });
    }

    const task = await Task.create({
      title,
      description,
      status: status || 'todo',
      priority: priority || 'medium',
      assignee: assignee || undefined,
      dueDate,
      project,
      parent: parent || undefined,
      attachments: files,
    });

    await logActivity({
  entityType: 'task',
  entityId: task._id,
  actor: req.user.userId,
  action: 'TASK_CREATED',
  payload: {
    title: task.title,
    status: task.status,
    assignee: task.assignee,
    project: task.project,
  },
});

    let overloadWarning = null;
    if (task.assignee) {
      const openTaskCount = await Task.countDocuments({
        assignee: task.assignee,
        status: { $ne: 'done' },
      });
      const OVERLOAD_THRESHOLD = 8;
      if (openTaskCount > OVERLOAD_THRESHOLD) {
        overloadWarning = {
          type: 'ASSIGNEE_OVERLOADED',
          assignee: task.assignee,
          openTaskCount,
          threshold: OVERLOAD_THRESHOLD,
        };
      }

      emitNotification(
        task.assignee,
        'task_assignment',
        `You have been assigned to task "${task.title}"`,
        task._id.toString()
      );
    }

    res.status(201).json({ task, warning: overloadWarning });
  } catch (err) {
    console.error('Create task error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

//  get single task
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;

    const task = isValidId(id) ? await Task.findById(id).select('project') : null;
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    if (!(await taskAccess(task, req.user)).canRead) {
      return res.status(403).json({ message: 'Not allowed to view this task' });
    }

    res.json(await presentTask(id, req.user));
  } catch (err) {
    console.error('Get task error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

//  update task
router.put('/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title,
      description,
      status,
      priority,
      assignee,
      dueDate,
      attachments,
      parent,
    } = req.body;

    const task = await Task.findById(id);

    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    const taskProject = await Project.findById(task.project);
    if (!taskProject || !canEditTask(taskProject, req.user)) {
      return res.status(403).json({ message: 'Not allowed to edit this task' });
    }

    const previousStatus = task.status;
    const previousAssignee = task.assignee ? task.assignee.toString() : null;

    if (status && status === 'done') {
      const hasOpenBlocker = !!(await Task.exists({
        _id: { $in: await blockerIds(task._id) },
        status: { $ne: 'done' },
      }));

      if (hasOpenBlocker) {
        return res.status(400).json({
          message: 'Illegal status transition',
          reason: 'OPEN_BLOCKERS',
        });
      }

      const openSubtaskCount = await Task.countDocuments({
        parent: task._id,
        project: task.project,
        status: { $ne: 'done' },
      });
      if (openSubtaskCount > 0) {
        return res.status(400).json({
          message: 'Illegal status transition',
          reason: 'OPEN_SUBTASKS',
          openSubtaskCount,
        });
      }
    }

    if (assignee && !isValidId(assignee)) {
      return res.status(400).json({ message: 'Invalid assignee' });
    }
    if (parent && String(parent) !== String(task.parent)) {
      const problem = await parentError(parent, task._id, task.project);
      if (problem) return res.status(400).json({ message: problem });
    }
    let files;
    if (attachments !== undefined) {
      files = await checkAttachments(attachments, task.attachments, req.user.userId);
      if (!files) return res.status(400).json({ message: 'Invalid attachment' });
    }

    if (title !== undefined) task.title = title;
    if (description !== undefined) task.description = description;
    if (status !== undefined) task.status = status;
    if (priority !== undefined) task.priority = priority;
    if (assignee !== undefined) task.assignee = assignee || undefined;
    if (dueDate !== undefined) task.dueDate = dueDate;
    if (files !== undefined) task.attachments = files;
    if (parent !== undefined) task.parent = parent || undefined;

    await task.save();

    // Status change
if (status !== undefined && status !== previousStatus) {
  await logActivity({
    entityType: 'task',
    entityId: task._id,
    actor: req.user.userId,
    action: 'TASK_STATUS_CHANGED',
    payload: {
      from: previousStatus,
      to: task.status,
    },
  });
}

// Assignee change
const newAssignee = task.assignee ? task.assignee.toString() : null;
if (newAssignee !== previousAssignee) {
  await logActivity({
    entityType: 'task',
    entityId: task._id,
    actor: req.user.userId,
    action: 'TASK_REASSIGNED',
    payload: {
      from: previousAssignee,
      to: newAssignee,
    },
  });
}

    await task.populate('assignee', 'name email');

    // Status change notification
  if (status !== undefined && status !== previousStatus) {
    if (task.assignee) {
      emitNotification(
        task.assignee._id,
        'task_status_change',
        `Task "${task.title}" changed to status "${task.status}"`,
        task._id.toString()
      );
    }
  }

  // Assignment change notification
  const newAssigneeId = task.assignee ? task.assignee._id.toString() : null;
  if (newAssigneeId && newAssigneeId !== previousAssignee) {
    emitNotification(
      task.assignee._id,
      'task_assignment',
      `You have been assigned to task "${task.title}"`,
      task._id.toString()
    );
  }

    res.json(await presentTask(task._id, req.user));
  } catch (err) {
    console.error('Update task error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// delete task
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;

    const task = await Task.findById(id);

    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    const taskProject = await Project.findById(task.project);
    if (!taskProject || !canEditTask(taskProject, req.user)) {
      return res.status(403).json({ message: 'Not allowed to delete this task' });
    }

    await task.deleteOne();
    await cleanUpTaskReferences([task._id]);

    res.json({ message: 'Task deleted' });
  } catch (err) {
    console.error('Delete task error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Loads the task named in the URL and checks the caller may edit it.
async function loadEditableTask(req, res) {
  const task = isValidId(req.params.id) ? await Task.findById(req.params.id) : null;
  if (!task) {
    res.status(404).json({ message: 'Task not found' });
    return null;
  }
  const project = await Project.findById(task.project);
  if (!project || !canEditTask(project, req.user)) {
    res.status(403).json({ message: 'Not allowed to modify dependencies for this task' });
    return null;
  }
  return task;
}

// The other end of a dependency must exist, be editable by the caller, and already
// be on this task's board (same project, or linked into it).
async function dependencyTargetError(task, targetId, user) {
  if (!isValidId(targetId)) return 'Invalid task';
  if (String(targetId) === String(task._id)) return 'A task cannot depend on itself';
  const target = await Task.findById(targetId).select('project');
  if (!target) return 'Task not found';
  const project = await Project.findById(target.project);
  if (!project || !canEditTask(project, user)) return 'Task not found';
  if (String(target.project) !== String(task.project)) {
    const linked = await ProjectTaskLink.exists({ project: task.project, task: target._id });
    if (!linked) return 'Dependencies must be between tasks on the same project board';
  }
  return null;
}

// - add dependency
router.post('/:id/dependencies', requireAuth, async (req, res) => {
  try {
    const task = await loadEditableTask(req, res);
    if (!task) return;
    const { blockedBy, blocks } = req.body;
    if (!blockedBy && !blocks) {
      return res.status(400).json({ message: 'blockedBy or blocks is required' });
    }

    // Both entry points are the same relationship read from either end.
    const pairs = [];
    if (blockedBy) pairs.push({ blocked: task._id, blocker: blockedBy, target: blockedBy });
    if (blocks) pairs.push({ blocked: blocks, blocker: task._id, target: blocks });

    for (const pair of pairs) {
      const problem = await dependencyTargetError(task, pair.target, req.user);
      if (problem) return res.status(400).json({ message: problem });
    }
    const circular =
      (blockedBy && blocks && String(blockedBy) === String(blocks)) ||
      (await Promise.all(pairs.map((p) => createsCycle(p.blocked, p.blocker)))).some(Boolean) ||
      (blockedBy && blocks && (await createsCycle(blocks, blockedBy)));
    if (circular) {
      return res.status(400).json({ message: 'Circular dependency detected',
        reason: 'CIRCULAR_DEPENDENCY' });
    }

    for (const { blocked, blocker, target } of pairs) {
      await Task.updateOne({ _id: blocked }, { $addToSet: { blockedBy: blocker } });
      await Task.updateOne({ _id: blocker }, { $addToSet: { blocks: blocked } });
      const type = String(blocked) === String(task._id) ? 'blocked_by' : 'blocks';
      const relation = { fromTask: task._id, toTask: target, type };
      await TaskRelation.findOneAndUpdate(relation, relation, { upsert: true });
    }

    await logActivity({
      entityType: 'task',
      entityId: task._id,
      actor: req.user.userId,
      action: 'TASK_DEPENDENCIES_UPDATED',
      payload: { added: { blockedBy: blockedBy || null, blocks: blocks || null } },
    });

    const view = await presentTask(task._id, req.user);
    const open = view.blockedBy.filter((b) => b.status !== 'done');
    const warning = open.length
      ? {
          type: 'UNRESOLVED_BLOCKERS',
          count: open.length,
          blockers: open.map((b) => ({ id: b._id, title: b.title, status: b.status })),
        }
      : null;

    res.json({ task: view, warning });
  } catch (err) {
    console.error('Update dependencies error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// - remove dependency. ?type=blockedBy|blocks
router.delete('/:id/dependencies/:otherId', requireAuth, async (req, res) => {
  try {
    const task = await loadEditableTask(req, res);
    if (!task) return;
    const { otherId } = req.params;
    const { type } = req.query;
    if (!isValidId(otherId) || !['blockedBy', 'blocks'].includes(type)) {
      return res.status(400).json({ message: 'A task id and type=blockedBy|blocks are required' });
    }

    const blocked = type === 'blockedBy' ? task._id : otherId;
    const blocker = type === 'blockedBy' ? otherId : task._id;
    await Task.updateOne({ _id: blocked }, { $pull: { blockedBy: blocker } });
    await Task.updateOne({ _id: blocker }, { $pull: { blocks: blocked } });
    await TaskRelation.deleteMany({
      $or: [
        { fromTask: blocked, toTask: blocker, type: 'blocked_by' },
        { fromTask: blocker, toTask: blocked, type: 'blocks' },
      ],
    });

    await logActivity({
      entityType: 'task',
      entityId: task._id,
      actor: req.user.userId,
      action: 'TASK_DEPENDENCIES_UPDATED',
      payload: { removed: { [type]: otherId } },
    });

    res.json({ task: await presentTask(task._id, req.user) });
  } catch (err) {
    console.error('Remove dependency error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// list subtasks of a task
router.get('/:id/subtasks', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;

    const parentTask = await Task.findById(id);
    if (!parentTask) {
      return res.status(404).json({ message: 'Task not found' });
    }

    const taskProject = await Project.findById(parentTask.project);
    if (!taskProject || !canViewProject(taskProject, req.user)) {
      return res.status(403).json({ message: 'Not allowed to view this task' });
    }

    const subtasks = await Task.find({ parent: id, project: parentTask.project })
      .populate('assignee', 'name email')
      .sort({ createdAt: 1 });

    res.json(subtasks);
  } catch (err) {
    console.error('List subtasks error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// add a comment (with optional threading + @mentions)
router.post('/:id/comments', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { body, parentComment, mentions } = req.body;

    if (!body) {
      return res.status(400).json({ message: 'Comment body is required' });
    }

    const task = await Task.findById(id);
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    const taskProject = await Project.findById(task.project);
    if (!taskProject || !canViewProject(taskProject, req.user)) {
      return res.status(403).json({ message: 'Not allowed to comment on this task' });
    }

    const mentionIds = Array.isArray(mentions) ? mentions : [];

    const comment = {
      author: req.user.userId,
      body,
      parentComment: parentComment || null,
      createdAt: new Date(),
    };

    task.comments.push(comment);
    if (mentionIds.length) {
      task.mentions = Array.from(new Set([...(task.mentions || []).map((m) => m.toString()), ...mentionIds]));
    }
    await task.save();

    await logActivity({
      entityType: 'task',
      entityId: task._id,
      actor: req.user.userId,
      action: 'TASK_COMMENT_ADDED',
      payload: { body, parentComment: parentComment || null },
    });

    mentionIds.forEach((mentionedUserId) => {
      if (mentionedUserId.toString() !== req.user.userId.toString()) {
        emitNotification(
          mentionedUserId,
          'mention',
          `You were mentioned in a comment on task "${task.title}"`,
          task._id.toString()
        );
      }
    });

    res.status(201).json(task.comments[task.comments.length - 1]);
  } catch (err) {
    console.error('Add task comment error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// list all TaskRelation rows involving this task
router.get('/:id/relations', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;

    const task = await Task.findById(id);
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    const taskProject = await Project.findById(task.project);
    if (!taskProject || !canViewProject(taskProject, req.user)) {
      return res.status(403).json({ message: 'Not allowed to view this task' });
    }

    const relations = await TaskRelation.find({
      $or: [{ fromTask: id }, { toTask: id }],
    }).lean();
    const summaries = await summarise(
      relations.flatMap((r) => [r.fromTask, r.toTask]),
      task,
      req.user
    );
    const byId = new Map(summaries.map((s) => [String(s._id), s]));

    res.json(
      relations.map((r) => ({
        ...r,
        fromTask: byId.get(String(r.fromTask)) || null,
        toTask: byId.get(String(r.toTask)) || null,
      }))
    );
  } catch (err) {
    console.error('List task relations error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;