const express = require('express');
const crypto = require('crypto');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function verifyPassword(password, salt, expectedHash) {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function createAuthRouter(db, authMiddleware) {
  const router = express.Router();

  function createSession(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
      token,
      userId,
      expiresAt
    );
    return token;
  }

  router.post('/register', (req, res) => {
    const { name, email, password } = req.body || {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (cleanName.length < 2 || !cleanEmail.includes('@') || rawPassword.length < 6) {
      return res.status(400).json({
        error: 'Nama minimal 2 karakter, email harus valid, dan password minimal 6 karakter.'
      });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) {
      return res.status(409).json({ error: 'Email sudah terdaftar. Silakan login.' });
    }

    const { hash, salt } = hashPassword(rawPassword);
    const info = db
      .prepare('INSERT INTO users (name, email, password_hash, salt) VALUES (?, ?, ?, ?)')
      .run(cleanName, cleanEmail, hash, salt);

    const userId = Number(info.lastInsertRowid);
    const token = createSession(userId);

    return res.status(201).json({
      token,
      user: { id: userId, name: cleanName, email: cleanEmail, role: 'user' }
    });
  });

  router.post('/login', (req, res) => {
    const { email, password } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!cleanEmail || !rawPassword) {
      return res.status(400).json({ error: 'Email dan password wajib diisi.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
    if (!user || !verifyPassword(rawPassword, user.salt, user.password_hash)) {
      return res.status(401).json({ error: 'Email atau password salah.' });
    }

    const token = createSession(user.id);
    return res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role || 'user' }
    });
  });

  router.post('/logout', (req, res) => {
    const token = authMiddleware.extractToken(req);
    if (token) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    }
    return res.json({ ok: true });
  });

  router.get('/me', authMiddleware.requireAuth, (req, res) => {
    return res.json({ user: req.user });
  });

  return router;
}

module.exports = { createAuthRouter };
