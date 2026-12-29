const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('crypto');
const { PostgreSqlContainer } = require('@testcontainers/postgresql');
const { OAuth2Client } = require('google-auth-library');
const { createApp } = require('../src/app');
const dbAccess = require('../src/db');
const services = require('../src/services');
const { validateEnv, validateStartup } = require('../src/env');

test('Study Groups Application Tests', async (t) => {
  const container = await new PostgreSqlContainer('postgres:16-alpine').start();
  process.env.DATABASE_URL = container.getConnectionUri();

  await dbAccess.initDb();
  const app = createApp();

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://localhost:${port}`;

  t.after(async () => {
    server.close();
    await dbAccess.closeDb();
    await container.stop();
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

  await t.test('Authentication session creation and token resolution', async () => {
    const user = await services.registerUser('googleuser@example.com', 'pwd', 'Google User');
    const token = await services.createAuthSession(user.id);
    const resolved = await services.getUserByToken(token);
    assert.strictEqual(resolved.email, 'googleuser@example.com');
  });

  await t.test('GET /api/me returns only authenticated user id and email with no sensitive info', async () => {
    const loginRes = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'password123' })
    });
    const cookie = loginRes.headers.get('set-cookie');

    const unauthRes = await fetch(`${baseUrl}/api/me`);
    assert.strictEqual(unauthRes.status, 401);

    const meRes = await fetch(`${baseUrl}/api/me`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(meRes.status, 200);
    const meData = await meRes.json();
    assert.ok(meData.id);
    assert.strictEqual(meData.email, 'alice@example.com');
    assert.strictEqual(meData.name, undefined);
    assert.strictEqual(meData.password_hash, undefined);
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
    const tempGroup = await dbAccess.createGroup('Temp Group', 'Temp Subject', 'Temp Desc', 1);

    await dbAccess.deleteGroup(tempGroup.id);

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
    assert.strictEqual(groupsAfter.length, groupsBefore.length);
    assert.strictEqual(groupsAfter.some(g => g.id === tempGroup.id), false);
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

    const groupsWithoutUser = await services.getStudyGroups();
    assert.ok(groupsWithoutUser.length > 0);
    assert.strictEqual(groupsWithoutUser[0].is_member, false);

    const groupsFilteredWithoutUser = await services.getStudyGroups('Mathematics');
    assert.ok(groupsFilteredWithoutUser.length > 0);
    assert.strictEqual(groupsFilteredWithoutUser[0].is_member, false);

    // Service layer unit tests for recommendations and fallbacks
    await assert.rejects(async () => {
      await services.getStudyGroupRecommendations('', 1);
    }, /Subject is required/);

    await assert.rejects(async () => {
      await services.getStudyGroupRecommendations(null, 1);
    }, /Subject is required/);

    const allGroups = await dbAccess.getAllGroups();
    const testGroup = allGroups[0];

    const origKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'fake-key';

    // Test with undefined userId
    const recsUndefinedUser = await services.getStudyGroupRecommendations(testGroup.subject, undefined, async () => ({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify([{ id: testGroup.id, explanation: 'Test explanation' }]) }] } }]
      })
    }));
    assert.strictEqual(recsUndefinedUser.source, 'ai');
    assert.strictEqual(recsUndefinedUser.recommendations[0].is_member, false);

    // Test with null userId
    const recsNullUser = await services.getStudyGroupRecommendations(testGroup.subject, null, async () => ({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify([{ id: testGroup.id, explanation: 'Test explanation' }]) }] } }]
      })
    }));
    assert.strictEqual(recsNullUser.source, 'ai');
    assert.strictEqual(recsNullUser.recommendations[0].is_member, false);

    // Test fallback matching by name or subject
    process.env.GEMINI_API_KEY = '';
    const fallbackByName = services.getFallbackRecommendations(testGroup.name, allGroups);
    assert.ok(fallbackByName.length > 0);

    const fallbackEmpty = services.getFallbackRecommendations('', allGroups);
    assert.deepStrictEqual(fallbackEmpty, []);

    process.env.GEMINI_API_KEY = origKey;
  });

  await t.test('AC-17 & service validation: Overlapping study sessions and userId requirements', async () => {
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

    // Nonexistent group check in service
    await assert.rejects(async () => {
      await services.createStudySession(99999, user.id, '2026-07-01', '10:00', '12:00');
    }, /Group not found/);

    await assert.rejects(async () => {
      await services.getStudySessions(99999);
    }, /Group not found/);

    await assert.rejects(async () => {
      await services.getStudySessions(null);
    }, /Group ID is required/);

    // Create session 1: 10:00 to 12:00
    const s1 = await services.createStudySession(group1.id, user.id, '2026-07-01', '10:00', '12:00');

    // 2. Consecutive sessions are allowed (12:00 to 14:00)
    const s2 = await services.createStudySession(group1.id, user.id, '2026-07-01', '12:00', '14:00');
    assert.ok(s2.id);
    await services.deleteStudySession(s2.id, user.id);

    // 3. Sessions on different dates or different groups are allowed
    const sDiffDate = await services.createStudySession(group1.id, user.id, '2026-07-02', '11:00', '13:00');
    assert.ok(sDiffDate.id);
    await services.deleteStudySession(sDiffDate.id, user.id);

    const sDiffGroup = await services.createStudySession(group2.id, user.id, '2026-07-01', '11:00', '13:00');
    assert.ok(sDiffGroup.id);
    await services.deleteStudySession(sDiffGroup.id, user.id);

    // 4. Overlapping creation is rejected with SessionConflictError, database unchanged
    const sessionsBefore = await services.getStudySessions(group1.id);
    await assert.rejects(async () => {
      await services.createStudySession(group1.id, user.id, '2026-07-01', '11:00', '13:00');
    }, (err) => err.name === 'SessionConflictError');
    const sessionsAfter = await services.getStudySessions(group1.id);
    assert.deepStrictEqual(sessionsAfter, sessionsBefore);

    // 5. Update validation: start_time < end_time and missing params and non-existent session
    await assert.rejects(async () => {
      await services.updateStudySession(s1.id, '2026-07-01', '13:00', '11:00', user.id);
    }, /Start time must be before end time/);

    await assert.rejects(async () => {
      await services.updateStudySession(null, '2026-07-01', '10:00', '12:00', user.id);
    }, /Session ID, date, start time, end time, and user ID are required/);

    await assert.rejects(async () => {
      await services.updateStudySession(999999, '2026-07-01', '10:00', '12:00', user.id);
    }, /Session not found/);

    // Require userId validation (never skip ownership validation when userId is undefined)
    await assert.rejects(async () => {
      await services.updateStudySession(s1.id, '2026-07-01', '10:00', '12:00', undefined);
    }, /Session ID, date, start time, end time, and user ID are required/);

    await assert.rejects(async () => {
      await services.deleteStudySession(s1.id, undefined);
    }, /Session ID and user ID are required/);

    await assert.rejects(async () => {
      await services.deleteStudySession(99999, user.id);
    }, /Session not found/);

    // 6. Updating a session does not conflict with itself
    const updatedSelf = await services.updateStudySession(s1.id, '2026-07-01', '10:30', '12:30', user.id);
    assert.strictEqual(updatedSelf.start_time, '10:30');

    // 7. Overlapping updates are rejected with SessionConflictError and database remains unchanged
    const s3 = await services.createStudySession(group1.id, user.id, '2026-07-01', '14:00', '16:00');
    const dbBeforeUpdate = await services.getStudySessions(group1.id);

    await assert.rejects(async () => {
      await services.updateStudySession(s3.id, '2026-07-01', '12:00', '15:00', user.id);
    }, (err) => err.name === 'SessionConflictError');

    const dbAfterUpdate = await services.getStudySessions(group1.id);
    assert.deepStrictEqual(dbAfterUpdate, dbBeforeUpdate);

    // Cleanup
    await services.deleteStudySession(s1.id, user.id);
    await services.deleteStudySession(s3.id, user.id);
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
    assert.ok(groupSessions.some(s => s.id === session.id));

    // Get by group and date
    const dateSessions = await dbAccess.getSessionsByGroupAndDate(group.id, '2026-06-01');
    assert.ok(dateSessions.some(s => s.id === session.id));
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

  // Setup users and cookies for API integration tests
  let aliceCookie, bobCookie, group;
  const setupAPI = async () => {
    await fetch(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'password123', name: 'Bob' })
    }).catch(() => {});
    const bobLoginRes = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'password123' })
    });
    bobCookie = bobLoginRes.headers.get('set-cookie');

    const aliceLoginRes = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'password123' })
    });
    aliceCookie = aliceLoginRes.headers.get('set-cookie');

    const groups = await dbAccess.getAllGroups();
    group = groups[0];
  };

  await t.test('AC-13: A signed-in student creates a study session for an existing group with status 201', async () => {
    await setupAPI();
    const createRes = await fetch(`${baseUrl}/api/groups/${group.id}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ date: '2026-08-01', startTime: '10:00', endTime: '12:00' })
    });
    assert.strictEqual(createRes.status, 201);
    const session = await createRes.json();
    assert.ok(session.id);
    assert.strictEqual(session.date, '2026-08-01');
    // Cleanup
    const user = await dbAccess.getUserByEmail('alice@example.com');
    await services.deleteStudySession(session.id, user.id);
  });

  await t.test('AC-14: A signed-in student views all scheduled sessions for a selected group with status 200', async () => {
    await setupAPI();
    const user = await dbAccess.getUserByEmail('alice@example.com');
    const session = await services.createStudySession(group.id, user.id, '2026-08-01', '10:00', '12:00');

    const listRes = await fetch(`${baseUrl}/api/groups/${group.id}/sessions`, {
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(listRes.status, 200);
    const sessionsList = await listRes.json();
    assert.ok(sessionsList.length > 0);

    // Cleanup
    await services.deleteStudySession(session.id, user.id);
  });

  await t.test('AC-17: Creating or updating an overlapping session is refused with status 409', async () => {
    await setupAPI();
    const user = await dbAccess.getUserByEmail('alice@example.com');
    const s1 = await services.createStudySession(group.id, user.id, '2026-08-01', '10:00', '12:00');

    // 1. Overlapping creation
    const overlapRes = await fetch(`${baseUrl}/api/groups/${group.id}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ date: '2026-08-01', startTime: '11:00', endTime: '13:00' })
    });
    assert.strictEqual(overlapRes.status, 409);

    // 2. Overlapping update returning HTTP 409 (Requirement 5)
    const s2 = await services.createStudySession(group.id, user.id, '2026-08-01', '14:00', '16:00');

    const updateOverlapRes = await fetch(`${baseUrl}/api/sessions/${s2.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ date: '2026-08-01', startTime: '11:00', endTime: '15:00' })
    });
    assert.strictEqual(updateOverlapRes.status, 409);

    // Cleanup
    await services.deleteStudySession(s1.id, user.id);
    await services.deleteStudySession(s2.id, user.id);
  });

  await t.test('AC-18: An unauthenticated request is refused with 401, and modifying another student session is refused with 403', async () => {
    await setupAPI();
    const user = await dbAccess.getUserByEmail('alice@example.com');

    // 1. Unauthenticated POST request
    let dbBefore = await services.getStudySessions(group.id);
    const unauthPostRes = await fetch(`${baseUrl}/api/groups/${group.id}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-08-02', startTime: '10:00', endTime: '12:00' })
    });
    assert.strictEqual(unauthPostRes.status, 401);
    let dbAfter = await services.getStudySessions(group.id);
    assert.deepStrictEqual(dbAfter, dbBefore);

    // 2. Unauthenticated GET request
    dbBefore = await services.getStudySessions(group.id);
    const unauthGetRes = await fetch(`${baseUrl}/api/groups/${group.id}/sessions`);
    assert.strictEqual(unauthGetRes.status, 401);
    dbAfter = await services.getStudySessions(group.id);
    assert.deepStrictEqual(dbAfter, dbBefore);

    // Create session by Alice for PUT and DELETE tests
    const sess = await services.createStudySession(group.id, user.id, '2026-08-02', '10:00', '12:00');

    // 3. Unauthenticated PUT request
    dbBefore = await services.getStudySessions(group.id);
    const unauthPutRes = await fetch(`${baseUrl}/api/sessions/${sess.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-08-02', startTime: '11:00', endTime: '13:00' })
    });
    assert.strictEqual(unauthPutRes.status, 401);
    dbAfter = await services.getStudySessions(group.id);
    assert.deepStrictEqual(dbAfter, dbBefore);

    // 4. Unauthenticated DELETE request
    dbBefore = await services.getStudySessions(group.id);
    const unauthDeleteRes = await fetch(`${baseUrl}/api/sessions/${sess.id}`, {
      method: 'DELETE'
    });
    assert.strictEqual(unauthDeleteRes.status, 401);
    dbAfter = await services.getStudySessions(group.id);
    assert.deepStrictEqual(dbAfter, dbBefore);

    // 5. Non-owner PUT request (Bob trying to update Alice's session -> 403)
    dbBefore = await services.getStudySessions(group.id);
    const forbiddenUpdateRes = await fetch(`${baseUrl}/api/sessions/${sess.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bobCookie },
      body: JSON.stringify({ date: '2026-08-02', startTime: '12:00', endTime: '14:00' })
    });
    assert.strictEqual(forbiddenUpdateRes.status, 403);
    dbAfter = await services.getStudySessions(group.id);
    assert.deepStrictEqual(dbAfter, dbBefore);

    // 6. Non-owner DELETE request (Bob trying to delete Alice's session -> 403)
    dbBefore = await services.getStudySessions(group.id);
    const forbiddenDeleteRes = await fetch(`${baseUrl}/api/sessions/${sess.id}`, {
      method: 'DELETE',
      headers: { Cookie: bobCookie }
    });
    assert.strictEqual(forbiddenDeleteRes.status, 403);
    dbAfter = await services.getStudySessions(group.id);
    assert.deepStrictEqual(dbAfter, dbBefore);

    // Cleanup
    await services.deleteStudySession(sess.id, user.id);
  });

  await t.test('AC-15: A session creator updates their session, and changes are saved in the database with status 200', async () => {
    await setupAPI();
    const user = await dbAccess.getUserByEmail('alice@example.com');
    const sess = await services.createStudySession(group.id, user.id, '2026-08-03', '10:00', '12:00');

    const updateRes = await fetch(`${baseUrl}/api/sessions/${sess.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ date: '2026-08-03', startTime: '10:30', endTime: '12:30' })
    });
    assert.strictEqual(updateRes.status, 200);
    const updatedSession = await updateRes.json();
    assert.strictEqual(updatedSession.start_time, '10:30');

    // Cleanup
    await services.deleteStudySession(sess.id, user.id);
  });

  await t.test('AC-16: A session creator deletes their session, and it is removed from the database with status 200', async () => {
    await setupAPI();
    const user = await dbAccess.getUserByEmail('alice@example.com');
    const sess = await services.createStudySession(group.id, user.id, '2026-08-04', '10:00', '12:00');

    const deleteRes = await fetch(`${baseUrl}/api/sessions/${sess.id}`, {
      method: 'DELETE',
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(deleteRes.status, 200);
    const finalSessions = await dbAccess.getSessionsByGroup(group.id);
    assert.strictEqual(finalSessions.some(s => s.id === sess.id), false);
  });

  await t.test('Missing tests for nonexistent groups and deleting nonexistent sessions (Requirement 4)', async () => {
    await setupAPI();
    // 1. Nonexistent group: getting sessions -> 404
    const nonExistentGroupGetRes = await fetch(`${baseUrl}/api/groups/99999/sessions`, {
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(nonExistentGroupGetRes.status, 404);

    // 2. Nonexistent group: creating session -> 404
    const nonExistentGroupCreateRes = await fetch(`${baseUrl}/api/groups/99999/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ date: '2026-08-05', startTime: '10:00', endTime: '12:00' })
    });
    assert.strictEqual(nonExistentGroupCreateRes.status, 404);

    // 3. Deleting nonexistent session via API -> 404
    const nonExistentSessionDeleteRes = await fetch(`${baseUrl}/api/sessions/99999`, {
      method: 'DELETE',
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(nonExistentSessionDeleteRes.status, 404);

    // 4. Updating nonexistent session via API -> 404
    const nonExistentSessionUpdateRes = await fetch(`${baseUrl}/api/sessions/99999`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ date: '2026-08-05', startTime: '10:00', endTime: '12:00' })
    });
    assert.strictEqual(nonExistentSessionUpdateRes.status, 404);
  });

  await t.test('Database operations for group_memberships and searchGroupsBySubject', async () => {
    const groups = await dbAccess.getAllGroups();
    const group = groups[0];
    const user = await dbAccess.getUserByEmail('alice@example.com');

    // Create membership
    const membership = await dbAccess.createMembership(user.id, group.id);
    assert.ok(membership.id);
    assert.strictEqual(membership.user_id, user.id);
    assert.strictEqual(membership.group_id, group.id);

    // Get membership
    const fetched = await dbAccess.getMembership(user.id, group.id);
    assert.notStrictEqual(fetched, null);

    // Get memberships by group
    const memberships = await dbAccess.getMembershipsByGroup(group.id);
    assert.ok(memberships.some(m => m.user_id === user.id));

    // Duplicate membership should reject (UNIQUE constraint)
    await assert.rejects(async () => {
      await dbAccess.createMembership(user.id, group.id);
    });

    // Search groups by subject (case-insensitive)
    const matches = await dbAccess.searchGroupsBySubject('math');
    assert.ok(matches.length > 0);
    assert.strictEqual(matches[0].subject, 'Mathematics');

    const matchesCase = await dbAccess.searchGroupsBySubject('MATHEMATICS');
    assert.ok(matchesCase.length > 0);

    // Delete membership
    const deleted = await dbAccess.deleteMembership(user.id, group.id);
    assert.strictEqual(deleted, true);
    const deletedFetch = await dbAccess.getMembership(user.id, group.id);
    assert.strictEqual(deletedFetch, null);
  });

  await t.test('Database getMembershipsByUser and API group is_member status', async () => {
    const groups = await dbAccess.getAllGroups();
    const group = groups[0];
    const user = await dbAccess.getUserByEmail('alice@example.com');

    await dbAccess.createMembership(user.id, group.id);
    const membershipsByUser = await dbAccess.getMembershipsByUser(user.id);
    assert.ok(membershipsByUser.some(m => m.group_id === group.id));

    await setupAPI();
    const res = await fetch(`${baseUrl}/api/groups`, {
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(res.status, 200);
    const fetchedGroups = await res.json();
    const target = fetchedGroups.find(g => g.id === group.id);
    assert.strictEqual(target.is_member, true);

    await dbAccess.deleteMembership(user.id, group.id);
  });

  await t.test('AC-4: A signed-in student sees all available study groups', async () => {
    await setupAPI();
    const res = await fetch(`${baseUrl}/api/groups`, {
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(res.status, 200);
    const groups = await res.json();
    assert.ok(groups.length >= 3);
  });

  await t.test('AC-5: A student creates a group, and it is saved in the database', async () => {
    await setupAPI();
    const res = await fetch(`${baseUrl}/api/groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ name: 'Biology Study Club', subject: 'Biology', description: 'Cell biology review' })
    });
    assert.strictEqual(res.status, 201);
    const group = await res.json();
    assert.ok(group.id);
    assert.strictEqual(group.name, 'Biology Study Club');

    const allGroups = await dbAccess.getAllGroups();
    assert.ok(allGroups.some(g => g.id === group.id));
  });

  await t.test('AC-6: A student joins a group, and the membership is saved', async () => {
    await setupAPI();
    const groups = await dbAccess.getAllGroups();
    const targetGroup = groups[0];

    // Join group
    const joinRes = await fetch(`${baseUrl}/api/groups/${targetGroup.id}/join`, {
      method: 'POST',
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(joinRes.status, 201);

    // Verify membership in database
    const user = await dbAccess.getUserByEmail('alice@example.com');
    const membership = await dbAccess.getMembership(user.id, targetGroup.id);
    assert.notStrictEqual(membership, null);

    // Duplicate join returns 409 and database remains unchanged
    const membershipsBefore = await dbAccess.getMembershipsByGroup(targetGroup.id);
    const duplicateRes = await fetch(`${baseUrl}/api/groups/${targetGroup.id}/join`, {
      method: 'POST',
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(duplicateRes.status, 409);
    const membershipsAfter = await dbAccess.getMembershipsByGroup(targetGroup.id);
    assert.deepStrictEqual(membershipsAfter, membershipsBefore);

    // Cleanup
    await dbAccess.deleteMembership(user.id, targetGroup.id);
  });

  await t.test('AC-7: A student leaves a group, and the membership is removed', async () => {
    await setupAPI();
    const groups = await dbAccess.getAllGroups();
    const targetGroup = groups[0];
    const user = await dbAccess.getUserByEmail('alice@example.com');

    await dbAccess.createMembership(user.id, targetGroup.id);

    // Leave group
    const leaveRes = await fetch(`${baseUrl}/api/groups/${targetGroup.id}/leave`, {
      method: 'DELETE',
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(leaveRes.status, 200);

    // Verify membership removed from database
    const membership = await dbAccess.getMembership(user.id, targetGroup.id);
    assert.strictEqual(membership, null);
  });

  await t.test('AC-8: A student searches for a subject and sees matching groups', async () => {
    await setupAPI();
    // Search by subject case-insensitively
    const res = await fetch(`${baseUrl}/api/groups?subject=chemistry`, {
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(res.status, 200);
    const groups = await res.json();
    assert.ok(groups.length > 0);
    assert.strictEqual(groups[0].subject, 'Chemistry');

    const resUpper = await fetch(`${baseUrl}/api/groups?subject=COMPUTER SCIENCE`, {
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(resUpper.status, 200);
    const groupsUpper = await resUpper.json();
    assert.ok(groupsUpper.length > 0);
    assert.strictEqual(groupsUpper[0].subject, 'Computer Science');
  });

  await t.test('Service layer unit test coverage for join, leave, search and errors', async () => {
    const user = await dbAccess.getUserByEmail('alice@example.com');
    const groups = await dbAccess.getAllGroups();
    const group = groups[0];

    // Missing parameters for joinStudyGroup & leaveStudyGroup
    await assert.rejects(async () => {
      await services.joinStudyGroup(null, user.id);
    }, /Group ID and user ID are required/);

    await assert.rejects(async () => {
      await services.joinStudyGroup(group.id, undefined);
    }, /Group ID and user ID are required/);

    await assert.rejects(async () => {
      await services.leaveStudyGroup(null, user.id);
    }, /Group ID and user ID are required/);

    await assert.rejects(async () => {
      await services.leaveStudyGroup(group.id, undefined);
    }, /Group ID and user ID are required/);

    // Nonexistent group for join/leave
    await assert.rejects(async () => {
      await services.joinStudyGroup(99999, user.id);
    }, /Group not found/);

    await assert.rejects(async () => {
      await services.leaveStudyGroup(99999, user.id);
    }, /Group not found/);

    // Leaving non-existent membership
    await assert.rejects(async () => {
      await services.leaveStudyGroup(group.id, user.id);
    }, /Membership not found/);

    // API 404 for nonexistent group join and leave
    const join404 = await fetch(`${baseUrl}/api/groups/99999/join`, {
      method: 'POST',
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(join404.status, 404);

    const leave404 = await fetch(`${baseUrl}/api/groups/99999/leave`, {
      method: 'DELETE',
      headers: { Cookie: aliceCookie }
    });
    assert.strictEqual(leave404.status, 404);

    // API 401 for unauthenticated join and leave
    const join401 = await fetch(`${baseUrl}/api/groups/${group.id}/join`, {
      method: 'POST'
    });
    assert.strictEqual(join401.status, 401);

    const leave401 = await fetch(`${baseUrl}/api/groups/${group.id}/leave`, {
      method: 'DELETE'
    });
    assert.strictEqual(leave401.status, 401);
  });

  await t.test('AC-9: AI-powered study group recommendations', async () => {
    const loginRes = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'password123' })
    });
    const cookie = loginRes.headers.get('set-cookie');

    // 1. Unauthenticated request returns 401
    const unauthRes = await fetch(`${baseUrl}/api/recommendations?subject=Math`);
    assert.strictEqual(unauthRes.status, 401);

    // 2. Empty subject returns 400
    const emptyRes = await fetch(`${baseUrl}/api/recommendations?subject=`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(emptyRes.status, 400);

    const emptyPostRes = await fetch(`${baseUrl}/api/recommendations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ subject: '   ' })
    });
    assert.strictEqual(emptyPostRes.status, 400);

    // Get groups to know IDs
    const groups = await dbAccess.getAllGroups();
    const targetGroup = groups[0];

    // 3. AI Success & header verification & duplicate/invalid explanation filtering
    const origKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'fake-gemini-key';
    app.locals.modelClient = async (url, options) => {
      assert.strictEqual(options.headers['x-goog-api-key'], 'fake-gemini-key');
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  { text: JSON.stringify([
                    { id: targetGroup.id, explanation: 'AI recommended this group.' },
                    { id: targetGroup.id, explanation: 'Duplicate ID' },
                    { id: targetGroup.id, explanation: 12345 }, // non-string explanation
                    { id: targetGroup.id, explanation: '' } // empty string explanation
                  ]) }
                ]
              }
            }
          ]
        })
      };
    };

    const aiRes = await fetch(`${baseUrl}/api/recommendations?subject=${encodeURIComponent(targetGroup.subject)}`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(aiRes.status, 200);
    const aiData = await aiRes.json();
    assert.strictEqual(aiData.source, 'ai');
    assert.strictEqual(aiData.recommendations.length, 1); // duplicate and invalid explanations filtered out
    assert.strictEqual(aiData.recommendations[0].id, targetGroup.id);
    assert.strictEqual(aiData.recommendations[0].explanation, 'AI recommended this group.');

    // 4. Missing API key fallback
    process.env.GEMINI_API_KEY = '';
    const missingKeyRes = await fetch(`${baseUrl}/api/recommendations?subject=${encodeURIComponent(targetGroup.subject)}`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(missingKeyRes.status, 200);
    const missingKeyData = await missingKeyRes.json();
    assert.strictEqual(missingKeyData.source, 'fallback');
    assert.ok(missingKeyData.recommendations.length > 0);

    // 5. Timeout abort signal verification
    process.env.GEMINI_API_KEY = 'fake-gemini-key';
    app.locals.modelClient = async (url, options) => {
      const signal = options?.signal;
      if (signal) {
        if (signal.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          throw err;
        }
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => resolve({ ok: true, json: async () => ({}) }), 10000);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }
      return { ok: false };
    };
    const timeoutRes = await fetch(`${baseUrl}/api/recommendations?subject=${encodeURIComponent(targetGroup.subject)}`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(timeoutRes.status, 200);
    const timeoutData = await timeoutRes.json();
    assert.strictEqual(timeoutData.source, 'fallback');

    // 6. Rate limiting (429) fallback
    app.locals.modelClient = async () => ({
      ok: false,
      status: 429,
      text: async () => 'Rate limited'
    });
    const rateLimitRes = await fetch(`${baseUrl}/api/recommendations?subject=${encodeURIComponent(targetGroup.subject)}`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(rateLimitRes.status, 200);
    const rateLimitData = await rateLimitRes.json();
    assert.strictEqual(rateLimitData.source, 'fallback');

    // 7. Provider failure (500) fallback
    app.locals.modelClient = async () => ({
      ok: false,
      status: 500,
      text: async () => 'Error'
    });
    const errorRes = await fetch(`${baseUrl}/api/recommendations?subject=${encodeURIComponent(targetGroup.subject)}`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(errorRes.status, 200);
    const errorData = await errorRes.json();
    assert.strictEqual(errorData.source, 'fallback');

    // 8. Invalid model output fallback (non-existent group IDs or invalid JSON)
    app.locals.modelClient = async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                { text: JSON.stringify([{ id: 999999, explanation: 'Fake ID' }]) }
              ]
            }
          }
        ]
      })
    });
    const invalidRecRes = await fetch(`${baseUrl}/api/recommendations?subject=${encodeURIComponent(targetGroup.subject)}`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(invalidRecRes.status, 200);
    const invalidRecData = await invalidRecRes.json();
    assert.strictEqual(invalidRecData.source, 'fallback');

    // 9. Edge cases for 100% coverage (null item, non-number id, non-array json, empty text, modelService error, fallback empty subject)
    app.locals.modelClient = async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                { text: JSON.stringify([null, 'string-item', { id: 'not-a-number' }, { id: null }, { id: targetGroup.id, explanation: 'Valid' }]) }
              ]
            }
          }
        ]
      })
    });
    const edgeRes = await fetch(`${baseUrl}/api/recommendations?subject=${encodeURIComponent(targetGroup.subject)}`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(edgeRes.status, 200);
    const edgeData = await edgeRes.json();
    assert.strictEqual(edgeData.source, 'ai');
    assert.strictEqual(edgeData.recommendations[0].explanation, 'Valid');

    app.locals.modelClient = async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                { text: JSON.stringify({ error: 'not an array' }) }
              ]
            }
          }
        ]
      })
    });
    const nonArrayRes = await fetch(`${baseUrl}/api/recommendations?subject=${encodeURIComponent(targetGroup.subject)}`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(nonArrayRes.status, 200);
    assert.strictEqual((await nonArrayRes.json()).source, 'fallback');

    app.locals.modelClient = async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                { text: '' }
              ]
            }
          }
        ]
      })
    });
    const emptyTextRes = await fetch(`${baseUrl}/api/recommendations?subject=${encodeURIComponent(targetGroup.subject)}`, {
      headers: { Cookie: cookie }
    });
    assert.strictEqual(emptyTextRes.status, 200);
    assert.strictEqual((await emptyTextRes.json()).source, 'fallback');

    const modelService = require('../src/modelService');
    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], '');
    }, /Missing GEMINI_API_KEY/);

    assert.deepStrictEqual(services.getFallbackRecommendations('', groups), []);

    // Restore env
    process.env.GEMINI_API_KEY = origKey;
    delete app.locals.modelClient;
  });

  await t.test('MCP Server Authentication and Authorization tests', async () => {
    // 1. Service layer unit tests for auth functions (to maintain 100% coverage)
    const userReg = await services.registerUser('authuser@example.com', 'pass123', 'AuthUser');
    const token = await services.createAuthSession(userReg.id);
    assert.ok(token);

    const resolvedUser = await services.getUserByToken(token);
    assert.strictEqual(resolvedUser.id, userReg.id);

    // Invalid / missing token
    assert.strictEqual(await services.getUserByToken('nonexistenttoken'), null);
    assert.strictEqual(await services.getUserByToken(null), null);
    assert.strictEqual(await services.getUserByToken(123), null);

    // Revocation / logout
    await services.revokeAuthSession(token);
    assert.strictEqual(await services.getUserByToken(token), null);
    await services.revokeAuthSession(null);
    await services.revokeAuthSession(123);

    // Expired token test
    const token2 = await services.createAuthSession(userReg.id);
    const token2Hash = crypto.createHash('sha256').update(token2).digest('hex');
    await dbAccess.getDb().query(
      `UPDATE auth_sessions SET expires_at = $1 WHERE token_hash = $2`,
      ['2000-01-01T00:00:00.000Z', token2Hash]
    );
    assert.strictEqual(await services.getUserByToken(token2), null);

    // Service error cases for createAuthSession
    await assert.rejects(async () => {
      await services.createAuthSession(undefined);
    }, /User ID is required/);

    await assert.rejects(async () => {
      await services.createAuthSession(999999);
    }, /User not found/);

    // 2. MCP subprocess integration tests
    const validToken = await services.createAuthSession(userReg.id);
    const { spawn } = require('node:child_process');

    async function runMcpTool(envToken, toolName, args) {
      return new Promise((resolve) => {
        const child = spawn('node', [path.join(__dirname, '../mcp-server/server.js')], {
          env: { ...process.env, MCP_AUTH_TOKEN: envToken },
          stdio: ['pipe', 'pipe', 'pipe']
        });
        let output = '';
        child.stdout.on('data', (chunk) => { output += chunk; });
        child.on('exit', () => {
          try {
            const lines = output.trim().split('\n').filter(Boolean);
            const replies = lines.map(l => JSON.parse(l));
            resolve(replies);
          } catch {
            resolve([]);
          }
        });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: toolName, arguments: args } }) + '\n');
        child.stdin.end();
      });
    }

    // Test valid auth create_group
    const createReplies = await runMcpTool(validToken, 'create_group', { name: 'MCP Group', subject: 'MCP', description: 'Test' });
    const createResult = createReplies.find(r => r.id === 1);
    assert.ok(createResult);
    assert.strictEqual(createResult.result.isError, false);

    // Test missing auth create_group
    const missingAuthReplies = await runMcpTool('', 'create_group', { name: 'MCP Group 2', subject: 'MCP', description: 'Test' });
    const missingAuthResult = missingAuthReplies.find(r => r.id === 1);
    assert.ok(missingAuthResult);
    assert.strictEqual(missingAuthResult.result.isError, true);

    // Test invalid auth create_group
    const invalidAuthReplies = await runMcpTool('badtoken', 'create_group', { name: 'MCP Group 3', subject: 'MCP', description: 'Test' });
    const invalidAuthResult = invalidAuthReplies.find(r => r.id === 1);
    assert.ok(invalidAuthResult);
    assert.strictEqual(invalidAuthResult.result.isError, true);

    // Test list_groups without token (everyone can call)
    const listReplies = await runMcpTool('', 'list_groups', {});
    const listResult = listReplies.find(r => r.id === 1);
    assert.ok(listResult);
    assert.strictEqual(listResult.result.isError, false);

    // 3. MCP join_group integration tests (valid, missing, invalid, expired, revoked tokens & db unchanged verification)
    const allGroups = await dbAccess.getAllGroups();
    const targetGroup = allGroups[0];
    const membershipsBeforeUnauthorized = await dbAccess.getMembershipsByGroup(targetGroup.id);

    // Valid join_group
    const joinUser = await services.registerUser('joinuser@example.com', 'pass123', 'JoinUser');
    const joinValidToken = await services.createAuthSession(joinUser.id);
    const joinValidReplies = await runMcpTool(joinValidToken, 'join_group', { group_id: targetGroup.id });
    const joinValidResult = joinValidReplies.find(r => r.id === 1);
    assert.ok(joinValidResult);
    assert.strictEqual(joinValidResult.result.isError, false);

    // Missing token join_group (database unchanged)
    const joinMissingReplies = await runMcpTool('', 'join_group', { group_id: targetGroup.id });
    const joinMissingResult = joinMissingReplies.find(r => r.id === 1);
    assert.ok(joinMissingResult);
    assert.strictEqual(joinMissingResult.result.isError, true);
    const membershipsAfterMissing = await dbAccess.getMembershipsByGroup(targetGroup.id);
    assert.strictEqual(membershipsAfterMissing.length, membershipsBeforeUnauthorized.length + 1); // only valid join added 1

    // Invalid token join_group (database unchanged)
    const joinInvalidReplies = await runMcpTool('invalidtoken123', 'join_group', { group_id: targetGroup.id });
    const joinInvalidResult = joinInvalidReplies.find(r => r.id === 1);
    assert.ok(joinInvalidResult);
    assert.strictEqual(joinInvalidResult.result.isError, true);
    const membershipsAfterInvalid = await dbAccess.getMembershipsByGroup(targetGroup.id);
    assert.strictEqual(membershipsAfterInvalid.length, membershipsBeforeUnauthorized.length + 1);

    // Expired token join_group (database unchanged)
    const expiredUser = await services.registerUser('expireduser@example.com', 'pass123', 'ExpiredUser');
    const expiredToken = await services.createAuthSession(expiredUser.id);
    const expiredTokenHash = crypto.createHash('sha256').update(expiredToken).digest('hex');
    await dbAccess.getDb().query(
      `UPDATE auth_sessions SET expires_at = $1 WHERE token_hash = $2`,
      ['2000-01-01T00:00:00.000Z', expiredTokenHash]
    );
    const joinExpiredReplies = await runMcpTool(expiredToken, 'join_group', { group_id: targetGroup.id });
    const joinExpiredResult = joinExpiredReplies.find(r => r.id === 1);
    assert.ok(joinExpiredResult);
    assert.strictEqual(joinExpiredResult.result.isError, true);
    const membershipsAfterExpired = await dbAccess.getMembershipsByGroup(targetGroup.id);
    assert.strictEqual(membershipsAfterExpired.length, membershipsBeforeUnauthorized.length + 1);

    // Revoked token join_group (database unchanged)
    const revokedUser = await services.registerUser('revokeduser@example.com', 'pass123', 'RevokedUser');
    const revokedToken = await services.createAuthSession(revokedUser.id);
    await services.revokeAuthSession(revokedToken);
    const joinRevokedReplies = await runMcpTool(revokedToken, 'join_group', { group_id: targetGroup.id });
    const joinRevokedResult = joinRevokedReplies.find(r => r.id === 1);
    assert.ok(joinRevokedResult);
    assert.strictEqual(joinRevokedResult.result.isError, true);
    const membershipsAfterRevoked = await dbAccess.getMembershipsByGroup(targetGroup.id);
    assert.strictEqual(membershipsAfterRevoked.length, membershipsBeforeUnauthorized.length + 1);
  });

  await t.test('AC-3: A student signs in with Google successfully (new user)', async () => {
    app.locals.googleClient = {
      verifyIdToken: async () => ({
        getPayload: () => ({
          sub: 'google_sub_100',
          email: 'googleNEW@example.com',
          email_verified: true,
          name: 'Google New User'
        })
      })
    };

    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'fake-google-token' })
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.user.email, 'googleNEW@example.com');
    assert.ok(res.headers.get('set-cookie').includes('sessionId='));

    // Test returning Google user
    const res2 = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'fake-google-token' })
    });
    assert.strictEqual(res2.status, 200);
    const data2 = await res2.json();
    assert.strictEqual(data2.user.email, 'googleNEW@example.com');
  });

  await t.test('AC-3: Google sign-in rejects unverified email or invalid tokens', async () => {
    app.locals.googleClient = {
      verifyIdToken: async () => ({
        getPayload: () => ({
          sub: 'google_unverified',
          email: 'unverified@example.com',
          email_verified: false,
          name: 'Unverified'
        })
      })
    };

    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'token' })
    });
    assert.strictEqual(res.status, 401);

    const resMissing = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    assert.strictEqual(resMissing.status, 401);
  });

  await t.test('AC-3: Securely link existing local account after verifying account ownership', async () => {
    await services.registerUser('localtoLink@example.com', 'password123', 'Local Link User');

    app.locals.googleClient = {
      verifyIdToken: async () => ({
        getPayload: () => ({
          sub: 'google_linked_sub_999',
          email: 'localtoLink@example.com',
          email_verified: true,
          name: 'Google Linked Name'
        })
      })
    };

    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'link-token' })
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.user.email, 'localtoLink@example.com');

    const dbUser = await dbAccess.getUserByGoogleId('google_linked_sub_999');
    assert.notStrictEqual(dbUser, null);
    assert.strictEqual(dbUser.email, 'localtoLink@example.com');
  });

  await t.test('GET /api/auth/google-config returns client ID', async () => {
    const res = await fetch(`${baseUrl}/api/auth/google-config`);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok('clientId' in data);
  });

  await t.test('Service unit tests for authenticateWithGoogle edge cases', async (t) => {
    await assert.rejects(async () => {
      await services.authenticateWithGoogle(null);
    }, /Google ID token is required/);

    await assert.rejects(async () => {
      await services.authenticateWithGoogle('token', async () => ({}));
    }, /Invalid Google token payload/);

    await assert.rejects(async () => {
      await services.authenticateWithGoogle('token', async () => ({ sub: 's', email: 'e@e.com', email_verified: false }));
    }, /Google email is not verified/);

    await assert.rejects(async () => {
      const origClientId = process.env.GOOGLE_CLIENT_ID;
      delete process.env.GOOGLE_CLIENT_ID;
      try {
        await services.authenticateWithGoogle('token');
      } finally {
        process.env.GOOGLE_CLIENT_ID = origClientId;
      }
    }, /GOOGLE_CLIENT_ID is not configured/);

    await t.test('authenticateWithGoogle uses default OAuth2Client when googleClient not passed', async () => {
      const origVerify = OAuth2Client.prototype.verifyIdToken;
      OAuth2Client.prototype.verifyIdToken = async () => ({
        getPayload: () => ({
          sub: 'google_default_client',
          email: 'defaultclient@example.com',
          email_verified: true,
          name: 'Default Client User'
        })
      });
      try {
        process.env.GOOGLE_CLIENT_ID = 'test-client-id';
        const result = await services.authenticateWithGoogle('some-token');
        assert.strictEqual(result.user.email, 'defaultclient@example.com');
      } finally {
        OAuth2Client.prototype.verifyIdToken = origVerify;
      }
    });
  });

  await t.test('Regression test: upgrading old schema users table (with password_hash NOT NULL, without google_id)', async () => {
    const pool = dbAccess.getDb();
    await pool.query('DROP TABLE IF EXISTS auth_sessions CASCADE');
    await pool.query('DROP TABLE IF EXISTS group_memberships CASCADE');
    await pool.query('DROP TABLE IF EXISTS study_sessions CASCADE');
    await pool.query('DROP TABLE IF EXISTS study_groups CASCADE');
    await pool.query('DROP TABLE IF EXISTS users CASCADE');
    await pool.query('DROP TABLE IF EXISTS schema_migrations CASCADE');

    await pool.query(`
      CREATE TABLE users (
        id SERIAL PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL
      )
    `);
    await pool.query(`
      CREATE TABLE study_groups (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        subject TEXT NOT NULL,
        description TEXT NOT NULL,
        creator_id INTEGER
      )
    `);
    await pool.query(`
      CREATE TABLE study_sessions (
        id SERIAL PRIMARY KEY,
        group_id INTEGER NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
        creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL
      )
    `);
    await pool.query(`
      CREATE TABLE group_memberships (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        group_id INTEGER NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
        UNIQUE(user_id, group_id)
      )
    `);
    await pool.query(`
      CREATE TABLE auth_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      )
    `);

    const userRes = await pool.query(
      `INSERT INTO users (email, password_hash, name) VALUES ('olduser@example.com', 'somehash', 'Old User') RETURNING id`
    );
    const oldUserId = userRes.rows[0].id;
    const groupRes = await pool.query(
      `INSERT INTO study_groups (name, subject, description, creator_id) VALUES ('Group 1', 'Subj', 'Desc', $1) RETURNING id`,
      [oldUserId]
    );
    const groupId = groupRes.rows[0].id;
    await pool.query(
      `INSERT INTO group_memberships (user_id, group_id) VALUES ($1, $2)`,
      [oldUserId, groupId]
    );

    await dbAccess.initDb();

    const migratedUser = await dbAccess.getUserByEmail('olduser@example.com');
    assert.notStrictEqual(migratedUser, null);
    assert.strictEqual(migratedUser.name, 'Old User');

    const googleUser = await dbAccess.createUser('googlemigrated@example.com', null, 'Google Migrated', 'google_sub_migrated');
    assert.ok(googleUser.id);
    const dbGoogleUser = await dbAccess.getUserByGoogleId('google_sub_migrated');
    assert.strictEqual(dbGoogleUser.email, 'googlemigrated@example.com');
    assert.strictEqual(dbGoogleUser.password_hash, null);
  });

  await t.test('Exercise 4 Step 1: Environment startup validation', async (st) => {
    await st.test('validateEnv accepts default empty environment with port 3000 and optional variables', () => {
      const result = validateEnv({});
      assert.strictEqual(result.valid, true);
      assert.strictEqual(result.port, 3000);
      assert.deepStrictEqual(result.errors, []);

      // Optional variables like GOOGLE_CLIENT_ID and GEMINI_API_KEY can be absent or present
      const withOptional = validateEnv({
        GOOGLE_CLIENT_ID: 'client-id',
        GEMINI_API_KEY: 'gemini-key',
        DB_FILE: 'test.sqlite'
      });
      assert.strictEqual(withOptional.valid, true);
      assert.strictEqual(withOptional.port, 3000);
    });

    await st.test('validateEnv parses valid custom PORT', () => {
      const result = validateEnv({ PORT: '8080' });
      assert.strictEqual(result.valid, true);
      assert.strictEqual(result.port, 8080);
      assert.deepStrictEqual(result.errors, []);
    });

    await st.test('validateEnv rejects invalid PORT values', () => {
      const invalidPorts = ['abc', '0', '-5', '70000', '3000.5', ''];
      for (const invalid of invalidPorts) {
        if (invalid === '') {
          // Empty string defaults to 3000
          const res = validateEnv({ PORT: invalid });
          assert.strictEqual(res.valid, true);
          assert.strictEqual(res.port, 3000);
          continue;
        }
        const res = validateEnv({ PORT: invalid });
        assert.strictEqual(res.valid, false);
        assert.ok(res.errors.length > 0);
        assert.match(res.errors[0], /Invalid PORT/);
      }
    });

    await st.test('validateEnv catches missing required variables when specified', () => {
      const missingResult = validateEnv({}, { required: ['DATABASE_URL'] });
      assert.strictEqual(missingResult.valid, false);
      assert.deepStrictEqual(missingResult.errors, ['Missing required environment variable: DATABASE_URL']);

      const whitespaceResult = validateEnv({ DATABASE_URL: '   ' }, { required: ['DATABASE_URL'] });
      assert.strictEqual(whitespaceResult.valid, false);
      assert.deepStrictEqual(whitespaceResult.errors, ['Missing required environment variable: DATABASE_URL']);

      const presentResult = validateEnv({ DATABASE_URL: 'postgres://localhost/db' }, { required: ['DATABASE_URL'] });
      assert.strictEqual(presentResult.valid, true);
      assert.deepStrictEqual(presentResult.errors, []);
    });

    await st.test('validateStartup throws when invalid and exitOnError is false', () => {
      assert.throws(() => {
        validateStartup({ PORT: 'not-a-port' }, { exitOnError: false });
      }, /Startup validation failed:[\s\S]*Invalid PORT/);

      assert.throws(() => {
        validateStartup({}, { required: ['DATABASE_URL'], exitOnError: false });
      }, /Startup validation failed:[\s\S]*Missing required environment variable: DATABASE_URL/);

      const valid = validateStartup({ PORT: '4000' }, { exitOnError: false });
      assert.strictEqual(valid.port, 4000);
    });

    await st.test('validateStartup logs error and calls process.exit(1) on failure by default', () => {
      const origExit = process.exit;
      const origError = console.error;
      let exitCode = null;
      let loggedMessage = '';

      process.exit = (code) => {
        exitCode = code;
      };
      console.error = (msg) => {
        loggedMessage += msg + '\n';
      };

      try {
        validateStartup({ PORT: 'invalid-port' });
        assert.strictEqual(exitCode, 1);
        assert.match(loggedMessage, /Startup validation failed/);
        assert.match(loggedMessage, /Invalid PORT/);
      } finally {
        process.exit = origExit;
        console.error = origError;
      }
    });
  });

  await t.test('Health check, 404 handler, and centralized error handler tests', async () => {
    // 1. GET /health returns 200 {"status":"ok","db":"ok"} when DB is ok
    const healthOkRes = await fetch(`${baseUrl}/health`);
    assert.strictEqual(healthOkRes.status, 200);
    const healthOkData = await healthOkRes.json();
    assert.deepStrictEqual(healthOkData, { status: 'ok', db: 'ok' });

    // 2. GET /health returns 503 {"status":"error","db":"down"} when DB query fails
    const origCheckHealth = dbAccess.checkHealth;
    dbAccess.checkHealth = async () => { throw new Error('DB connection lost'); };
    try {
      const healthDownRes = await fetch(`${baseUrl}/health`);
      assert.strictEqual(healthDownRes.status, 503);
      const healthDownData = await healthDownRes.json();
      assert.deepStrictEqual(healthDownData, { status: 'error', db: 'down' });
    } finally {
      dbAccess.checkHealth = origCheckHealth;
    }

    // 3. Unknown path returns 404 and a short message
    const notFoundRes = await fetch(`${baseUrl}/api/nonexistent-route-12345`);
    assert.strictEqual(notFoundRes.status, 404);
    const notFoundData = await notFoundRes.json();
    assert.ok(notFoundData.error);
    assert.strictEqual(typeof notFoundData.error, 'string');

    // 4. 400 error handler for unreadable request / broken JSON
    const origConsoleError = console.error;
    console.error = () => {};
    try {
      const badJsonRes = await fetch(`${baseUrl}/api/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"email": "malformed'
      });
      assert.strictEqual(badJsonRes.status, 400);
      const badJsonData = await badJsonRes.json();
      assert.ok(badJsonData.error);
      assert.strictEqual(typeof badJsonData.error, 'string');
      assert.strictEqual(badJsonData.stack, undefined);
    } finally {
      console.error = origConsoleError;
    }

    // 5. 500 error handler unit test for unexpected errors (testing error middleware directly)
    const appInstance = createApp();
    const errorMiddleware = appInstance._router.stack.filter(layer => layer.route === undefined && layer.handle.length === 4).pop()?.handle;
    assert.ok(errorMiddleware);

    let loggedErr = null;
    console.error = (err) => { loggedErr = err; };
    const mockReq = {};
    let statusCode = null;
    let jsonResponse = null;
    const mockRes = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(data) {
        jsonResponse = data;
        return this;
      }
    };

    try {
      const testError = new Error('Sensitive database internals stack trace at line 123');
      errorMiddleware(testError, mockReq, mockRes, () => {});
      assert.strictEqual(statusCode, 500);
      assert.ok(jsonResponse.error);
      assert.strictEqual(jsonResponse.stack, undefined);
      assert.ok(!jsonResponse.error.includes('Sensitive database'));
      assert.ok(!jsonResponse.error.includes('stack trace'));
      assert.strictEqual(loggedErr, testError);
    } finally {
      console.error = origConsoleError;
    }
  });

  await t.test('ModelService and Services edge cases for 100% coverage', async () => {
    const modelService = require('../src/modelService');

    // 1. ABORT_ERR code error
    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => {
        const err = new Error('Aborted');
        err.code = 'ABORT_ERR';
        throw err;
      });
    }, /Model request timed out/);

    // 1b. AbortError name error
    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => {
        const err = new Error('Timeout');
        err.name = 'AbortError';
        throw err;
      });
    }, /Model request timed out/);

    // 1e. Abort error combinations for 100% branch coverage
    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => {
        const err = new Error();
        err.name = 'AbortError';
        err.code = null;
        err.message = null;
        throw err;
      });
    }, /Model request timed out/);

    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => {
        const err = new Error();
        err.name = 'Error';
        err.code = 'ABORT_ERR';
        err.message = null;
        throw err;
      });
    }, /Model request timed out/);

    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => {
        const err = new Error('aborting');
        err.name = 'Error';
        err.code = 'Error';
        throw err;
      });
    }, /Model request timed out/);

    // 1b2. Abort message only error
    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => {
        const err = new Error('abort');
        err.name = undefined;
        err.code = undefined;
        throw err;
      });
    }, /Model request timed out/);

    // 1c. Abort message error
    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => {
        throw new Error('request aborted by user');
      });
    }, /Model request timed out/);

    // 2. Generic non-abort error
    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => {
        throw new Error('Generic network failure');
      });
    }, /Generic network failure/);

    // 3. response.text() throwing an error (.catch(() => ''))
    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => ({
        ok: false,
        status: 500,
        text: async () => { throw new Error('text error'); }
      }));
    }, /Gemini API error: 500/);

    // 4. Optional chaining branches (missing candidates, missing content, missing parts)
    const emptyCandidatesArrayRes = await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => ({
      ok: true,
      json: async () => ({ candidates: [] })
    })).catch(err => err);
    assert.match(emptyCandidatesArrayRes.message, /Invalid model output/);

    const emptyContentRes = await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => ({
      ok: true,
      json: async () => ({ candidates: [{}] })
    })).catch(err => err);
    assert.match(emptyContentRes.message, /Invalid model output/);

    const emptyPartsArrayRes = await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [] } }] })
    })).catch(err => err);
    assert.match(emptyPartsArrayRes.message, /Invalid model output/);

    // 4b. Markdown code block cleaning in model output
    const groups = await dbAccess.getAllGroups();
    const markdownRes = await modelService.fetchGeminiRecommendations('Math', groups, 'fake-key', async () => ({
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{ text: '```json\n' + JSON.stringify([{ id: groups[0].id, explanation: 'Markdown test' }]) + '\n```' }]
          }
        }]
      })
    }));
    assert.strictEqual(markdownRes[0].explanation, 'Markdown test');

    // 5. verifyPassword edge cases
    assert.strictEqual(services.verifyPassword('pwd', ':abc'), false);
    assert.strictEqual(services.verifyPassword('pwd', 'abc:'), false);

    // 6. Google auth sign-in with missing name
    app.locals.googleClient = {
      verifyIdToken: async () => ({
        getPayload: () => ({
          sub: 'google_noname_123',
          email: 'noname@example.com',
          email_verified: true,
          name: undefined
        })
      })
    };
    const noNameRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'noname-token' })
    });
    assert.strictEqual(noNameRes.status, 200);
    const noNameData = await noNameRes.json();
    assert.strictEqual(noNameData.user.name, 'noname');

    // 7. Model error with undefined message or empty message
    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => {
        const err = new Error('');
        throw err;
      });
    });

    // 8. getStudyGroups with subject and userId
    const testUser = await dbAccess.createUser('testuser_cov@example.com', 'hash', 'Test Cov User');
    const subjectUserGroups = await services.getStudyGroups('Mathematics', testUser.id);
    assert.ok(Array.isArray(subjectUserGroups));

    const emptySubUserGroups = await services.getStudyGroups('', testUser.id);
    assert.ok(Array.isArray(emptySubUserGroups));

    const nullSubUserGroups = await services.getStudyGroups(null, testUser.id);
    assert.ok(Array.isArray(nullSubUserGroups));

    // 8b. getStudyGroupRecommendations fallback when user is a member
    const groupsList = await dbAccess.getAllGroups();
    const tokenCov = await services.createAuthSession(testUser.id);
    await services.joinStudyGroup(groupsList[0].id, testUser.id);
    const fallbackMemberRecs = await services.getStudyGroupRecommendations('NonexistentSubjectXYZ', testUser.id, async () => { throw new Error('AI fail'); });
    assert.strictEqual(fallbackMemberRecs.source, 'fallback');
    const memberRec = fallbackMemberRecs.recommendations.find(r => r.id === groupsList[0].id);
    assert.strictEqual(memberRec.is_member, true);

    // 8c. getStudyGroupRecommendations with undefined userId
    const fallbackNoUserRecs = await services.getStudyGroupRecommendations('NonexistentSubjectXYZ', undefined, async () => { throw new Error('AI fail'); });
    assert.strictEqual(fallbackNoUserRecs.source, 'fallback');
    assert.strictEqual(fallbackNoUserRecs.recommendations[0].is_member, false);

    // 9. fetchGeminiRecommendations default customFetch parameter branch
    const origGlobalFetch = global.fetch;
    global.fetch = async () => ({ ok: false, status: 500, text: async () => 'err' });
    try {
      await assert.rejects(async () => {
        await modelService.fetchGeminiRecommendations('Math', [], 'fake-key');
      });
    } finally {
      global.fetch = origGlobalFetch;
    }

    // 9b. fetchGeminiRecommendations throwing non-Error string
    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async () => {
        throw 'string error';
      });
    });

    // 10. fetchGeminiRecommendations abort signal handling
    await assert.rejects(async () => {
      await modelService.fetchGeminiRecommendations('Math', [], 'fake-key', async (url, options) => {
        if (options?.signal?.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          throw err;
        }
        return new Promise((resolve, reject) => {
          if (options?.signal) {
            if (options.signal.aborted) {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
              return;
            }
            options.signal.addEventListener('abort', () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          }
        });
      });
    });
  });

  await t.test('Exercise 4 Step 10: Database failure handling and retry resilience', async () => {
    await dbAccess.closeDb();
    const origUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'postgresql://invalid:invalid@localhost:59999/nonexistent';

    const app = createApp();
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;
    const baseUrl = `http://localhost:${port}`;

    try {
      const healthRes = await fetch(`${baseUrl}/health`);
      assert.strictEqual(healthRes.status, 503);
      const healthData = await healthRes.json();
      assert.deepStrictEqual(healthData, { status: 'error', db: 'down' });
    } finally {
      server.close();
      process.env.DATABASE_URL = origUrl;
      await dbAccess.closeDb();
    }
  });
});
