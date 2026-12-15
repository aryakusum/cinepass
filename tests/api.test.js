const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const request = require('supertest');
const { createDatabase } = require('../src/db/database');
const { seedDatabase } = require('../src/db/seed');
const { createApp } = require('../src/app');
const { verifyNotificationSignature } = require('../src/services/midtrans');
const { releaseExpiredBookings } = require('../src/services/sweeper');

describe('CinePass Cinema Booking & Payment Gateway API', () => {
  let db;
  let app;
  let authToken;
  let firstShowtimeId;

  before(() => {
    db = createDatabase(':memory:');
    seedDatabase(db);
    app = createApp(db);
  });

  after(() => {
    db.close();
  });

  it('GET /api/health returns 200 OK', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.database, 'connected');
  });

  it('Auth: register, login, invalid password -> 401, and GET /api/auth/me', async () => {
    const regRes = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Budi Santoso', email: 'budi@cinepass.id', password: 'password123' });
    assert.equal(regRes.status, 201);
    assert.ok(regRes.body.token);
    assert.equal(regRes.body.user.email, 'budi@cinepass.id');

    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'budi@cinepass.id', password: 'wrongpassword' });
    assert.equal(badLogin.status, 401);

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'budi@cinepass.id', password: 'password123' });
    assert.equal(loginRes.status, 200);
    authToken = loginRes.body.token;

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${authToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.name, 'Budi Santoso');
  });

  it('Movies & Showtimes: GET /api/movies, /api/movies/:id, /api/showtimes/:id/seats', async () => {
    const listRes = await request(app).get('/api/movies');
    assert.equal(listRes.status, 200);
    assert.ok(listRes.body.movies.length >= 6);

    const movieId = listRes.body.movies[0].id;
    const detailRes = await request(app).get(`/api/movies/${movieId}`);
    assert.equal(detailRes.status, 200);
    assert.ok(detailRes.body.movie.showtimes.length > 0);

    firstShowtimeId = detailRes.body.movie.showtimes[0].id;
    const seatRes = await request(app).get(`/api/showtimes/${firstShowtimeId}/seats`);
    assert.equal(seatRes.status, 200);
    assert.ok(Array.isArray(seatRes.body.occupiedSeats));
  });

  it('Bookings & Payment Gateway: create booking, block double-booking (409), pay (PAID), and cancel releases seats', async () => {
    // 1. Create booking for F1, F2
    const createRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ showtimeId: firstShowtimeId, seats: ['F1', 'F2'] });

    assert.equal(createRes.status, 201);
    const booking = createRes.body.booking;
    assert.ok(booking.booking_code.startsWith('CP-'));
    assert.equal(booking.status, 'PENDING_PAYMENT');
    assert.deepEqual(booking.seats, ['F1', 'F2']);

    // 2. Double-booking F2 must fail with 409
    const conflictRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ showtimeId: firstShowtimeId, seats: ['F2', 'F3'] });
    assert.equal(conflictRes.status, 409);

    // 3. Pay booking via Payment Gateway
    const payRes = await request(app)
      .post(`/api/bookings/${booking.booking_code}/pay`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ paymentMethod: 'QRIS' });
    assert.equal(payRes.status, 200);
    assert.equal(payRes.body.booking.status, 'PAID');
    assert.ok(payRes.body.booking.payment_ref.startsWith('PAY-'));

    // 4. Create another booking on F4 and cancel it -> must release F4
    const tempBookingRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ showtimeId: firstShowtimeId, seats: ['F4'] });
    assert.equal(tempBookingRes.status, 201);
    const tempCode = tempBookingRes.body.booking.booking_code;

    const cancelRes = await request(app)
      .post(`/api/bookings/${tempCode}/cancel`)
      .set('Authorization', `Bearer ${authToken}`);
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.booking.status, 'CANCELLED');

    // F4 should now be available again
    const seatsAfterCancel = await request(app).get(`/api/showtimes/${firstShowtimeId}/seats`);
    assert.ok(!seatsAfterCancel.body.occupiedSeats.includes('F4'));

    // 5. GET /api/bookings/my returns user's bookings
    const myRes = await request(app)
      .get('/api/bookings/my')
      .set('Authorization', `Bearer ${authToken}`);
    assert.equal(myRes.status, 200);
    assert.ok(myRes.body.bookings.length >= 2);
  });

  it('Midtrans Snap & Webhook: config, sandbox token, SHA-512 signature, settlement, and expire release', async () => {
    const cfgRes = await request(app).get('/api/payments/midtrans/config');
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.body.configured, false);
    assert.ok(cfgRes.body.snapJsUrl.includes('midtrans.com'));

    // Create pending booking on E1, E2
    const b1Res = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ showtimeId: firstShowtimeId, seats: ['E1', 'E2'] });
    assert.equal(b1Res.status, 201);
    const code1 = b1Res.body.booking.booking_code;

    // Request Snap token in sandbox_simulator mode
    const tokenRes = await request(app)
      .post(`/api/payments/midtrans/token/${code1}`)
      .set('Authorization', `Bearer ${authToken}`);
    assert.equal(tokenRes.status, 200);
    assert.equal(tokenRes.body.mode, 'sandbox_simulator');

    // Verify SHA-512 signature helper
    const testServerKey = 'SB-Mid-server-TestKey123';
    const rawSig = `${code1}200${b1Res.body.booking.total_price}${testServerKey}`;
    const validSig = crypto.createHash('sha512').update(rawSig).digest('hex');
    assert.equal(
      verifyNotificationSignature(
        {
          order_id: code1,
          status_code: '200',
          gross_amount: String(b1Res.body.booking.total_price),
          signature_key: validSig
        },
        testServerKey
      ),
      true
    );

    // Webhook settlement marks booking PAID
    const settleRes = await request(app)
      .post('/api/payments/midtrans/notification')
      .send({
        order_id: code1,
        status_code: '200',
        gross_amount: String(b1Res.body.booking.total_price),
        transaction_status: 'settlement',
        payment_type: 'qris',
        transaction_id: 'MT-TEST-999'
      });
    assert.equal(settleRes.status, 200);

    const settledCheck = await request(app).get(`/api/bookings/${code1}`);
    assert.equal(settledCheck.body.booking.status, 'PAID');
    assert.equal(settledCheck.body.booking.payment_method, 'QRIS');

    // Create another booking on E3 and expire it via webhook -> releases E3
    const b2Res = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ showtimeId: firstShowtimeId, seats: ['E3'] });
    const code2 = b2Res.body.booking.booking_code;

    const expireRes = await request(app)
      .post('/api/payments/midtrans/notification')
      .send({
        order_id: code2,
        status_code: '202',
        gross_amount: String(b2Res.body.booking.total_price),
        transaction_status: 'expire'
      });
    assert.equal(expireRes.status, 200);

    const seatsAfterExpire = await request(app).get(`/api/showtimes/${firstShowtimeId}/seats`);
    assert.ok(!seatsAfterExpire.body.occupiedSeats.includes('E3'));
  });

  it('Concessions, Promo Code, Sweeper, and Admin Check-In/CMS flow', async () => {
    const concRes = await request(app).get('/api/concessions');
    assert.equal(concRes.status, 200);
    assert.ok(concRes.body.concessions.length >= 4);
    const firstAddon = concRes.body.concessions[0];

    const promoRes = await request(app)
      .post('/api/promos/validate')
      .send({ code: 'CINEPASS20', subtotal: 100000 });
    assert.equal(promoRes.status, 200);
    assert.equal(promoRes.body.discountAmount, 20000);

    // Book A5 with 1 addon + CINEPASS20 promo
    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        showtimeId: firstShowtimeId,
        seats: ['A5'],
        addons: [{ id: firstAddon.id, qty: 1 }],
        promoCode: 'CINEPASS20'
      });
    assert.equal(bookRes.status, 201);
    const bk = bookRes.body.booking;
    assert.equal(bk.addons_total, firstAddon.price);
    assert.ok(bk.discount_amount > 0);
    assert.equal(bk.total_price, bk.subtotal + bk.admin_fee + bk.addons_total - bk.discount_amount);

    // Pay booking so it can be checked in
    const payRes = await request(app)
      .post(`/api/bookings/${bk.booking_code}/pay`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ paymentMethod: 'QRIS' });
    assert.equal(payRes.status, 200);

    // Test Sweeper on an expired PENDING_PAYMENT booking on A6
    const expRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ showtimeId: firstShowtimeId, seats: ['A6'] });
    assert.equal(expRes.status, 201);
    db.prepare("UPDATE bookings SET expires_at = '2020-01-01T00:00:00.000Z' WHERE booking_code = ?").run(
      expRes.body.booking.booking_code
    );
    const releasedCount = releaseExpiredBookings(db);
    assert.equal(releasedCount, 1);
    const seatsAfterSweep = await request(app).get(`/api/showtimes/${firstShowtimeId}/seats`);
    assert.ok(!seatsAfterSweep.body.occupiedSeats.includes('A6'));

    // Admin login & endpoints
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@cinepass.id', password: 'admin1234' });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.body.token;
    assert.equal(adminLogin.body.user.role, 'admin');

    const metricsRes = await request(app)
      .get('/api/admin/metrics')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(metricsRes.status, 200);
    assert.ok(metricsRes.body.business.totalMovies >= 6);

    // Check-in PAID ticket -> USED
    const checkin1 = await request(app)
      .post('/api/admin/checkin')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bookingCode: bk.booking_code });
    assert.equal(checkin1.status, 200);
    assert.equal(checkin1.body.booking.status, 'USED');

    // Second check-in must fail with 409
    const checkin2 = await request(app)
      .post('/api/admin/checkin')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bookingCode: bk.booking_code });
    assert.equal(checkin2.status, 409);

    // Admin CMS add movie
    const addMv = await request(app)
      .post('/api/admin/movies')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Test Premiere Movie', genre: 'Action', durationMin: 110, price: 60000 });
    assert.equal(addMv.status, 201);
    assert.equal(addMv.body.movie.title, 'Test Premiere Movie');
    const newMvId = addMv.body.movie.id;

    // Movies GET / PUT / DELETE
    const listMv = await request(app).get('/api/admin/movies').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(listMv.status, 200);
    const updMv = await request(app)
      .put(`/api/admin/movies/${newMvId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Test Premiere Updated', status: 'coming_soon' });
    assert.equal(updMv.status, 200);
    assert.equal(updMv.body.movie.title, 'Test Premiere Updated');

    // Showtimes POST / GET / PUT / DELETE
    const addSt = await request(app)
      .post('/api/admin/showtimes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        movieId: newMvId,
        cinemaName: 'CGV Grand Indonesia',
        city: 'Jakarta',
        studioName: 'IMAX 1',
        format: 'IMAX',
        showDate: '2026-12-25',
        showTime: '20:00',
        price: 115000
      });
    assert.equal(addSt.status, 201);
    const stId = addSt.body.showtime.id;
    const updSt = await request(app)
      .put(`/api/admin/showtimes/${stId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 120000 });
    assert.equal(updSt.status, 200);
    assert.equal(updSt.body.showtime.price, 120000);
    const delSt = await request(app).delete(`/api/admin/showtimes/${stId}`).set('Authorization', `Bearer ${adminToken}`);
    assert.equal(delSt.status, 200);
    const delMv = await request(app).delete(`/api/admin/movies/${newMvId}`).set('Authorization', `Bearer ${adminToken}`);
    assert.equal(delMv.status, 200);

    // Concessions POST / PUT / DELETE
    const addCn = await request(app)
      .post('/api/admin/concessions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Truffle Fries', category: 'Snack', price: 42000, description: 'Crispy fries' });
    assert.equal(addCn.status, 201);
    const cnId = addCn.body.concession.id;
    const updCn = await request(app)
      .put(`/api/admin/concessions/${cnId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 45000 });
    assert.equal(updCn.status, 200);
    assert.equal(updCn.body.concession.price, 45000);
    const delCn = await request(app).delete(`/api/admin/concessions/${cnId}`).set('Authorization', `Bearer ${adminToken}`);
    assert.equal(delCn.status, 200);

    // Promos POST / PUT / DELETE
    const addPr = await request(app)
      .post('/api/admin/promos')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'TEST30', description: 'Test 30%', discountPercent: 30, maxDiscount: 50000, minSubtotal: 50000, quota: 20 });
    assert.equal(addPr.status, 201);
    const updPr = await request(app)
      .put('/api/admin/promos/TEST30')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ active: false });
    assert.equal(updPr.status, 200);
    assert.equal(updPr.body.promo.active, 0);
    const delPr = await request(app).delete('/api/admin/promos/TEST30').set('Authorization', `Bearer ${adminToken}`);
    assert.equal(delPr.status, 200);
  });

  it('Studio format layouts: IMAX allows H14 (8x14) and Premiere rejects E1 (4x6)', async () => {
    // firstShowtimeId is IMAX (8x14)
    const imaxSeats = await request(app).get(`/api/showtimes/${firstShowtimeId}/seats`);
    assert.equal(imaxSeats.body.showtime.rows_count, 8);
    assert.equal(imaxSeats.body.showtime.cols_count, 14);

    const bookH14 = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ showtimeId: firstShowtimeId, seats: ['H14'] });
    assert.equal(bookH14.status, 201);

    // Find a Premiere showtime (4x6)
    const mvDetail = await request(app).get('/api/movies/1');
    const premiereSt = mvDetail.body.movie.showtimes.find((s) => s.format === 'Premiere');
    assert.ok(premiereSt);
    assert.equal(premiereSt.rows_count, 4);
    assert.equal(premiereSt.cols_count, 6);

    const badSeat = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ showtimeId: premiereSt.id, seats: ['E1'] });
    assert.equal(badSeat.status, 400);

    // Movie lookup validation (short query -> 400)
    const adminRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@cinepass.id', password: 'admin1234' });
    const badLookup = await request(app)
      .get('/api/admin/movies/lookup?q=a')
      .set('Authorization', `Bearer ${adminRes.body.token}`);
    assert.equal(badLookup.status, 400);
  });
});
