const express = require('express');
const { subscribeShowtime, getOccupiedSeats } = require('../services/realtime');

function createMoviesRouter(db) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const { city, q, status } = req.query;
    let sql = 'SELECT * FROM movies WHERE 1=1';
    const params = [];

    if (status === 'now_showing' || status === 'coming_soon') {
      sql += ' AND status = ?';
      params.push(status);
    }

    if (q && typeof q === 'string' && q.trim() !== '') {
      const term = `%${q.trim().toLowerCase()}%`;
      sql += ' AND (LOWER(title) LIKE ? OR LOWER(genre) LIKE ? OR LOWER(director) LIKE ?)';
      params.push(term, term, term);
    }

    sql += ' ORDER BY is_featured DESC, id ASC';
    const movies = db.prepare(sql).all(...params);

    const getShowtimes = city && city !== 'all'
      ? db.prepare('SELECT format, price, city FROM showtimes WHERE movie_id = ? AND LOWER(city) = LOWER(?)')
      : db.prepare('SELECT format, price, city FROM showtimes WHERE movie_id = ?');

    const enriched = movies
      .map((mv) => {
        const sts = city && city !== 'all' ? getShowtimes.all(mv.id, city) : getShowtimes.all(mv.id);
        const formats = [...new Set(sts.map((s) => s.format))];
        const minPrice = sts.length > 0 ? Math.min(...sts.map((s) => s.price)) : 0;
        return {
          ...mv,
          formats,
          min_price: minPrice,
          showtime_count: sts.length
        };
      })
      .filter((mv) => !city || city === 'all' || mv.showtime_count > 0);

    res.json({ movies: enriched });
  });

  router.get('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID film tidak valid.' });
    }

    const movie = db.prepare('SELECT * FROM movies WHERE id = ?').get(id);
    if (!movie) {
      return res.status(404).json({ error: 'Film tidak ditemukan.' });
    }

    const { city, date } = req.query;
    let stSql = 'SELECT * FROM showtimes WHERE movie_id = ?';
    const params = [id];

    if (city && city !== 'all') {
      stSql += ' AND LOWER(city) = LOWER(?)';
      params.push(city);
    }
    if (date && typeof date === 'string' && date.trim() !== '') {
      stSql += ' AND show_date = ?';
      params.push(date.trim());
    }
    stSql += ' ORDER BY show_date ASC, cinema_name ASC, show_time ASC';

    const showtimes = db.prepare(stSql).all(...params);
    res.json({ movie: { ...movie, showtimes } });
  });

  return router;
}

function createShowtimesRouter(db) {
  const router = express.Router();

  router.get('/:id/seats', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID jadwal tidak valid.' });
    }

    const showtime = db
      .prepare(`
        SELECT s.*, m.title as movie_title, m.poster_url, m.age_rating, m.duration_min
        FROM showtimes s
        JOIN movies m ON s.movie_id = m.id
        WHERE s.id = ?
      `)
      .get(id);

    if (!showtime) {
      return res.status(404).json({ error: 'Jadwal tayang tidak ditemukan.' });
    }

    const occupied = getOccupiedSeats(db, id);

    res.json({
      showtime,
      occupiedSeats: occupied
    });
  });

  router.get('/:id/stream', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID jadwal tidak valid.' });
    }
    subscribeShowtime(db, id, req, res);
  });

  return router;
}

module.exports = { createMoviesRouter, createShowtimesRouter };
