import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { projectsApi, tasksApi } from '../api/endpoints';
import { dayKey, localDay } from '../utils/dates';
import Avatar from '../components/Avatar';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { clickable } from '../utils/clickable';
import LoadingSkeleton from '../components/LoadingSkeleton';
import EmptyState from '../components/EmptyState';
import CreateProjectModal from './CreateProjectModal';

function roleForUser(project, userId) {
  if (project.owner && (project.owner._id || project.owner) === userId) return 'owner';
  const member = (project.members || []).find(
    (m) => (m.user && (m.user._id || m.user)) === userId
  );
  return member ? member.role : 'viewer';
}

export default function Dashboard() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [projects, setProjects] = useState(null);
  const [tasks, setTasks] = useState(null);
  const [showCreate, setShowCreate] = useState(false);

  function load() {
    projectsApi
      .list()
      .then((res) => setProjects(res.data))
      .catch(() => showToast('Unable to load projects', 'error'));
  }

  useEffect(load, []);

  // Counts for the summary and the progress bars; the page works without them.
  useEffect(() => {
    tasksApi
      .list()
      .then((res) => setTasks(res.data))
      .catch(() => showToast('Unable to load task counts', 'error'));
  }, []);

  const today = localDay();
  const open = (tasks || []).filter((t) => t.status !== 'done');
  const stats = [
    ['Open', open.length],
    ['Overdue', open.filter((t) => t.dueDate && dayKey(t.dueDate) < today).length],
    ['Done', (tasks || []).length - open.length],
  ];

  function progressOf(projectId) {
    const own = (tasks || []).filter((t) => (t.project?._id || t.project) === projectId);
    const done = own.filter((t) => t.status === 'done').length;
    return { done, total: own.length, percent: own.length ? Math.round((done / own.length) * 100) : 0 };
  }

  // the owner first, then everyone else once
  function peopleIn(project) {
    const byId = new Map();
    [project.owner, ...(project.members || []).map((m) => m.user)]
      .filter((p) => p?.name)
      .forEach((p) => byId.set(p._id, p));
    return [...byId.values()];
  }

  async function handleCreate(data) {
    try {
      await projectsApi.create(data);
      showToast('Project created', 'success');
      setShowCreate(false);
      load();
    } catch (err) {
      showToast(err.response?.data?.message || 'Unable to create project', 'error');
    }
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const todayLabel = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  // the same project always gets the same cover colour
  const coverOf = (id) => [...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 6;

  return (
    <div>
      <div className="welcome">
        <div>
          <p>{todayLabel}</p>
          <h1>
            {greeting}, {user.name.split(' ')[0]}
          </h1>
        </div>
        <button className="btn" onClick={() => setShowCreate(true)}>
          + Create Project
        </button>
      </div>

      {tasks && projects?.length > 0 && (
        <div className="summary">
          {stats.map(([label, value]) => (
            <div key={label} className={`summary-item stat-${label.toLowerCase()}`}>
              <strong>{value}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
      )}

      {projects === null && <LoadingSkeleton lines={6} />}

      {projects && projects.length === 0 && (
        <EmptyState
          title="No projects yet"
          subtitle="Create your first project to start organizing work."
          actionLabel="+ Create Project"
          onAction={() => setShowCreate(true)}
        />
      )}

      {projects && projects.length > 0 && <h2 className="section-title">Your projects</h2>}

      {projects && projects.length > 0 && (
        <div className="project-grid">
          {projects.map((p) => {
            const progress = progressOf(p._id);
            const people = peopleIn(p);
            return (
              <div key={p._id} className="project-card card" {...clickable(() => navigate(`/projects/${p._id}`))}>
                <div className={`project-cover cover-${coverOf(p._id)}`}>
                  <h3>{p.name}</h3>
                </div>
                <p className="project-description">{p.description || 'No description'}</p>
                <div className="progress-bar">
                  <div className="progress-bar-fill" style={{ width: `${progress.percent}%` }} />
                </div>
                <div className="project-progress">
                  {tasks ? `${progress.done} of ${progress.total} tasks done` : '\u00a0'}
                </div>
                <div className="project-footer">
                  <div className="avatar-stack">
                    {people.slice(0, 4).map((m) => (
                      <Avatar key={m._id} name={m.name} />
                    ))}
                    {people.length > 4 && <span className="avatar-more">+{people.length - 4}</span>}
                  </div>
                  <span className="role-badge">{roleForUser(p, user.id)}</span>
                </div>
              </div>
            );
          })}
          <button type="button" className="new-project" onClick={() => setShowCreate(true)}>
            + New project
          </button>
        </div>
      )}

      {showCreate && (
        <CreateProjectModal onClose={() => setShowCreate(false)} onCreate={handleCreate} />
      )}
    </div>
  );
}
