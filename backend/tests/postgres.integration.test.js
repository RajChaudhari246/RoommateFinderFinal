const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

const {
  pool,
  createPool,
  buildPoolConfig,
  resolveSslConfig,
  testConnection,
  withTransaction,
  closePool
} = require('../config/database');
const { errorHandler } = require('../middleware/error.middleware');
const app = require('../app');

const HAS_DATABASE_URL = Boolean(process.env.DATABASE_URL);

describe('PostgreSQL Configuration, Error Handling & Resilience Tests', () => {
  test('resolveSslConfig enables SSL for Supabase cloud URLs and disables for localhost', () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevDbSsl = process.env.DB_SSL;
    try {
      delete process.env.DB_SSL;
      process.env.NODE_ENV = 'development';

      assert.equal(resolveSslConfig('postgresql://postgres:pass@localhost:5432/postgres'), false);
      assert.equal(resolveSslConfig('postgresql://postgres:pass@127.0.0.1:5432/postgres'), false);
      assert.deepEqual(
        resolveSslConfig('postgresql://postgres:pass@db.abcdefg.supabase.co:5432/postgres'),
        { rejectUnauthorized: false }
      );
      assert.deepEqual(
        resolveSslConfig('postgresql://postgres.abcdefg:pass@aws-0-ap-south-1.pooler.supabase.com:6543/postgres'),
        { rejectUnauthorized: false }
      );
      assert.equal(
        resolveSslConfig('postgresql://postgres:pass@db.abcdefg.supabase.co:5432/postgres?sslmode=disable'),
        false
      );
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevDbSsl !== undefined) process.env.DB_SSL = prevDbSsl;
    }
  });

  test('buildPoolConfig sets connectionString and pooling defaults', () => {
    const cfg = buildPoolConfig({
      connectionString: 'postgresql://postgres:secret@aws-0-us-east-1.pooler.supabase.com:6543/postgres'
    });
    assert.ok(cfg.connectionString.includes('pooler.supabase.com:6543'));
    assert.equal(typeof cfg.max, 'number');
    assert.deepEqual(cfg.ssl, { rejectUnauthorized: false });
  });

  test('Connection failure to unreachable PostgreSQL port is handled gracefully', async () => {
    const badPool = createPool({
      connectionString: 'postgresql://postgres:wrong@127.0.0.1:1/nonexistent',
      connectionTimeoutMillis: 1500,
      ssl: false
    });
    try {
      const ok = await testConnection(badPool);
      assert.equal(ok, false);
    } finally {
      await badPool.end();
    }
  });

  test('Invalid database credentials error is handled cleanly without crashing', async () => {
    const targetUrl = process.env.DATABASE_URL
      ? (() => {
          const u = new URL(process.env.DATABASE_URL);
          u.password = 'definitely_invalid_password_12345';
          return u.toString();
        })()
      : 'postgresql://invalid_user:invalid_pass@127.0.0.1:5432/invalid_db';

    const invalidCredPool = createPool({
      connectionString: targetUrl,
      connectionTimeoutMillis: 2500
    });
    try {
      const ok = await testConnection(invalidCredPool);
      assert.equal(ok, false);
    } finally {
      await invalidCredPool.end();
    }
  });

  test('errorHandler maps PostgreSQL SQLSTATE errors without leaking credentials', () => {
    const makeRes = () => {
      const res = {
        statusCode: null,
        body: null,
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(payload) {
          this.body = payload;
          return this;
        }
      };
      return res;
    };

    const dupRes = makeRes();
    errorHandler({ code: '23505', message: 'duplicate key' }, {}, dupRes, () => {});
    assert.equal(dupRes.statusCode, 409);

    const fkRes = makeRes();
    errorHandler({ code: '23503', message: 'fk violation' }, {}, fkRes, () => {});
    assert.equal(fkRes.statusCode, 400);

    const authRes = makeRes();
    errorHandler({ code: '28P01', message: 'password authentication failed' }, {}, authRes, () => {});
    assert.equal(authRes.statusCode, 503);
    assert.doesNotMatch(authRes.body.message, /password/i);

    const connRes = makeRes();
    errorHandler({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' }, {}, connRes, () => {});
    assert.equal(connRes.statusCode, 503);
  });
});

describe('Live Supabase PostgreSQL Integration Tests', { skip: !HAS_DATABASE_URL }, () => {
  let server;
  let baseUrl;
  const testRunId = Date.now();
  const userAEmail = `pgtest.a.${testRunId}@example.com`;
  const userBEmail = `pgtest.b.${testRunId}@example.com`;
  const testPassword = 'TestPassword@123';
  const createdUserIds = [];

  before(async () => {
    const initializeDatabase = require('../../database/init');
    await initializeDatabase({ closeAfter: false });

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        baseUrl = `http://localhost:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    try {
      if (createdUserIds.length > 0) {
        await pool.query('DELETE FROM interests WHERE sender_user_id = ANY($1) OR receiver_user_id = ANY($1)', [createdUserIds]);
        await pool.query('DELETE FROM preferences WHERE user_id = ANY($1)', [createdUserIds]);
        await pool.query('DELETE FROM profiles WHERE user_id = ANY($1)', [createdUserIds]);
        await pool.query('DELETE FROM users WHERE id = ANY($1)', [createdUserIds]);
      }
      await pool.query("DELETE FROM sessions WHERE sess::text LIKE $1", [`%pgtest.${testRunId}%`]);
    } catch (cleanupErr) {
      console.error('[Test Cleanup Warning]:', cleanupErr.message);
    }

    await new Promise((resolve) => server.close(resolve));
    await closePool();
  });

  test('PostgreSQL connection and required tables exist', async () => {
    const connected = await testConnection();
    assert.equal(connected, true);

    const tablesRes = await pool.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
    );
    const tableNames = new Set(tablesRes.rows.map(r => r.tablename));
    for (const expected of ['users', 'profiles', 'preferences', 'interests', 'sessions']) {
      assert.ok(tableNames.has(expected), `Expected PostgreSQL table '${expected}' to exist`);
    }
  });

  test('Transaction rollback discards uncommitted changes on error', async () => {
    const rollbackEmail = `rollback.${testRunId}@example.com`;
    await assert.rejects(
      withTransaction(async (client) => {
        await client.query(
          'INSERT INTO users (full_name, email, password_hash) VALUES ($1, $2, $3)',
          ['Rollback User', rollbackEmail, 'hash']
        );
        throw new Error('Intentional rollback test error');
      }),
      /Intentional rollback test error/
    );

    const check = await pool.query('SELECT id FROM users WHERE email = $1', [rollbackEmail]);
    assert.equal(check.rows.length, 0);
  });

  test('User registration, duplicate rejection, profile/preferences CRUD, search, interests, session persistence & logout', async () => {
    // 1. Register User A (Male)
    const regARes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'PG Test User A',
        email: userAEmail,
        password: testPassword,
        confirm_password: testPassword,
        gender: 'Male'
      })
    });
    assert.equal(regARes.status, 201);
    const regAJson = await regARes.json();
    assert.equal(regAJson.success, true);
    const userAId = regAJson.user.id;
    createdUserIds.push(userAId);
    const cookieA = regARes.headers.get('set-cookie');
    assert.ok(cookieA && cookieA.includes('roommate_sid='), 'Expected roommate_sid session cookie');

    // Duplicate registration rejected with 409
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'PG Test User A',
        email: userAEmail,
        password: testPassword,
        gender: 'Male'
      })
    });
    assert.equal(dupRes.status, 409);

    // 2. Register User B (Male)
    const regBRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'PG Test User B',
        email: userBEmail,
        password: testPassword,
        confirm_password: testPassword,
        gender: 'Male'
      })
    });
    assert.equal(regBRes.status, 201);
    const regBJson = await regBRes.json();
    const userBId = regBJson.user.id;
    createdUserIds.push(userBId);
    const cookieB = regBRes.headers.get('set-cookie');

    // 3. Session persistence check in PostgreSQL sessions table & across app restart
    const sessRows = await pool.query('SELECT sid, sess FROM sessions WHERE sess::text LIKE $1', [`%${userAEmail}%`]);
    assert.ok(sessRows.rows.length >= 1, 'Session must be persisted in PostgreSQL sessions table');

    // Simulate a server restart by creating a fresh Express + connect-pg-simple instance
    const express = require('express');
    const session = require('express-session');
    const pgSession = require('connect-pg-simple')(session);
    const restartApp = express();
    const restartStore = new pgSession({
      pool,
      tableName: 'sessions',
      createTableIfMissing: false,
      pruneSessionInterval: false
    });
    restartApp.use(session({
      name: 'roommate_sid',
      secret: process.env.SESSION_SECRET || 'fallback_development_session_secret_2026',
      store: restartStore,
      resave: false,
      saveUninitialized: false
    }));
    restartApp.get('/check-session', (req, res) => {
      if (!req.session?.userId) return res.status(401).json({ ok: false });
      res.json({ ok: true, userId: req.session.userId });
    });
    const restartServer = await new Promise((resolve) => {
      const s = http.createServer(restartApp);
      s.listen(0, () => resolve(s));
    });
    try {
      const restartPort = restartServer.address().port;
      const restartRes = await fetch(`http://localhost:${restartPort}/check-session`, {
        headers: { Cookie: cookieA }
      });
      assert.equal(restartRes.status, 200);
      const restartJson = await restartRes.json();
      assert.equal(restartJson.userId, userAId);
    } finally {
      restartStore.close();
      await new Promise((resolve) => restartServer.close(resolve));
    }

    // Verify /api/auth/me works with cookieA on main app
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieA }
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.user.id, userAId);

    // 4. Update profiles for User A & User B
    const updProfA = await fetch(`${baseUrl}/api/profile/me`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        age: 22,
        gender: 'Male',
        city: 'Shirpur',
        preferred_location: 'Karwand Naka',
        min_budget: 3000,
        max_budget: 4500,
        food_preference: 'vegetarian',
        smoking_preference: 'non-smoker',
        sleeping_schedule: 'early-bird',
        cleanliness_preference: 'very-clean',
        preferred_roommate_count: 1
      })
    });
    assert.equal(updProfA.status, 200);
    const updProfAJson = await updProfA.json();
    assert.equal(updProfAJson.is_complete, true);

    const updProfB = await fetch(`${baseUrl}/api/profile/me`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookieB },
      body: JSON.stringify({
        age: 23,
        gender: 'Male',
        city: 'Shirpur',
        preferred_location: 'Karwand Naka',
        min_budget: 3200,
        max_budget: 4600,
        food_preference: 'vegetarian',
        smoking_preference: 'non-smoker',
        sleeping_schedule: 'early-bird',
        cleanliness_preference: 'very-clean',
        preferred_roommate_count: 1
      })
    });
    assert.equal(updProfB.status, 200);

    // 5. Preferences GET & PUT
    const getPrefA = await fetch(`${baseUrl}/api/preferences/me`, {
      headers: { Cookie: cookieA }
    });
    assert.equal(getPrefA.status, 200);

    const updPrefA = await fetch(`${baseUrl}/api/preferences/me`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        preferred_gender: 'Male',
        preferred_location: 'Karwand Naka',
        min_budget: 2800,
        max_budget: 4800,
        preferred_food: 'vegetarian',
        preferred_smoking_status: 'non-smoker'
      })
    });
    assert.equal(updPrefA.status, 200);

    // 6. Roommate search with location ILIKE filter
    const searchRes = await fetch(`${baseUrl}/api/roommates?location=karwand`, {
      headers: { Cookie: cookieA }
    });
    assert.equal(searchRes.status, 200);
    const searchJson = await searchRes.json();
    assert.ok(searchJson.roommates.some(r => r.user_id === userBId), 'Search should find User B');

    // 7. Interest workflow + authorization
    const sendIntRes = await fetch(`${baseUrl}/api/interests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        receiver_user_id: userBId,
        message: 'Hi User B, interested in sharing!'
      })
    });
    assert.equal(sendIntRes.status, 201);
    const sendIntJson = await sendIntRes.json();
    const interestId = sendIntJson.interestId;

    // Sender cannot accept their own sent interest (403)
    const illegalAccept = await fetch(`${baseUrl}/api/interests/${interestId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ status: 'accepted' })
    });
    assert.equal(illegalAccept.status, 403);

    // Receiver can accept
    const acceptRes = await fetch(`${baseUrl}/api/interests/${interestId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieB },
      body: JSON.stringify({ status: 'accepted' })
    });
    assert.equal(acceptRes.status, 200);

    // 8. Logout & Login
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookieA }
    });
    assert.equal(logoutRes.status, 200);

    const meAfterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieA }
    });
    assert.equal(meAfterLogout.status, 401);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: userAEmail, password: testPassword })
    });
    assert.equal(loginRes.status, 200);
  });
});
