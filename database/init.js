/**
 * Roommate Finder - Automated PostgreSQL Database Initializer
 * Executes SQL migrations from database/migrations/ against Supabase PostgreSQL.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { pool, testConnection, closePool } = require('../backend/config/database');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

async function initializeDatabase({ closeAfter = true } = {}) {
  console.log('==================================================');
  console.log('--- Roommate Finder: PostgreSQL Initializer    ---');
  console.log('==================================================');

  try {
    const connected = await testConnection();
    if (!connected) {
      throw new Error('Cannot connect to PostgreSQL. Check DATABASE_URL in your environment.');
    }

    if (!fs.existsSync(MIGRATIONS_DIR)) {
      throw new Error(`Migrations directory not found at: ${MIGRATIONS_DIR}`);
    }

    const migrationFiles = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith('.sql'))
      .sort();

    if (migrationFiles.length === 0) {
      throw new Error('No .sql migration files found in database/migrations/');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const file of migrationFiles) {
        const filePath = path.join(MIGRATIONS_DIR, file);
        const sql = fs.readFileSync(filePath, 'utf8');
        console.log(`[Init] Applying migration: ${file}...`);
        await client.query(sql);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const tablesRes = await pool.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
    );
    console.log('\n✓ PostgreSQL tables verified successfully:');
    tablesRes.rows.forEach((row) => {
      console.log(`  - Table: ${row.tablename}`);
    });

    const indexesRes = await pool.query(
      "SELECT indexname, tablename FROM pg_indexes WHERE schemaname = 'public' ORDER BY tablename, indexname"
    );
    console.log('\n✓ Indexes verified:');
    indexesRes.rows.forEach((idx) => {
      console.log(`  - ${idx.indexname} on ${idx.tablename}`);
    });

    console.log('\n==================================================');
    console.log('✓ PostgreSQL schema initialized successfully!');
    console.log('==================================================\n');

    if (closeAfter) {
      await closePool();
    }
    return true;
  } catch (err) {
    console.error('\n✗ Database initialization failed:', err.message);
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
  initializeDatabase();
}

module.exports = initializeDatabase;
