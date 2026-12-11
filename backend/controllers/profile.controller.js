/**
 * Profile Controller
 * Manages viewing and editing the authenticated user's profile and viewing public profiles.
 */
const { pool } = require('../config/database');

async function getMyProfile(req, res, next) {
  const userId = req.session.userId;

  try {
    const result = await pool.query(
      `SELECT p.*, u.full_name, u.email, u.role, u.account_status, u.created_at
       FROM profiles p
       JOIN users u ON p.user_id = u.id
       WHERE p.user_id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Profile not found.'
      });
    }

    res.status(200).json({
      success: true,
      profile: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
}

async function updateMyProfile(req, res, next) {
  const userId = req.session.userId;
  const {
    age,
    gender,
    city,
    preferred_location,
    college_or_workplace,
    min_budget,
    max_budget,
    food_preference,
    smoking_preference,
    drinking_preference,
    study_schedule,
    sleeping_schedule,
    cleanliness_preference,
    preferred_roommate_count,
    about_me,
    profile_photo_path,
    security_curfew,
    security_visitor_policy,
    security_amenities,
    security_emergency_contact,
    security_notes
  } = req.body;

  try {
    const parsedAge = age ? parseInt(age, 10) : null;
    const parsedMin = parseFloat(min_budget) || 0;
    const parsedMax = parseFloat(max_budget) || 0;
    const parsedCount = parseInt(preferred_roommate_count, 10) || 1;

    // Check completeness
    const isComplete = Boolean(
      city && city !== 'Not Specified' &&
      preferred_location && preferred_location !== 'Not Specified' &&
      parsedMax > 0 &&
      food_preference &&
      sleeping_schedule
    );

    const updateQuery = `
      UPDATE profiles
      SET age = $1,
          gender = $2,
          city = $3,
          preferred_location = $4,
          college_or_workplace = $5,
          min_budget = $6,
          max_budget = $7,
          food_preference = $8,
          smoking_preference = $9,
          drinking_preference = $10,
          study_schedule = $11,
          sleeping_schedule = $12,
          cleanliness_preference = $13,
          preferred_roommate_count = $14,
          about_me = $15,
          profile_photo_path = $16,
          security_curfew = $17,
          security_visitor_policy = $18,
          security_amenities = $19,
          security_emergency_contact = $20,
          security_notes = $21,
          is_complete = $22,
          updated_at = CURRENT_TIMESTAMP
      WHERE user_id = $23
    `;

    const params = [
      parsedAge,
      gender || null,
      city.trim(),
      preferred_location.trim(),
      college_or_workplace ? college_or_workplace.trim() : null,
      parsedMin,
      parsedMax,
      food_preference || 'any',
      smoking_preference || 'non-smoker',
      drinking_preference || 'non-drinker',
      study_schedule || 'flexible',
      sleeping_schedule || 'flexible',
      cleanliness_preference || 'moderate',
      parsedCount,
      about_me ? about_me.trim() : null,
      profile_photo_path || null,
      security_curfew || null,
      security_visitor_policy || null,
      security_amenities || null,
      security_emergency_contact || null,
      security_notes ? security_notes.trim() : null,
      isComplete,
      userId
    ];

    const result = await pool.query(updateQuery, params);

    if (result.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Profile could not be found or updated.'
      });
    }

    // Update session userGender if gender was updated
    if (gender && req.session) {
      req.session.userGender = gender;
    }

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully.',
      is_complete: isComplete
    });
  } catch (error) {
    next(error);
  }
}

async function getPublicProfile(req, res, next) {
  const targetUserId = parseInt(req.params.id, 10);
  const currentUserId = req.session ? req.session.userId : null;
  const isAdmin = req.session ? req.session.userRole === 'admin' : false;

  if (isNaN(targetUserId)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid profile user ID.'
    });
  }

  // Require authentication to view detailed profiles
  if (!currentUserId && !isAdmin) {
    return res.status(401).json({
      success: false,
      message: 'Authentication Required: Please log in to view complete roommate profile details.'
    });
  }

  try {
    const result = await pool.query(
      `SELECT u.id AS user_id, u.full_name, u.created_at AS member_since,
              p.age, p.gender, p.city, p.preferred_location, p.college_or_workplace,
              p.min_budget, p.max_budget, p.food_preference, p.smoking_preference,
              p.drinking_preference, p.study_schedule, p.sleeping_schedule,
              p.cleanliness_preference, p.preferred_roommate_count, p.about_me,
              p.profile_photo_path, p.is_complete,
              p.security_curfew, p.security_visitor_policy, p.security_amenities,
              p.security_emergency_contact, p.security_notes
       FROM users u
       JOIN profiles p ON u.id = p.user_id
       WHERE u.id = $1 AND u.account_status = 'active'`,
      [targetUserId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Profile not found or is unavailable.'
      });
    }

    const profile = result.rows[0];

    // Access control: prevent cross-gender profile access
    if (!isAdmin && currentUserId) {
      let requesterGender = req.session ? req.session.userGender : null;
      if (!requesterGender) {
        const reqProf = await pool.query('SELECT gender FROM profiles WHERE user_id = $1', [currentUserId]);
        requesterGender = reqProf.rows[0]?.gender || null;
        if (requesterGender && req.session) req.session.userGender = requesterGender;
      }

      const targetGender = (profile.gender || '').toLowerCase();
      const reqGenderLower = (requesterGender || '').toLowerCase();

      if (reqGenderLower && targetGender) {
        if (reqGenderLower === 'male' && targetGender === 'female') {
          return res.status(403).json({
            success: false,
            message: 'Access Denied: The Girls Safe Wing is strictly protected for verified female members. Male accounts cannot view female profiles.'
          });
        }
        if (reqGenderLower === 'female' && targetGender === 'male') {
          return res.status(403).json({
            success: false,
            message: 'Access Denied: The Boys Living Wing is reserved for male members. Female accounts cannot view male profiles.'
          });
        }
      }
    }

    res.status(200).json({
      success: true,
      profile
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getMyProfile,
  updateMyProfile,
  getPublicProfile
};
