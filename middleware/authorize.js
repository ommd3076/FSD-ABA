const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('./jwtAuth');

// [Exp 10] Authentication & Role-Based Access Control (RBAC) middleware
// Accepts either a Passport session cookie (Exp 9 & 11) OR a Bearer JWT (Exp 12).
function requireAuth(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated() && req.user) {
    req.actor = {
      id: req.user._id ? req.user._id.toString() : req.user.id,
      username: req.user.username,
      role: req.user.role,
      authMethod: 'session'
    };
    return next();
  }

  const header = req.headers.authorization || '';
  const parts = header.split(' ');
  if (parts.length === 2 && parts[0] === 'Bearer') {
    try {
      const decoded = jwt.verify(parts[1], JWT_SECRET);
      req.actor = {
        id: decoded.sub,
        username: decoded.username,
        role: decoded.role,
        authMethod: 'jwt'
      };
      return next();
    } catch (err) {
      return res.status(403).json({ message: 'Invalid or expired JWT token.' });
    }
  }

  return res.status(401).json({ message: 'Please login first (session cookie or Bearer JWT).' });
}

function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.actor) {
      return res.status(401).json({ message: 'Please login first.' });
    }
    if (!allowedRoles.includes(req.actor.role)) {
      return res.status(403).json({
        message: `Access denied. Required role: ${allowedRoles.join(' or ')}. Your role: ${req.actor.role}.`
      });
    }
    return next();
  };
}

module.exports = { requireAuth, authorize };
