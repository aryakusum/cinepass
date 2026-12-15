const express = require('express');
const crypto = require('crypto');
const { broadcastSeats } = require('../services/realtime');
const { isValidSeatForShowtime } = require('../utils/studioFormats');

const ALLOWED_PAYMENT_METHODS = ['QRIS', 'VA_BCA', 'VA_MANDIRI', 'GOPAY', 'OVO'];
const ADMIN_FEE_PER_SEAT = 4000;

function formatBookingRow(row) {
  if (!row) return null;
  return {
    ...row,
    seats: JSON.parse(row.seats_json),
    addons: JSON.parse(row.addons_json || '[]')
  };
}

function calculatePromoDiscount(db, promoCode, subtotal) {
  if (!promoCode || typeof promoCode !== 'string' || !promoCode.trim()) {
    return { valid: false, code: null, discountAmount: 0, promo: null };
  }
  const cleanCode = promoCode.trim().toUpperCase();
  const promo = db.prepare('SELECT * FROM promos WHERE code = ? AND active = 1').get(cleanCode);
  if (!promo) {
    return { valid: false, error: 'Kode promo tidak ditemukan atau tidak aktif.' };
  }
  if (promo.used_count >= promo.quota) {
    return { valid: false, error: 'Kuota kode promo sudah habis.' };
  }
  if (subtotal < promo.min_subtotal) {
    return {
      valid: false,
      error: `Minimal pembelian tiket Rp ${promo.min_subtotal.toLocaleString('id-ID')} untuk promo ini.`
    };
  }
  const rawDiscount = Math.floor((subtotal * promo.discount_percent) / 100);
  const discountAmount = Math.min(rawDiscount, promo.max_discount, subtotal);
  return { valid: true, code: promo.code, discountAmount, promo };
}

function createBookingsRouter(db, authMiddleware) {
  const router = express.Router();

  const bookingSelectSql = `
    SELECT b.*, s.cinema_name, s.city, s.studio_name, s.format, s.show_date, s.show_time, s.price as seat_price,
           m.title as movie_title, m.poster_url, m.age_rating, m.duration_min
    FROM bookings b
    JOIN showtimes s ON b.showtime_id = s.id
    JOIN movies m ON s.movie_id = m.id
  `;

  router.get('/my', authMiddleware.requireAuth, (req, res) => {
    const rows = db
      .prepare(`${bookingSelectSql} WHERE b.user_id = ? ORDER BY b.id DESC`)
      .all(req.user.id);

    res.json({ bookings: rows.map(formatBookingRow) });
  });

  router.post('/', authMiddleware.requireAuth, (req, res) => {
    const { showtimeId, seats, addons, promoCode } = req.body || {};
    const parsedShowtimeId = Number(showtimeId);

    if (
      !Number.isInteger(parsedShowtimeId) ||
      parsedShowtimeId <= 0 ||
      !Array.isArray(seats) ||
      seats.length === 0 ||
      seats.length > 8
    ) {
      return res.status(400).json({
        error: 'Pilih minimal 1 dan maksimal 8 kursi yang valid.'
      });
    }

    const cleanSeats = [...new Set(seats.map((s) => String(s).trim().toUpperCase()))];
    if (cleanSeats.length !== seats.length) {
      return res.status(400).json({ error: 'Daftar kursi mengandung duplikat.' });
    }

    // Validate F&B addons
    const resolvedAddons = [];
    let addonsTotal = 0;
    if (Array.isArray(addons) && addons.length > 0) {
      const getItem = db.prepare('SELECT * FROM concessions WHERE id = ?');
      for (const item of addons) {
        const itemId = Number(item && item.id);
        const itemQty = Number(item && item.qty);
        if (!Number.isInteger(itemId) || !Number.isInteger(itemQty) || itemQty <= 0 || itemQty > 10) {
          return res.status(400).json({ error: 'Item F&B tidak valid.' });
        }
        const row = getItem.get(itemId);
        if (!row) {
          return res.status(400).json({ error: `Menu F&B ID ${itemId} tidak ditemukan.` });
        }
        resolvedAddons.push({ id: row.id, name: row.name, price: row.price, qty: itemQty });
        addonsTotal += row.price * itemQty;
      }
    }

    const bookingCode = 'CP-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    db.exec('BEGIN IMMEDIATE');
    try {
      const showtime = db.prepare('SELECT * FROM showtimes WHERE id = ?').get(parsedShowtimeId);
      if (!showtime) {
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'Jadwal tayang tidak ditemukan.' });
      }

      for (const seat of cleanSeats) {
        if (!isValidSeatForShowtime(seat, showtime.rows_count, showtime.cols_count)) {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: `Kode kursi ${seat} tidak valid untuk studio ${showtime.format}.` });
        }
      }

      const placeholders = cleanSeats.map(() => '?').join(',');
      const conflicts = db
        .prepare(
          `SELECT seat_code FROM booked_seats WHERE showtime_id = ? AND seat_code IN (${placeholders})`
        )
        .all(parsedShowtimeId, ...cleanSeats);

      if (conflicts.length > 0) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: `Kursi ${conflicts.map((c) => c.seat_code).join(', ')} sudah dipesan orang lain.`
        });
      }

      const subtotal = showtime.price * cleanSeats.length;
      const adminFee = ADMIN_FEE_PER_SEAT * cleanSeats.length;

      let appliedPromoCode = null;
      let discountAmount = 0;
      if (promoCode && String(promoCode).trim()) {
        const promoResult = calculatePromoDiscount(db, promoCode, subtotal);
        if (!promoResult.valid) {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: promoResult.error });
        }
        appliedPromoCode = promoResult.code;
        discountAmount = promoResult.discountAmount;
        db.prepare('UPDATE promos SET used_count = used_count + 1 WHERE code = ?').run(appliedPromoCode);
      }

      const totalPrice = Math.max(0, subtotal + adminFee + addonsTotal - discountAmount);

      const info = db
        .prepare(`
          INSERT INTO bookings (
            booking_code, user_id, showtime_id, seats_json, seat_count, subtotal, admin_fee,
            addons_json, addons_total, promo_code, discount_amount, total_price, status, expires_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?)
        `)
        .run(
          bookingCode,
          req.user.id,
          parsedShowtimeId,
          JSON.stringify(cleanSeats),
          cleanSeats.length,
          subtotal,
          adminFee,
          JSON.stringify(resolvedAddons),
          addonsTotal,
          appliedPromoCode,
          discountAmount,
          totalPrice,
          expiresAt
        );

      const bookingId = Number(info.lastInsertRowid);
      const insertSeat = db.prepare(
        'INSERT INTO booked_seats (showtime_id, seat_code, booking_id) VALUES (?, ?, ?)'
      );
      for (const seat of cleanSeats) {
        insertSeat.run(parsedShowtimeId, seat, bookingId);
      }

      const created = db.prepare(`${bookingSelectSql} WHERE b.id = ?`).get(bookingId);
      db.exec('COMMIT');

      broadcastSeats(db, parsedShowtimeId);
      return res.status(201).json({ booking: formatBookingRow(created) });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch (_) {}
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'Salah satu kursi baru saja dipesan orang lain.' });
      }
      return res.status(500).json({ error: 'Terjadi kesalahan saat memproses pemesanan kursi.' });
    }
  });

  router.post('/:bookingCode/pay', authMiddleware.requireAuth, (req, res) => {
    const code = String(req.params.bookingCode || '').trim().toUpperCase();
    const method = String((req.body && req.body.paymentMethod) || '').trim().toUpperCase();

    if (!ALLOWED_PAYMENT_METHODS.includes(method)) {
      return res.status(400).json({ error: 'Metode pembayaran tidak valid.' });
    }

    const existing = db.prepare('SELECT * FROM bookings WHERE booking_code = ?').get(code);
    if (!existing) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }
    if (existing.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses ke pesanan ini.' });
    }
    if (existing.status === 'CANCELLED') {
      return res.status(409).json({ error: 'Pesanan sudah dibatalkan.' });
    }
    if (existing.status === 'PAID' || existing.status === 'USED') {
      const paidRow = db.prepare(`${bookingSelectSql} WHERE b.id = ?`).get(existing.id);
      return res.json({ booking: formatBookingRow(paidRow) });
    }

    const paymentRef = 'PAY-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const paidAt = new Date().toISOString();

    db.prepare(`
      UPDATE bookings
      SET status = 'PAID', payment_method = ?, payment_ref = ?, paid_at = ?
      WHERE id = ?
    `).run(method, paymentRef, paidAt, existing.id);

    const updated = db.prepare(`${bookingSelectSql} WHERE b.id = ?`).get(existing.id);
    return res.json({ booking: formatBookingRow(updated) });
  });

  router.post('/:bookingCode/cancel', authMiddleware.requireAuth, (req, res) => {
    const code = String(req.params.bookingCode || '').trim().toUpperCase();

    db.exec('BEGIN IMMEDIATE');
    try {
      const existing = db.prepare('SELECT * FROM bookings WHERE booking_code = ?').get(code);
      if (!existing) {
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
      }
      if (existing.user_id !== req.user.id) {
        db.exec('ROLLBACK');
        return res.status(403).json({ error: 'Anda tidak memiliki akses ke pesanan ini.' });
      }
      if (existing.status === 'PAID' || existing.status === 'USED') {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Tiket yang sudah lunas tidak dapat dibatalkan.' });
      }

      db.prepare("UPDATE bookings SET status = 'CANCELLED' WHERE id = ?").run(existing.id);
      db.prepare('DELETE FROM booked_seats WHERE booking_id = ?').run(existing.id);

      const updated = db.prepare(`${bookingSelectSql} WHERE b.id = ?`).get(existing.id);
      db.exec('COMMIT');

      broadcastSeats(db, existing.showtime_id);
      return res.json({ booking: formatBookingRow(updated) });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch (_) {}
      return res.status(500).json({ error: 'Gagal membatalkan pesanan.' });
    }
  });

  router.get('/:bookingCode', (req, res) => {
    const code = String(req.params.bookingCode || '').trim().toUpperCase();
    const row = db.prepare(`${bookingSelectSql} WHERE b.booking_code = ?`).get(code);

    if (!row) {
      return res.status(404).json({ error: 'E-Ticket tidak ditemukan.' });
    }
    return res.json({ booking: formatBookingRow(row) });
  });

  return router;
}

module.exports = { createBookingsRouter, calculatePromoDiscount };
