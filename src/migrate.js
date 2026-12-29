const { validateStartup } = require('./env');
validateStartup(process.env, { required: ['DATABASE_URL'] });

const db = require('./db');

async function migrate() {
  try {
    await db.runMigrations();
    console.log('Migrations completed successfully.');
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  } finally {
    await db.closeDb();
  }
}

if (require.main === module) {
  migrate();
}

module.exports = { migrate };
