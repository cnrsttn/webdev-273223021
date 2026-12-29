const { validateStartup } = require('./env');
const { createApp } = require('./app');
const dbAccess = require('./db');

// Validate environment variables before database initialization and server startup
const { port: PORT } = validateStartup(process.env, { required: ['DATABASE_URL'] });

dbAccess.initDb()
  .then(() => {
    const app = createApp();
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });

