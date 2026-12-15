const express = require('express');
const { getActiveClientCount } = require('../services/realtime');
const { getStudioLayout } = require('../utils/studioFormats');
const { getEc2Metadata } = require('../services/cloudTelemetry');

function createAdminRouter(db, authMiddleware, securityMetrics) {
  const router = express.Router();

  router.use(authMiddleware.requireAuth, authMiddleware.requireAdmin);

  router.get('/metrics', async (req, res) => {
    const summary = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN status IN ('PAID', 'USED') THEN total_price ELSE 0 END), 0) as totalRevenue,
          SUM(CASE WHEN status = 'PAID' THEN 1 ELSE 0 END) as paidBookings,
          SUM(CASE WHEN status = 'USED' THEN 1 ELSE 0 END) as usedBookings,
          SUM(CASE WHEN status = 'PENDING_PAYMENT' THEN 1 ELSE 0 END) as pendingBookings
        FROM bookings
      `)
      .get();

    const totalMovies = db.prepare('SELECT COUNT(*) as count FROM movies').get().count;
    const cloud = await getEc2Metadata();

    res.json({
      traffic: securityMetrics.getSnapshot(),
      cloud,
      sseClients: getActiveClientCount(),
      business: {
        totalRevenue: summary.totalRevenue || 0,
        paidBookings: summary.paidBookings || 0,
        usedBookings: summary.usedBookings || 0,
        pendingBookings: summary.pendingBookings || 0,
        totalMovies
      }
    });
  });

  router.post('/security/rate-limit', (req, res) => {
    const { enabled, maxPerMinute } = req.body || {};
    const updated = securityMetrics.setRateLimitConfig({ enabled, maxPerMinute });
    res.json({ rateLimit: updated });
  });

  // ---------------- BOOKINGS (FILTERABLE) ----------------
  router.get('/bookings', (req, res) => {
    const { status, q } = req.query;
    let sql = `
      SELECT b.booking_code, b.status, b.total_price, b.seat_count, b.seats_json, b.payment_method,
             b.promo_code, b.discount_amount, b.addons_total,
             b.created_at, b.paid_at, b.checked_in_at,
             u.name as buyer_name, u.email as buyer_email,
             m.title as movie_title, s.cinema_name, s.show_date, s.show_time, s.format
      FROM bookings b
      JOIN users u ON b.user_id = u.id
      JOIN showtimes s ON b.showtime_id = s.id
      JOIN movies m ON s.movie_id = m.id
      WHERE 1=1
    `;
    const params = [];

    if (status && ['PENDING_PAYMENT', 'PAID', 'USED', 'CANCELLED'].includes(String(status))) {
      sql += ' AND b.status = ?';
      params.push(String(status));
    }
    if (q && typeof q === 'string' && q.trim() !== '') {
      const term = `%${q.trim().toLowerCase()}%`;
      sql += ' AND (LOWER(b.booking_code) LIKE ? OR LOWER(u.name) LIKE ? OR LOWER(m.title) LIKE ?)';
      params.push(term, term, term);
    }

    sql += ' ORDER BY b.id DESC LIMIT 100';
    const rows = db
      .prepare(sql)
      .all(...params)
      .map((r) => ({ ...r, seats: JSON.parse(r.seats_json) }));

    res.json({ bookings: rows });
  });

  // ---------------- MOVIES AUTOFILL SEARCH (TMDB / ITUNES) ----------------
  router.get('/movies/lookup', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      return res.status(400).json({ error: 'Masukkan minimal 2 karakter judul film.' });
    }

    const tmdbKey = (process.env.TMDB_API_KEY || '').trim();
    try {
      if (tmdbKey) {
        const url = `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(q)}&language=id-ID`;
        const resp = await fetch(url);
        const data = await resp.json();
        const top = (data.results || []).slice(0, 5);

        const results = await Promise.all(
          top.map(async (m) => {
            let director = '';
            let genre = 'Feature Film';
            let durationMin = 120;
            try {
              const detRes = await fetch(
                `https://api.themoviedb.org/3/movie/${m.id}?api_key=${encodeURIComponent(tmdbKey)}&append_to_response=credits&language=id-ID`
              );
              if (detRes.ok) {
                const det = await detRes.json();
                const dirObj = (det.credits?.crew || []).find((c) => c.job === 'Director');
                if (dirObj) director = dirObj.name;
                if (Array.isArray(det.genres) && det.genres.length > 0) {
                  genre = det.genres.map((g) => g.name).slice(0, 2).join(', ');
                }
                if (det.runtime > 0) durationMin = det.runtime;
              }
            } catch (_) {}

            return {
              source: 'TMDB',
              title: m.title || m.original_title,
              year: (m.release_date || '').slice(0, 4),
              genre,
              director,
              durationMin,
              rating: m.vote_average ? Number(m.vote_average.toFixed(1)) : 8.0,
              synopsis: m.overview || '',
              posterUrl: m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : '',
              backdropUrl: m.backdrop_path ? `https://image.tmdb.org/t/p/w1280${m.backdrop_path}` : ''
            };
          })
        );
        return res.json({ results });
      }

      // Fallback gratis tanpa API key: IMDb Suggestion API
      const slug = q.toLowerCase().replace(/[^a-z0-9]/g, '_');
      const imdbUrl = `https://v3.sg.media-imdb.com/suggestion/${encodeURIComponent(slug[0] || 'x')}/${encodeURIComponent(q)}.json`;
      const resp = await fetch(imdbUrl);
      const data = await resp.json();
      const results = (data.d || [])
        .filter((m) => m.i && m.i.imageUrl && (!m.qid || m.qid === 'movie' || m.qid === 'tvMovie'))
        .slice(0, 6)
        .map((m) => ({
          source: 'IMDb',
          title: m.l || q,
          year: m.y ? String(m.y) : '',
          cast: m.s || '',
          genre: 'Feature Film',
          director: '',
          durationMin: 120,
          rating: 8.5,
          synopsis: `${m.l}${m.y ? ` (${m.y})` : ''}${m.s ? ` — Pemeran: ${m.s}.` : ''}`,
          posterUrl: m.i.imageUrl,
          backdropUrl: m.i.imageUrl
        }));
      return res.json({ results });
    } catch (err) {
      return res.status(502).json({ error: 'Gagal mencari data film eksternal.' });
    }
  });

  // ---------------- MOVIES CRUD ----------------
  router.get('/movies', (req, res) => {
    const rows = db
      .prepare(`
        SELECT m.*,
               (SELECT COUNT(*) FROM showtimes s WHERE s.movie_id = m.id) as showtime_count
        FROM movies m
        ORDER BY m.id DESC
      `)
      .all();
    res.json({ movies: rows });
  });

  router.post('/movies', (req, res) => {
    const {
      title,
      genre,
      durationMin,
      ageRating,
      rating,
      director,
      synopsis,
      posterUrl,
      backdropUrl,
      trailerUrl,
      status,
      isFeatured,
      price
    } = req.body || {};

    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const cleanGenre = typeof genre === 'string' && genre.trim() ? genre.trim() : 'Drama';
    const dur = Number(durationMin) || 120;
    const score = Number(rating) || 8.5;
    const mvStatus = status === 'coming_soon' ? 'coming_soon' : 'now_showing';
    const featured = isFeatured ? 1 : 0;

    if (cleanTitle.length < 2) {
      return res.status(400).json({ error: 'Judul film minimal 2 karakter.' });
    }

    const slug =
      cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') +
      '-' +
      Date.now().toString(36);

    const defaultPoster =
      posterUrl && String(posterUrl).trim()
        ? String(posterUrl).trim()
        : 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=600&q=80';
    const defaultBackdrop =
      backdropUrl && String(backdropUrl).trim()
        ? String(backdropUrl).trim()
        : 'https://images.unsplash.com/photo-1517604931442-7e0c8ed2963c?auto=format&fit=crop&w=1400&q=80';

    const todayStr = new Date().toISOString().slice(0, 10);

    db.exec('BEGIN IMMEDIATE');
    try {
      const mvInfo = db
        .prepare(`
          INSERT INTO movies (slug, title, genre, duration_min, age_rating, rating, synopsis, director, poster_url, backdrop_url, trailer_url, status, is_featured)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          slug,
          cleanTitle,
          cleanGenre,
          dur,
          ageRating || '13+',
          score,
          synopsis && String(synopsis).trim()
            ? String(synopsis).trim()
            : 'Film terbaru yang kini hadir di jaringan bioskop CinePass.',
          director && String(director).trim() ? String(director).trim() : 'Sutradara Tamu',
          defaultPoster,
          defaultBackdrop,
          trailerUrl && String(trailerUrl).trim() ? String(trailerUrl).trim() : '',
          mvStatus,
          featured
        );

      const movieId = Number(mvInfo.lastInsertRowid);
      if (price !== undefined && price !== null && Number(price) > 0) {
        const basePrice = Number(price);
        const insertSt = db.prepare(`
          INSERT INTO showtimes (movie_id, cinema_name, city, studio_name, format, show_date, show_time, price, rows_count, cols_count)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 6, 10)
        `);
        insertSt.run(movieId, 'CGV Grand Indonesia', 'Jakarta', 'Studio 1', '2D', todayStr, '19:00', basePrice);
        insertSt.run(
          movieId,
          'CGV Paris Van Java',
          'Bandung',
          'Regular 1',
          '2D',
          todayStr,
          '20:00',
          Math.max(45000, basePrice - 10000)
        );
      }

      const movie = db.prepare('SELECT * FROM movies WHERE id = ?').get(movieId);
      db.exec('COMMIT');
      return res.status(201).json({ movie });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch (_) {}
      return res.status(500).json({ error: 'Gagal menambahkan film baru.' });
    }
  });

  router.put('/movies/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM movies WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Film tidak ditemukan.' });
    }

    const {
      title,
      genre,
      durationMin,
      ageRating,
      rating,
      director,
      synopsis,
      posterUrl,
      backdropUrl,
      trailerUrl,
      status,
      isFeatured
    } = req.body || {};

    const cleanTitle = typeof title === 'string' && title.trim().length >= 2 ? title.trim() : existing.title;
    const cleanGenre = typeof genre === 'string' && genre.trim() ? genre.trim() : existing.genre;
    const dur = Number(durationMin) > 0 ? Number(durationMin) : existing.duration_min;
    const score = Number(rating) > 0 ? Number(rating) : existing.rating;
    const mvStatus =
      status === 'now_showing' || status === 'coming_soon' ? status : existing.status;
    const featured = isFeatured !== undefined ? (isFeatured ? 1 : 0) : existing.is_featured;

    db.prepare(`
      UPDATE movies
      SET title = ?, genre = ?, duration_min = ?, age_rating = ?, rating = ?,
          director = ?, synopsis = ?, poster_url = ?, backdrop_url = ?, trailer_url = ?, status = ?, is_featured = ?
      WHERE id = ?
    `).run(
      cleanTitle,
      cleanGenre,
      dur,
      ageRating || existing.age_rating,
      score,
      director && String(director).trim() ? String(director).trim() : existing.director,
      synopsis && String(synopsis).trim() ? String(synopsis).trim() : existing.synopsis,
      posterUrl && String(posterUrl).trim() ? String(posterUrl).trim() : existing.poster_url,
      backdropUrl && String(backdropUrl).trim() ? String(backdropUrl).trim() : existing.backdrop_url,
      trailerUrl !== undefined ? String(trailerUrl).trim() : existing.trailer_url,
      mvStatus,
      featured,
      id
    );

    const updated = db.prepare('SELECT * FROM movies WHERE id = ?').get(id);
    return res.json({ movie: updated });
  });

  router.delete('/movies/:id', (req, res) => {
    const id = Number(req.params.id);
    const info = db.prepare('DELETE FROM movies WHERE id = ?').run(id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Film tidak ditemukan.' });
    }
    return res.json({ ok: true });
  });

  // ---------------- SHOWTIMES CRUD ----------------
  router.get('/showtimes', (req, res) => {
    const rows = db
      .prepare(`
        SELECT s.*, m.title as movie_title,
               (
                 SELECT COUNT(*)
                 FROM booked_seats bs
                 JOIN bookings b ON bs.booking_id = b.id
                 WHERE bs.showtime_id = s.id AND b.status != 'CANCELLED'
               ) as booked_count
        FROM showtimes s
        JOIN movies m ON s.movie_id = m.id
        ORDER BY s.show_date DESC, s.show_time ASC
      `)
      .all();
    res.json({ showtimes: rows });
  });

  router.post('/showtimes', (req, res) => {
    const { movieId, cinemaName, city, studioName, format, showDate, showTime, price } = req.body || {};
    const mvId = Number(movieId);
    const numPrice = Number(price);

    if (
      !Number.isInteger(mvId) ||
      !cinemaName ||
      !city ||
      !studioName ||
      !format ||
      !showDate ||
      !showTime ||
      !Number.isFinite(numPrice) ||
      numPrice <= 0
    ) {
      return res.status(400).json({ error: 'Semua data jadwal tayang wajib diisi dengan benar.' });
    }

    const mv = db.prepare('SELECT id FROM movies WHERE id = ?').get(mvId);
    if (!mv) {
      return res.status(404).json({ error: 'Film tidak ditemukan.' });
    }

    const layout = getStudioLayout(format);
    const info = db
      .prepare(`
        INSERT INTO showtimes (movie_id, cinema_name, city, studio_name, format, show_date, show_time, price, rows_count, cols_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        mvId,
        String(cinemaName).trim(),
        String(city).trim(),
        String(studioName).trim(),
        layout.format,
        String(showDate).trim(),
        String(showTime).trim(),
        numPrice,
        layout.rowsCount,
        layout.colsCount
      );

    const created = db
      .prepare('SELECT s.*, m.title as movie_title FROM showtimes s JOIN movies m ON s.movie_id = m.id WHERE s.id = ?')
      .get(Number(info.lastInsertRowid));
    return res.status(201).json({ showtime: created });
  });

  router.put('/showtimes/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM showtimes WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Jadwal tayang tidak ditemukan.' });
    }

    const { movieId, cinemaName, city, studioName, format, showDate, showTime, price } = req.body || {};
    const mvId = Number(movieId) || existing.movie_id;
    const numPrice = Number(price) > 0 ? Number(price) : existing.price;

    const nextFormat = format ? String(format).trim() : existing.format;
    const layout = getStudioLayout(nextFormat);

    db.prepare(`
      UPDATE showtimes
      SET movie_id = ?, cinema_name = ?, city = ?, studio_name = ?, format = ?, show_date = ?, show_time = ?, price = ?, rows_count = ?, cols_count = ?
      WHERE id = ?
    `).run(
      mvId,
      cinemaName ? String(cinemaName).trim() : existing.cinema_name,
      city ? String(city).trim() : existing.city,
      studioName ? String(studioName).trim() : existing.studio_name,
      layout.format,
      showDate ? String(showDate).trim() : existing.show_date,
      showTime ? String(showTime).trim() : existing.show_time,
      numPrice,
      layout.rowsCount,
      layout.colsCount,
      id
    );

    const updated = db
      .prepare('SELECT s.*, m.title as movie_title FROM showtimes s JOIN movies m ON s.movie_id = m.id WHERE s.id = ?')
      .get(id);
    return res.json({ showtime: updated });
  });

  router.delete('/showtimes/:id', (req, res) => {
    const id = Number(req.params.id);
    const info = db.prepare('DELETE FROM showtimes WHERE id = ?').run(id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Jadwal tayang tidak ditemukan.' });
    }
    return res.json({ ok: true });
  });

  // ---------------- CONCESSIONS (F&B) CRUD ----------------
  router.get('/concessions', (req, res) => {
    const rows = db.prepare('SELECT * FROM concessions ORDER BY id DESC').all();
    res.json({ concessions: rows });
  });

  router.post('/concessions', (req, res) => {
    const { name, description, price, category, imageUrl } = req.body || {};
    const numPrice = Number(price);
    if (!name || String(name).trim().length < 2 || !Number.isFinite(numPrice) || numPrice <= 0) {
      return res.status(400).json({ error: 'Nama menu dan harga valid wajib diisi.' });
    }

    const defaultImg =
      imageUrl && String(imageUrl).trim()
        ? String(imageUrl).trim()
        : 'https://images.unsplash.com/photo-1585647347384-2593bc35786b?auto=format&fit=crop&w=300&q=80';

    const info = db
      .prepare('INSERT INTO concessions (name, description, price, category, image_url) VALUES (?, ?, ?, ?, ?)')
      .run(
        String(name).trim(),
        String(description || '').trim() || 'Paket F&B CinePass',
        numPrice,
        String(category || 'Combo').trim(),
        defaultImg
      );

    const item = db.prepare('SELECT * FROM concessions WHERE id = ?').get(Number(info.lastInsertRowid));
    return res.status(201).json({ concession: item });
  });

  router.put('/concessions/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM concessions WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Menu F&B tidak ditemukan.' });
    }

    const { name, description, price, category, imageUrl } = req.body || {};
    const numPrice = Number(price) > 0 ? Number(price) : existing.price;

    db.prepare('UPDATE concessions SET name = ?, description = ?, price = ?, category = ?, image_url = ? WHERE id = ?').run(
      name && String(name).trim() ? String(name).trim() : existing.name,
      description !== undefined ? String(description).trim() : existing.description,
      numPrice,
      category ? String(category).trim() : existing.category,
      imageUrl && String(imageUrl).trim() ? String(imageUrl).trim() : existing.image_url,
      id
    );

    const updated = db.prepare('SELECT * FROM concessions WHERE id = ?').get(id);
    return res.json({ concession: updated });
  });

  router.delete('/concessions/:id', (req, res) => {
    const id = Number(req.params.id);
    const info = db.prepare('DELETE FROM concessions WHERE id = ?').run(id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Menu F&B tidak ditemukan.' });
    }
    return res.json({ ok: true });
  });

  // ---------------- PROMOS CRUD ----------------
  router.get('/promos', (req, res) => {
    const rows = db.prepare('SELECT * FROM promos ORDER BY code ASC').all();
    res.json({ promos: rows });
  });

  router.post('/promos', (req, res) => {
    const { code, description, discountPercent, maxDiscount, minSubtotal, quota, active } = req.body || {};
    const cleanCode = String(code || '').trim().toUpperCase();
    const pct = Number(discountPercent);
    const maxD = Number(maxDiscount);
    const minS = Number(minSubtotal) || 0;
    const q = Number(quota) || 50;

    if (!cleanCode || cleanCode.length < 3 || !Number.isFinite(pct) || pct <= 0 || pct > 100 || !Number.isFinite(maxD) || maxD <= 0) {
      return res.status(400).json({ error: 'Kode promo, diskon (1-100%), dan maksimal diskon wajib diisi.' });
    }

    const exists = db.prepare('SELECT code FROM promos WHERE code = ?').get(cleanCode);
    if (exists) {
      return res.status(409).json({ error: 'Kode promo sudah ada.' });
    }

    db.prepare(`
      INSERT INTO promos (code, description, discount_percent, max_discount, min_subtotal, quota, used_count, active)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?)
    `).run(cleanCode, String(description || `Diskon ${pct}%`).trim(), pct, maxD, minS, q, active === false ? 0 : 1);

    const created = db.prepare('SELECT * FROM promos WHERE code = ?').get(cleanCode);
    return res.status(201).json({ promo: created });
  });

  router.put('/promos/:code', (req, res) => {
    const cleanCode = String(req.params.code || '').trim().toUpperCase();
    const existing = db.prepare('SELECT * FROM promos WHERE code = ?').get(cleanCode);
    if (!existing) {
      return res.status(404).json({ error: 'Kode promo tidak ditemukan.' });
    }

    const { description, discountPercent, maxDiscount, minSubtotal, quota, active } = req.body || {};
    db.prepare(`
      UPDATE promos
      SET description = ?, discount_percent = ?, max_discount = ?, min_subtotal = ?, quota = ?, active = ?
      WHERE code = ?
    `).run(
      description !== undefined ? String(description).trim() : existing.description,
      Number(discountPercent) > 0 ? Number(discountPercent) : existing.discount_percent,
      Number(maxDiscount) > 0 ? Number(maxDiscount) : existing.max_discount,
      minSubtotal !== undefined ? Number(minSubtotal) : existing.min_subtotal,
      Number(quota) > 0 ? Number(quota) : existing.quota,
      active !== undefined ? (active ? 1 : 0) : existing.active,
      cleanCode
    );

    const updated = db.prepare('SELECT * FROM promos WHERE code = ?').get(cleanCode);
    return res.json({ promo: updated });
  });

  router.delete('/promos/:code', (req, res) => {
    const cleanCode = String(req.params.code || '').trim().toUpperCase();
    const info = db.prepare('DELETE FROM promos WHERE code = ?').run(cleanCode);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Kode promo tidak ditemukan.' });
    }
    return res.json({ ok: true });
  });

  // ---------------- CHECK-IN ----------------
  router.post('/checkin', (req, res) => {
    const code = String((req.body && req.body.bookingCode) || '').trim().toUpperCase();
    if (!code) {
      return res.status(400).json({ error: 'Kode booking wajib diisi.' });
    }

    const selectSql = `
      SELECT b.*, u.name as buyer_name, u.email as buyer_email,
             s.cinema_name, s.city, s.studio_name, s.format, s.show_date, s.show_time,
             m.title as movie_title
      FROM bookings b
      JOIN users u ON b.user_id = u.id
      JOIN showtimes s ON b.showtime_id = s.id
      JOIN movies m ON s.movie_id = m.id
      WHERE b.booking_code = ?
    `;
    const row = db.prepare(selectSql).get(code);

    if (!row) {
      return res.status(404).json({ error: 'Kode booking tidak ditemukan.' });
    }

    const formatted = { ...row, seats: JSON.parse(row.seats_json) };

    if (row.status === 'USED') {
      return res.status(409).json({
        error: `Tiket sudah digunakan pada ${row.checked_in_at}.`,
        booking: formatted
      });
    }

    if (row.status !== 'PAID') {
      return res.status(400).json({
        error: `Tiket belum lunas atau sudah dibatalkan (Status: ${row.status}).`,
        booking: formatted
      });
    }

    const checkedInAt = new Date().toISOString();
    db.prepare("UPDATE bookings SET status = 'USED', checked_in_at = ? WHERE id = ?").run(
      checkedInAt,
      row.id
    );

    const updated = db.prepare(selectSql).get(code);
    return res.json({
      ok: true,
      booking: { ...updated, seats: JSON.parse(updated.seats_json) }
    });
  });

  return router;
}

module.exports = { createAdminRouter };
