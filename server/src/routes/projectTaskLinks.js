// server/src/routes/projectTaskLinks.js
const express = require('express');
const ProjectTaskLink = require('../models/ProjectTaskLink');
const Project = require('../models/Project');
const Task = require('../models/Task');
const { requireAuth } = require('../middleware/auth');
const { isValidId, canEditTask, canViewProject } = require('../utils/permissions');

const router = express.Router();

// GET /api/project-task-links?task=<taskId>
router.get('/', requireAuth, async (req, res) => {
  try {
    const { task } = req.query;
    if (!isValidId(task)) {
      return res.status(400).json({ message: 'task query param is required' });
    }

    const taskDoc = await Task.findById(task).select('project');
    const source = taskDoc ? await Project.findById(taskDoc.project) : null;
    if (!source || !canViewProject(source, req.user)) {
      return res.status(403).json({ message: 'Not allowed to view this task' });
    }

    const links = await ProjectTaskLink.find({ task }).populate('project', 'name');
    res.json(links);
  } catch (err) {
    console.error('List ProjectTaskLinks error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/project-task-links
// Body: { projectId, taskId }
router.post('/', requireAuth, async (req, res) => {
  try {
    const user = req.user; // { userId, role }
    const { projectId, taskId } = req.body;

    if (!isValidId(projectId) || !isValidId(taskId)) {
      return res.status(400).json({ message: 'projectId and taskId are required' });
    }

    const project = await Project.findById(projectId);
    const task = await Task.findById(taskId);

    if (!project || !task) {
      return res.status(404).json({ message: 'Project or Task not found' });
    }

    // Permission: user must be allowed to edit tasks on this project
    if (!canEditTask(project, user)) {
      return res.status(403).json({ message: 'Not allowed to link tasks for this project' });
    }

    // Linking exposes the task to the target project, so the caller must also be
    // allowed to edit it where it lives.
    const source = await Project.findById(task.project);
    if (!source || !canEditTask(source, user)) {
      return res.status(403).json({ message: 'Not allowed to share this task' });
    }

    // Avoid duplicate links
    const existing = await ProjectTaskLink.findOne({
      project: projectId,
      task: taskId,
    });
    if (existing) {
      return res.status(200).json(existing);
    }

    const link = await ProjectTaskLink.create({
      project: projectId,
      task: taskId,
    });

    res.status(201).json(link);
  } catch (err) {
    console.error('Create ProjectTaskLink error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// DELETE /api/project-task-links/:id
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const user = req.user;
    const { id } = req.params;

    const link = isValidId(id) ? await ProjectTaskLink.findById(id).populate('project') : null;
    if (!link || !link.project) {
      return res.status(404).json({ message: 'Link not found' });
    }

    // Only users who can edit tasks on the linked project can remove the link
    if (!canEditTask(link.project, user)) {
      return res.status(403).json({ message: 'Not allowed to remove link' });
    }

    await link.deleteOne();

    res.json({ message: 'Link deleted' });
  } catch (err) {
    console.error('Delete ProjectTaskLink error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;