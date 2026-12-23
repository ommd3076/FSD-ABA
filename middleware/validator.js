const { body, validationResult } = require('express-validator');

// [Exp 5] Reusable express-validator chains + error formatter middleware
function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      message: 'Validation failed',
      errors: errors.array()
    });
  }
  return next();
}

const registerValidation = [
  body('username').trim().isLength({ min: 3, max: 30 }).withMessage('Username must be 3-30 characters'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  handleValidation
];

const loginValidation = [
  body('username').trim().notEmpty().withMessage('Username is required'),
  body('password').notEmpty().withMessage('Password is required'),
  handleValidation
];

const policyCreateValidation = [
  body('name').trim().notEmpty().withMessage('Policy name is required'),
  body('slug')
    .trim()
    .matches(/^[a-z0-9-]+$/)
    .withMessage('Slug must contain only lowercase letters, numbers, and hyphens'),
  body('fields').isArray({ min: 1 }).withMessage('fields must be a non-empty array'),
  body('nodes').isArray({ min: 2 }).withMessage('nodes must contain at least Start and Outcome nodes'),
  body('edges').isArray({ min: 1 }).withMessage('edges must be a non-empty array'),
  handleValidation
];

const policyUpdateValidation = [
  body('name').optional().trim().notEmpty().withMessage('Policy name cannot be empty'),
  body('fields').optional().isArray({ min: 1 }).withMessage('fields must be a non-empty array'),
  body('nodes').optional().isArray({ min: 1 }).withMessage('nodes must be a non-empty array'),
  body('edges').optional().isArray().withMessage('edges must be an array'),
  handleValidation
];

const evaluateValidation = [
  body('input').isObject().withMessage('Request body must contain an "input" JSON object'),
  handleValidation
];

const reviewValidation = [
  body('decision').isIn(['APPROVED', 'REJECTED']).withMessage('decision must be APPROVED or REJECTED'),
  body('note').optional().isString().isLength({ max: 500 }).withMessage('note must be under 500 characters'),
  handleValidation
];

module.exports = {
  registerValidation,
  loginValidation,
  policyCreateValidation,
  policyUpdateValidation,
  evaluateValidation,
  reviewValidation
};
