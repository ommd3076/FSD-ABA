const express = require('express');
const router = express.Router();

const { evaluatePolicy } = require('../controllers/evaluateController');
const { verifyJwt } = require('../middleware/jwtAuth');
const { evaluateLimiter } = require('../middleware/rateLimiter');
const { evaluateValidation } = require('../middleware/validator');

// [Exp 3, 5, 12] Stateless JWT decision API protected by rate limiter & input validation
router.post('/:slug', evaluateLimiter, verifyJwt, evaluateValidation, evaluatePolicy);

module.exports = router;
