const path = require('path');
const express = require('express');
const session = require('express-session');
const passport = require('passport');

const { connectDB } = require('./config/db');
const configurePassport = require('./config/passport');
const logger = require('./middleware/logger');
const { apiLimiter } = require('./middleware/rateLimiter');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const apiRoutes = require('./routes');
const { seedIfEmpty } = require('./seed');

const app = express();
const PORT = process.env.PORT || 3000;

// [Exp 2] Body parsing and request logging middleware
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(logger);

// [Exp 3] Serve lightweight static HTML workbench from public/
app.use(express.static(path.join(__dirname, 'public')));

// [Exp 11] Server-side session management with httpOnly cookie
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'rulecanvas-dev-session-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 1000 // 1 hour
    }
  })
);

// [Exp 9] Passport Local Strategy middleware
configurePassport(passport);
app.use(passport.initialize());
app.use(passport.session());

// [Exp 3 & Exp 4] Rate-limited hierarchical API routes
app.use('/api', apiLimiter, apiRoutes);

// [Exp 3] 404 Not Found and centralized error handler
app.use(notFoundHandler);
app.use(errorHandler);

async function startServer() {
  await connectDB();
  await seedIfEmpty();
  app.listen(PORT, () => {
    console.log(`RuleCanvas running at http://localhost:${PORT}`);
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

module.exports = app;
