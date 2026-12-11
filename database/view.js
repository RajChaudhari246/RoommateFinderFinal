/**
 * Quick Database Viewer Utility
 * Displays all records from Supabase PostgreSQL in formatted console tables.
 */
require('dotenv').config();
const { pool, closePool } = require('../backend/config/database');

async function viewDatabase() {
  console.log('\n==================================================');
  console.log('    ROOMMATE FINDER - POSTGRESQL VIEWER           ');
  console.log('==================================================\n');

  try {
    // 1. Users
    console.log('📌 USERS TABLE:');
    const usersRes = await pool.query(
      'SELECT id, full_name, email, role, account_status, created_at FROM users ORDER BY id'
    );
    console.table(usersRes.rows);

    // 2. Profiles
    console.log('\n📌 PROFILES TABLE:');
    const profilesRes = await pool.query(`
      SELECT user_id, gender, city, preferred_location, min_budget, max_budget,
             food_preference, smoking_preference, study_schedule, sleeping_schedule, is_complete
      FROM profiles
      ORDER BY user_id
    `);
    console.table(profilesRes.rows);

    // 3. Preferences
    console.log('\n📌 PREFERENCES TABLE:');
    const prefsRes = await pool.query(`
      SELECT user_id, preferred_gender, preferred_location, min_budget, max_budget,
             preferred_food, preferred_smoking_status, preferred_study_schedule
      FROM preferences
      ORDER BY user_id
    `);
    console.table(prefsRes.rows);

    // 4. Interests
    console.log('\n📌 INTERESTS TABLE (Connection Requests):');
    const interestsRes = await pool.query(
      'SELECT id, sender_user_id, receiver_user_id, status, message, created_at FROM interests ORDER BY id'
    );
    if (interestsRes.rows.length === 0) {
      console.log('  (No interest requests sent yet)');
    } else {
      console.table(interestsRes.rows);
    }

    console.log('\n==================================================\n');
    await closePool();
    process.exit(0);
  } catch (err) {
    console.error('Error viewing database:', err.message);
    try {
      await closePool();
    } catch (_) {}
    process.exit(1);
  }
}

viewDatabase();
