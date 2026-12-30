const jwt = require('jsonwebtoken');
const User = require('../models/User');

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';

  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Missing or invalid Authorization header' });
  }

  const token = authHeader.substring('Bearer '.length);

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }

  try {
    // Read the role from the database so that deleting or demoting an account takes
    // effect immediately, not when the token expires.
    const user = await User.findById(decoded.userId).select('role');
    if (!user) {
      return res.status(401).json({ message: 'Invalid or expired token' });
    }
    req.user = { userId: user._id.toString(), role: user.role };
    next();
  } catch (err) {
    console.error('Auth error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
}

module.exports = { requireAuth };
