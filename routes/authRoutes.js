const express = require('express');
const router = express.Router();

const authController = require('../controllers/authController');
const { registerValidation, loginValidation } = require('../middleware/validator');
const { requireAuth } = require('../middleware/authorize');
const { verifyJwt } = require('../middleware/jwtAuth');

// [Exp 4, 5, 8, 9, 11, 12] Authentication routes
router.post('/register', registerValidation, authController.register);
router.post('/login', loginValidation, authController.login);
router.get('/me', authController.me);
router.post('/logout', authController.logout);
router.post('/token', requireAuth, authController.mintToken);
router.get('/token-check', verifyJwt, authController.tokenCheck);

module.exports = router;
