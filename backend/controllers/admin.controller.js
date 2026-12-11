/**
 * Admin Controller
 * Provides system-wide administrative capabilities:
 * - Real-time metrics and KPI dashboard
 * - New user registration tracking and user directory
 * - Account status management (active / suspended / inactive)
 * - Role management (user / admin)
 * - User deletion and cleanup
 * - Detailed profile auditing and interaction inspections
 * - Platform activity stream
 */
const { pool, withTransaction } = require('../config/database');

/**
 * Platform Overview & KPI Metrics
 */
async function getMetrics(req, res, next) {
  try {
    // 1. Total & New Users
    const totalUsersRes = await pool.query('SELECT COUNT(*)::int AS count FROM users');
    const totalUsers = totalUsersRes.rows[0]?.count || 0;

    const usersTodayRes = await pool.query(
      'SELECT COUNT(*)::int AS count FROM users WHERE created_at >= CURRENT_DATE'
    );
    const usersToday = usersTodayRes.rows[0]?.count || 0;

    const usersWeekRes = await pool.query(
      "SELECT COUNT(*)::int AS count FROM users WHERE created_at >= NOW() - INTERVAL '7 days'"
    );
    const usersThisWeek = usersWeekRes.rows[0]?.count || 0;

    const usersMonthRes = await pool.query(
      "SELECT COUNT(*)::int AS count FROM users WHERE created_at >= NOW() - INTERVAL '30 days'"
    );
    const usersThisMonth = usersMonthRes.rows[0]?.count || 0;

    // 2. Status Breakdown
    const statusRes = await pool.query(
      'SELECT account_status, COUNT(*)::int AS count FROM users GROUP BY account_status'
    );
    const statusCounts = { active: 0, suspended: 0, inactive: 0 };
    statusRes.rows.forEach(r => {
      if (Object.prototype.hasOwnProperty.call(statusCounts, r.account_status)) {
        statusCounts[r.account_status] = r.count;
      }
    });

    // 3. Roles Breakdown
    const roleRes = await pool.query(
      'SELECT role, COUNT(*)::int AS count FROM users GROUP BY role'
    );
    const roleCounts = { user: 0, admin: 0 };
    roleRes.rows.forEach(r => {
      if (Object.prototype.hasOwnProperty.call(roleCounts, r.role)) {
        roleCounts[r.role] = r.count;
      }
    });

    // 4. Profiles & Living Wings
    const compRes = await pool.query(
      'SELECT COUNT(*)::int AS count FROM profiles WHERE is_complete = TRUE'
    );
    const completedProfiles = compRes.rows[0]?.count || 0;

    const girlsRes = await pool.query(
      "SELECT COUNT(*)::int AS count FROM profiles WHERE gender = 'Female'"
    );
    const girlsWingCount = girlsRes.rows[0]?.count || 0;

    const boysRes = await pool.query(
      "SELECT COUNT(*)::int AS count FROM profiles WHERE gender = 'Male'"
    );
    const boysWingCount = boysRes.rows[0]?.count || 0;

    // 5. Interests & Matches
    const interestsTotalRes = await pool.query('SELECT COUNT(*)::int AS count FROM interests');
    const totalInterests = interestsTotalRes.rows[0]?.count || 0;

    const interestsAcceptedRes = await pool.query(
      "SELECT COUNT(*)::int AS count FROM interests WHERE status = 'accepted'"
    );
    const acceptedInterests = interestsAcceptedRes.rows[0]?.count || 0;

    const interestsPendingRes = await pool.query(
      "SELECT COUNT(*)::int AS count FROM interests WHERE status = 'pending'"
    );
    const pendingInterests = interestsPendingRes.rows[0]?.count || 0;

    // 6. Top Locations
    const topCitiesRes = await pool.query(`
      SELECT city, COUNT(*)::int AS count
      FROM profiles
      WHERE city IS NOT NULL AND city != 'Not Specified'
      GROUP BY city
      ORDER BY count DESC
      LIMIT 5
    `);

    res.status(200).json({
      success: true,
      metrics: {
        users: {
          total: totalUsers,
          today: usersToday,
          this_week: usersThisWeek,
          this_month: usersThisMonth,
          by_status: statusCounts,
          by_role: roleCounts
        },
        profiles: {
          total: totalUsers,
          completed: completedProfiles,
          completion_rate: totalUsers > 0 ? Math.round((completedProfiles / totalUsers) * 100) : 0,
          girls_wing: girlsWingCount,
          boys_wing: boysWingCount,
          other_wing: Math.max(0, totalUsers - (girlsWingCount + boysWingCount))
        },
        interests: {
          total: totalInterests,
          accepted: acceptedInterests,
          pending: pendingInterests,
          match_rate: totalInterests > 0 ? Math.round((acceptedInterests / totalInterests) * 100) : 0
        },
        top_cities: topCitiesRes.rows
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get all users with search, timeframe filters (today, week, month), status, role, sorting
 */
async function getUsers(req, res, next) {
  try {
    const {
      search = '',
      timeframe = 'all',
      status = 'all',
      role = 'all',
      gender = 'all',
      is_complete = 'all',
      sort = 'newest',
      limit = 100,
      offset = 0
    } = req.query;

    const conditions = [];
    const params = [];
    const addParam = (value) => {
      params.push(value);
      return `$${params.length}`;
    };

    // Search query across name, email, city, college
    if (search.trim()) {
      const termRef = addParam(`%${search.trim()}%`);
      conditions.push(`(u.full_name ILIKE ${termRef} OR u.email ILIKE ${termRef} OR p.city ILIKE ${termRef} OR p.college_or_workplace ILIKE ${termRef})`);
    }

    // Timeframe filter for new users
    if (timeframe === 'today') {
      conditions.push('u.created_at >= CURRENT_DATE');
    } else if (timeframe === 'week') {
      conditions.push("u.created_at >= NOW() - INTERVAL '7 days'");
    } else if (timeframe === 'month') {
      conditions.push("u.created_at >= NOW() - INTERVAL '30 days'");
    }

    // Status filter
    if (status && status !== 'all') {
      conditions.push(`u.account_status = ${addParam(status)}`);
    }

    // Role filter
    if (role && role !== 'all') {
      conditions.push(`u.role = ${addParam(role)}`);
    }

    // Gender wing filter
    if (gender && gender !== 'all') {
      conditions.push(`p.gender = ${addParam(gender)}`);
    }

    // Completion filter
    if (is_complete === '1' || is_complete === 'true') {
      conditions.push('p.is_complete = TRUE');
    } else if (is_complete === '0' || is_complete === 'false') {
      conditions.push('(p.is_complete = FALSE OR p.is_complete IS NULL)');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Sorting
    let orderByClause = 'ORDER BY u.created_at DESC';
    if (sort === 'oldest') {
      orderByClause = 'ORDER BY u.created_at ASC';
    } else if (sort === 'name_asc') {
      orderByClause = 'ORDER BY u.full_name ASC';
    } else if (sort === 'name_desc') {
      orderByClause = 'ORDER BY u.full_name DESC';
    } else if (sort === 'updated') {
      orderByClause = 'ORDER BY u.updated_at DESC';
    }

    // Query total count
    const countRes = await pool.query(
      `SELECT COUNT(*)::int AS count
       FROM users u
       LEFT JOIN profiles p ON u.id = p.user_id
       ${whereClause}`,
      params
    );
    const totalCount = countRes.rows[0]?.count || 0;

    // Fetch user rows with profile data and interest counts
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
    const parsedOffset = Math.max(parseInt(offset, 10) || 0, 0);

    const limitRef = `$${params.length + 1}`;
    const offsetRef = `$${params.length + 2}`;

    const sql = `
      SELECT
        u.id, u.full_name, u.email, u.role, u.account_status, u.created_at, u.updated_at,
        p.age, p.gender, p.city, p.preferred_location, p.college_or_workplace,
        p.min_budget, p.max_budget, p.food_preference, p.smoking_preference,
        p.drinking_preference, p.study_schedule, p.sleeping_schedule,
        p.cleanliness_preference, p.preferred_roommate_count, p.about_me,
        p.security_curfew, p.security_visitor_policy, p.security_amenities,
        p.security_emergency_contact, p.security_notes, p.is_complete,
        (SELECT COUNT(*)::int FROM interests WHERE sender_user_id = u.id) AS sent_interests_count,
        (SELECT COUNT(*)::int FROM interests WHERE receiver_user_id = u.id) AS received_interests_count,
        (SELECT COUNT(*)::int FROM interests WHERE (sender_user_id = u.id OR receiver_user_id = u.id) AND status = 'accepted') AS accepted_matches_count
      FROM users u
      LEFT JOIN profiles p ON u.id = p.user_id
      ${whereClause}
      ${orderByClause}
      LIMIT ${limitRef} OFFSET ${offsetRef}
    `;

    const usersRes = await pool.query(sql, [...params, parsedLimit, parsedOffset]);

    // Annotate whether user is newly added (last 7 days) and relative time
    const now = Date.now();
    const formattedUsers = usersRes.rows.map(user => {
      const createdTime = new Date(user.created_at).getTime();
      const diffMs = now - createdTime;
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      const diffDays = Math.floor(diffHours / 24);
      const isNew = diffDays <= 7;

      return {
        ...user,
        is_complete: Boolean(user.is_complete),
        is_new: isNew,
        age_in_days: diffDays,
        age_in_hours: diffHours
      };
    });

    res.status(200).json({
      success: true,
      total: totalCount,
      count: formattedUsers.length,
      limit: parsedLimit,
      offset: parsedOffset,
      timeframe,
      users: formattedUsers
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get comprehensive dossier on a single user
 */
async function getUserDetails(req, res, next) {
  try {
    const targetUserId = parseInt(req.params.id, 10);
    if (!targetUserId) {
      return res.status(400).json({ success: false, message: 'Invalid user ID specified.' });
    }

    const userRes = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.role, u.account_status, u.created_at, u.updated_at,
              p.age, p.gender, p.city, p.preferred_location, p.college_or_workplace,
              p.min_budget, p.max_budget, p.food_preference, p.smoking_preference,
              p.drinking_preference, p.study_schedule, p.sleeping_schedule,
              p.cleanliness_preference, p.preferred_roommate_count, p.about_me,
              p.profile_photo_path, p.security_curfew, p.security_visitor_policy,
              p.security_amenities, p.security_emergency_contact, p.security_notes, p.is_complete
       FROM users u
       LEFT JOIN profiles p ON u.id = p.user_id
       WHERE u.id = $1`,
      [targetUserId]
    );

    if (userRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const user = userRes.rows[0];

    // Desired preferences
    const prefRes = await pool.query(
      'SELECT * FROM preferences WHERE user_id = $1',
      [targetUserId]
    );

    // Sent interests
    const sentRes = await pool.query(
      `SELECT i.*, u.full_name AS receiver_name, u.email AS receiver_email
       FROM interests i
       JOIN users u ON i.receiver_user_id = u.id
       WHERE i.sender_user_id = $1
       ORDER BY i.created_at DESC`,
      [targetUserId]
    );

    // Received interests
    const receivedRes = await pool.query(
      `SELECT i.*, u.full_name AS sender_name, u.email AS sender_email
       FROM interests i
       JOIN users u ON i.sender_user_id = u.id
       WHERE i.receiver_user_id = $1
       ORDER BY i.created_at DESC`,
      [targetUserId]
    );

    res.status(200).json({
      success: true,
      user: {
        ...user,
        is_complete: Boolean(user.is_complete),
        preferences: prefRes.rows[0] || null,
        interactions: {
          sent: sentRes.rows,
          received: receivedRes.rows
        }
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Update user account status (active, suspended, inactive)
 */
async function updateUserStatus(req, res, next) {
  try {
    const targetUserId = parseInt(req.params.id, 10);
    const { status } = req.body;

    if (!targetUserId) {
      return res.status(400).json({ success: false, message: 'Invalid user ID.' });
    }

    if (!['active', 'suspended', 'inactive'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be 'active', 'suspended', or 'inactive'."
      });
    }

    // Safety guard: Admin cannot suspend their own active account
    if (req.session.userId === targetUserId && status !== 'active') {
      return res.status(400).json({
        success: false,
        message: 'You cannot suspend or deactivate your own administrator account.'
      });
    }

    const userRes = await pool.query('SELECT id, full_name, email, role FROM users WHERE id = $1', [targetUserId]);
    if (userRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    await pool.query(
      'UPDATE users SET account_status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [status, targetUserId]
    );

    res.status(200).json({
      success: true,
      message: `Account status for ${userRes.rows[0].full_name} updated to '${status}'.`,
      user: {
        id: targetUserId,
        account_status: status
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Promote or demote user role (user / admin)
 */
async function updateUserRole(req, res, next) {
  try {
    const targetUserId = parseInt(req.params.id, 10);
    const { role } = req.body;

    if (!targetUserId) {
      return res.status(400).json({ success: false, message: 'Invalid user ID.' });
    }

    if (!['user', 'admin'].includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Role must be 'user' or 'admin'."
      });
    }

    // Safety guard: Admin cannot demote themselves
    if (req.session.userId === targetUserId && role !== 'admin') {
      return res.status(400).json({
        success: false,
        message: 'You cannot revoke your own administrator privileges.'
      });
    }

    const userRes = await pool.query('SELECT id, full_name, email, role FROM users WHERE id = $1', [targetUserId]);
    if (userRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    await pool.query(
      'UPDATE users SET role = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [role, targetUserId]
    );

    res.status(200).json({
      success: true,
      message: `${userRes.rows[0].full_name} is now a platform ${role === 'admin' ? 'Administrator 🛡️' : 'Standard User 👤'}.`,
      user: {
        id: targetUserId,
        role
      }
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Permanently delete a user and associated records inside a transaction
 */
async function deleteUser(req, res, next) {
  try {
    const targetUserId = parseInt(req.params.id, 10);

    if (!targetUserId) {
      return res.status(400).json({ success: false, message: 'Invalid user ID.' });
    }

    // Safety guard: Admin cannot delete themselves
    if (req.session.userId === targetUserId) {
      return res.status(400).json({
        success: false,
        message: 'You cannot delete your own account from the administrator portal.'
      });
    }

    const deletedUser = await withTransaction(async (client) => {
      const userRes = await client.query(
        'SELECT id, full_name, email FROM users WHERE id = $1',
        [targetUserId]
      );
      if (userRes.rows.length === 0) {
        return null;
      }

      await client.query(
        'DELETE FROM interests WHERE sender_user_id = $1 OR receiver_user_id = $1',
        [targetUserId]
      );
      await client.query('DELETE FROM preferences WHERE user_id = $1', [targetUserId]);
      await client.query('DELETE FROM profiles WHERE user_id = $1', [targetUserId]);
      await client.query('DELETE FROM users WHERE id = $1', [targetUserId]);

      return userRes.rows[0];
    });

    if (!deletedUser) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    res.status(200).json({
      success: true,
      message: `User '${deletedUser.full_name}' and all associated profile, preference, and interest records have been permanently removed.`
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Real-time platform activity stream
 */
async function getActivityStream(req, res, next) {
  try {
    // 1. Latest registered users
    const recentUsersRes = await pool.query(`
      SELECT
        u.id, u.full_name, u.email, u.role, u.created_at,
        p.city, p.gender, p.college_or_workplace
      FROM users u
      LEFT JOIN profiles p ON u.id = p.user_id
      ORDER BY u.created_at DESC
      LIMIT 10
    `);

    // 2. Latest roommate connection interests
    const recentInterestsRes = await pool.query(`
      SELECT
        i.id, i.sender_user_id, i.receiver_user_id, i.status, i.message, i.created_at,
        u1.full_name AS sender_name, u1.email AS sender_email,
        u2.full_name AS receiver_name, u2.email AS receiver_email
      FROM interests i
      JOIN users u1 ON i.sender_user_id = u1.id
      JOIN users u2 ON i.receiver_user_id = u2.id
      ORDER BY i.created_at DESC
      LIMIT 10
    `);

    // Format events chronologically
    const events = [];

    recentUsersRes.rows.forEach(u => {
      events.push({
        type: 'user_registered',
        title: 'New User Registered',
        description: `${u.full_name} (${u.email}) joined Roommate Finder`,
        details: {
          city: u.city || 'Shirpur',
          gender: u.gender || 'Not specified',
          college: u.college_or_workplace || 'General'
        },
        timestamp: u.created_at,
        icon: '👤'
      });
    });

    recentInterestsRes.rows.forEach(i => {
      events.push({
        type: 'interest_sent',
        title: 'Roommate Interest Request',
        description: `${i.sender_name} sent a request to ${i.receiver_name} [Status: ${i.status}]`,
        details: {
          message: i.message,
          status: i.status
        },
        timestamp: i.created_at,
        icon: '💌'
      });
    });

    // Sort combined events descending
    events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    res.status(200).json({
      success: true,
      events: events.slice(0, 20)
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Admin Profile Summary & Privileges
 */
async function getAdminProfile(req, res, next) {
  try {
    const adminId = req.session.userId;
    const result = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.role, u.account_status, u.created_at,
              p.city, p.preferred_location, p.about_me, p.security_notes
       FROM users u
       LEFT JOIN profiles p ON u.id = p.user_id
       WHERE u.id = $1`,
      [adminId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Admin profile not found.' });
    }

    const admin = result.rows[0];

    res.status(200).json({
      success: true,
      admin: {
        ...admin,
        privileges: [
          'Full Platform Access (Superadmin)',
          'View New & Registered Users Live Stream',
          'Search & Filter Complete User Directory',
          'Promote Users to Admin & Revoke Roles',
          'Suspend / Activate Member Accounts',
          'Permanent User & Data Deletion',
          'Inspect Dedicated Living Wing Protocols',
          'Audit Compatibility Matches & Connections',
          'System Diagnostics & Database Oversight'
        ],
        session: {
          session_id_preview: req.sessionID ? `${req.sessionID.substring(0, 8)}...` : 'Active',
          last_active: new Date().toISOString()
        }
      }
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getMetrics,
  getUsers,
  getUserDetails,
  updateUserStatus,
  updateUserRole,
  deleteUser,
  getActivityStream,
  getAdminProfile
};
