const crypto = require('crypto');
const { createDatabase } = require('./database');
const { getStudioLayout } = require('../utils/studioFormats');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function seedDatabase(db) {
  const movieCount = db.prepare('SELECT COUNT(*) as count FROM movies').get().count;
  if (movieCount > 0) {
    return;
  }

  const today = new Date();
  const formatDateOffset = (days) => {
    const d = new Date(today.getTime() + days * 86400000);
    return d.toISOString().slice(0, 10);
  };
  const d0 = formatDateOffset(0);
  const d1 = formatDateOffset(1);
  const d2 = formatDateOffset(2);

  const demoCred = hashPassword('demo1234');
  const adminCred = hashPassword('admin1234');

  db.exec('BEGIN IMMEDIATE');
  try {
    const userRes = db
      .prepare('INSERT INTO users (name, email, password_hash, salt, role) VALUES (?, ?, ?, ?, ?)')
      .run('Arya Pratama', 'demo@cinepass.id', demoCred.hash, demoCred.salt, 'user');
    const demoUserId = Number(userRes.lastInsertRowid);

    db.prepare('INSERT INTO users (name, email, password_hash, salt, role) VALUES (?, ?, ?, ?, ?)')
      .run('CinePass Ops Admin', 'admin@cinepass.id', adminCred.hash, adminCred.salt, 'admin');

    // Seed F&B Concessions
    const insertConcession = db.prepare(`
      INSERT INTO concessions (name, description, price, category, image_url)
      VALUES (@name, @description, @price, @category, @image_url)
    `);
    const concessions = [
      {
        name: 'Caramel Popcorn Combo',
        description: 'Large Caramel Popcorn + 2 Iced Coca-Cola',
        price: 65000,
        category: 'Combo',
        image_url: 'https://images.unsplash.com/photo-1585647347384-2593bc35786b?auto=format&fit=crop&w=300&q=80'
      },
      {
        name: 'Salty Popcorn Large',
        description: 'Popcorn gurih klasik ukuran Jumbo',
        price: 48000,
        category: 'Snack',
        image_url: 'https://images.unsplash.com/photo-1578849278619-e73505e9610f?auto=format&fit=crop&w=300&q=80'
      },
      {
        name: 'Nachos Cheese & Soda',
        description: 'Crispy Nachos saus keju hangat + Lemon Tea',
        price: 55000,
        category: 'Snack',
        image_url: 'https://images.unsplash.com/photo-1513456852971-30c0b8199d4d?auto=format&fit=crop&w=300&q=80'
      },
      {
        name: 'Couple Premiere Pack',
        description: '1 Jumbo Mix Popcorn + 2 Mineral Water + 2 Crispy Chicken Bites',
        price: 110000,
        category: 'Combo',
        image_url: 'https://images.unsplash.com/photo-1505686994434-e3cc5abf1330?auto=format&fit=crop&w=300&q=80'
      }
    ];
    for (const c of concessions) insertConcession.run(c);

    // Seed Promo Vouchers
    const insertPromo = db.prepare(`
      INSERT INTO promos (code, description, discount_percent, max_discount, min_subtotal, quota, used_count, active)
      VALUES (@code, @description, @discount_percent, @max_discount, @min_subtotal, @quota, 0, 1)
    `);
    insertPromo.run({
      code: 'CINEPASS20',
      description: 'Diskon 20% hingga Rp 40.000 (Min. tiket Rp 50.000)',
      discount_percent: 20,
      max_discount: 40000,
      min_subtotal: 50000,
      quota: 100
    });
    insertPromo.run({
      code: 'WAR50',
      description: 'Flash Promo 50% hingga Rp 75.000 (Min. tiket Rp 100.000)',
      discount_percent: 50,
      max_discount: 75000,
      min_subtotal: 100000,
      quota: 50
    });

    const insertMovie = db.prepare(`
      INSERT INTO movies (slug, title, genre, duration_min, age_rating, rating, synopsis, director, poster_url, backdrop_url, trailer_url, status, is_featured)
      VALUES (@slug, @title, @genre, @duration_min, @age_rating, @rating, @synopsis, @director, @poster_url, @backdrop_url, @trailer_url, @status, @is_featured)
    `);

    const insertShowtime = db.prepare(`
      INSERT INTO showtimes (movie_id, cinema_name, city, studio_name, format, show_date, show_time, price, rows_count, cols_count)
      VALUES (@movie_id, @cinema_name, @city, @studio_name, @format, @show_date, @show_time, @price, @rows_count, @cols_count)
    `);

    const moviesData = [
      {
        slug: 'dune-part-two-imax',
        title: 'Dune: Part Two',
        genre: 'Sci-Fi, Adventure',
        duration_min: 166,
        age_rating: '13+',
        rating: 8.9,
        director: 'Denis Villeneuve',
        synopsis: 'Paul Atreides bersatu dengan Chani dan bangsa Fremen untuk menuntut balas terhadap para konspirator yang menghancurkan keluarganya di gurun Arrakis.',
        poster_url: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=600&q=80',
        backdrop_url: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1400&q=80',
        trailer_url: 'https://www.youtube.com/watch?v=Way9Dexny3w',
        status: 'now_showing',
        is_featured: 1,
        showtimes: [
          { cinema_name: 'CGV Grand Indonesia', city: 'Jakarta', studio_name: 'IMAX 1', format: 'IMAX', show_date: d0, show_time: '14:00', price: 115000 },
          { cinema_name: 'CGV Grand Indonesia', city: 'Jakarta', studio_name: 'IMAX 1', format: 'IMAX', show_date: d0, show_time: '17:15', price: 115000 },
          { cinema_name: 'CGV Grand Indonesia', city: 'Jakarta', studio_name: 'IMAX 1', format: 'IMAX', show_date: d0, show_time: '20:30', price: 125000 },
          { cinema_name: 'XXI Senayan City', city: 'Jakarta', studio_name: 'The Premiere 2', format: 'Premiere', show_date: d0, show_time: '19:00', price: 175000 },
          { cinema_name: 'XXI Senayan City', city: 'Jakarta', studio_name: 'Studio 1', format: '2D', show_date: d1, show_time: '15:30', price: 65000 },
          { cinema_name: 'CGV Paris Van Java', city: 'Bandung', studio_name: '4DX Studio', format: '4DX', show_date: d0, show_time: '16:45', price: 110000 },
          { cinema_name: 'CGV Paris Van Java', city: 'Bandung', studio_name: 'Regular 3', format: '2D', show_date: d1, show_time: '19:45', price: 55000 }
        ]
      },
      {
        slug: 'agak-laen',
        title: 'Agak Laen',
        genre: 'Comedy, Horror',
        duration_min: 119,
        age_rating: '13+',
        rating: 8.6,
        director: 'Muhadkly Acho',
        synopsis: 'Empat sekawan penjaga rumah hantu pasar malam mendadak panik saat wahana mereka justru memakan korban jiwa, memaksa mereka menyembunyikan rahasia demi menyelamatkan bisnis.',
        poster_url: 'https://images.unsplash.com/photo-1517604931442-7e0c8ed2963c?auto=format&fit=crop&w=600&q=80',
        backdrop_url: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=1400&q=80',
        trailer_url: 'https://www.youtube.com/watch?v=0YLSPyGA4h0',
        status: 'now_showing',
        is_featured: 1,
        showtimes: [
          { cinema_name: 'XXI Senayan City', city: 'Jakarta', studio_name: 'Studio 3', format: '2D', show_date: d0, show_time: '13:30', price: 60000 },
          { cinema_name: 'XXI Senayan City', city: 'Jakarta', studio_name: 'Studio 3', format: '2D', show_date: d0, show_time: '18:45', price: 65000 },
          { cinema_name: 'CGV Grand Indonesia', city: 'Jakarta', studio_name: 'Velvet 1', format: 'Premiere', show_date: d1, show_time: '19:30', price: 160000 },
          { cinema_name: 'CGV Paris Van Java', city: 'Bandung', studio_name: 'Regular 2', format: '2D', show_date: d0, show_time: '20:00', price: 50000 }
        ]
      },
      {
        slug: 'siksa-kubur',
        title: 'Siksa Kubur',
        genre: 'Horror, Thriller',
        duration_min: 117,
        age_rating: '17+',
        rating: 8.3,
        director: 'Joko Anwar',
        synopsis: 'Setelah kehilangan kedua orang tuanya dalam tragedi bom bunuh diri, Sita bertekad membuktikan bahwa siksa kubur tidak nyata dengan masuk ke liang lahat orang paling berdosa.',
        poster_url: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?auto=format&fit=crop&w=600&q=80',
        backdrop_url: 'https://images.unsplash.com/photo-1514306191717-452ec28c7814?auto=format&fit=crop&w=1400&q=80',
        trailer_url: 'https://www.youtube.com/watch?v=F5n5j3y7B_I',
        status: 'now_showing',
        is_featured: 1,
        showtimes: [
          { cinema_name: 'CGV Grand Indonesia', city: 'Jakarta', studio_name: 'Studio 4', format: '2D', show_date: d0, show_time: '15:15', price: 60000 },
          { cinema_name: 'CGV Grand Indonesia', city: 'Jakarta', studio_name: '4DX 2', format: '4DX', show_date: d0, show_time: '19:45', price: 115000 },
          { cinema_name: 'XXI Senayan City', city: 'Jakarta', studio_name: 'Studio 2', format: '2D', show_date: d1, show_time: '21:00', price: 65000 },
          { cinema_name: 'CGV Paris Van Java', city: 'Bandung', studio_name: 'Regular 1', format: '2D', show_date: d0, show_time: '18:15', price: 55000 }
        ]
      },
      {
        slug: '13-bom-di-jakarta',
        title: '13 Bom di Jakarta',
        genre: 'Action, Thriller',
        duration_min: 144,
        age_rating: '17+',
        rating: 8.1,
        director: 'Angga Dwimas Sasongko',
        synopsis: 'Badan Kontra Terorisme Indonesia berpacu dengan waktu ketika jaringan teroris mengancam meledakkan 13 bom di titik vital ibu kota setiap delapan jam sekali.',
        poster_url: 'https://images.unsplash.com/photo-1514565131-fce0801e5785?auto=format&fit=crop&w=600&q=80',
        backdrop_url: 'https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?auto=format&fit=crop&w=1400&q=80',
        trailer_url: 'https://www.youtube.com/watch?v=bM_5yZ6X2rY',
        status: 'now_showing',
        is_featured: 0,
        showtimes: [
          { cinema_name: 'XXI Senayan City', city: 'Jakarta', studio_name: 'The Premiere 1', format: 'Premiere', show_date: d0, show_time: '16:30', price: 165000 },
          { cinema_name: 'XXI Senayan City', city: 'Jakarta', studio_name: 'Studio 4', format: '2D', show_date: d0, show_time: '20:15', price: 65000 },
          { cinema_name: 'CGV Paris Van Java', city: 'Bandung', studio_name: 'Regular 4', format: '2D', show_date: d0, show_time: '17:30', price: 55000 }
        ]
      },
      {
        slug: 'jatuh-cinta-seperti-di-film-film',
        title: 'Jatuh Cinta Seperti di Film-Film',
        genre: 'Romance, Drama',
        duration_min: 118,
        age_rating: '13+',
        rating: 8.8,
        director: 'Yandy Laurens',
        synopsis: 'Seorang penulis skenario diam-diam menuangkan kisah cintanya bersama sahabat lama yang baru saja berduka ke dalam naskah film layar lebar.',
        poster_url: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=600&q=80',
        backdrop_url: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1400&q=80',
        trailer_url: 'https://www.youtube.com/watch?v=6v8t1K7vN2w',
        status: 'now_showing',
        is_featured: 0,
        showtimes: [
          { cinema_name: 'CGV Grand Indonesia', city: 'Jakarta', studio_name: 'Studio 2', format: '2D', show_date: d0, show_time: '13:15', price: 60000 },
          { cinema_name: 'CGV Grand Indonesia', city: 'Jakarta', studio_name: 'Studio 2', format: '2D', show_date: d2, show_time: '19:00', price: 65000 },
          { cinema_name: 'CGV Paris Van Java', city: 'Bandung', studio_name: 'Regular 2', format: '2D', show_date: d1, show_time: '16:30', price: 50000 }
        ]
      },
      {
        slug: 'avengers-doomsday',
        title: 'Avengers: Doomsday',
        genre: 'Action, Sci-Fi',
        duration_min: 155,
        age_rating: '13+',
        rating: 9.0,
        director: 'Anthony & Joe Russo',
        synopsis: 'Para pahlawan multiverse bersatu kembali menghadapi ancaman Doctor Doom yang berambisi menyatukan garis waktu yang runtuh.',
        poster_url: 'https://images.unsplash.com/photo-1511919884226-fd3cad34687c?auto=format&fit=crop&w=600&q=80',
        backdrop_url: 'https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=1400&q=80',
        trailer_url: 'https://www.youtube.com/watch?v=Way9Dexny3w',
        status: 'coming_soon',
        is_featured: 1,
        showtimes: [
          { cinema_name: 'CGV Grand Indonesia', city: 'Jakarta', studio_name: 'IMAX 1', format: 'IMAX', show_date: d2, show_time: '19:30', price: 125000 },
          { cinema_name: 'CGV Paris Van Java', city: 'Bandung', studio_name: '4DX Studio', format: '4DX', show_date: d2, show_time: '20:15', price: 115000 }
        ]
      },
      {
        slug: 'dune-part-three',
        title: 'Dune: Part Three',
        genre: 'Sci-Fi, Drama',
        duration_min: 160,
        age_rating: '13+',
        rating: 8.9,
        director: 'Denis Villeneuve',
        synopsis: 'Babak penutup trilogi Arrakis yang mengisahkan konsekuensi kekuasaan Paul Muad\'Dib sebagai kaisar galaksi.',
        poster_url: 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=600&q=80',
        backdrop_url: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1400&q=80',
        trailer_url: 'https://www.youtube.com/watch?v=Way9Dexny3w',
        status: 'coming_soon',
        is_featured: 0,
        showtimes: [
          { cinema_name: 'XXI Senayan City', city: 'Jakarta', studio_name: 'The Premiere 1', format: 'Premiere', show_date: d2, show_time: '18:30', price: 175000 },
          { cinema_name: 'CGV Grand Indonesia', city: 'Jakarta', studio_name: 'IMAX 1', format: 'IMAX', show_date: d2, show_time: '21:15', price: 125000 }
        ]
      },
      {
        slug: 'pengabdi-setan-3',
        title: 'Pengabdi Setan 3',
        genre: 'Horror, Mystery',
        duration_min: 125,
        age_rating: '17+',
        rating: 8.7,
        director: 'Joko Anwar',
        synopsis: 'Kelanjutan misteri sekte pemujaan di rumah susun tua yang menguak asal-usul Ibu dan kutukan keluarga Rini.',
        poster_url: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?auto=format&fit=crop&w=600&q=80',
        backdrop_url: 'https://images.unsplash.com/photo-1514306191717-452ec28c7814?auto=format&fit=crop&w=1400&q=80',
        trailer_url: 'https://www.youtube.com/watch?v=F5n5j3y7B_I',
        status: 'coming_soon',
        is_featured: 0,
        showtimes: [
          { cinema_name: 'CGV Grand Indonesia', city: 'Jakarta', studio_name: 'IMAX 1', format: 'IMAX', show_date: d2, show_time: '20:00', price: 115000 },
          { cinema_name: 'CGV Paris Van Java', city: 'Bandung', studio_name: 'Regular 1', format: '2D', show_date: d2, show_time: '19:15', price: 55000 }
        ]
      }
    ];

    const insertPreBooking = db.prepare(`
      INSERT INTO bookings (booking_code, user_id, showtime_id, seats_json, seat_count, subtotal, admin_fee, total_price, payment_method, payment_ref, status, expires_at, paid_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'QRIS', ?, 'PAID', datetime('now', '+10 minutes'), datetime('now'))
    `);
    const insertPreSeat = db.prepare(`
      INSERT INTO booked_seats (showtime_id, seat_code, booking_id) VALUES (?, ?, ?)
    `);

    const occupiedByFormat = {
      IMAX: ['D6', 'D7', 'D8', 'E7', 'E8', 'F6', 'F7'],
      '4DX': ['C5', 'C6', 'D5', 'D6', 'D7', 'D8'],
      Premiere: ['B3', 'B4', 'C3', 'C4'],
      '2D': ['C4', 'C5', 'D5', 'D6']
    };

    for (const mv of moviesData) {
      const { showtimes, ...movieFields } = mv;
      const mvInfo = insertMovie.run(movieFields);
      const movieId = Number(mvInfo.lastInsertRowid);

      for (const st of showtimes) {
        const layout = getStudioLayout(st.format);
        const stInfo = insertShowtime.run({
          movie_id: movieId,
          ...st,
          rows_count: layout.rowsCount,
          cols_count: layout.colsCount
        });
        const showtimeId = Number(stInfo.lastInsertRowid);

        const sampleSeats = occupiedByFormat[layout.format] || occupiedByFormat['2D'];
        const code = 'CP-' + crypto.randomBytes(4).toString('hex').toUpperCase();
        const subtotal = st.price * sampleSeats.length;
        const adminFee = 4000 * sampleSeats.length;
        const bInfo = insertPreBooking.run(
          code,
          demoUserId,
          showtimeId,
          JSON.stringify(sampleSeats),
          sampleSeats.length,
          subtotal,
          adminFee,
          subtotal + adminFee,
          'PAY-' + crypto.randomBytes(4).toString('hex').toUpperCase()
        );
        const bookingId = Number(bInfo.lastInsertRowid);
        for (const seat of sampleSeats) {
          insertPreSeat.run(showtimeId, seat, bookingId);
        }
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

if (require.main === module) {
  const db = createDatabase();
  seedDatabase(db);
  console.log('CinePass database seeded successfully.');
  db.close();
}

module.exports = { seedDatabase, hashPassword };
