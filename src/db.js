const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

let db = null;

function getDb() {
  if (!db) {
    const dbFile = process.env.DB_FILE || path.join(__dirname, '../database.sqlite');
    db = new sqlite3.Database(dbFile);
  }
  return db;
}

function initDb() {
  return new Promise((resolve, reject) => {
    const database = getDb();
    const dbFile = process.env.DB_FILE || path.join(__dirname, '../database.sqlite');

    database.serialize(() => {
      database.run(`PRAGMA foreign_keys = ON;`, (err) => {
        if (err) return reject(err);

        database.all(`PRAGMA table_info(users);`, [], (err, rows) => {
          if (err) return reject(err);

          const tableExists = rows && rows.length > 0;
          const hasGoogleId = tableExists && rows.some(r => r.name === 'google_id');
          const passwordHashNotNull = tableExists && rows.some(r => r.name === 'password_hash' && r.notnull === 1);

          const needsMigration = tableExists && (!hasGoogleId || passwordHashNotNull);

          if (needsMigration) {
            try {
              if (dbFile !== ':memory:' && fs.existsSync(dbFile)) {
                fs.copyFileSync(dbFile, `${dbFile}.bak`);
              }
            } catch (backupErr) {
              return reject(backupErr);
            }

            database.run(`PRAGMA foreign_keys = OFF;`, (err) => {
              if (err) return reject(err);
              database.run(`BEGIN TRANSACTION;`, (err) => {
                if (err) {
                  database.run(`PRAGMA foreign_keys = ON;`, () => {});
                  return reject(err);
                }

                const copyCols = hasGoogleId ? 'id, email, password_hash, name, google_id' : 'id, email, password_hash, name, NULL AS google_id';
                const createNewTableSQL = `
                  CREATE TABLE users_new (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    email TEXT UNIQUE NOT NULL,
                    password_hash TEXT,
                    name TEXT NOT NULL,
                    google_id TEXT UNIQUE
                  )
                `;

                database.run(createNewTableSQL, (err) => {
                  if (err) {
                    database.run(`ROLLBACK;`, () => {
                      database.run(`PRAGMA foreign_keys = ON;`, () => {});
                    });
                    return reject(err);
                  }

                  database.run(`INSERT INTO users_new (id, email, password_hash, name, google_id) SELECT ${copyCols} FROM users;`, (err) => {
                    if (err) {
                      database.run(`ROLLBACK;`, () => {
                        database.run(`PRAGMA foreign_keys = ON;`, () => {});
                      });
                      return reject(err);
                    }

                    database.run(`DROP TABLE users;`, (err) => {
                      if (err) {
                        database.run(`ROLLBACK;`, () => {
                          database.run(`PRAGMA foreign_keys = ON;`, () => {});
                        });
                        return reject(err);
                      }

                      database.run(`ALTER TABLE users_new RENAME TO users;`, (err) => {
                        if (err) {
                          database.run(`ROLLBACK;`, () => {
                            database.run(`PRAGMA foreign_keys = ON;`, () => {});
                          });
                          return reject(err);
                        }

                        database.all(`PRAGMA foreign_key_check;`, [], (err, fkRows) => {
                          if (err || (fkRows && fkRows.length > 0)) {
                            const fkErr = err || new Error(`Foreign key integrity check failed during migration: ${JSON.stringify(fkRows)}`);
                            database.run(`ROLLBACK;`, () => {
                              database.run(`PRAGMA foreign_keys = ON;`, () => {});
                            });
                            return reject(fkErr);
                          }

                          database.run(`COMMIT;`, (err) => {
                            if (err) {
                              database.run(`ROLLBACK;`, () => {
                                database.run(`PRAGMA foreign_keys = ON;`, () => {});
                              });
                              return reject(err);
                            }

                            database.run(`PRAGMA foreign_keys = ON;`, (err) => {
                              if (err) return reject(err);
                              proceedWithRestOfInit();
                            });
                          });
                        });
                      });
                    });
                  });
                });
              });
            });
          } else {
            database.run(`
              CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT,
                name TEXT NOT NULL,
                google_id TEXT UNIQUE
              )
            `, (err) => {
              if (err) return reject(err);
              proceedWithRestOfInit();
            });
          }
        });
      });
    });

    function proceedWithRestOfInit() {
      database.run(`
        CREATE TABLE IF NOT EXISTS study_groups (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          subject TEXT NOT NULL,
          description TEXT NOT NULL,
          creator_id INTEGER
        )
      `, (err) => {
        if (err) return reject(err);
        database.run(`
          CREATE TABLE IF NOT EXISTS study_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            group_id INTEGER NOT NULL,
            creator_id INTEGER NOT NULL,
            date TEXT NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,
            FOREIGN KEY (group_id) REFERENCES study_groups(id) ON DELETE CASCADE,
            FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE CASCADE
          )
        `, (err) => {
          if (err) return reject(err);
          database.run(`
            CREATE TABLE IF NOT EXISTS group_memberships (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL,
              group_id INTEGER NOT NULL,
              UNIQUE(user_id, group_id),
              FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
              FOREIGN KEY (group_id) REFERENCES study_groups(id) ON DELETE CASCADE
            )
          `, (err) => {
            if (err) return reject(err);
            database.run(`
              CREATE TABLE IF NOT EXISTS auth_sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
              )
            `, (err) => {
              if (err) return reject(err);
              database.get(`SELECT COUNT(*) as count FROM study_groups`, (err, row) => {
                if (err) return reject(err);
                if (row.count === 0) {
                  const stmt = database.prepare(`INSERT INTO study_groups (name, subject, description) VALUES (?, ?, ?)`);
                  stmt.run('Calculus Study Group', 'Mathematics', 'Solving calculus problems together.');
                  stmt.run('JavaScript Fundamentals', 'Computer Science', 'Learning JS basics and advanced concepts.');
                  stmt.run('Organic Chemistry Club', 'Chemistry', 'Reviewing reaction mechanisms and lab reports.');
                  stmt.finalize((err) => {
                    if (err) return reject(err);
                    resolve();
                  });
                } else {
                  resolve();
                }
              });
            });
          });
        });
      });
    }
  });
}

function closeDb() {
  return new Promise((resolve) => {
    if (db) {
      db.close(() => {
        db = null;
        resolve();
      });
    } else {
      resolve();
    }
  });
}

// Data access functions (only place where SQL is written)
function createUser(email, passwordHash, name, googleId = null) {
  return new Promise((resolve, reject) => {
    getDb().run(
      `INSERT INTO users (email, password_hash, name, google_id) VALUES (?, ?, ?, ?)`,
      [email, passwordHash, name, googleId],
      function (err) {
        if (err) return reject(err);
        resolve({ id: this.lastID, email, name });
      }
    );
  });
}

function getUserByEmail(email) {
  return new Promise((resolve, reject) => {
    getDb().get(`SELECT * FROM users WHERE email = ?`, [email], (err, row) => {
      if (err) return reject(err);
      resolve(row || null);
    });
  });
}

function getUserByGoogleId(googleId) {
  return new Promise((resolve, reject) => {
    getDb().get(`SELECT * FROM users WHERE google_id = ?`, [googleId], (err, row) => {
      if (err) return reject(err);
      resolve(row || null);
    });
  });
}

function updateUserGoogleId(userId, googleId) {
  return new Promise((resolve, reject) => {
    getDb().run(
      `UPDATE users SET google_id = ? WHERE id = ?`,
      [googleId, userId],
      function (err) {
        if (err) return reject(err);
        getUserById(userId).then(resolve).catch(reject);
      }
    );
  });
}

function getUserById(id) {
  return new Promise((resolve, reject) => {
    getDb().get(`SELECT id, email, name FROM users WHERE id = ?`, [id], (err, row) => {
      if (err) return reject(err);
      resolve(row || null);
    });
  });
}

function getAllGroups() {
  return new Promise((resolve, reject) => {
    getDb().all(`SELECT * FROM study_groups`, [], (err, rows) => {
      if (err) return reject(err);
      resolve(rows || []);
    });
  });
}

function getGroupById(id) {
  return new Promise((resolve, reject) => {
    getDb().get(`SELECT * FROM study_groups WHERE id = ?`, [id], (err, row) => {
      if (err) return reject(err);
      resolve(row || null);
    });
  });
}

function createGroup(name, subject, description, creatorId) {
  return new Promise((resolve, reject) => {
    getDb().run(
      `INSERT INTO study_groups (name, subject, description, creator_id) VALUES (?, ?, ?, ?)`,
      [name, subject, description, creatorId],
      function (err) {
        if (err) return reject(err);
        resolve({ id: this.lastID, name, subject, description, creator_id: creatorId });
      }
    );
  });
}

function deleteGroup(id) {
  return new Promise((resolve, reject) => {
    getDb().run(`DELETE FROM study_groups WHERE id = ?`, [id], function (err) {
      if (err) return reject(err);
      resolve(this.changes > 0);
    });
  });
}

function createSession(groupId, creatorId, date, startTime, endTime) {
  return new Promise((resolve, reject) => {
    getDb().run(
      `INSERT INTO study_sessions (group_id, creator_id, date, start_time, end_time) VALUES (?, ?, ?, ?, ?)`,
      [groupId, creatorId, date, startTime, endTime],
      function (err) {
        if (err) return reject(err);
        resolve({
          id: this.lastID,
          group_id: groupId,
          creator_id: creatorId,
          date,
          start_time: startTime,
          end_time: endTime
        });
      }
    );
  });
}

function getSessionById(id) {
  return new Promise((resolve, reject) => {
    getDb().get(`SELECT * FROM study_sessions WHERE id = ?`, [id], (err, row) => {
      if (err) return reject(err);
      resolve(row || null);
    });
  });
}

function getSessionsByGroup(groupId) {
  return new Promise((resolve, reject) => {
    getDb().all(`SELECT * FROM study_sessions WHERE group_id = ?`, [groupId], (err, rows) => {
      if (err) return reject(err);
      resolve(rows || []);
    });
  });
}

function getSessionsByGroupAndDate(groupId, date) {
  return new Promise((resolve, reject) => {
    getDb().all(`SELECT * FROM study_sessions WHERE group_id = ? AND date = ?`, [groupId, date], (err, rows) => {
      if (err) return reject(err);
      resolve(rows || []);
    });
  });
}

function updateSession(id, date, startTime, endTime) {
  return new Promise((resolve, reject) => {
    getDb().run(
      `UPDATE study_sessions SET date = ?, start_time = ?, end_time = ? WHERE id = ?`,
      [date, startTime, endTime, id],
      function (err) {
        if (err) return reject(err);
        getSessionById(id).then(resolve).catch(reject);
      }
    );
  });
}

function deleteSession(id) {
  return new Promise((resolve, reject) => {
    getDb().run(`DELETE FROM study_sessions WHERE id = ?`, [id], function (err) {
      if (err) return reject(err);
      resolve(this.changes > 0);
    });
  });
}

function createMembership(userId, groupId) {
  return new Promise((resolve, reject) => {
    getDb().run(
      `INSERT INTO group_memberships (user_id, group_id) VALUES (?, ?)`,
      [userId, groupId],
      function (err) {
        if (err) return reject(err);
        resolve({ id: this.lastID, user_id: userId, group_id: groupId });
      }
    );
  });
}

function deleteMembership(userId, groupId) {
  return new Promise((resolve, reject) => {
    getDb().run(
      `DELETE FROM group_memberships WHERE user_id = ? AND group_id = ?`,
      [userId, groupId],
      function (err) {
        if (err) return reject(err);
        resolve(this.changes > 0);
      }
    );
  });
}

function getMembership(userId, groupId) {
  return new Promise((resolve, reject) => {
    getDb().get(
      `SELECT * FROM group_memberships WHERE user_id = ? AND group_id = ?`,
      [userId, groupId],
      (err, row) => {
        if (err) return reject(err);
        resolve(row || null);
      }
    );
  });
}

function getMembershipsByGroup(groupId) {
  return new Promise((resolve, reject) => {
    getDb().all(
      `SELECT * FROM group_memberships WHERE group_id = ?`,
      [groupId],
      (err, rows) => {
        if (err) return reject(err);
        resolve(rows || []);
      }
    );
  });
}

function getMembershipsByUser(userId) {
  return new Promise((resolve, reject) => {
    getDb().all(
      `SELECT * FROM group_memberships WHERE user_id = ?`,
      [userId],
      (err, rows) => {
        if (err) return reject(err);
        resolve(rows || []);
      }
    );
  });
}

function searchGroupsBySubject(subject) {
  return new Promise((resolve, reject) => {
    getDb().all(
      `SELECT * FROM study_groups WHERE LOWER(subject) LIKE LOWER(?)`,
      [`%${subject}%`],
      (err, rows) => {
        if (err) return reject(err);
        resolve(rows || []);
      }
    );
  });
}

function createAuthSession(tokenHash, userId, createdAt, expiresAt) {
  return new Promise((resolve, reject) => {
    getDb().run(
      `INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
      [tokenHash, userId, createdAt, expiresAt],
      function (err) {
        if (err) return reject(err);
        resolve({ token_hash: tokenHash, user_id: userId, created_at: createdAt, expires_at: expiresAt });
      }
    );
  });
}

function getAuthSessionByHash(tokenHash) {
  return new Promise((resolve, reject) => {
    getDb().get(
      `SELECT * FROM auth_sessions WHERE token_hash = ?`,
      [tokenHash],
      (err, row) => {
        if (err) return reject(err);
        resolve(row || null);
      }
    );
  });
}

function deleteAuthSession(tokenHash) {
  return new Promise((resolve, reject) => {
    getDb().run(
      `DELETE FROM auth_sessions WHERE token_hash = ?`,
      [tokenHash],
      function (err) {
        if (err) return reject(err);
        resolve(this.changes > 0);
      }
    );
  });
}

module.exports = {
  getDb,
  initDb,
  closeDb,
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
