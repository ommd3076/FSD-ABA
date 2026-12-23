const bcrypt = require('bcrypt');
const passport = require('passport');
const User = require('../models/User');
const { signToken } = require('../middleware/jwtAuth');

// [Exp 8] POST /api/auth/register — always registers as 'user' role (no self-promotion)
async function register(req, res, next) {
  try {
    const username = req.body.username.trim().toLowerCase();
    const existing = await User.findOne({ username });
    if (existing) {
      return res.status(409).json({ message: 'Username already exists.' });
    }

    const hashedPassword = await bcrypt.hash(req.body.password, 10);
    const user = await User.create({
      username,
      password: hashedPassword,
      role: 'user'
    });

    return res.status(201).json({
      message: 'User registered successfully.',
      user: user.toSafeObject()
    });
  } catch (err) {
    return next(err);
  }
}

// [Exp 9 & Exp 11 & Exp 12] POST /api/auth/login — Passport Local + Session cookie + JWT
function login(req, res, next) {
  passport.authenticate('local', (err, user, info) => {
    if (err) return next(err);
    if (!user) {
      return res.status(401).json({ message: info?.message || 'Invalid username or password.' });
    }

    // Regenerate session ID to prevent session fixation (Exp 11)
    return req.session.regenerate((regenErr) => {
      if (regenErr) return next(regenErr);

      return req.logIn(user, (loginErr) => {
        if (loginErr) return next(loginErr);
        req.session.visits = 1;
        req.session.loginTime = new Date().toISOString();

        const token = signToken(user);
        return res.status(200).json({
          message: 'Login successful.',
          user: user.toSafeObject(),
          session: { visits: req.session.visits, loginTime: req.session.loginTime },
          token
        });
      });
    });
  })(req, res, next);
}

// [Exp 11] GET /api/auth/me — inspects active session and increments visit count
function me(req, res) {
  if (!req.isAuthenticated || !req.isAuthenticated() || !req.user) {
    return res.status(401).json({ message: 'Not logged in via session.' });
  }
  req.session.visits = (req.session.visits || 0) + 1;
  return res.status(200).json({
    user: req.user.toSafeObject(),
    session: {
      visits: req.session.visits,
      loginTime: req.session.loginTime || null
    }
  });
}

// [Exp 11] POST /api/auth/logout — destroys server-side session & clears cookie
function logout(req, res, next) {
  if (!req.logout) {
    return res.status(200).json({ message: 'Logged out.' });
  }
  return req.logout((err) => {
    if (err) return next(err);
    return req.session.destroy((destroyErr) => {
      if (destroyErr) return next(destroyErr);
      res.clearCookie('connect.sid');
      return res.status(200).json({ message: 'Logged out successfully.' });
    });
  });
}

// [Exp 12] POST /api/auth/token — mints a fresh stateless JWT from the active session
function mintToken(req, res) {
  const token = signToken(req.actor);
  return res.status(200).json({
    message: 'JWT minted successfully.',
    token,
    user: { id: req.actor.id, username: req.actor.username, role: req.actor.role }
  });
}

// [Exp 12] GET /api/auth/token-check — verifies Bearer JWT without touching session
function tokenCheck(req, res) {
  return res.status(200).json({
    message: 'JWT valid (stateless check passed).',
    user: req.jwtUser
  });
}

module.exports = { register, login, me, logout, mintToken, tokenCheck };
