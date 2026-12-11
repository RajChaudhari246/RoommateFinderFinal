/**
 * Central Error Handler Middleware
 * Catches unhandled errors, formats clean responses, and prevents internal credential leaks.
 */

const PG_CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'ETIMEDOUT',
  'ECONNRESET',
  'ENETUNREACH',
  'EHOSTUNREACH',
  '28P01', // invalid_password
  '28000', // invalid_authorization_specification
  '3D000', // invalid_catalog_name
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08006', // connection_failure
  '57P01'  // admin_shutdown
]);

function errorHandler(err, req, res, next) {
  console.error('[Unhandled Error]', err.stack || err.message);

  // PostgreSQL connection / authentication errors
  if (err.code && PG_CONNECTION_ERROR_CODES.has(err.code)) {
    return res.status(503).json({
      success: false,
      message: 'Database service is currently unavailable. Please check server configuration or contact the administrator.'
    });
  }

  // PostgreSQL unique constraint violation
  if (err.code === '23505') {
    return res.status(409).json({
      success: false,
      message: 'A record with this information already exists.'
    });
  }

  // PostgreSQL foreign key constraint violation
  if (err.code === '23503') {
    return res.status(400).json({
      success: false,
      message: 'Referenced user or record was not found.'
    });
  }

  // PostgreSQL check constraint or invalid input syntax
  if (err.code === '23514' || err.code === '22P02') {
    return res.status(400).json({
      success: false,
      message: 'Submitted data violates database validation rules.'
    });
  }

  const statusCode = err.status || err.statusCode || 500;
  const isPgCode = typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code);
  const message = process.env.NODE_ENV === 'production'
    ? 'An unexpected internal server error occurred.'
    : (isPgCode ? 'A database error occurred. Please try again later.' : (err.message || 'Internal Server Error'));

  res.status(statusCode).json({
    success: false,
    message
  });
}

function notFoundHandler(req, res, next) {
  res.status(404).json({
    success: false,
    message: `Endpoint ${req.originalUrl} not found.`
  });
}

module.exports = {
  errorHandler,
  notFoundHandler
};
