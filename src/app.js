const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const os = require('os');
const path = require('path');
const { createAuthMiddleware } = require('./middleware/auth');
const { createSecurityMetrics } = require('./middleware/metrics');
const { createAuthRouter } = require('./routes/auth');
const { createMoviesRouter, createShowtimesRouter } = require('./routes/movies');
const { createBookingsRouter, calculatePromoDiscount } = require('./routes/bookings');
const { createPaymentsRouter } = require('./routes/payments');
const { createAdminRouter } = require('./routes/admin');

function createApp(db) {
  const app = express();
  const authMiddleware = createAuthMiddleware(db);
  const securityMetrics = createSecurityMetrics();

  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
    })
  );
  app.use(cors());
  app.use(express.json());
  app.use(securityMetrics.middleware);

  app.use('/vendor/three', express.static(path.join(__dirname, '..', 'node_modules', 'three', 'build')));
  app.use('/vendor/gsap', express.static(path.join(__dirname, '..', 'node_modules', 'gsap', 'dist')));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/api/health', (req, res) => {
    try {
      db.prepare('SELECT 1').get();
      res.json({
        status: 'ok',
        database: 'connected',
        replicaId: process.env.REPLICA_ID || os.hostname(),
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      res.status(500).json({ status: 'error', database: 'disconnected' });
    }
  });

  app.get('/api/concessions', (req, res) => {
    const items = db.prepare('SELECT * FROM concessions ORDER BY id ASC').all();
    res.json({ concessions: items });
  });

  app.post('/api/promos/validate', (req, res) => {
    const { code, subtotal } = req.body || {};
    const numSubtotal = Number(subtotal) || 0;
    const result = calculatePromoDiscount(db, code, numSubtotal);
    if (!result.valid) {
      return res.status(400).json({ valid: false, error: result.error });
    }
    return res.json({
      valid: true,
      code: result.code,
      discountAmount: result.discountAmount,
      description: result.promo.description
    });
  });

  app.use('/api/auth', createAuthRouter(db, authMiddleware));
  app.use('/api/movies', createMoviesRouter(db));
  app.use('/api/showtimes', createShowtimesRouter(db));
  app.use('/api/bookings', createBookingsRouter(db, authMiddleware));
  app.use('/api/payments', createPaymentsRouter(db, authMiddleware));
  app.use('/api/admin', createAdminRouter(db, authMiddleware, securityMetrics));

  return app;
}

module.exports = { createApp };
