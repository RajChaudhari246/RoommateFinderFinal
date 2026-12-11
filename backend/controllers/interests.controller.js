/**
 * Interests Controller
 * Handles expressing interest in potential roommates, viewing incoming/outgoing requests,
 * and accepting, rejecting, or withdrawing interests.
 */
const { pool } = require('../config/database');

async function expressInterest(req, res, next) {
  const senderId = req.session.userId;
  const { receiver_user_id, message } = req.body;
  const receiverId = parseInt(receiver_user_id, 10);

  if (isNaN(receiverId)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid recipient user ID.'
    });
  }

  // Prevent self-interest
  if (senderId === receiverId) {
    return res.status(400).json({
      success: false,
      message: 'You cannot express interest in your own profile.'
    });
  }

  try {
    // Verify recipient exists and is active
    const receiverRes = await pool.query(
      "SELECT id, full_name FROM users WHERE id = $1 AND account_status = 'active'",
      [receiverId]
    );

    if (receiverRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'The selected user is not available or does not exist.'
      });
    }

    // Gender wing protection: Verify sender and receiver genders match
    const senderProf = await pool.query('SELECT gender FROM profiles WHERE user_id = $1', [senderId]);
    const receiverProf = await pool.query('SELECT gender FROM profiles WHERE user_id = $1', [receiverId]);
    const sGender = (senderProf.rows[0]?.gender || '').toLowerCase();
    const rGender = (receiverProf.rows[0]?.gender || '').toLowerCase();

    if (sGender && rGender && sGender !== rGender) {
      return res.status(403).json({
        success: false,
        message: 'Connection requests between different gender wings are not permitted under platform safe housing policies.'
      });
    }

    // Check existing active or pending interest
    const existing = await pool.query(
      'SELECT id, status FROM interests WHERE sender_user_id = $1 AND receiver_user_id = $2',
      [senderId, receiverId]
    );

    if (existing.rows.length > 0) {
      const currentStatus = existing.rows[0].status;
      if (currentStatus === 'pending' || currentStatus === 'accepted') {
        return res.status(409).json({
          success: false,
          message: `You have already sent an interest request to this user (Status: ${currentStatus}).`
        });
      }

      // If previously withdrawn or rejected, re-activate as pending
      await pool.query(
        "UPDATE interests SET status = 'pending', message = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
        [message ? message.trim() : null, existing.rows[0].id]
      );

      return res.status(200).json({
        success: true,
        message: 'Interest request re-opened successfully.',
        interestId: existing.rows[0].id
      });
    }

    // Insert new interest
    const insertRes = await pool.query(
      "INSERT INTO interests (sender_user_id, receiver_user_id, status, message) VALUES ($1, $2, 'pending', $3) RETURNING id",
      [senderId, receiverId, message ? message.trim() : null]
    );

    res.status(201).json({
      success: true,
      message: 'Interest request sent successfully!',
      interestId: insertRes.rows[0].id
    });
  } catch (error) {
    next(error);
  }
}

async function getReceivedInterests(req, res, next) {
  const currentUserId = req.session.userId;

  try {
    const result = await pool.query(
      `SELECT i.id, i.sender_user_id, i.status, i.message, i.created_at, i.updated_at,
              u.full_name AS sender_name, u.email AS sender_email,
              p.city, p.preferred_location, p.min_budget, p.max_budget,
              p.food_preference, p.smoking_preference, p.sleeping_schedule,
              p.cleanliness_preference, p.about_me
       FROM interests i
       JOIN users u ON i.sender_user_id = u.id
       LEFT JOIN profiles p ON i.sender_user_id = p.user_id
       WHERE i.receiver_user_id = $1
       ORDER BY i.created_at DESC`,
      [currentUserId]
    );

    res.status(200).json({
      success: true,
      count: result.rows.length,
      interests: result.rows
    });
  } catch (error) {
    next(error);
  }
}

async function getSentInterests(req, res, next) {
  const currentUserId = req.session.userId;

  try {
    const result = await pool.query(
      `SELECT i.id, i.receiver_user_id, i.status, i.message, i.created_at, i.updated_at,
              u.full_name AS receiver_name,
              p.city, p.preferred_location, p.min_budget, p.max_budget,
              p.food_preference, p.smoking_preference, p.sleeping_schedule,
              p.cleanliness_preference, p.about_me
       FROM interests i
       JOIN users u ON i.receiver_user_id = u.id
       LEFT JOIN profiles p ON i.receiver_user_id = p.user_id
       WHERE i.sender_user_id = $1
       ORDER BY i.created_at DESC`,
      [currentUserId]
    );

    res.status(200).json({
      success: true,
      count: result.rows.length,
      interests: result.rows
    });
  } catch (error) {
    next(error);
  }
}

async function updateInterestStatus(req, res, next) {
  const currentUserId = req.session.userId;
  const interestId = parseInt(req.params.id, 10);
  const { status } = req.body;

  if (isNaN(interestId)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid interest ID.'
    });
  }

  const validStatuses = ['accepted', 'rejected', 'withdrawn'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({
      success: false,
      message: `Invalid status. Must be one of: ${validStatuses.join(', ')}`
    });
  }

  try {
    const result = await pool.query(
      'SELECT id, sender_user_id, receiver_user_id, status FROM interests WHERE id = $1',
      [interestId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Interest record not found.'
      });
    }

    const interest = result.rows[0];

    // Authorization checks
    if (status === 'withdrawn') {
      if (interest.sender_user_id !== currentUserId) {
        return res.status(403).json({
          success: false,
          message: 'Only the sender can withdraw this interest request.'
        });
      }
    } else if (status === 'accepted' || status === 'rejected') {
      if (interest.receiver_user_id !== currentUserId) {
        return res.status(403).json({
          success: false,
          message: 'Only the recipient can accept or reject this interest request.'
        });
      }
    }

    await pool.query(
      'UPDATE interests SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [status, interestId]
    );

    res.status(200).json({
      success: true,
      message: `Interest request status updated to ${status}.`,
      status
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  expressInterest,
  getReceivedInterests,
  getSentInterests,
  updateInterestStatus
};
