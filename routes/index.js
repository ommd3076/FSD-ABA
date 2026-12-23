const express = require('express');
const router = express.Router();

const authRoutes = require('./authRoutes');
const policyRoutes = require('./policyRoutes');
const evaluateRoutes = require('./evaluateRoutes');
const runRoutes = require('./runRoutes');
const { demoLimiter } = require('../middleware/rateLimiter');

// [Exp 4] Hierarchical modular routing under /api
router.use('/auth', authRoutes);
router.use('/policies', policyRoutes);
router.use('/evaluate', evaluateRoutes);
router.use('/runs', runRoutes);

// Simple endpoint to test Exp 3 rate limiting (max 5 requests/minute)
router.get('/health/rate-test', demoLimiter, (req, res) => {
  res.status(200).json({
    message: 'OK (max 5 requests per minute on this test route)',
    timestamp: new Date().toISOString()
  });
});

// Simple endpoint to test Exp 3 centralized error handler
router.get('/health/error-test', (req, res, next) => {
  const err = new Error('Sample error caught by centralized Express error handler.');
  err.statusCode = 500;
  next(err);
});

router.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'RuleCanvas FSD API' });
});

module.exports = router;
