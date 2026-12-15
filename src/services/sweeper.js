const { broadcastSeats } = require('./realtime');

function releaseExpiredBookings(db) {
  const nowIso = new Date().toISOString();
  const expired = db
    .prepare("SELECT id, showtime_id FROM bookings WHERE status = 'PENDING_PAYMENT' AND expires_at <= ?")
    .all(nowIso);

  if (expired.length === 0) return 0;

  const affectedShowtimes = new Set();
  db.exec('BEGIN IMMEDIATE');
  try {
    const cancelStmt = db.prepare("UPDATE bookings SET status = 'CANCELLED' WHERE id = ? AND status = 'PENDING_PAYMENT'");
    const deleteSeatsStmt = db.prepare('DELETE FROM booked_seats WHERE booking_id = ?');

    for (const row of expired) {
      const res = cancelStmt.run(row.id);
      if (res.changes > 0) {
        deleteSeatsStmt.run(row.id);
        affectedShowtimes.add(row.showtime_id);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (_) {}
    throw err;
  }

  for (const stId of affectedShowtimes) {
    broadcastSeats(db, stId);
  }
  return expired.length;
}

function startSeatSweeper(db, intervalMs = 30000) {
  const timer = setInterval(() => {
    try {
      const released = releaseExpiredBookings(db);
      if (released > 0) {
        console.log(`[Sweeper] Released ${released} expired pending booking(s).`);
      }
    } catch (err) {
      console.error('[Sweeper] Error:', err.message);
    }
  }, intervalMs);

  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

module.exports = { releaseExpiredBookings, startSeatSweeper };
