const express = require('express');
const router = express.Router();

const policyController = require('../controllers/policyController');
const { requireAuth, authorize } = require('../middleware/authorize');
const {
  policyCreateValidation,
  policyUpdateValidation,
  evaluateValidation
} = require('../middleware/validator');

// [Exp 4] Route-level middleware logging policy operations
router.use((req, res, next) => {
  console.log(`[POLICIES] ${req.method} ${req.originalUrl}`);
  next();
});

// [Exp 6] Public read (or easy classroom inspection) & [Exp 7 + 10] Admin-only writes
router.get('/', policyController.listPolicies);
router.post('/', requireAuth, authorize('admin'), policyCreateValidation, policyController.createPolicy);
router.get('/:slug', policyController.getPolicy);
router.put('/:slug', requireAuth, authorize('admin'), policyUpdateValidation, policyController.updatePolicy);
router.delete('/:slug', requireAuth, authorize('admin'), policyController.deletePolicy);

// Nested RuleCanvas lifecycle routes
router.post('/:slug/compile', policyController.compilePolicy);
router.post('/:slug/publish', requireAuth, authorize('admin'), policyController.publishPolicy);
router.get('/:slug/versions', policyController.listVersions);
router.post('/:slug/test', evaluateValidation, policyController.testDraft);
router.post('/:slug/drift', policyController.simulateDrift);

module.exports = router;
