/**
 * Centralized PostgreSQL Connection Pool (Supabase / Node-Postgres)
 * Manages connection pooling, SSL configuration for Supabase direct & pooler URLs,
 * transaction helpers, connectivity verification, and graceful shutdown.
 */
require('dotenv').config();
const { Pool } = require('pg');

/**
 * Determines whether SSL should be enabled for the given connection string and environment.
 * Supabase connections (direct or PgBouncer pooler) require SSL in cloud environments,
 * while local PostgreSQL instances typically do not use SSL unless configured.
 */
function resolveSslConfig(connectionString) {
  const dbSslEnv = (process.env.DB_SSL || '').toLowerCase().trim();
  if (dbSslEnv === 'false' || dbSslEnv === 'disable' || dbSslEnv === '0') {
    return false;
  }

  const rejectUnauthorized = process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true';

  if (dbSslEnv === 'true' || dbSslEnv === 'require' || dbSslEnv === '1') {
    return { rejectUnauthorized };
  }

  if (connectionString) {
    try {
      const parsed = new URL(connectionString);
      const sslMode = parsed.searchParams.get('sslmode');
      if (sslMode === 'disable') {
        return false;
      }
      const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
      if (!isLocalHost || sslMode === 'require' || sslMode === 'verify-full' || sslMode === 'verify-ca') {
        return { rejectUnauthorized };
      }
    } catch (_) {
      // Fallback to environment check if URL parsing fails
    }
  }

  if (process.env.NODE_ENV === 'production') {
    return { rejectUnauthorized };
  }

  return false;
}

/**
 * Builds pg.Pool configuration from environment variables or overrides.
 */
function buildPoolConfig(overrides = {}) {
  const connectionString = overrides.connectionString !== undefined
    ? overrides.connectionString
    : process.env.DATABASE_URL;

  const config = {
    max: parseInt(process.env.DB_POOL_MAX, 10) || 10,
    idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT_MS, 10) || 30000,
    connectionTimeoutMillis: parseInt(process.env.DB_CONNECTION_TIMEOUT_MS, 10) || 10000,
    allowExitOnIdle: process.env.NODE_ENV === 'test',
    ...overrides
  };

  if (connectionString) {
    config.connectionString = connectionString;
  }

  if (overrides.ssl === undefined) {
    config.ssl = resolveSslConfig(connectionString);
  }

  return config;
}

/**
 * Creates a new pg.Pool instance with an attached idle error listener.
 */
function createPool(overrides = {}) {
  const poolInstance = new Pool(buildPoolConfig(overrides));
  poolInstance.on('error', (err) => {
    console.error('[Database Pool Error] Unexpected idle client error:', err.message);
  });
  return poolInstance;
}

const pool = createPool();

/**
 * Executes a parameterized SQL query against the centralized pool.
 */
async function query(text, params = []) {
  return pool.query(text, params);
}

/**
 * Acquires a dedicated client from the pool (caller must release it).
 */
async function getClient() {
  return pool.connect();
}

/**
 * Runs a callback inside a PostgreSQL transaction (BEGIN / COMMIT / ROLLBACK).
 */
async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[Database Transaction] Rollback failed:', rollbackErr.message);
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Verifies PostgreSQL connectivity and logs sanitized status (never logs credentials).
 */
async function testConnection(targetPool = pool) {
  if (!process.env.DATABASE_URL && !process.env.PGHOST && targetPool === pool) {
    console.error('[Database Error] DATABASE_URL environment variable is not set.');
    return false;
  }

  try {
    await targetPool.query('SELECT 1 AS ok');
    console.log('[Database] PostgreSQL connected successfully.');
    return true;
  } catch (err) {
    console.error('[Database Error] Failed to connect to PostgreSQL:', err.message);
    return false;
  }
}

/**
 * Gracefully drains and closes the centralized connection pool.
 */
async function closePool() {
  await pool.end();
}

module.exports = {
  pool,
  query,
  getClient,
  withTransaction,
  testConnection,
  closePool,
  createPool,
  buildPoolConfig,
  resolveSslConfig,
  dbConfig: {
    type: 'postgresql',
    dialect: 'postgres',
    provider: 'supabase'
  }
};
