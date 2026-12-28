const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const dbAccess = require('./db');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash) return false;
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const hashedBuffer = crypto.scryptSync(password, salt, 64);
  const keyBuffer = Buffer.from(key, 'hex');
  return crypto.timingSafeEqual(hashedBuffer, keyBuffer);
}

async function registerUser(email, password, name) {
  if (!email || !password || !name) {
    throw new Error('Email, password, and name are required');
  }
  const existing = await dbAccess.getUserByEmail(email);
  if (existing) {
    throw new Error('Email is already registered');
  }
  const passwordHash = hashPassword(password);
  return await dbAccess.createUser(email, passwordHash, name);
}

async function authenticateUser(email, password) {
  if (!email || !password) {
    throw new Error('Email and password are required');
  }
  const user = await dbAccess.getUserByEmail(email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    throw new Error('Invalid email or password');
  }
  return { id: user.id, email: user.email, name: user.name };
}

async function getStudyGroups(subject, userId) {
  let groups;
  if (subject !== undefined && subject !== null && subject !== '') {
    groups = await dbAccess.searchGroupsBySubject(subject);
  } else {
    groups = await dbAccess.getAllGroups();
  }
  if (userId !== undefined && userId !== null) {
    const memberships = await dbAccess.getMembershipsByUser(userId);
    const memberGroupIds = new Set(memberships.map(m => m.group_id));
    return groups.map(g => ({
      ...g,
      is_member: memberGroupIds.has(g.id)
    }));
  }
  return groups.map(g => ({ ...g, is_member: false }));
}

async function addNewGroup(name, subject, description, creatorId) {
  if (!name || !subject || !description) {
    throw new Error('Name, subject, and description are required');
  }
  return await dbAccess.createGroup(name, subject, description, creatorId);
}

class SessionConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SessionConflictError';
  }
}

class ForbiddenError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ForbiddenError';
  }
}

class MembershipConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MembershipConflictError';
  }
}

async function joinStudyGroup(groupId, userId) {
  if (!groupId || userId === undefined) {
    throw new Error('Group ID and user ID are required');
  }
  const group = await dbAccess.getGroupById(groupId);
  if (!group) {
    throw new Error('Group not found');
  }
  const existing = await dbAccess.getMembership(userId, groupId);
  if (existing) {
    throw new MembershipConflictError('Already a member of this group');
  }
  return await dbAccess.createMembership(userId, groupId);
}

async function leaveStudyGroup(groupId, userId) {
  if (!groupId || userId === undefined) {
    throw new Error('Group ID and user ID are required');
  }
  const group = await dbAccess.getGroupById(groupId);
  if (!group) {
    throw new Error('Group not found');
  }
  const existing = await dbAccess.getMembership(userId, groupId);
  if (!existing) {
    throw new Error('Membership not found');
  }
  return await dbAccess.deleteMembership(userId, groupId);
}

async function createStudySession(groupId, creatorId, date, startTime, endTime) {
  if (!groupId || !creatorId || !date || !startTime || !endTime) {
    throw new Error('Group ID, creator ID, date, start time, and end time are required');
  }
  if (startTime >= endTime) {
    throw new Error('Start time must be before end time');
  }
  const group = await dbAccess.getGroupById(groupId);
  if (!group) {
    throw new Error('Group not found');
  }
  const existingSessions = await dbAccess.getSessionsByGroupAndDate(groupId, date);
  for (const session of existingSessions) {
    if (startTime < session.end_time && endTime > session.start_time) {
      throw new SessionConflictError('Study sessions for the same group and date must not overlap');
    }
  }
  return await dbAccess.createSession(groupId, creatorId, date, startTime, endTime);
}

async function getStudySessions(groupId) {
  if (!groupId) {
    throw new Error('Group ID is required');
  }
  const group = await dbAccess.getGroupById(groupId);
  if (!group) {
    throw new Error('Group not found');
  }
  return await dbAccess.getSessionsByGroup(groupId);
}

async function updateStudySession(sessionId, date, startTime, endTime, userId) {
  if (!sessionId || !date || !startTime || !endTime || userId === undefined) {
    throw new Error('Session ID, date, start time, end time, and user ID are required');
  }
  if (startTime >= endTime) {
    throw new Error('Start time must be before end time');
  }
  const session = await dbAccess.getSessionById(sessionId);
  if (!session) {
    throw new Error('Session not found');
  }
  if (session.creator_id !== userId) {
    throw new ForbiddenError('Unauthorized to update this session');
  }
  const existingSessions = await dbAccess.getSessionsByGroupAndDate(session.group_id, date);
  for (const existing of existingSessions) {
    if (existing.id !== sessionId && startTime < existing.end_time && endTime > existing.start_time) {
      throw new SessionConflictError('Study sessions for the same group and date must not overlap');
    }
  }
  return await dbAccess.updateSession(sessionId, date, startTime, endTime);
}

const modelService = require('./modelService');

function getFallbackRecommendations(subject, groups) {
  if (!subject) return [];
  const query = subject.toLowerCase();
  const matched = groups.filter(g =>
    g.subject.toLowerCase().includes(query) ||
    g.name.toLowerCase().includes(query) ||
    query.includes(g.subject.toLowerCase())
  );
  return matched.map(g => ({
    id: g.id,
    explanation: `Matched subject "${g.subject}" based on your search for "${subject}".`
  }));
}

async function getStudyGroupRecommendations(subject, userId, modelClient) {
  if (!subject || typeof subject !== 'string' || subject.trim() === '') {
    throw new Error('Subject is required');
  }

  const groups = await dbAccess.getAllGroups();
  const groupMap = new Map(groups.map(g => [g.id, g]));
  const groupSummaries = groups.map(g => ({ id: g.id, subject: g.subject }));

  let recommendations = [];
  let source = 'fallback';

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const rawAiRecs = await modelService.fetchGeminiRecommendations(subject, groupSummaries, apiKey, modelClient);
      const validAiRecs = [];
      const seenIds = new Set();
      for (const rec of rawAiRecs) {
        if (
          rec &&
          typeof rec.id === 'number' &&
          groupMap.has(rec.id) &&
          !seenIds.has(rec.id) &&
          typeof rec.explanation === 'string' &&
          rec.explanation.trim() !== ''
        ) {
          seenIds.add(rec.id);
          const group = groupMap.get(rec.id);
          const isMember = userId !== undefined && userId !== null ? (await dbAccess.getMembership(userId, group.id)) !== null : false;
          validAiRecs.push({
            ...group,
            is_member: isMember,
            explanation: rec.explanation
          });
        }
      }
      if (validAiRecs.length > 0) {
        recommendations = validAiRecs;
        source = 'ai';
      } else {
        throw new Error('No valid AI recommendations');
      }
    } catch (err) {
      source = 'fallback';
    }
  }

  if (source === 'fallback') {
    const fallbackRaw = getFallbackRecommendations(subject, groups);
    recommendations = await Promise.all(fallbackRaw.map(async rec => {
      const group = groupMap.get(rec.id);
      const isMember = userId !== undefined && userId !== null ? (await dbAccess.getMembership(userId, group.id)) !== null : false;
      return {
        ...group,
        is_member: isMember,
        explanation: rec.explanation
      };
    }));
  }

  return {
    recommendations,
    source
  };
}

async function deleteStudySession(sessionId, userId) {
  if (!sessionId || userId === undefined) {
    throw new Error('Session ID and user ID are required');
  }
  const session = await dbAccess.getSessionById(sessionId);
  if (!session) {
    throw new Error('Session not found');
  }
  if (session.creator_id !== userId) {
    throw new ForbiddenError('Unauthorized to delete this session');
  }
  return await dbAccess.deleteSession(sessionId);
}

async function createAuthSession(userId) {
  if (userId === undefined || userId === null) {
    throw new Error('User ID is required');
  }
  const user = await dbAccess.getUserById(userId);
  if (!user) {
    throw new Error('User not found');
  }
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  await dbAccess.createAuthSession(tokenHash, userId, createdAt, expiresAt);
  return token;
}

async function getUserByToken(token) {
  if (!token || typeof token !== 'string') {
    return null;
  }
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const session = await dbAccess.getAuthSessionByHash(tokenHash);
  if (!session) {
    return null;
  }
  if (new Date(session.expires_at) < new Date()) {
    await dbAccess.deleteAuthSession(tokenHash);
    return null;
  }
  return await dbAccess.getUserById(session.user_id);
}

async function revokeAuthSession(token) {
  if (!token || typeof token !== 'string') {
    return;
  }
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await dbAccess.deleteAuthSession(tokenHash);
}

async function authenticateWithGoogle(idToken, googleClient) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Google ID token is required');
  }

  let payload;
  if (googleClient && typeof googleClient.verifyIdToken === 'function') {
    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: process.env.GOOGLE_CLIENT_ID
    });
    payload = ticket.getPayload();
  } else if (googleClient && typeof googleClient === 'function') {
    payload = await googleClient(idToken);
  } else {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      throw new Error('GOOGLE_CLIENT_ID is not configured');
    }
    const client = new OAuth2Client(clientId);
    const ticket = await client.verifyIdToken({
      idToken,
      audience: clientId
    });
    payload = ticket.getPayload();
  }

  if (!payload || !payload.email || !payload.sub) {
    throw new Error('Invalid Google token payload');
  }

  if (!payload.email_verified) {
    throw new Error('Google email is not verified');
  }

  const googleId = payload.sub;
  const email = payload.email;
  const name = payload.name || email.split('@')[0];

  let user = await dbAccess.getUserByGoogleId(googleId);
  if (!user) {
    user = await dbAccess.getUserByEmail(email);
    if (user) {
      await dbAccess.updateUserGoogleId(user.id, googleId);
      user = await dbAccess.getUserById(user.id);
    } else {
      const created = await dbAccess.createUser(email, null, name, googleId);
      user = await dbAccess.getUserById(created.id);
    }
  }

  const token = await createAuthSession(user.id);
  return {
    token,
    user: { id: user.id, email: user.email, name: user.name }
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  registerUser,
  authenticateUser,
  getStudyGroups,
  addNewGroup,
  SessionConflictError,
  ForbiddenError,
  MembershipConflictError,
  createStudySession,
  getStudySessions,
  updateStudySession,
  deleteStudySession,
  joinStudyGroup,
  leaveStudyGroup,
  getStudyGroupRecommendations,
  getFallbackRecommendations,
  createAuthSession,
  getUserByToken,
  revokeAuthSession,
  authenticateWithGoogle
};
