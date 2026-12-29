const { validateStartup } = require('./env');
const { createApp } = require('./app');
const dbAccess = require('./db');

// Validate environment variables before database initialization and server startup
const { port: PORT } = validateStartup(process.env, { required: ['DATABASE_URL'] });

const app = createApp();
const server = app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

function isConnectionError(err) {
  if (!err) return false;
  const code = err.code;
  const msg = err.message || '';
  const connectionCodes = ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', '57P03'];
  return connectionCodes.includes(code) ||
         msg.includes('ECONNREFUSED') ||
         msg.includes('connection') ||
         msg.includes('connect') ||
         msg.includes('timeout') ||
         msg.includes('network') ||
         msg.includes('starting up');
}

async function initializeDbWithRetry() {
  try {
    await dbAccess.initDb();
    console.log('Database initialized successfully.');
  } catch (err) {
    if (isConnectionError(err)) {
      console.warn('Database temporarily unreachable, starting server anyway and retrying initialization:', err.message);
      setTimeout(initializeDbWithRetry, 2000);
    } else {
      console.error('Database migration or initialization error:', err);
      // Do not silently ignore migration errors: logged via console.error
      setTimeout(initializeDbWithRetry, 5000);
    }
  }
}

initializeDbWithRetry();


