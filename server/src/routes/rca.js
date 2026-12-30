// server/src/routes/rca.js
const express = require('express');
const Rca = require('../models/Rca');
const Task = require('../models/Task');
const Project = require('../models/Project');
const { requireAuth } = require('../middleware/auth');
const { emitNotification } = require('../events');
const { logActivity } = require('../utils/activity');
const { isValidId, canEditTask } = require('../utils/permissions');
const { canViewRca, canAccessRca } = require('../utils/rcaAccess');
const { checkAttachments } = require('../utils/attachments');
const User = require('../models/User');

const router = express.Router();

function computeRcaStatus(rca) {
  // If no reviews yet, keep current status
  if (!rca.reviews || rca.reviews.length === 0) {
    return rca.status;
  }

  const reviewerIds = rca.reviewers.map((r) => r.toString());
  const decisionsByReviewer = new Map();

  rca.reviews.forEach((rev) => {
    decisionsByReviewer.set(rev.reviewer.toString(), rev.decision);
  });

  const hasReject = reviewerIds.some(
    (revId) => decisionsByReviewer.get(revId) === 'rejected'
  );

  // A rejection sends the report back to its owner to revise.
  if (hasReject) {
    return 'draft';
  }

  const allApproved =
    reviewerIds.length > 0 &&
    reviewerIds.every(
      (revId) => decisionsByReviewer.get(revId) === 'approved'
    );

  if (allApproved) {
    return 'reviewed';
  }
  return 'submitted';
}

// Rows written before rejections returned to draft are still marked "submitted".
function normaliseRejected(rca) {
  if (rca.status === 'submitted' && computeRcaStatus(rca) === 'draft') {
    rca.status = 'draft';
  }
}

// A list of existing user ids without duplicates, or null if any entry is bad.
async function checkReviewers(reviewers) {
  if (!Array.isArray(reviewers) || !reviewers.every((r) => isValidId(r))) return null;
  const unique = [...new Set(reviewers.map(String))];
  const found = await User.countDocuments({ _id: { $in: unique } });
  return found === unique.length ? unique : null;
}

async function submitForReview(rca, actor) {
  const resubmission = rca.reviews.length > 0;
  // Keep the earlier round in the history before clearing it.
  const previousReviews = rca.reviews.map((r) => ({
    reviewer: r.reviewer,
    decision: r.decision,
    comment: r.comment,
  }));
  rca.reviews = [];
  rca.status = 'submitted';
  await rca.save();

  await logActivity({
    entityType: 'rca',
    entityId: rca._id,
    actor,
    action: 'RCA_SUBMITTED',
    payload: { status: rca.status, previousReviews },
  });

  for (const reviewerId of rca.reviewers) {
    emitNotification(
      reviewerId,
      'rca_submitted',
      `RCA "${rca.title}" has been ${resubmission ? 'resubmitted' : 'submitted'} for review`,
      rca._id.toString()
    );
  }
}

//  list RCA reports (scoped to the user's accessible projects)
router.get('/', requireAuth, async (req, res) => {
  try {
    const { project } = req.query;

    const accessibleProjects = await Project.find({
      $or: [{ owner: req.user.userId }, { 'members.user': req.user.userId }],
    }).select('_id');
    const accessibleProjectIds = accessibleProjects.map((p) => p._id.toString());

    if (project && !accessibleProjectIds.includes(project)) {
      return res.status(403).json({ message: 'Not allowed to view RCAs for this project' });
    }

    const projectIds = project ? [project] : accessibleProjectIds;
    const taskIds = await Task.find({ project: { $in: projectIds } }).distinct('_id');

    const rcas = await Rca.find({ task: { $in: taskIds } })
      .populate('owner', 'name email')
      .populate('reviewers', 'name email')
      .populate('task', 'title project')
      .sort({ createdAt: -1 });

    res.json(rcas);
  } catch (err) {
    console.error('List RCA error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// get a single RCA (with permission check via its task's project)
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidId(id)) return res.status(404).json({ message: 'RCA not found' });

    const rca = await Rca.findById(id)
      .populate('owner', 'name email')
      .populate('reviewers', 'name email')
      .populate('reviews.reviewer', 'name email')
      .populate('comments.author', 'name email')
      .populate('task', 'title project status');

    if (!rca) {
      return res.status(404).json({ message: 'RCA not found' });
    }

    if (!(await canViewRca(rca, req.user))) {
      return res.status(403).json({ message: 'Not allowed to view this RCA' });
    }

    normaliseRejected(rca);
    res.json(rca);
  } catch (err) {
    console.error('Get RCA error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

//  create RCA 
router.post('/', requireAuth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const { task,title,timeline,contributingFactors,correctiveActions,preventiveMeasures, reviewers, submit } = req.body;

    if (!title || !task || !isValidId(task)) {
      return res.status(400).json({ message: 'Title and task are required' });
    }

    const taskDoc = await Task.findById(task);
    if (!taskDoc) {
      return res.status(400).json({ message: 'Invalid task' });
    }

    const taskProject = await Project.findById(taskDoc.project);
    if (!taskProject || !canEditTask(taskProject, req.user)) {
      return res.status(403).json({ message: 'Not allowed to open an RCA for this task' });
    }

    const reviewerIds = await checkReviewers(reviewers || []);
    if (!reviewerIds) {
      return res.status(400).json({ message: 'Invalid reviewers' });
    }
    if (submit === true && reviewerIds.length === 0) {
      return res.status(400).json({ message: 'Cannot submit RCA without reviewers' });
    }

    const rca = await Rca.create({
      task,
      title,
      timeline: timeline || '',
      contributingFactors: contributingFactors || '',
      correctiveActions: correctiveActions || '',
      preventiveMeasures: preventiveMeasures || '',
      status: 'draft',
      owner: userId,
      reviewers: reviewerIds,
      reviews: [],
      comments: [],
      attachments: []
    });
    await logActivity({
  entityType: 'rca',
  entityId: rca._id,
  actor: req.user.userId,
  action: 'RCA_CREATED',
  payload: {
    task: rca.task,
    title: rca.title,
    status: rca.status,
  },
});

    if (submit === true) await submitForReview(rca, userId);

    return res.status(201).json(rca);


  } catch (err) {
    console.error('Create RCA error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

//  update/submit/review RCA
router.put('/:id', requireAuth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const { id } = req.params;
    const { title,timeline,contributingFactors,correctiveActions,preventiveMeasures, reviewers,submit,reviewDecision,attachments } = req.body;

    const rca = isValidId(id) ? await Rca.findById(id) : null;

    if (!rca) {
      return res.status(404).json({ message: 'RCA not found' });
    }

    const isOwner = rca.owner.toString() === userId;
    const isReviewer = rca.reviewers.some((r) => r.toString() === userId);

    // Reject unauthorised callers before touching or returning anything.
    if (!isOwner && !(isReviewer && reviewDecision)) {
      return res.status(403).json({ message: 'Not allowed to update this RCA' });
    }

    normaliseRejected(rca);

    if (reviewDecision && isReviewer) {
      if (rca.status !== 'submitted') {
        return res.status(409).json({ message: 'This RCA is not awaiting review' });
      }
      const { decision, comment } = reviewDecision;

      if (!decision || !comment) {
        return res.status(400).json({
          message: 'Decision and comment are required for review',
          reason: 'MISSING_REVIEW_COMMENT',
        });
      }

      if (!['approved', 'rejected'].includes(decision)) {
        return res.status(400).json({ message: 'Invalid decision value' });
      }

      const existingIndex = rca.reviews.findIndex(
        (rev) => rev.reviewer.toString() === userId
      );

      if (existingIndex >= 0) {
        // Update previous decision
        rca.reviews[existingIndex].decision = decision;
        rca.reviews[existingIndex].comment = comment;
        rca.reviews[existingIndex].decidedAt = new Date();
      } else {
        rca.reviews.push({ reviewer: userId, decision, comment, decidedAt: new Date() });
      }
      rca.status = computeRcaStatus(rca);
      await rca.save();

      await logActivity({
        entityType: 'rca',
        entityId: rca._id,
        actor: userId,
        action: 'RCA_REVIEWED',
        payload: { decision, comment, statusAfter: rca.status },
      });

      emitNotification(
        rca.owner,
        'rca_review_decision',
        `Reviewer updated RCA "${rca.title}" with decision "${decision}"`,
        rca._id.toString()
      );

      return res.json(rca);
    }

    // Everything below is the owner editing or submitting a draft.
    if (rca.status !== 'draft') {
      return res.status(409).json({ message: 'Only a draft RCA can be edited' });
    }

    if (title !== undefined) rca.title = title;
    if (timeline !== undefined) rca.timeline = timeline;
    if (contributingFactors !== undefined) rca.contributingFactors = contributingFactors;
    if (correctiveActions !== undefined) rca.correctiveActions = correctiveActions;
    if (preventiveMeasures !== undefined) rca.preventiveMeasures = preventiveMeasures;
    if (reviewers !== undefined) {
      const reviewerIds = await checkReviewers(reviewers);
      if (!reviewerIds) return res.status(400).json({ message: 'Invalid reviewers' });
      rca.reviewers = reviewerIds;
    }
    if (attachments !== undefined) {
      const files = await checkAttachments(attachments, rca.attachments, userId);
      if (!files) return res.status(400).json({ message: 'Invalid attachment' });
      rca.attachments = files;
    }

    if (submit === true) {
      if (!rca.reviewers || rca.reviewers.length === 0) {
        return res.status(400).json({ message: 'Cannot submit RCA without reviewers' });
      }
      await submitForReview(rca, userId);
      return res.json(rca);
    }

    await rca.save();

    await logActivity({
      entityType: 'rca',
      entityId: rca._id,
      actor: userId,
      action: 'RCA_UPDATED',
      payload: { statusAfter: rca.status },
    });

    res.json(rca);
  } catch (err) {
    console.error('Update RCA error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/:id/override', requireAuth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const userRole = req.user.role;
    const { id } = req.params;
    const { newReviewers, forceClose, reason } = req.body;

    if (userRole !== 'admin') {
      return res.status(403).json({ message: 'Admin override not allowed for this user' });
    }

    const rca = isValidId(id) ? await Rca.findById(id) : null;
    if (!rca) {
      return res.status(404).json({ message: 'RCA not found' });
    }
    if (Array.isArray(newReviewers)) {
      const reviewerIds = await checkReviewers(newReviewers);
      if (!reviewerIds) return res.status(400).json({ message: 'Invalid reviewers' });
      rca.reviewers = reviewerIds;
      rca.reviews = []; 
      rca.status = 'submitted'; 
    }

    if (forceClose === true) {
      rca.status = 'reviewed';
    }

    await rca.save();

    await logActivity({
  entityType: 'rca',
  entityId: rca._id,
  actor: req.user.userId,
  action: 'RCA_ADMIN_OVERRIDE',
  payload: {
    newReviewers: newReviewers || null,
    forceClose: !!forceClose,
    statusAfter: rca.status,
    reason: reason || null,
  },
});

    emitNotification(
  rca.owner,
  'rca_admin_override',
  `Admin overrode RCA "${rca.title}" (reason: "${reason || 'Admin override'}")`,
  rca._id.toString()
);

    res.json({
      rca,
      override: {
        by: userId,
        reason: reason || 'Admin override',
      },
    });
  } catch (err) {
    console.error('Admin override RCA error:', err);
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

    const rca = isValidId(id) ? await Rca.findById(id) : null;
    if (!rca) {
      return res.status(404).json({ message: 'RCA not found' });
    }

    if (!(await canAccessRca(rca, req.user))) {
      return res.status(403).json({ message: 'Not allowed to comment on this RCA' });
    }

    const mentionIds = Array.isArray(mentions) ? mentions : [];

    rca.comments.push({
      author: req.user.userId,
      body,
      parentComment: parentComment || null,
      createdAt: new Date(),
    });
    await rca.save();

    await logActivity({
      entityType: 'rca',
      entityId: rca._id,
      actor: req.user.userId,
      action: 'RCA_COMMENT_ADDED',
      payload: { body, parentComment: parentComment || null },
    });

    mentionIds.forEach((mentionedUserId) => {
      if (mentionedUserId.toString() !== req.user.userId.toString()) {
        emitNotification(
          mentionedUserId,
          'mention',
          `You were mentioned in a comment on RCA "${rca.title}"`,
          rca._id.toString()
        );
      }
    });

    res.status(201).json(rca.comments[rca.comments.length - 1]);
  } catch (err) {
    console.error('Add RCA comment error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;