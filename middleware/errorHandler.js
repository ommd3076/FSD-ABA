// [Exp 3] 404 Not Found and centralized 4-argument Express error middleware
function notFoundHandler(req, res, next) {
  res.status(404).json({
    message: `Route not found: ${req.method} ${req.originalUrl}`
  });
}

function errorHandler(err, req, res, next) {
  // Handle malformed JSON bodies cleanly
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ message: 'Invalid JSON request body.' });
  }

  // Handle Mongoose duplicate key error (e.g., duplicate username or slug)
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({ message: `Duplicate value for "${field}".` });
  }

  const status = err.statusCode || err.status || 500;
  const payload = {
    message: err.message || 'Internal Server Error'
  };
  if (err.validationErrors) {
    payload.errors = err.validationErrors;
  }

  if (status >= 500) {
    console.error('[ERROR]', err.message);
  }
  return res.status(status).json(payload);
}

module.exports = { notFoundHandler, errorHandler };
