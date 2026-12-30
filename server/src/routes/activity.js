// server/src/routes/activity.js
const express = require('express');
const router = express.Router();
const ActivityLog = require('../models/ActivityLog');
const Task = require('../models/Task');
const Rca = require('../models/Rca');
const Project = require('../models/Project');
const { requireAuth } = require('../middleware/auth');
const { isValidId, canViewProject } = require('../utils/permissions');
const { canViewRca } = require('../utils/rcaAccess');
const { taskAccess } = require('../utils/taskAccess');

// May the caller read the history of this one record?
async function canReadEntity(entityType, entityId, user) {
  if (entityType === 'rca') {
    const rca = await Rca.findById(entityId);
    return !!rca && canViewRca(rca, user);
  }
  if (entityType === 'task') {
    const task = await Task.findById(entityId).select('project');
    return !!task && (await taskAccess(task, user)).canRead;
  }
  const project = await Project.findById(entityId);
  return !!project && canViewProject(project, user);
}

router.get('/', requireAuth, async (req, res) => {
  try {
    const { entityType, entityId, project } = req.query;

    const query = {};

    if ((project && !isValidId(project)) || (entityId && !isValidId(entityId))) {
      return res.status(400).json({ message: 'Invalid id' });
    }

    if (project) {
      const projectDoc = await Project.findById(project);
      if (!projectDoc) {
        return res.status(400).json({ message: 'Invalid project' });
      }
      if (!canViewProject(projectDoc, req.user)) {
        return res.status(403).json({ message: 'Not allowed to view activity for this project' });
      }

      const taskIds = await Task.find({ project }).distinct('_id');
      const rcaIds = await Rca.find({ task: { $in: taskIds } }).distinct('_id');

      query.$or = [
        { entityType: 'task', entityId: { $in: taskIds } },
        { entityType: 'rca', entityId: { $in: rcaIds } },
      ];
    } else {
      // Every path must be authorised: there is no unfiltered listing.
      if (!['task', 'rca', 'project'].includes(entityType) || !entityId) {
        return res.status(400).json({ message: 'Provide project, or entityType and entityId' });
      }
      if (!(await canReadEntity(entityType, entityId, req.user))) {
        return res.status(403).json({ message: 'Not allowed to view this activity' });
      }
      query.entityType = entityType;
      query.entityId = entityId;
    }

    const logs = await ActivityLog.find(query)
      .sort({ createdAt: -1 })
      .limit(200)
      .populate('actor', 'name email');

    res.json(logs);
  } catch (err) {
    console.error('Get activity logs error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;