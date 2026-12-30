const { rateLimit } = require('express-rate-limit');

const WINDOW_MS = 15 * 60 * 1000;

function limiter(limit, extra = {}) {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message: 'Too many requests. Please try again later.' },
    ...extra,
  });
}

module.exports = {
  // Generous: autocomplete sends one request per keystroke.
  apiLimiter: limiter(Number(process.env.API_RATE_LIMIT) || 1500),
  // Only failed attempts count towards the login limit.
  loginLimiter: limiter(Number(process.env.LOGIN_RATE_LIMIT) || 10, { skipSuccessfulRequests: true }),
  registerLimiter: limiter(Number(process.env.REGISTER_RATE_LIMIT) || 20),
};
