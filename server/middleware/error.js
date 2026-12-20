// Error-handling middleware: Express recognises it because it declares 4 parameters.
// _req and _next are unused, but they must be there so that fn.length === 4.
function errorHandler(err, req, res, _next) {
  let statusCode = 500;
  let message = 'Something went wrong';

  if (err.name === 'CastError') {
    // e.g. /api/contributions/123 (not a valid ObjectId)
    statusCode = 400;
    message = `Invalid ${err.path}: ${err.value}`;
  } else if (err.name === 'ValidationError') {
    // e.g. status: "banana", or a required field missing
    statusCode = 400;
    message = Object.values(err.errors).map((e) => e.message).join(', ');
  } else if (err.code === 11000) {
    // duplicate key: same user saving the same issue twice
    statusCode = 409;
    message = 'This already exists';
  } else if (err.type === 'entity.parse.failed') {
    // broken JSON in the request body (thrown by express.json())
    statusCode = 400;
    message = 'Invalid JSON in request body';
  } else if (err.statusCode) {
  statusCode = err.statusCode;
  message = err.message;
  }

  // Full details go to the server logs; the client only gets a safe message.
  if (statusCode === 500) console.error(`request ${req.id}:`, err);
  if (err.type === 'entity.too.large') { statusCode = 413; message = 'Request body is too large'; }

  if (res.headersSent) return;            // a stream (chat) already started: nothing more to send
  res.status(statusCode).json({ message });
}

module.exports = errorHandler;
