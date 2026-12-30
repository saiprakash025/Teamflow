// server/src/app.js - builds the Express app without connecting or listening,
// so tests can mount it against their own database.
const express = require('express');
const cors = require('cors');

const User = require('./models/User');
const { requireAuth } = require('./middleware/auth');
const { apiLimiter } = require('./middleware/rateLimit');

const app = express();

// Behind a reverse proxy the client IP comes from X-Forwarded-For. Set TRUST_PROXY to
// the number of proxy hops; leave it at 0 when clients connect directly.
app.set('trust proxy', Number(process.env.TRUST_PROXY || (process.env.RENDER ? 1 : 0)));
app.disable('x-powered-by');

app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
    exposedHeaders: ['X-Unread-Count', 'X-Total-Count'],
  })
);

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api', apiLimiter);
app.use(express.json());
// Express 5 leaves req.body undefined when there is no JSON body.
app.use((req, res, next) => {
  if (!req.body) req.body = {};
  next();
});

app.get('/api/me', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('name email role emailOptOut');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        emailOptOut: user.emailOptOut,
      },
    });
  } catch (err) {
    console.error('Get me error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/projects', require('./routes/projects'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/rca', require('./routes/rca'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/project-task-links', require('./routes/projectTaskLinks'));
app.use('/api/activity', require('./routes/activity'));
app.use('/api/preferences', require('./routes/preferences'));
app.use('/api/users', require('./routes/users'));
app.use('/api/uploads', require('./routes/uploads'));

app.get('/', (req, res) => {
  res.json({ status: 'TeamFlow API is running' });
});

// Errors raised before a route's own try/catch (bad JSON, upload limits).
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.name === 'MulterError' ? 400 : err.status || 500;
  if (status >= 500) console.error('Unhandled error:', err);
  res.status(status).json({ message: status >= 500 ? 'Server error' : err.message });
});

module.exports = app;
