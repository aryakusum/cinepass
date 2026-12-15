const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

function createDatabase(
  dbPath = process.env.DB_PATH || path.join(__dirname, '..', '..', 'ticketwar.db')
) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('user', 'admin')) DEFAULT 'user',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS movies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      genre TEXT NOT NULL,
      duration_min INTEGER NOT NULL,
      age_rating TEXT NOT NULL,
      rating REAL NOT NULL,
      synopsis TEXT NOT NULL,
      director TEXT NOT NULL,
      poster_url TEXT NOT NULL,
      backdrop_url TEXT NOT NULL,
      trailer_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('now_showing', 'coming_soon')) DEFAULT 'now_showing',
      is_featured INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS showtimes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      movie_id INTEGER NOT NULL,
      cinema_name TEXT NOT NULL,
      city TEXT NOT NULL,
      studio_name TEXT NOT NULL,
      format TEXT NOT NULL,
      show_date TEXT NOT NULL,
      show_time TEXT NOT NULL,
      price INTEGER NOT NULL,
      rows_count INTEGER NOT NULL DEFAULT 6,
      cols_count INTEGER NOT NULL DEFAULT 10,
      FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS concessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      price INTEGER NOT NULL,
      category TEXT NOT NULL,
      image_url TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS promos (
      code TEXT PRIMARY KEY,
      description TEXT NOT NULL,
      discount_percent INTEGER NOT NULL,
      max_discount INTEGER NOT NULL,
      min_subtotal INTEGER NOT NULL DEFAULT 0,
      quota INTEGER NOT NULL,
      used_count INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_code TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL,
      showtime_id INTEGER NOT NULL,
      seats_json TEXT NOT NULL,
      seat_count INTEGER NOT NULL,
      subtotal INTEGER NOT NULL,
      admin_fee INTEGER NOT NULL,
      addons_json TEXT NOT NULL DEFAULT '[]',
      addons_total INTEGER NOT NULL DEFAULT 0,
      promo_code TEXT,
      discount_amount INTEGER NOT NULL DEFAULT 0,
      total_price INTEGER NOT NULL,
      payment_method TEXT,
      payment_ref TEXT,
      snap_token TEXT,
      snap_redirect_url TEXT,
      status TEXT NOT NULL CHECK(status IN ('PENDING_PAYMENT', 'PAID', 'USED', 'CANCELLED')) DEFAULT 'PENDING_PAYMENT',
      expires_at TEXT NOT NULL,
      paid_at TEXT,
      checked_in_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (showtime_id) REFERENCES showtimes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS booked_seats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      showtime_id INTEGER NOT NULL,
      seat_code TEXT NOT NULL,
      booking_id INTEGER NOT NULL,
      FOREIGN KEY (showtime_id) REFERENCES showtimes(id) ON DELETE CASCADE,
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
      UNIQUE(showtime_id, seat_code)
    );
  `);

  return db;
}

module.exports = { createDatabase };
