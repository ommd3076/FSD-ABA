const rateLimit = require('express-rate-limit');

// [Exp 3] Rate-limiting middleware protecting API endpoints from abuse
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many API requests, please try again in a minute.' }
});

// Tighter limiter on /api/evaluate to make rate-limiting easy to test in demos
const evaluateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Evaluation rate limit reached (30/min). Please try again shortly.' }
});

// Tight limiter specifically for demonstrating HTTP 429 in Exp 3 lab check
const demoLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests, please try again later.' }
});

module.exports = { apiLimiter, evaluateLimiter, demoLimiter };
