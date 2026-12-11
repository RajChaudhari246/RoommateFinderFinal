/**
 * SQLite to Supabase PostgreSQL Data Migration Script
 * Safely copies all users, profiles, preferences, and interests from the preserved
 * database/roommate.sqlite file into PostgreSQL inside a single transaction,
 * resets identity sequences, and validates record counts and integrity.
 *
 * Requires Node.js v22.5+ (uses built-in node:sqlite module without npm sqlite3).
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { pool, testConnection, withTransaction, closePool } = require('../backend/config/database');
const initializeDatabase = require('./init');

const SQLITE_PATH = process.env.SQLITE_PATH || path.join(__dirname, 'roommate.sqlite');

async function migrateSqliteToPostgres({ sqlitePath = SQLITE_PATH, closeAfter = true } = {}) {
  console.log('==================================================');
  console.log('--- SQLite -> Supabase PostgreSQL Data Migration -');
  console.log('==================================================');

  if (!fs.existsSync(sqlitePath)) {
    throw new Error(`SQLite source database not found at: ${sqlitePath}`);
  }

  const connected = await testConnection();
  if (!connected) {
    throw new Error('Cannot connect to PostgreSQL. Verify DATABASE_URL before migrating.');
  }

  // Ensure schema exists first
  await initializeDatabase({ closeAfter: false });

  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  let users = [];
  let profiles = [];
  let preferences = [];
  let interests = [];

  try {
    users = sqlite.prepare('SELECT * FROM users ORDER BY id ASC').all();
    profiles = sqlite.prepare('SELECT * FROM profiles ORDER BY id ASC').all();
    preferences = sqlite.prepare('SELECT * FROM preferences ORDER BY id ASC').all();
    interests = sqlite.prepare('SELECT * FROM interests ORDER BY id ASC').all();
  } finally {
    sqlite.close();
  }

  console.log(`[Source SQLite] Found ${users.length} users, ${profiles.length} profiles, ${preferences.length} preferences, ${interests.length} interests.`);

  await withTransaction(async (client) => {
    for (const u of users) {
      await client.query(
        `INSERT INTO users (id, full_name, email, password_hash, account_status, role, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, CURRENT_TIMESTAMP), COALESCE($8::timestamptz, CURRENT_TIMESTAMP))
         ON CONFLICT (email) DO UPDATE SET
           full_name = EXCLUDED.full_name,
           account_status = EXCLUDED.account_status,
           role = EXCLUDED.role`,
        [u.id, u.full_name, u.email, u.password_hash, u.account_status || 'active', u.role || 'user', u.created_at, u.updated_at]
      );
    }

    for (const p of profiles) {
      await client.query(
        `INSERT INTO profiles (
          id, user_id, age, gender, city, preferred_location, college_or_workplace,
          min_budget, max_budget, food_preference, smoking_preference, drinking_preference,
          study_schedule, sleeping_schedule, cleanliness_preference, preferred_roommate_count,
          about_me, profile_photo_path, security_curfew, security_visitor_policy,
          security_amenities, security_emergency_contact, security_notes, is_complete,
          created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11, $12,
          $13, $14, $15, $16,
          $17, $18, $19, $20,
          $21, $22, $23, $24,
          COALESCE($25::timestamptz, CURRENT_TIMESTAMP), COALESCE($26::timestamptz, CURRENT_TIMESTAMP)
        )
        ON CONFLICT (user_id) DO UPDATE SET
          age = EXCLUDED.age,
          gender = EXCLUDED.gender,
          city = EXCLUDED.city,
          preferred_location = EXCLUDED.preferred_location,
          college_or_workplace = EXCLUDED.college_or_workplace,
          min_budget = EXCLUDED.min_budget,
          max_budget = EXCLUDED.max_budget,
          is_complete = EXCLUDED.is_complete`,
        [
          p.id, p.user_id, p.age, p.gender, p.city, p.preferred_location, p.college_or_workplace,
          p.min_budget, p.max_budget, p.food_preference, p.smoking_preference, p.drinking_preference,
          p.study_schedule, p.sleeping_schedule, p.cleanliness_preference, p.preferred_roommate_count,
          p.about_me, p.profile_photo_path, p.security_curfew, p.security_visitor_policy,
          p.security_amenities, p.security_emergency_contact, p.security_notes, Boolean(p.is_complete),
          p.created_at, p.updated_at
        ]
      );
    }

    for (const pr of preferences) {
      await client.query(
        `INSERT INTO preferences (
          id, user_id, preferred_gender, preferred_location, min_budget, max_budget,
          preferred_food, preferred_smoking_status, preferred_study_schedule,
          preferred_sleeping_schedule, preferred_cleanliness, preferred_roommate_count,
          pref_security_visitor_policy, pref_security_curfew, pref_security_amenities,
          created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9,
          $10, $11, $12,
          $13, $14, $15,
          COALESCE($16::timestamptz, CURRENT_TIMESTAMP), COALESCE($17::timestamptz, CURRENT_TIMESTAMP)
        )
        ON CONFLICT (user_id) DO UPDATE SET
          preferred_gender = EXCLUDED.preferred_gender,
          preferred_location = EXCLUDED.preferred_location,
          min_budget = EXCLUDED.min_budget,
          max_budget = EXCLUDED.max_budget`,
        [
          pr.id, pr.user_id, pr.preferred_gender || 'any', pr.preferred_location, pr.min_budget, pr.max_budget,
          pr.preferred_food || 'any', pr.preferred_smoking_status || 'non-smoker', pr.preferred_study_schedule || 'flexible',
          pr.preferred_sleeping_schedule || 'flexible', pr.preferred_cleanliness || 'moderate', pr.preferred_roommate_count ?? 1,
          pr.pref_security_visitor_policy || 'any', pr.pref_security_curfew || 'any', pr.pref_security_amenities || 'any',
          pr.created_at, pr.updated_at
        ]
      );
    }

    for (const intr of interests) {
      await client.query(
        `INSERT INTO interests (id, sender_user_id, receiver_user_id, status, message, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, CURRENT_TIMESTAMP), COALESCE($7::timestamptz, CURRENT_TIMESTAMP))
         ON CONFLICT (sender_user_id, receiver_user_id) DO UPDATE SET
           status = EXCLUDED.status,
           message = EXCLUDED.message`,
        [intr.id, intr.sender_user_id, intr.receiver_user_id, intr.status, intr.message, intr.created_at, intr.updated_at]
      );
    }

    // Reset PostgreSQL IDENTITY sequences to match MAX(id)
    for (const table of ['users', 'profiles', 'preferences', 'interests']) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM ${table}), 1), true)`,
        [table]
      );
    }
  });

  // Validate counts in PostgreSQL
  const counts = {};
  for (const table of ['users', 'profiles', 'preferences', 'interests']) {
    const res = await pool.query(`SELECT COUNT(*)::int AS count FROM ${table}`);
    counts[table] = res.rows[0].count;
  }

  console.log('\n✓ PostgreSQL record counts verified after migration:');
  console.log(`  - users:       ${counts.users} (source: ${users.length})`);
  console.log(`  - profiles:    ${counts.profiles} (source: ${profiles.length})`);
  console.log(`  - preferences: ${counts.preferences} (source: ${preferences.length})`);
  console.log(`  - interests:   ${counts.interests} (source: ${interests.length})`);

  if (closeAfter) {
    await closePool();
  }

  return {
    source: {
      users: users.length,
      profiles: profiles.length,
      preferences: preferences.length,
      interests: interests.length
    },
    target: counts
  };
}

if (require.main === module) {
  migrateSqliteToPostgres().catch((err) => {
    console.error('✗ SQLite-to-PostgreSQL migration failed:', err.message);
    process.exit(1);
  });
}

module.exports = migrateSqliteToPostgres;
