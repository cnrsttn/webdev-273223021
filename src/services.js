const crypto = require('crypto');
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

async function getStudyGroups() {
  return await dbAccess.getAllGroups();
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

module.exports = {
  hashPassword,
  verifyPassword,
  registerUser,
  authenticateUser,
  getStudyGroups,
  addNewGroup,
  SessionConflictError,
  ForbiddenError,
  createStudySession,
  getStudySessions,
  updateStudySession,
  deleteStudySession
};
