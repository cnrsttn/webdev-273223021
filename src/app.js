const express = require('express');
const path = require('path');
const crypto = require('crypto');
const services = require('./services');
const dbAccess = require('./db');

function createApp() {
  const app = express();

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(express.static(path.join(__dirname, '../public')));

  async function getSessionUser(req) {
    const cookieHeader = req.headers.cookie;
    if (!cookieHeader) return null;
    const cookies = cookieHeader.split(';').map(c => c.trim());
    const sessionCookie = cookies.find(c => c.startsWith('sessionId='));
    if (!sessionCookie) return null;
    const sessionId = sessionCookie.split('=')[1];
    return await services.getUserByToken(sessionId);
  }

  app.get('/health', async (req, res) => {
    try {
      await dbAccess.checkHealth();
      res.json({ status: 'ok', db: 'ok' });
    } catch (err) {
      res.status(503).json({ status: 'error', db: 'down' });
    }
  });

  app.get('/', async (req, res) => {
    const user = await getSessionUser(req);
    if (user) {
      res.redirect('/groups');
    } else {
      res.redirect('/login');
    }
  });

  app.get('/login', async (req, res) => {
    const user = await getSessionUser(req);
    if (user) {
      return res.redirect('/groups');
    }
    res.sendFile(path.join(__dirname, '../public/login.html'));
  });

  app.get('/groups', async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) {
      // AC-10: A visitor who opens /groups without signing in is redirected to /login.
      return res.redirect('/login');
    }
    res.sendFile(path.join(__dirname, '../public/groups.html'));
  });

  app.post('/api/register', async (req, res) => {
    try {
      const { email, password, name } = req.body;
      const user = await services.registerUser(email, password, name);
      res.status(201).json(user);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/login', async (req, res) => {
    try {
      const { email, password } = req.body;
      const user = await services.authenticateUser(email, password);
      const token = await services.createAuthSession(user.id);
      res.setHeader('Set-Cookie', `sessionId=${token}; Path=/; HttpOnly`);
      res.json({ success: true, user });
    } catch (err) {
      res.status(401).json({ error: err.message });
    }
  });

  app.get('/api/auth/google-config', (req, res) => {
    res.json({ clientId: process.env.GOOGLE_CLIENT_ID || '' });
  });

  app.post('/api/auth/google', async (req, res) => {
    try {
      const { credential } = req.body;
      const result = await services.authenticateWithGoogle(credential, req.app.locals.googleClient);
      res.setHeader('Set-Cookie', `sessionId=${result.token}; Path=/; HttpOnly`);
      res.json({ success: true, user: result.user });
    } catch (err) {
      res.status(401).json({ error: err.message });
    }
  });

  app.get('/api/me', async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    res.json({ id: user.id, email: user.email });
  });

  app.post('/api/logout', async (req, res) => {
    const cookieHeader = req.headers.cookie;
    if (cookieHeader) {
      const cookies = cookieHeader.split(';').map(c => c.trim());
      const sessionCookie = cookies.find(c => c.startsWith('sessionId='));
      if (sessionCookie) {
        const token = sessionCookie.split('=')[1];
        await services.revokeAuthSession(token);
      }
    }
    res.setHeader('Set-Cookie', 'sessionId=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    res.json({ success: true });
  });

  app.get('/api/groups', async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const subject = req.query.subject;
      const groups = await services.getStudyGroups(subject, user.id);
      res.json(groups);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  async function handleRecommendations(req, res, subject) {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    if (!subject || typeof subject !== 'string' || subject.trim() === '') {
      return res.status(400).json({ error: 'Subject is required' });
    }
    try {
      const result = await services.getStudyGroupRecommendations(subject, user.id, req.app.locals.modelClient);
      res.json(result);
    } catch (err) {
      if (err.message === 'Subject is required') {
        return res.status(400).json({ error: err.message });
      }
      res.status(500).json({ error: err.message });
    }
  }

  app.get('/api/recommendations', async (req, res) => {
    await handleRecommendations(req, res, req.query.subject);
  });

  app.post('/api/recommendations', async (req, res) => {
    await handleRecommendations(req, res, req.body?.subject);
  });

  app.post('/api/groups', async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const { name, subject, description } = req.body;
      const group = await services.addNewGroup(name, subject, description, user.id);
      res.status(201).json(group);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/groups/:groupId/join', async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const groupId = Number(req.params.groupId);
      const membership = await services.joinStudyGroup(groupId, user.id);
      res.status(201).json(membership);
    } catch (err) {
      if (err.name === 'MembershipConflictError' || err.message.includes('Already a member')) {
        return res.status(409).json({ error: err.message });
      }
      if (err.message === 'Group not found') {
        return res.status(404).json({ error: err.message });
      }
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/groups/:groupId/leave', async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const groupId = Number(req.params.groupId);
      await services.leaveStudyGroup(groupId, user.id);
      res.json({ success: true });
    } catch (err) {
      if (err.message === 'Group not found' || err.message === 'Membership not found') {
        return res.status(404).json({ error: err.message });
      }
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/groups/:groupId/sessions', async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const sessions = await services.getStudySessions(Number(req.params.groupId));
      res.json(sessions);
    } catch (err) {
      if (err.message === 'Group not found') {
        return res.status(404).json({ error: err.message });
      }
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/groups/:groupId/sessions', async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const { date, startTime, endTime } = req.body;
      const session = await services.createStudySession(
        Number(req.params.groupId),
        user.id,
        date,
        startTime,
        endTime
      );
      res.status(201).json(session);
    } catch (err) {
      if (err.name === 'SessionConflictError') {
        return res.status(409).json({ error: err.message });
      }
      if (err.message === 'Group not found') {
        return res.status(404).json({ error: err.message });
      }
      res.status(400).json({ error: err.message });
    }
  });

  app.put('/api/sessions/:sessionId', async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const { date, startTime, endTime } = req.body;
      const session = await services.updateStudySession(
        Number(req.params.sessionId),
        date,
        startTime,
        endTime,
        user.id
      );
      res.json(session);
    } catch (err) {
      if (err.name === 'SessionConflictError') {
        return res.status(409).json({ error: err.message });
      }
      if (err.name === 'ForbiddenError' || err.message.includes('Unauthorized')) {
        return res.status(403).json({ error: err.message });
      }
      if (err.message === 'Session not found') {
        return res.status(404).json({ error: err.message });
      }
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/sessions/:sessionId', async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const result = await services.deleteStudySession(
        Number(req.params.sessionId),
        user.id
      );
      if (!result) {
        return res.status(404).json({ error: 'Session not found' });
      }
      res.json({ success: true });
    } catch (err) {
      if (err.name === 'ForbiddenError' || err.message.includes('Unauthorized')) {
        return res.status(403).json({ error: err.message });
      }
      if (err.message === 'Session not found') {
        return res.status(404).json({ error: err.message });
      }
      res.status(400).json({ error: err.message });
    }
  });

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((err, req, res, next) => {
    console.error(err);
    const isBadBody = err.status === 400 || err.statusCode === 400 || (err instanceof SyntaxError && err.status === 400) || err.type === 'entity.parse.failed';
    const status = isBadBody ? 400 : 500;
    const message = isBadBody ? 'Invalid request body.' : 'Internal server error.';
    res.status(status).json({ error: message });
  });

  return app;
}

module.exports = { createApp };
