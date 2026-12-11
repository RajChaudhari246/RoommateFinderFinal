/**
 * Server Entry Point
 * Validates environment, tests PostgreSQL connection, and starts Express HTTP server.
 */
require('dotenv').config();
const http = require('http');
const app = require('./app');
const { testConnection, closePool } = require('./config/database');

const PORT = parseInt(process.env.PORT, 10) || 3000;

async function startServer() {
  console.log('==================================================');
  console.log('       ROOMMATE FINDER - SERVER STARTUP          ');
  console.log('==================================================');

  // Verify PostgreSQL Connection
  const isConnected = await testConnection();
  if (!isConnected) {
    console.warn('\n[Warning] Could not establish connection to Supabase PostgreSQL.');
    console.warn('The application is starting, but database queries may fail.');
    console.warn('Verify DATABASE_URL in .env and run "npm run db:init" to initialize your schema.\n');
  } else {
    console.log('[Database] Supabase PostgreSQL ready to process requests.');
  }

  const server = http.createServer(app);

  server.listen(PORT, () => {
    console.log(`\n✓ Server running successfully!`);
    console.log(`  Local URL:   http://localhost:${PORT}`);
    console.log(`  Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log('==================================================\n');
  });

  // Graceful Shutdown
  let shuttingDown = false;
  function handleGracefulShutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;

    console.log(`\nReceived ${signal}. Gracefully shutting down...`);
    server.close(async () => {
      console.log('HTTP server closed.');
      try {
        if (app.locals && app.locals.sessionStore && typeof app.locals.sessionStore.close === 'function') {
          app.locals.sessionStore.close();
        }
        await closePool();
        console.log('PostgreSQL connection pool closed.');
      } catch (err) {
        console.error('Error closing PostgreSQL pool:', err.message);
      }
      process.exit(0);
    });
  }

  process.on('SIGTERM', () => handleGracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => handleGracefulShutdown('SIGINT'));
}

if (require.main === module) {
  startServer();
}

module.exports = startServer;
