// server/src/routes/notifications.js
const express = require('express');
const Notification = require('../models/Notification');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// list notifications for current user
router.get('/', requireAuth, async (req, res) => {
  try {
    const userId = req.user.userId;

    const limit = Math.min(Math.max(Math.floor(Number(req.query.limit)) || 50, 1), 100);
    const page = Math.max(Math.floor(Number(req.query.page)) || 1, 1);

    const notifications = await Notification.find({ user: userId })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    // The badge counts everything unread, not only this page.
    res.set('X-Unread-Count', String(await Notification.countDocuments({ user: userId, isRead: false })));

    res.json(notifications);
  } catch (err) {
    console.error('List notifications error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// mark everything as read, including pages the client has not loaded
router.put('/read-all', requireAuth, async (req, res) => {
  try {
    await Notification.updateMany({ user: req.user.userId, isRead: false }, { isRead: true });
    res.json({ message: 'All notifications marked as read' });
  } catch (err) {
    console.error('Mark all read error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// mark as read
router.put('/:id/read', requireAuth, async (req, res) => {
  try {
    const userId = req.user.userId;
    const { id } = req.params;

    const notification = await Notification.findById(id);

    if (!notification) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    // Security: only the owner can mark as read
    if (notification.user.toString() !== userId) {
      return res.status(403).json({ message: 'Not allowed to update this notification' });
    }

    notification.isRead = true;
    await notification.save();

    res.json(notification);
  } catch (err) {
    console.error('Mark notification read error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;