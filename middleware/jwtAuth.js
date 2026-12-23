const jwt = require('jsonwebtoken');

// [Exp 12] Stateless JWT signing & Bearer verification middleware
const JWT_SECRET = process.env.JWT_SECRET || 'rulecanvas-dev-jwt-secret-change-me';

function signToken(user) {
  return jwt.sign(
    {
      sub: user._id ? user._id.toString() : user.id,
      username: user.username,
      role: user.role
    },
    JWT_SECRET,
    { expiresIn: '2h' }
  );
}

function verifyJwt(req, res, next) {
  const header = req.headers.authorization || '';
  const parts = header.split(' ');
  const token = parts.length === 2 && parts[0] === 'Bearer' ? parts[1] : null;

  if (!token) {
    return res.status(401).json({ message: 'Access denied. Bearer JWT token missing.' });
  }

  try {
    req.jwtUser = jwt.verify(token, JWT_SECRET);
    return next();
  } catch (err) {
    return res.status(403).json({ message: 'Invalid or expired JWT token.' });
  }
}

module.exports = { signToken, verifyJwt, JWT_SECRET };
