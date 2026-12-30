const express = require('express');
const User = require('../models/User');
const Project = require('../models/Project');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// People who share a project with the caller, plus the caller.
async function colleagueIds(userId) {
  const projects = await Project.find({
    $or: [{ owner: userId }, { 'members.user': userId }],
  }).select('owner members.user');
  return [userId, ...projects.flatMap((p) => [p.owner, ...p.members.map((m) => m.user)])];
}

// search users by name/email — used for assignee pickers, @mentions, reviewer selection
// Returns colleagues only. Anyone else can be found by their exact email address,
// which is how a new person is invited to a project. Global admins see everyone.
router.get('/', requireAuth, async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const pattern = new RegExp(escapeRegex(search), 'i');
    const matches = search ? { $or: [{ name: pattern }, { email: pattern }] } : {};
    const scope =
      req.user.role === 'admin' ? {} : { _id: { $in: await colleagueIds(req.user.userId) } };

    const users = await User.find({ ...scope, ...matches })
      .select('name email')
      .limit(20);

    if (search.includes('@')) {
      const exact = await User.findOne({ email: search.toLowerCase() }).select('name email');
      if (exact && !users.some((u) => u._id.equals(exact._id))) users.unshift(exact);
    }

    res.json(users);
  } catch (err) {
    console.error('Search users error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
