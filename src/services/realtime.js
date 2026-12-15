const subscribers = new Map();

function getOccupiedSeats(db, showtimeId) {
  return db
    .prepare(`
      SELECT bs.seat_code
      FROM booked_seats bs
      JOIN bookings b ON bs.booking_id = b.id
      WHERE bs.showtime_id = ? AND b.status != 'CANCELLED'
    `)
    .all(showtimeId)
    .map((r) => r.seat_code);
}

function subscribeShowtime(db, showtimeId, req, res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const key = String(showtimeId);
  if (!subscribers.has(key)) subscribers.set(key, new Set());
  subscribers.get(key).add(res);

  const initialSeats = getOccupiedSeats(db, Number(showtimeId));
  res.write(`event: seats_updated\ndata: ${JSON.stringify({ showtimeId: Number(showtimeId), occupiedSeats: initialSeats })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch (_) {}
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    const set = subscribers.get(key);
    if (set) {
      set.delete(res);
      if (set.size === 0) subscribers.delete(key);
    }
  });
}

function broadcastSeats(db, showtimeId) {
  const key = String(showtimeId);
  const set = subscribers.get(key);
  if (!set || set.size === 0) return;

  const occupiedSeats = getOccupiedSeats(db, Number(showtimeId));
  const payload = `event: seats_updated\ndata: ${JSON.stringify({ showtimeId: Number(showtimeId), occupiedSeats })}\n\n`;

  for (const res of set) {
    try {
      res.write(payload);
    } catch (_) {
      set.delete(res);
    }
  }
}

function getActiveClientCount() {
  let count = 0;
  for (const set of subscribers.values()) {
    count += set.size;
  }
  return count;
}

module.exports = {
  getOccupiedSeats,
  subscribeShowtime,
  broadcastSeats,
  getActiveClientCount
};
