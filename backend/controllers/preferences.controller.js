/**
 * Roommate Preferences Controller
 * Manages desired roommate criteria for matching
 */
const { pool } = require('../config/database');

async function getMyPreferences(req, res, next) {
  const userId = req.session.userId;

  try {
    const result = await pool.query(
      'SELECT * FROM preferences WHERE user_id = $1',
      [userId]
    );

    if (result.rows.length === 0) {
      // Create default if not present
      await pool.query(
        'INSERT INTO preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING',
        [userId]
      );
      const newResult = await pool.query(
        'SELECT * FROM preferences WHERE user_id = $1',
        [userId]
      );
      return res.status(200).json({
        success: true,
        preferences: newResult.rows[0] || {}
      });
    }

    res.status(200).json({
      success: true,
      preferences: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
}

async function updateMyPreferences(req, res, next) {
  const userId = req.session.userId;
  const {
    preferred_gender,
    preferred_location,
    min_budget,
    max_budget,
    preferred_food,
    preferred_smoking_status,
    preferred_study_schedule,
    preferred_sleeping_schedule,
    preferred_cleanliness,
    preferred_roommate_count,
    pref_security_visitor_policy,
    pref_security_curfew,
    pref_security_amenities
  } = req.body;

  try {
    const parsedMin = min_budget !== null && min_budget !== undefined && min_budget !== ''
      ? parseFloat(min_budget) : null;
    const parsedMax = max_budget !== null && max_budget !== undefined && max_budget !== ''
      ? parseFloat(max_budget) : null;
    const parsedCount = preferred_roommate_count ? parseInt(preferred_roommate_count, 10) : 1;

    await pool.query(
      `INSERT INTO preferences (
        user_id, preferred_gender, preferred_location, min_budget, max_budget, preferred_food,
        preferred_smoking_status, preferred_study_schedule, preferred_sleeping_schedule,
        preferred_cleanliness, preferred_roommate_count, pref_security_visitor_policy,
        pref_security_curfew, pref_security_amenities
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      ON CONFLICT (user_id) DO UPDATE SET
        preferred_gender = EXCLUDED.preferred_gender,
        preferred_location = EXCLUDED.preferred_location,
        min_budget = EXCLUDED.min_budget,
        max_budget = EXCLUDED.max_budget,
        preferred_food = EXCLUDED.preferred_food,
        preferred_smoking_status = EXCLUDED.preferred_smoking_status,
        preferred_study_schedule = EXCLUDED.preferred_study_schedule,
        preferred_sleeping_schedule = EXCLUDED.preferred_sleeping_schedule,
        preferred_cleanliness = EXCLUDED.preferred_cleanliness,
        preferred_roommate_count = EXCLUDED.preferred_roommate_count,
        pref_security_visitor_policy = EXCLUDED.pref_security_visitor_policy,
        pref_security_curfew = EXCLUDED.pref_security_curfew,
        pref_security_amenities = EXCLUDED.pref_security_amenities,
        updated_at = CURRENT_TIMESTAMP`,
      [
        userId,
        preferred_gender || 'any',
        preferred_location ? preferred_location.trim() : null,
        parsedMin,
        parsedMax,
        preferred_food || 'any',
        preferred_smoking_status || 'any',
        preferred_study_schedule || 'flexible',
        preferred_sleeping_schedule || 'flexible',
        preferred_cleanliness || 'any',
        parsedCount,
        pref_security_visitor_policy || 'any',
        pref_security_curfew || 'any',
        pref_security_amenities || 'any'
      ]
    );

    res.status(200).json({
      success: true,
      message: 'Roommate preferences saved successfully.'
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getMyPreferences,
  updateMyPreferences
};
