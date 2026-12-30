const Project = require('../models/Project');
const ProjectTaskLink = require('../models/ProjectTaskLink');
const { canViewProject, canEditTask } = require('./permissions');

// canRead: may open the task, through its own project or one it is linked into.
// canComment: belongs to the task's own project. canEdit: may change it there.
// A link only ever grants reading.
async function taskAccess(task, user) {
  const home = await Project.findById(task.project?._id || task.project);
  const canComment = !!home && canViewProject(home, user);
  const canEdit = !!home && canEditTask(home, user);
  let canRead = canComment;
  if (!canRead && home) {
    const linked = await ProjectTaskLink.find({ task: task._id }).distinct('project');
    const projects = await Project.find({ _id: { $in: linked } });
    canRead = projects.some((p) => canViewProject(p, user));
  }
  return { canRead, canComment, canEdit };
}

module.exports = { taskAccess };
