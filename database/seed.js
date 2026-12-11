/**
 * Roommate Finder - Automated PostgreSQL Database Seeder
 * Seeds development/test demo accounts idempotently.
 * In production, predictable demo passwords are never seeded automatically;
 * set ADMIN_EMAIL and ADMIN_PASSWORD to provision a production admin securely.
 */
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { pool, testConnection, withTransaction, closePool } = require('../backend/config/database');

const DEMO_PASSWORD_HASH = '$2a$10$ACXIcW3ACVF1sJRCpyvQduxWcqLVEHL1vCC1e5JvKBl.uKvxKnbfm'; // Password@123

const DEMO_USERS = [
  [1, 'Rajesh Patil', 'rajesh.patil@example.com', DEMO_PASSWORD_HASH, 'active', 'user'],
  [2, 'Pooja Sharma', 'pooja.sharma@example.com', DEMO_PASSWORD_HASH, 'active', 'user'],
  [3, 'Aditya Chaudhari', 'aditya.c@example.com', DEMO_PASSWORD_HASH, 'active', 'user'],
  [4, 'Sneha Kulkarni', 'sneha.k@example.com', DEMO_PASSWORD_HASH, 'active', 'user'],
  [5, 'Rohit Deshmukh', 'rohit.d@example.com', DEMO_PASSWORD_HASH, 'active', 'user'],
  [6, 'Neha Marathe', 'neha.m@example.com', DEMO_PASSWORD_HASH, 'active', 'user'],
  [7, 'Chetan Ahire', 'chetan.a@example.com', DEMO_PASSWORD_HASH, 'active', 'user'],
  [8, 'Priyanka Mali', 'priyanka.m@example.com', DEMO_PASSWORD_HASH, 'active', 'user']
];

const DEMO_PROFILES = [
  [1, 21, 'Male', 'Shirpur', 'Karwand Naka / RCPIT Campus', 'R. C. Patel Institute of Technology (RCPIT), Shirpur', 3000.0, 4500.0, 'vegetarian', 'non-smoker', 'non-drinker', 'morning', 'early-bird', 'very-clean', 1, 'Final year Computer Engineering student at RCPIT Shirpur. Focused on studies, quiet room, pure veg, and keeps common areas organized.', 'strict-curfew', 'no-overnight-guests', 'strict-lock-discipline', 'split-bill-discipline', 'Focused on academics and placement prep. Strict door locking discipline and prompt split of bills.', true],
  [2, 20, 'Female', 'Shirpur', 'Nimzari Naka / Subhash Nagar', 'R. C. Patel Institute of Pharmacy (RCPCOP), Shirpur', 2500.0, 4000.0, 'vegetarian', 'non-smoker', 'non-drinker', 'late-night', 'night-owl', 'moderate', 2, 'B.Pharm student at RCPCOP Shirpur. Friendly and studious. Looking for a female roommate for a shared flat near Nimzari Naka.', 'moderate-curfew', 'female-friends-only', 'gated-cctv', 'verified-guardian', 'Looking for a female pharmacy/engineering student flatmate. Building has 24/7 security guard and biometric gate.', true],
  [3, 22, 'Male', 'Shirpur', 'NMIMS Campus / Mukesh Patel Park', 'NMIMS Mukesh Patel School of Technology, Shirpur', 4000.0, 6000.0, 'any', 'non-smoker', 'non-drinker', 'afternoon', 'flexible', 'very-clean', 1, 'B.Tech IT student at NMIMS Shirpur. Looking for a neat, disciplined flatmate near Mukesh Patel Park area. Non-smoker only.', 'flexible', 'prior-consent', 'cctv-parking', 'split-bill-discipline', 'Tech student at NMIMS. Quiet during night hours, responsible with keys and apartment safety.', true],
  [4, 21, 'Female', 'Shirpur', 'Karwand Naka / R. C. Patel Area', 'RCPIT Shirpur', 3000.0, 4200.0, 'vegetarian', 'non-smoker', 'non-drinker', 'morning', 'early-bird', 'very-clean', 1, 'Electronics student at RCPIT. Early riser, respectful of personal space and study schedule. Looking for a clean shared room.', 'strict-curfew', 'no-male-guests', 'gated-cctv', 'verified-guardian', 'Strictly women-only flat. Very peaceful, safe environment near RCPIT with 9 PM gate timing.', true],
  [5, 23, 'Male', 'Shirpur', 'Shahada Road / College Corner', 'H. R. Patel Institute, Shirpur', 2500.0, 3800.0, 'non-vegetarian', 'non-smoker', 'occasional', 'late-night', 'night-owl', 'moderate', 1, 'MBA student in Shirpur. Easygoing, loves cricket and fitness, cooperative with sharing room rent and daily expenses.', 'night-owl', 'weekend-friends-only', 'cctv-parking', 'split-bill-discipline', 'MBA student. Easygoing flatmate, responsible with apartment security and bills.', true],
  [6, 20, 'Female', 'Shirpur', 'NMIMS Campus Area', 'NMIMS Shirpur', 4500.0, 6500.0, 'vegetarian', 'non-smoker', 'non-drinker', 'flexible', 'flexible', 'moderate', 1, 'Data Science student at NMIMS. Friendly, fond of listening to music with headphones, seeking a cooperative female roommate.', 'flexible', 'pre-informed-daytime', 'secure-lock', 'verified-guardian', 'Data Science student at NMIMS. Safe apartment with digital keypad lock and CCTV.', true],
  [7, 22, 'Male', 'Shirpur', 'Karwand Naka / Main Road', 'RCPIT Shirpur', 2800.0, 4000.0, 'vegetarian', 'non-smoker', 'non-drinker', 'morning', 'early-bird', 'very-clean', 1, 'Civil Engineering student. Organized, hygienic, non-smoker. Looking to share an apartment near Karwand Naka.', 'strict-curfew', 'no-overnight-guests', 'strict-lock-discipline', 'split-bill-discipline', 'Civil Engineering student. Clean and quiet space, always lock main door and balcony.', true],
  [8, 21, 'Female', 'Shirpur', 'Nimzari Naka / Market Area', 'RCPCOP Shirpur', 3000.0, 4500.0, 'vegetarian', 'non-smoker', 'non-drinker', 'afternoon', 'flexible', 'moderate', 2, 'Pharmacy student. Looking for a responsible, friendly roommate for shared accommodation with good study environment.', 'moderate-curfew', 'female-friends-only', 'safe-colony', 'verified-guardian', 'Pharmacy student. Looking for a responsible female flatmate for a safe, shared flat near market.', true]
];

const DEMO_PREFERENCES = [
  [1, 'Male', 'Karwand Naka / RCPIT Campus', 2800.0, 4800.0, 'vegetarian', 'non-smoker', 'morning', 'early-bird', 'very-clean', 1, 'no-overnight-guests', 'strict-curfew', 'strict-lock-discipline'],
  [2, 'Female', 'Nimzari Naka / Subhash Nagar', 2200.0, 4200.0, 'vegetarian', 'non-smoker', 'flexible', 'night-owl', 'moderate', 2, 'female-friends-only', 'moderate-curfew', 'gated-cctv'],
  [3, 'Male', 'NMIMS Campus / Mukesh Patel Park', 3800.0, 6200.0, 'any', 'non-smoker', 'flexible', 'flexible', 'very-clean', 1, 'prior-consent', 'flexible', 'cctv-parking'],
  [4, 'Female', 'Karwand Naka / R. C. Patel Area', 2800.0, 4500.0, 'vegetarian', 'non-smoker', 'morning', 'early-bird', 'very-clean', 1, 'no-male-guests', 'strict-curfew', 'gated-cctv'],
  [5, 'Male', 'Shahada Road / College Corner', 2200.0, 4000.0, 'any', 'non-smoker', 'flexible', 'flexible', 'moderate', 1, 'weekend-friends-only', 'night-owl', 'cctv-parking'],
  [6, 'Female', 'NMIMS Campus Area', 4000.0, 6800.0, 'any', 'non-smoker', 'flexible', 'flexible', 'moderate', 1, 'pre-informed-daytime', 'flexible', 'secure-lock'],
  [7, 'Male', 'Karwand Naka / Main Road', 2500.0, 4200.0, 'vegetarian', 'non-smoker', 'morning', 'early-bird', 'very-clean', 1, 'no-overnight-guests', 'strict-curfew', 'strict-lock-discipline'],
  [8, 'Female', 'Nimzari Naka / Market Area', 2800.0, 4800.0, 'vegetarian', 'non-smoker', 'flexible', 'flexible', 'moderate', 2, 'female-friends-only', 'moderate-curfew', 'safe-colony']
];

const DEMO_INTERESTS = [
  [1, 3, 'pending', 'Hey Aditya! I saw you study at NMIMS and prefer disciplined non-smoker flatmates. Would love to discuss sharing a 2BHK near campus!'],
  [5, 7, 'accepted', 'Hi Chetan, our monthly rent budget and location preferences align nicely. Let us coordinate a visit to the Karwand Naka flat!'],
  [2, 4, 'accepted', 'Hi Sneha! I noticed our study schedules and Girls Wing safety standards match closely. Looking forward to rooming together!'],
  [6, 8, 'pending', 'Hello Priyanka, I saw your profile in the Girls Safe Wing. Our budget and gate curfew preferences align well. Would love to connect!']
];

async function resetSequences(client) {
  for (const table of ['users', 'profiles', 'preferences', 'interests']) {
    await client.query(
      `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM ${table}), 1), true)`,
      [table]
    );
  }
}

async function seedAdminFromEnv(client) {
  const adminEmail = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
  const adminPassword = process.env.ADMIN_PASSWORD;
  const adminName = process.env.ADMIN_NAME || 'System Administrator';

  if (adminEmail && adminPassword) {
    const hash = await bcrypt.hash(adminPassword, 10);
    const res = await client.query(
      `INSERT INTO users (full_name, email, password_hash, account_status, role)
       VALUES ($1, $2, $3, 'active', 'admin')
       ON CONFLICT (email) DO UPDATE SET role = 'admin', updated_at = CURRENT_TIMESTAMP
       RETURNING id`,
      [adminName, adminEmail, hash]
    );
    const adminId = res.rows[0].id;
    await client.query(
      `INSERT INTO profiles (
        user_id, gender, city, preferred_location, college_or_workplace,
        min_budget, max_budget, about_me, is_complete
      ) VALUES ($1, 'Male', 'Shirpur', 'Admin HQ', 'Roommate Finder Operations', 3000.0, 5000.0, 'Platform Administrator', TRUE)
      ON CONFLICT (user_id) DO NOTHING`,
      [adminId]
    );
    await client.query(
      'INSERT INTO preferences (user_id, preferred_gender) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
      [adminId, 'any']
    );
    console.log(`✓ Provisioned configured admin account: ${adminEmail}`);
    return;
  }

  // Only provision dev/test admin in non-production environments
  if (process.env.NODE_ENV !== 'production') {
    const devAdminEmail = 'admin@roommatefinder.com';
    const existing = await client.query('SELECT id FROM users WHERE email = $1', [devAdminEmail]);
    if (existing.rows.length === 0) {
      const res = await client.query(
        `INSERT INTO users (full_name, email, password_hash, account_status, role)
         VALUES ('System Administrator', $1, $2, 'active', 'admin')
         RETURNING id`,
        [devAdminEmail, DEMO_PASSWORD_HASH]
      );
      const adminId = res.rows[0].id;
      await client.query(
        `INSERT INTO profiles (
          user_id, age, gender, city, preferred_location, college_or_workplace,
          min_budget, max_budget, food_preference, smoking_preference, drinking_preference,
          study_schedule, sleeping_schedule, cleanliness_preference, preferred_roommate_count,
          about_me, security_curfew, security_visitor_policy, security_amenities,
          security_emergency_contact, security_notes, is_complete
        ) VALUES ($1, 28, 'Male', 'Shirpur', 'Campus Central / Admin HQ', 'Roommate Finder Operations', 3000.0, 5000.0, 'any', 'non-smoker', 'non-drinker', 'flexible', 'flexible', 'very-clean', 1, 'System Administrator Profile. Responsible for user verification, listings moderation, safety compliance, and community management.', 'flexible', 'verified-guardian', 'gated-cctv', 'admin@roommatefinder.com', 'Platform Master Admin Account', TRUE)
        ON CONFLICT (user_id) DO NOTHING`,
        [adminId]
      );
      await client.query(
        `INSERT INTO preferences (
          user_id, preferred_gender, preferred_location, min_budget, max_budget, preferred_food,
          preferred_smoking_status, preferred_study_schedule, preferred_sleeping_schedule,
          preferred_cleanliness, preferred_roommate_count, pref_security_visitor_policy,
          pref_security_curfew, pref_security_amenities
        ) VALUES ($1, 'any', 'Shirpur', 3000.0, 5000.0, 'any', 'non-smoker', 'flexible', 'flexible', 'very-clean', 1, 'any', 'flexible', 'gated-cctv')
        ON CONFLICT (user_id) DO NOTHING`,
        [adminId]
      );
      console.log('✓ Development/test admin provisioned (admin@roommatefinder.com).');
    }
  }
}

async function seedDatabase({ closeAfter = true } = {}) {
  console.log('--- Roommate Finder: PostgreSQL Database Seeder ---');

  try {
    const connected = await testConnection();
    if (!connected) {
      throw new Error('Cannot connect to PostgreSQL.');
    }

    await withTransaction(async (client) => {
      if (process.env.NODE_ENV === 'production') {
        console.log('[Seed] Production environment detected: skipping predictable demo user accounts.');
        await seedAdminFromEnv(client);
        await resetSequences(client);
        return;
      }

      for (const u of DEMO_USERS) {
        await client.query(
          `INSERT INTO users (id, full_name, email, password_hash, account_status, role)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (email) DO NOTHING`,
          u
        );
      }

      for (const p of DEMO_PROFILES) {
        await client.query(
          `INSERT INTO profiles (
            user_id, age, gender, city, preferred_location, college_or_workplace,
            min_budget, max_budget, food_preference, smoking_preference, drinking_preference,
            study_schedule, sleeping_schedule, cleanliness_preference, preferred_roommate_count,
            about_me, security_curfew, security_visitor_policy, security_amenities,
            security_emergency_contact, security_notes, is_complete
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
          ON CONFLICT (user_id) DO NOTHING`,
          p
        );
      }

      for (const pr of DEMO_PREFERENCES) {
        await client.query(
          `INSERT INTO preferences (
            user_id, preferred_gender, preferred_location, min_budget, max_budget, preferred_food,
            preferred_smoking_status, preferred_study_schedule, preferred_sleeping_schedule,
            preferred_cleanliness, preferred_roommate_count, pref_security_visitor_policy,
            pref_security_curfew, pref_security_amenities
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
          ON CONFLICT (user_id) DO NOTHING`,
          pr
        );
      }

      for (const intr of DEMO_INTERESTS) {
        await client.query(
          `INSERT INTO interests (sender_user_id, receiver_user_id, status, message)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (sender_user_id, receiver_user_id) DO NOTHING`,
          intr
        );
      }

      await seedAdminFromEnv(client);
      await resetSequences(client);
    });

    const userRes = await pool.query('SELECT COUNT(*)::int AS count FROM users');
    const profileRes = await pool.query('SELECT COUNT(*)::int AS count FROM profiles');

    console.log('✓ Seeding complete / verified!');
    console.log(`Total users in database: ${userRes.rows[0].count}`);
    console.log(`Total profiles in database: ${profileRes.rows[0].count}`);

    if (closeAfter) {
      await closePool();
    }
    return true;
  } catch (err) {
    console.error('✗ Seeding failed:', err.message);
    if (closeAfter) {
      try {
        await closePool();
      } catch (_) {}
    }
    if (require.main === module) {
      process.exit(1);
    }
    throw err;
  }
}

if (require.main === module) {
  seedDatabase();
}

module.exports = seedDatabase;
