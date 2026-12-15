const express = require('express');
const crypto = require('crypto');
const midtrans = require('../services/midtrans');
const { broadcastSeats } = require('../services/realtime');

function formatBookingRow(row) {
  if (!row) return null;
  return {
    ...row,
    seats: JSON.parse(row.seats_json)
  };
}

function createPaymentsRouter(db, authMiddleware) {
  const router = express.Router();

  const bookingSelectSql = `
    SELECT b.*, s.cinema_name, s.city, s.studio_name, s.format, s.show_date, s.show_time, s.price as seat_price,
           m.title as movie_title, m.poster_url, m.age_rating, m.duration_min
    FROM bookings b
    JOIN showtimes s ON b.showtime_id = s.id
    JOIN movies m ON s.movie_id = m.id
  `;

  router.get('/midtrans/config', (req, res) => {
    res.json(midtrans.getClientConfig());
  });

  router.post('/midtrans/token/:bookingCode', authMiddleware.requireAuth, async (req, res) => {
    const code = String(req.params.bookingCode || '').trim().toUpperCase();
    const row = db.prepare(`${bookingSelectSql} WHERE b.booking_code = ?`).get(code);

    if (!row) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }
    if (row.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses ke pesanan ini.' });
    }
    if (row.status !== 'PENDING_PAYMENT') {
      return res.status(409).json({ error: `Status pesanan saat ini adalah ${row.status}.` });
    }

    const booking = formatBookingRow(row);

    if (booking.snap_token) {
      return res.json({
        mode: 'midtrans_snap',
        snapToken: booking.snap_token,
        redirectUrl: booking.snap_redirect_url,
        booking
      });
    }

    try {
      const snap = await midtrans.createSnapTransaction(booking, req.user);
      if (snap.token) {
        db.prepare('UPDATE bookings SET snap_token = ?, snap_redirect_url = ? WHERE id = ?').run(
          snap.token,
          snap.redirect_url,
          booking.id
        );
      }

      const updated = db.prepare(`${bookingSelectSql} WHERE b.id = ?`).get(booking.id);
      return res.json({
        mode: snap.mode,
        snapToken: snap.token,
        redirectUrl: snap.redirect_url,
        booking: formatBookingRow(updated)
      });
    } catch (err) {
      return res.status(502).json({ error: err.message || 'Gagal menghubungi Midtrans.' });
    }
  });

  router.post('/midtrans/notification', (req, res) => {
    const body = req.body || {};
    const {
      order_id,
      status_code,
      gross_amount,
      signature_key,
      transaction_status,
      fraud_status,
      payment_type,
      transaction_id
    } = body;

    if (!order_id || !transaction_status) {
      return res.status(400).json({ error: 'Payload notifikasi Midtrans tidak lengkap.' });
    }

    if (midtrans.isMidtransConfigured()) {
      const valid = midtrans.verifyNotificationSignature({
        order_id,
        status_code,
        gross_amount,
        signature_key
      });
      if (!valid) {
        return res.status(401).json({ error: 'Signature Midtrans tidak valid.' });
      }
    }

    const code = String(order_id).trim().toUpperCase();
    const existing = db.prepare('SELECT * FROM bookings WHERE booking_code = ?').get(code);
    if (!existing) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }

    if (
      transaction_status === 'settlement' ||
      (transaction_status === 'capture' && fraud_status !== 'challenge')
    ) {
      const methodLabel = payment_type ? String(payment_type).toUpperCase() : 'MIDTRANS';
      const ref = transaction_id || `MT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      db.prepare(`
        UPDATE bookings
        SET status = 'PAID', payment_method = ?, payment_ref = ?, paid_at = COALESCE(paid_at, ?)
        WHERE id = ?
      `).run(methodLabel, ref, new Date().toISOString(), existing.id);
    } else if (
      transaction_status === 'deny' ||
      transaction_status === 'cancel' ||
      transaction_status === 'expire'
    ) {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare("UPDATE bookings SET status = 'CANCELLED' WHERE id = ? AND status != 'PAID'").run(
          existing.id
        );
        if (existing.status !== 'PAID') {
          db.prepare('DELETE FROM booked_seats WHERE booking_id = ?').run(existing.id);
        }
        db.exec('COMMIT');
        broadcastSeats(db, existing.showtime_id);
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch (_) {}
        return res.status(500).json({ error: 'Gagal memperbarui status pembatalan.' });
      }
    }

    return res.json({ ok: true });
  });

  return router;
}

module.exports = { createPaymentsRouter };
