function createAuthMiddleware(db) {
  function extractToken(req) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return null;
    return authHeader.slice(7).trim();
  }

  function requireAuth(req, res, next) {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
    }

    const session = db
      .prepare(`
        SELECT s.token, s.expires_at, u.id as user_id, u.name, u.email, u.role
        FROM sessions s
        JOIN users u ON s.user_id = u.id
        WHERE s.token = ?
      `)
      .get(token);

    if (!session) {
      return res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir.' });
    }

    if (new Date(session.expires_at) <= new Date()) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return res.status(401).json({ error: 'Sesi telah kedaluwarsa. Silakan login kembali.' });
    }

    req.user = {
      id: session.user_id,
      name: session.name,
      email: session.email,
      role: session.role || 'user'
    };
    req.token = token;
    next();
  }

  function requireAdmin(req, res, next) {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Akses ditolak. Khusus Admin CinePass.' });
    }
    next();
  }

  return { extractToken, requireAuth, requireAdmin };
}

module.exports = { createAuthMiddleware };
