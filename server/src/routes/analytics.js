// server/src/routes/analytics.js
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const Project = require('../models/Project');
const Task = require('../models/Task');
const Rca = require('../models/Rca');
const ProjectTaskLink = require('../models/ProjectTaskLink');
const { getAccessibleProjectIds } = require('../utils/permissions');

const router = express.Router();

// Due dates are calendar days stored as UTC midnight. A task is overdue once the
// caller's own "today" (?today=YYYY-MM-DD) is later than that day.
function startOfToday(today) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(today || '') ? today : new Date().toISOString().slice(0, 10);
  const date = new Date(`${day}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? new Date(new Date().setUTCHours(0, 0, 0, 0)) : date;
}

// Quote for CSV, and stop spreadsheets reading a cell as a formula.
function csvCell(value) {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

// summary / dashboard
router.get('/summary', requireAuth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const { project } = req.query;

    let projectIds = await getAccessibleProjectIds(userId);

    if (project) {
      const accessibleIdStrings = projectIds.map((id) => id.toString());
      if (!accessibleIdStrings.includes(project)) {
        return res.status(403).json({ message: 'Not allowed to view analytics for this project' });
      }
      // Keep the ObjectId: aggregate() does not convert strings.
      projectIds = projectIds.filter((id) => id.toString() === project);
    }

    const taskIds = await Task.find({ project: { $in: projectIds } }).distinct('_id');

    const [
      projectCount,
      totalTasks,
      completedTasks,
      overdueTaskCount,
      rcaAgg,
      workloadAgg,
      velocityAgg,
    ] = await Promise.all([
      Project.countDocuments({
        $or: [{ owner: userId }, { 'members.user': userId }],
      }),

      Task.countDocuments({ project: { $in: projectIds } }),

      Task.countDocuments({ project: { $in: projectIds }, status: 'done' }),

      Task.countDocuments({
        project: { $in: projectIds },
        status: { $ne: 'done' },
        dueDate: { $lt: startOfToday(req.query.today) },
      }),

      Rca.aggregate([
        { $match: { task: { $in: taskIds } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),

      // workload per assignee: open (not done) task count, grouped by assignee
      Task.aggregate([
        { $match: { project: { $in: projectIds }, status: { $ne: 'done' }, assignee: { $ne: null } } },
        { $group: { _id: '$assignee', openTaskCount: { $sum: 1 } } },
        {
          $lookup: {
            from: 'users',
            localField: '_id',
            foreignField: '_id',
            as: 'user',
          },
        },
        { $unwind: '$user' },
        {
          $project: {
            _id: 0,
            userId: '$user._id',
            name: '$user.name',
            email: '$user.email',
            openTaskCount: 1,
          },
        },
        { $sort: { openTaskCount: -1 } },
      ]),

      // velocity: tasks completed per week over the last 8 weeks
      Task.aggregate([
        { $match: { project: { $in: projectIds }, status: 'done' } },
        { $addFields: { finishedAt: { $ifNull: ['$completedAt', '$updatedAt'] } } },
        { $match: { finishedAt: { $gte: new Date(Date.now() - 8 * 7 * 24 * 60 * 60 * 1000) } } },
        {
          $group: {
            _id: { year: { $isoWeekYear: '$finishedAt' }, week: { $isoWeek: '$finishedAt' } },
            completedCount: { $sum: 1 },
          },
        },
        { $sort: { '_id.year': 1, '_id.week': 1 } },
      ]),
    ]);

    const completionRate =
      totalTasks > 0 ? Number(((completedTasks / totalTasks) * 100).toFixed(1)) : 0;

    // simple project health signal: share of open tasks that are overdue
    const openTasks = totalTasks - completedTasks;
    const overdueShare =
      openTasks > 0 ? Number(((overdueTaskCount / openTasks) * 100).toFixed(1)) : 0;
    const projectHealth =
      overdueShare === 0 ? 'healthy' : overdueShare < 20 ? 'at_risk' : 'unhealthy';

    res.json({
      projectCount,
      taskCount: totalTasks,
      completedTasks,
      completionRate,
      overdueTaskCount,
      projectHealth,
      overdueSharePercent: overdueShare,
      workloadByAssignee: workloadAgg,
      velocityLast8Weeks: velocityAgg.map((w) => ({
        isoYear: w._id.year,
        isoWeek: w._id.week,
        completedCount: w.completedCount,
      })),
      rcaByStatus: {
        draft: 0,
        submitted: 0,
        reviewed: 0,
        ...Object.fromEntries(rcaAgg.map((r) => [r._id, r.count])),
      },
    });
  } catch (err) {
    console.error('Analytics summary error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// CSV export of tasks, scoped to the user's accessible projects and the active filter
router.get('/export', requireAuth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const { project, status, assignee, priority, search, assignedToMe, openOnly } = req.query;

    const projectIds = await getAccessibleProjectIds(userId);
    const accessibleIdStrings = projectIds.map((id) => id.toString());

    const conditions = [{ project: { $in: projectIds } }];

    if (project) {
      if (!accessibleIdStrings.includes(project)) {
        return res.status(403).json({ message: 'Not allowed to export this project' });
      }
      // Same set of tasks as the project's board, including linked ones.
      const linked = await ProjectTaskLink.find({ project }).distinct('task');
      conditions[0] = { $or: [{ project }, { _id: { $in: linked } }] };
    }
    if (status) conditions.push({ status: String(status) });
    if (assignee) conditions.push({ assignee: String(assignee) });
    if (priority) conditions.push({ priority: String(priority) });
    if (assignedToMe === 'true') conditions.push({ assignee: userId });
    if (openOnly === 'true') conditions.push({ status: { $ne: 'done' } });

    let tasks = await Task.find({ $and: conditions })
      .populate('project', 'name')
      .populate('assignee', 'name email');

    if (typeof search === 'string' && search.trim()) {
      const needle = search.toLowerCase();
      tasks = tasks.filter((t) => t.title.toLowerCase().includes(needle));
    }

    const header = 'Project,Task,Status,Priority,Assignee,DueDate\n';

    const rows = tasks
      .map((t) => {
        const projectName = t.project ? t.project.name : '';
        const assigneeName = t.assignee ? t.assignee.name : '';
        const dueDate = t.dueDate ? t.dueDate.toISOString() : '';

        return [projectName, t.title, t.status, t.priority, assigneeName, dueDate]
          .map(csvCell)
          .join(',');
      })
      .join('\n');

    const csv = header + rows;

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="analytics_tasks.csv"');
    res.status(200).send(csv);
  } catch (err) {
    console.error('Analytics export error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
