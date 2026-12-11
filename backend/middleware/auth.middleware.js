/**
 * Authentication & Authorization Middleware
 * Ensures user is authenticated via server-side session and enforces role permissions.
 */
const { pool } = require('../config/database');

function requireAuth(req, res, next) {
  if (req.session && req.session.userId) {
    return next();
  }
  return res.status(401).json({
    success: false,
    message: 'Authentication required. Please log in to continue.'
  });
}

async function requireAdmin(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Please log in to continue.'
    });
  }

  // Always verify active status and admin role from database or fast-path with active check
  try {
    const result = await pool.query(
      'SELECT role, account_status FROM users WHERE id = $1',
      [req.session.userId]
    );
    const user = result.rows[0];
    if (user && user.account_status === 'active' && user.role === 'admin') {
      req.session.userRole = 'admin';
      return next();
    }
  } catch (err) {
    console.error('[requireAdmin Auth Error]:', err.message);
    return next(err);
  }

  return res.status(403).json({
    success: false,
    message: 'Access denied: System Administrator privileges are required.'
  });
}

module.exports = {
  requireAuth,
  requireAdmin
};
