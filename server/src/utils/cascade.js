// Removes everything that points at deleted tasks or projects.
const Task = require('../models/Task');
const Rca = require('../models/Rca');
const ProjectTaskLink = require('../models/ProjectTaskLink');
const TaskRelation = require('../models/TaskRelation');
const ProjectPreference = require('../models/ProjectPreference');

async function cleanUpTaskReferences(taskIds) {
  const inIds = { $in: taskIds };
  await Promise.all([
    ProjectTaskLink.deleteMany({ task: inIds }),
    TaskRelation.deleteMany({ $or: [{ fromTask: inIds }, { toTask: inIds }] }),
    Rca.deleteMany({ task: inIds }),
    Task.updateMany({ blockedBy: inIds }, { $pull: { blockedBy: inIds } }),
    Task.updateMany({ blocks: inIds }, { $pull: { blocks: inIds } }),
    // Subtasks survive as ordinary tasks.
    Task.updateMany({ parent: inIds }, { $unset: { parent: 1 } }),
  ]);
}

async function deleteProjectData(projectId) {
  const taskIds = await Task.find({ project: projectId }).distinct('_id');
  await cleanUpTaskReferences(taskIds);
  await Promise.all([
    Task.deleteMany({ project: projectId }),
    ProjectTaskLink.deleteMany({ project: projectId }),
    ProjectPreference.deleteMany({ project: projectId }),
  ]);
}

module.exports = { cleanUpTaskReferences, deleteProjectData };
