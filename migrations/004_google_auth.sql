-- Migration 004: Add Google OAuth support and make password_hash nullable
PRAGMA foreign_keys = OFF;
BEGIN TRANSACTION;

CREATE TABLE users_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT,
  name TEXT NOT NULL,
  google_id TEXT UNIQUE
);

INSERT INTO users_new (id, email, password_hash, name, google_id)
SELECT id, email, password_hash, name, NULL AS google_id
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

PRAGMA foreign_key_check;

COMMIT;
PRAGMA foreign_keys = ON;
