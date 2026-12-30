// server/src/utils/permissions.js
const mongoose = require('mongoose');
const Project = require('../models/Project');

// Accepts only a 24-character hex string or an ObjectId.
function isValidId(value) {
  if (value instanceof mongoose.Types.ObjectId) return true;
  return typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
}

// ids (as ObjectIds) of the projects the user owns or belongs to
async function getAccessibleProjectIds(userId) {
  return Project.find({
    $or: [{ owner: userId }, { 'members.user': userId }],
  }).distinct('_id');
}

function getProjectMemberRole(project, userId) {
  if (!project.members) return null;
  const member = project.members.find((m) => m.user.toString() === userId);
  return member ? member.role : null;
}

function canEditProject(project, user) {
  const isOwner = project.owner.toString() === user.userId;
  const memberRole = getProjectMemberRole(project, user.userId);
  const isProjectAdmin = memberRole === 'admin';
  const isGlobalAdmin = user.role === 'admin';

  return isOwner || isProjectAdmin || isGlobalAdmin;
}

function canEditTask(project, user) {
  const isOwner = project.owner.toString() === user.userId;
  const memberRole = getProjectMemberRole(project, user.userId);
  const isGlobalAdmin = user.role === 'admin';

  return isOwner || memberRole === 'member' || memberRole === 'admin' || isGlobalAdmin;
}

function canViewProject(project, user) {
  const isOwner = project.owner.toString() === user.userId;
  const memberRole = getProjectMemberRole(project, user.userId);
  const isGlobalAdmin = user.role === 'admin';

  return isOwner || !!memberRole || isGlobalAdmin;
}

module.exports = {
  isValidId,
  getAccessibleProjectIds,
  getProjectMemberRole,
  canEditProject,
  canEditTask,
  canViewProject,
};
