const Task = require('../models/Task');
const Project = require('../models/Project');
const { canEditTask, canViewProject } = require('./permissions');

const idOf = (value) => String(value?._id || value);

// Owner, a named reviewer, or a project member who passes the given check.
async function allowed(rca, user, projectCheck) {
  if (idOf(rca.owner) === user.userId) return true;
  if (rca.reviewers.some((r) => idOf(r) === user.userId)) return true;
  const task = rca.task ? await Task.findById(rca.task._id || rca.task) : null;
  const project = task ? await Project.findById(task.project) : null;
  return !!project && projectCheck(project, user);
}

// Viewers may read an RCA; taking part needs edit rights.
const canViewRca = (rca, user) => allowed(rca, user, canViewProject);
const canAccessRca = (rca, user) => allowed(rca, user, canEditTask);

module.exports = { canViewRca, canAccessRca };
