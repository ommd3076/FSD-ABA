const express = require('express');
const router = express.Router();

const { listRuns, reviewRun } = require('../controllers/evaluateController');
const { requireAuth, authorize } = require('../middleware/authorize');
const { reviewValidation } = require('../middleware/validator');

// [Exp 6, 7, 10] Audit runs list + Admin-only escalation adjudication
router.get('/', listRuns);
router.put('/:id/review', requireAuth, authorize('admin'), reviewValidation, reviewRun);

module.exports = router;
