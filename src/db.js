const { Pool } = require('pg');
const path = require('path');
const fs = require('fs');

let pool = null;

function getDb() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL environment variable is required');
    }
    pool = new Pool({
      connectionString
    });
  }
  return pool;
}

async function runMigrations() {
  const db = getDb();
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      applied_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
  `);

  const appliedResult = await db.query('SELECT name FROM schema_migrations');
  const applied = new Set(appliedResult.rows.map(r => r.name));

  const migrationsDir = path.join(__dirname, '../migrations/postgres');
  if (fs.existsSync(migrationsDir)) {
    const files = fs.readdirSync(migrationsDir)
      .filter(f => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (!applied.has(file)) {
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        const client = await db.connect();
        try {
          await client.query('BEGIN');
          await client.query(sql);
          await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      }
    }
  }
}

async function initDb() {
  const db = getDb();

  // Run migrations
  await runMigrations();

  // Upgrade legacy users schema if password_hash is NOT NULL or google_id is missing
  const colsRes = await db.query(`
    SELECT column_name, is_nullable
    FROM information_schema.columns
    WHERE table_name = 'users'
  `);
  if (colsRes.rows.length > 0) {
    const hasGoogleId = colsRes.rows.some(r => r.column_name === 'google_id');
    const pwdCol = colsRes.rows.find(r => r.column_name === 'password_hash');
    const pwdNotNull = pwdCol && pwdCol.is_nullable === 'NO';

    if (!hasGoogleId) {
      await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT UNIQUE`);
    }
    if (pwdNotNull) {
      await db.query(`ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL`);
    }
  }

  // Seed study groups if empty
  const countRes = await db.query('SELECT COUNT(*) as count FROM study_groups');
  if (parseInt(countRes.rows[0].count, 10) === 0) {
    await db.query(`
      INSERT INTO study_groups (name, subject, description) VALUES
      ('Calculus Study Group', 'Mathematics', 'Solving calculus problems together.'),
      ('JavaScript Fundamentals', 'Computer Science', 'Learning JS basics and advanced concepts.'),
      ('Organic Chemistry Club', 'Chemistry', 'Reviewing reaction mechanisms and lab reports.')
    `);
  }
}

async function checkHealth() {
  await getDb().query('SELECT 1');
}

async function closeDb() {
  if (pool) {
    const currentPool = pool;
    pool = null;
    await currentPool.end();
  }
}

// Data access functions (only place where SQL is written)
async function createUser(email, passwordHash, name, googleId = null) {
  const res = await getDb().query(
    `INSERT INTO users (email, password_hash, name, google_id) VALUES ($1, $2, $3, $4) RETURNING id, email, name`,
    [email, passwordHash, name, googleId]
  );
  return res.rows[0];
}

async function getUserByEmail(email) {
  const res = await getDb().query(`SELECT * FROM users WHERE email = $1`, [email]);
  return res.rows[0] || null;
}

async function getUserByGoogleId(googleId) {
  const res = await getDb().query(`SELECT * FROM users WHERE google_id = $1`, [googleId]);
  return res.rows[0] || null;
}

async function updateUserGoogleId(userId, googleId) {
  await getDb().query(`UPDATE users SET google_id = $1 WHERE id = $2`, [googleId, userId]);
  return getUserById(userId);
}

async function getUserById(id) {
  const res = await getDb().query(`SELECT id, email, name FROM users WHERE id = $1`, [id]);
  return res.rows[0] || null;
}

async function getAllGroups() {
  const res = await getDb().query(`SELECT * FROM study_groups ORDER BY id ASC`);
  return res.rows || [];
}

async function getGroupById(id) {
  const res = await getDb().query(`SELECT * FROM study_groups WHERE id = $1`, [id]);
  return res.rows[0] || null;
}

async function createGroup(name, subject, description, creatorId) {
  const res = await getDb().query(
    `INSERT INTO study_groups (name, subject, description, creator_id) VALUES ($1, $2, $3, $4) RETURNING id, name, subject, description, creator_id`,
    [name, subject, description, creatorId]
  );
  return res.rows[0];
}

async function deleteGroup(id) {
  const res = await getDb().query(`DELETE FROM study_groups WHERE id = $1`, [id]);
  return res.rowCount > 0;
}

async function createSession(groupId, creatorId, date, startTime, endTime) {
  const res = await getDb().query(
    `INSERT INTO study_sessions (group_id, creator_id, date, start_time, end_time) VALUES ($1, $2, $3, $4, $5) RETURNING id, group_id, creator_id, date, start_time, end_time`,
    [groupId, creatorId, date, startTime, endTime]
  );
  return res.rows[0];
}

async function getSessionById(id) {
  const res = await getDb().query(`SELECT * FROM study_sessions WHERE id = $1`, [id]);
  return res.rows[0] || null;
}

async function getSessionsByGroup(groupId) {
  const res = await getDb().query(`SELECT * FROM study_sessions WHERE group_id = $1 ORDER BY id ASC`, [groupId]);
  return res.rows || [];
}

async function getSessionsByGroupAndDate(groupId, date) {
  const res = await getDb().query(`SELECT * FROM study_sessions WHERE group_id = $1 AND date = $2 ORDER BY id ASC`, [groupId, date]);
  return res.rows || [];
}

async function updateSession(id, date, startTime, endTime) {
  await getDb().query(
    `UPDATE study_sessions SET date = $1, start_time = $2, end_time = $3 WHERE id = $4`,
    [date, startTime, endTime, id]
  );
  return getSessionById(id);
}

async function deleteSession(id) {
  const res = await getDb().query(`DELETE FROM study_sessions WHERE id = $1`, [id]);
  return res.rowCount > 0;
}

async function createMembership(userId, groupId) {
  const res = await getDb().query(
    `INSERT INTO group_memberships (user_id, group_id) VALUES ($1, $2) RETURNING id, user_id, group_id`,
    [userId, groupId]
  );
  return res.rows[0];
}

async function deleteMembership(userId, groupId) {
  const res = await getDb().query(
    `DELETE FROM group_memberships WHERE user_id = $1 AND group_id = $2`,
    [userId, groupId]
  );
  return res.rowCount > 0;
}

async function getMembership(userId, groupId) {
  const res = await getDb().query(
    `SELECT * FROM group_memberships WHERE user_id = $1 AND group_id = $2`,
    [userId, groupId]
  );
  return res.rows[0] || null;
}

async function getMembershipsByGroup(groupId) {
  const res = await getDb().query(
    `SELECT * FROM group_memberships WHERE group_id = $1 ORDER BY id ASC`,
    [groupId]
  );
  return res.rows || [];
}

async function getMembershipsByUser(userId) {
  const res = await getDb().query(
    `SELECT * FROM group_memberships WHERE user_id = $1 ORDER BY id ASC`,
    [userId]
  );
  return res.rows || [];
}

async function searchGroupsBySubject(subject) {
  const res = await getDb().query(
    `SELECT * FROM study_groups WHERE LOWER(subject) LIKE LOWER($1) ORDER BY id ASC`,
    [`%${subject}%`]
  );
  return res.rows || [];
}

async function createAuthSession(tokenHash, userId, createdAt, expiresAt) {
  await getDb().query(
    `INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4)`,
    [tokenHash, userId, createdAt, expiresAt]
  );
  return { token_hash: tokenHash, user_id: userId, created_at: createdAt, expires_at: expiresAt };
}

async function getAuthSessionByHash(tokenHash) {
  const res = await getDb().query(
    `SELECT * FROM auth_sessions WHERE token_hash = $1`,
    [tokenHash]
  );
  return res.rows[0] || null;
}

async function deleteAuthSession(tokenHash) {
  const res = await getDb().query(
    `DELETE FROM auth_sessions WHERE token_hash = $1`,
    [tokenHash]
  );
  return res.rowCount > 0;
}

module.exports = {
  getDb,
  runMigrations,
  initDb,
  closeDb,
  checkHealth,
  createUser,
  getUserByEmail,
  getUserByGoogleId,
  updateUserGoogleId,
  getUserById,
  getAllGroups,
  getGroupById,
  createGroup,
  deleteGroup,
  createSession,
  getSessionById,
  getSessionsByGroup,
  getSessionsByGroupAndDate,
  updateSession,
  deleteSession,
  createMembership,
  deleteMembership,
  getMembership,
  getMembershipsByGroup,
  getMembershipsByUser,
  searchGroupsBySubject,
  createAuthSession,
  getAuthSessionByHash,
  deleteAuthSession
};
