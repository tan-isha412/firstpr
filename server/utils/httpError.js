// Creates an Error that carries an HTTP status code.
// Services throw these; the error middleware turns them into a JSON response.
function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

module.exports = httpError;
