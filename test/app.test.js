const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('../src/app');
const dbAccess = require('../src/db');
const services = require('../src/services');

const TEST_DB = path.join(__dirname, '../test_database.sqlite');

test('Slice 1 Tests', async (t) => {
  if (fs.existsSync(TEST_DB)) {
    fs.unlinkSync(TEST_DB);
  }
  process.env.DB_FILE = TEST_DB;

  await dbAccess.initDb();
  const app = createApp();

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://localhost:${port}`;

  t.after(async () => {
    server.close();
    await dbAccess.closeDb();
    if (fs.existsSync(TEST_DB)) {
      fs.unlinkSync(TEST_DB);
    }
  });

  await t.test('AC-1: A student registers with email and password, and the account is saved in the database', async () => {
    const res = await fetch(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'password123', name: 'Alice' })
    });
    assert.strictEqual(res.status, 201);
    const user = await res.json();
    assert.strictEqual(user.email, 'alice@example.com');
    assert.strictEqual(user.name, 'Alice');

    const dbUser = await dbAccess.getUserByEmail('alice@example.com');
    assert.notStrictEqual(dbUser, null);
    assert.strictEqual(dbUser.email, 'alice@example.com');
  });

  await t.test('AC-2: A student signs in with correct credentials', async () => {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'password123' })
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.user.email, 'alice@example.com');
  });

  await t.test('AC-10: A visitor who opens /groups without signing in is redirected to /login', async () => {
    const res = await fetch(`${baseUrl}/groups`, {
      redirect: 'manual'
    });
    assert.strictEqual(res.status, 302);
    assert.ok(res.headers.get('location').includes('/login'));
  });

  await t.test('AC-11: After signing in, a student sees three study groups loaded from the database', async () => {
    const loginRes = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'password123' })
    });
    const cookie = loginRes.headers.get('set-cookie');

    const groupsRes = await fetch(`${baseUrl}/api/groups`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(groupsRes.status, 200);
    const groups = await groupsRes.json();
    assert.strictEqual(groups.length, 3);
  });

  await t.test('AC-12: Deleting a group from the database and reloading groups removes that group', async () => {
    const groupsBefore = await dbAccess.getAllGroups();
    assert.ok(groupsBefore.length > 0);
    const groupToDelete = groupsBefore[0];

    await dbAccess.deleteGroup(groupToDelete.id);

    const loginRes = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'password123' })
    });
    const cookie = loginRes.headers.get('set-cookie');

    const groupsRes = await fetch(`${baseUrl}/api/groups`, {
      headers: { Cookie: cookie }
    });
    const groupsAfter = await groupsRes.json();
    assert.strictEqual(groupsAfter.length, groupsBefore.length - 1);
    assert.strictEqual(groupsAfter.some(g => g.id === groupToDelete.id), false);
  });

  await t.test('Service layer unit test coverage (register, authenticate, hash, verify, addNewGroup)', async () => {
    await assert.rejects(async () => {
      await services.registerUser('alice@example.com', 'pwd', 'Alice2');
    }, /Email is already registered/);

    await assert.rejects(async () => {
      await services.registerUser('', 'pwd', 'Name');
    }, /Email, password, and name are required/);

    await assert.rejects(async () => {
      await services.authenticateUser('alice@example.com', 'wrongpassword');
    }, /Invalid email or password/);

    await assert.rejects(async () => {
      await services.authenticateUser('', '');
    }, /Email and password are required/);

    await assert.rejects(async () => {
      await services.authenticateUser('nonexistent@example.com', 'pwd');
    }, /Invalid email or password/);

    await assert.rejects(async () => {
      await services.addNewGroup('', '', '', 1);
    }, /Name, subject, and description are required/);

    assert.strictEqual(services.verifyPassword('pwd', null), false);
    assert.strictEqual(services.verifyPassword('pwd', 'invalidhashwithoutcolon'), false);

    const newG = await services.addNewGroup('Physics Club', 'Physics', 'Quantum mechanics', 1);
    assert.ok(newG.id);
  });

  await t.test('AC-17 Overlapping study sessions must be refused', async () => {
    const groups = await dbAccess.getAllGroups();
    const group1 = groups[0];
    const group2 = groups[1];
    const user = await dbAccess.getUserByEmail('alice@example.com');

    // 1. Validate start_time < end_time for creation
    await assert.rejects(async () => {
      await services.createStudySession(group1.id, user.id, '2026-07-01', '12:00', '10:00');
    }, /Start time must be before end time/);

    await assert.rejects(async () => {
      await services.createStudySession(group1.id, user.id, '2026-07-01', '10:00', '10:00');
    }, /Start time must be before end time/);

    // Missing parameters creation
    await assert.rejects(async () => {
      await services.createStudySession(null, user.id, '2026-07-01', '10:00', '12:00');
    }, /Group ID, creator ID, date, start time, and end time are required/);

    // Create session 1: 10:00 to 12:00
    const s1 = await services.createStudySession(group1.id, user.id, '2026-07-01', '10:00', '12:00');

    // 2. Consecutive sessions are allowed (12:00 to 14:00)
    const s2 = await services.createStudySession(group1.id, user.id, '2026-07-01', '12:00', '14:00');
    assert.ok(s2.id);
    await services.deleteStudySession(s2.id);

    // 3. Sessions on different dates or different groups are allowed
    const sDiffDate = await services.createStudySession(group1.id, user.id, '2026-07-02', '11:00', '13:00');
    assert.ok(sDiffDate.id);
    await services.deleteStudySession(sDiffDate.id);

    const sDiffGroup = await services.createStudySession(group2.id, user.id, '2026-07-01', '11:00', '13:00');
    assert.ok(sDiffGroup.id);
    await services.deleteStudySession(sDiffGroup.id);

    // 4. Overlapping creation is rejected with SessionConflictError, database unchanged
    const sessionsBefore = await services.getStudySessions(group1.id);
    await assert.rejects(async () => {
      await services.createStudySession(group1.id, user.id, '2026-07-01', '11:00', '13:00');
    }, (err) => err.name === 'SessionConflictError');
    const sessionsAfter = await services.getStudySessions(group1.id);
    assert.deepStrictEqual(sessionsAfter, sessionsBefore);

    // 5. Update validation: start_time < end_time and missing params and non-existent session
    await assert.rejects(async () => {
      await services.updateStudySession(s1.id, '2026-07-01', '13:00', '11:00');
    }, /Start time must be before end time/);

    await assert.rejects(async () => {
      await services.updateStudySession(null, '2026-07-01', '10:00', '12:00');
    }, /Session ID, date, start time, and end time are required/);

    await assert.rejects(async () => {
      await services.updateStudySession(999999, '2026-07-01', '10:00', '12:00');
    }, /Session not found/);

    // 6. Updating a session does not conflict with itself
    const updatedSelf = await services.updateStudySession(s1.id, '2026-07-01', '10:30', '12:30');
    assert.strictEqual(updatedSelf.start_time, '10:30');

    // 7. Overlapping updates are rejected with SessionConflictError and database remains unchanged
    const s3 = await services.createStudySession(group1.id, user.id, '2026-07-01', '14:00', '16:00');
    const dbBeforeUpdate = await services.getStudySessions(group1.id);

    await assert.rejects(async () => {
      await services.updateStudySession(s3.id, '2026-07-01', '12:00', '15:00');
    }, (err) => err.name === 'SessionConflictError');

    const dbAfterUpdate = await services.getStudySessions(group1.id);
    assert.deepStrictEqual(dbAfterUpdate, dbBeforeUpdate);

    // Cleanup
    await services.deleteStudySession(s1.id);
    await services.deleteStudySession(s3.id);
  });

  await t.test('Database operations for study_sessions', async () => {
    const groups = await dbAccess.getAllGroups();
    const group = groups[0];
    const user = await dbAccess.getUserByEmail('alice@example.com');

    // Create session
    const session = await dbAccess.createSession(group.id, user.id, '2026-06-01', '10:00', '12:00');
    assert.ok(session.id);
    assert.strictEqual(session.group_id, group.id);
    assert.strictEqual(session.creator_id, user.id);
    assert.strictEqual(session.date, '2026-06-01');
    assert.strictEqual(session.start_time, '10:00');
    assert.strictEqual(session.end_time, '12:00');

    // Get by ID
    const fetched = await dbAccess.getSessionById(session.id);
    assert.deepStrictEqual(fetched, session);

    // Get by group
    const groupSessions = await dbAccess.getSessionsByGroup(group.id);
    assert.strictEqual(groupSessions.length, 1);
    assert.strictEqual(groupSessions[0].id, session.id);

    // Get by group and date
    const dateSessions = await dbAccess.getSessionsByGroupAndDate(group.id, '2026-06-01');
    assert.strictEqual(dateSessions.length, 1);
    const emptyDateSessions = await dbAccess.getSessionsByGroupAndDate(group.id, '2026-06-02');
    assert.strictEqual(emptyDateSessions.length, 0);

    // Update session
    const updated = await dbAccess.updateSession(session.id, '2026-06-01', '11:00', '13:00');
    assert.strictEqual(updated.start_time, '11:00');
    assert.strictEqual(updated.end_time, '13:00');

    const fetchedUpdated = await dbAccess.getSessionById(session.id);
    assert.strictEqual(fetchedUpdated.start_time, '11:00');

    // Delete session
    const deleted = await dbAccess.deleteSession(session.id);
    assert.strictEqual(deleted, true);
    const deletedFetch = await dbAccess.getSessionById(session.id);
    assert.strictEqual(deletedFetch, null);

    // Foreign key constraint test: invalid group_id or creator_id should fail
    await assert.rejects(async () => {
      await dbAccess.createSession(99999, user.id, '2026-06-01', '10:00', '12:00');
    });
  });
});
