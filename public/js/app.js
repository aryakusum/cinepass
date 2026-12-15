import { CinemaSeat3D } from '/js/seat3d.js';
import { CineMotion } from '/js/motion.js';

const state = {
  token: localStorage.getItem('cinepass_token') || null,
  user: null,
  movies: [],
  featuredMovies: [],
  heroIndex: 0,
  heroTimer: null,
  city: 'all',
  status: 'now_showing',
  formatFilter: 'all',
  query: '',
  currentMovie: null,
  selectedDate: null,
  currentShowtime: null,
  occupiedSeats: [],
  selectedSeats: [],
  concessions: [],
  selectedAddons: {},
  appliedPromo: null,
  seatStream: null,
  seatViewMode: '3d',
  seat3d: null,
  currentBooking: null,
  selectedPaymentMethod: 'QRIS',
  pendingAfterLogin: null,
  countdownTimer: null,
  midtransConfig: { configured: false, clientKey: null, snapJsUrl: null }
};

const formatRupiah = (n) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n);

function authHeaders() {
  return state.token ? { Authorization: `Bearer ${state.token}` } : {};
}

// ---------------- TOAST NOTIFICATIONS ----------------
function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const iconSvg =
    type === 'success'
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'
      : type === 'error'
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#e11d48" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#d9a441" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>';

  toast.innerHTML = `${iconSvg}<span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('fade-out');
    setTimeout(() => toast.remove(), 220);
  }, 2800);
}

// ---------------- MODALS & KEYBOARD ESC ----------------
function openModal(id) {
  const el = document.getElementById(id);
  el.classList.add('open');
  CineMotion.animateModalOpen(el);
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
  if (id === 'paymentModal' && state.countdownTimer) {
    clearInterval(state.countdownTimer);
    state.countdownTimer = null;
  }
  if (id === 'movieModal') {
    const iframe = document.getElementById('detailTrailerIframe');
    if (iframe) iframe.src = '';
    const wrap = document.getElementById('detailTrailerWrap');
    if (wrap) wrap.classList.add('hidden');
  }
  if (id === 'heroTrailerModal') {
    const iframe = document.getElementById('heroTrailerIframe');
    if (iframe) iframe.src = '';
  }
  if (id === 'seatModal') {
    if (state.seat3d) state.seat3d.stop();
    if (state.seatStream) {
      state.seatStream.close();
      state.seatStream = null;
    }
  }
}

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.close));
});

document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal(backdrop.id);
  });
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-backdrop.open').forEach((m) => closeModal(m.id));
  }
});

// ---------------- MIDTRANS CONFIG & SNAP LOADER ----------------
async function initMidtrans() {
  try {
    const res = await fetch('/api/payments/midtrans/config');
    if (!res.ok) return;
    const cfg = await res.json();
    state.midtransConfig = cfg;

    if (cfg.configured && cfg.clientKey && cfg.snapJsUrl && !document.getElementById('midtransSnapScript')) {
      const script = document.createElement('script');
      script.id = 'midtransSnapScript';
      script.src = cfg.snapJsUrl;
      script.setAttribute('data-client-key', cfg.clientKey);
      document.head.appendChild(script);
    }
  } catch (_) {}
}

// ---------------- AUTH ----------------
async function restoreSession() {
  if (!state.token) {
    renderNavAuth();
    return;
  }
  try {
    const res = await fetch('/api/auth/me', { headers: authHeaders() });
    if (!res.ok) throw new Error('Invalid session');
    const data = await res.json();
    state.user = data.user;
  } catch (_) {
    state.token = null;
    state.user = null;
    localStorage.removeItem('cinepass_token');
  }
  renderNavAuth();
}

function renderNavAuth() {
  const area = document.getElementById('navAuthArea');
  const mobLabel = document.getElementById('mobAccountLabel');

  if (state.user) {
    const firstName = state.user.name.split(' ')[0];
    const initials = state.user.name
      .split(' ')
      .map((w) => w[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();
    const adminLink =
      state.user.role === 'admin'
        ? `<a href="/admin.html" class="btn btn-secondary" style="text-decoration:none;">Admin Console</a>`
        : '';
    area.innerHTML = `
      ${adminLink}
      <button class="btn btn-secondary" id="navMyTicketsBtn">Tiket Saya</button>
      <div class="user-pill">
        <span class="user-avatar">${initials}</span>
        <span>${firstName}</span>
      </div>
      <button class="btn btn-ghost" id="navLogoutBtn">Keluar</button>
    `;
    document.getElementById('navMyTicketsBtn').addEventListener('click', openMyTickets);
    document.getElementById('navLogoutBtn').addEventListener('click', logoutUser);
    if (mobLabel) mobLabel.textContent = firstName;
  } else {
    area.innerHTML = `
      <button class="btn btn-ghost" id="navLoginBtn">Masuk</button>
      <button class="btn btn-primary" id="navRegisterBtn">Daftar</button>
    `;
    document.getElementById('navLoginBtn').addEventListener('click', () => openAuthModal('login'));
    document.getElementById('navRegisterBtn').addEventListener('click', () => openAuthModal('register'));
    if (mobLabel) mobLabel.textContent = 'Akun';
  }
}

let authMode = 'login';
function openAuthModal(mode = 'login') {
  authMode = mode;
  document.querySelectorAll('.auth-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.authmode === mode);
  });
  const isReg = mode === 'register';
  document.getElementById('authNameGroup').classList.toggle('hidden', !isReg);
  document.getElementById('authName').required = isReg;
  document.getElementById('demoHint').classList.toggle('hidden', isReg);
  document.getElementById('authTitle').textContent = isReg ? 'Buat Akun CinePass' : 'Masuk ke CinePass';
  document.getElementById('authSub').textContent = isReg
    ? 'Daftar sekali untuk memesan kursi dan menyimpan e-ticket.'
    : 'Login untuk memilih kursi dan menyelesaikan pembayaran.';
  document.getElementById('authSubmitBtn').textContent = isReg ? 'Daftar Sekarang' : 'Masuk';
  document.getElementById('authError').classList.add('hidden');
  openModal('authModal');
}

document.querySelectorAll('.auth-tab').forEach((tab) => {
  tab.addEventListener('click', () => openAuthModal(tab.dataset.authmode));
});

document.getElementById('fillDemoBtn').addEventListener('click', () => {
  document.getElementById('authEmail').value = 'demo@cinepass.id';
  document.getElementById('authPassword').value = 'demo1234';
});

document.getElementById('fillAdminBtn').addEventListener('click', () => {
  document.getElementById('authEmail').value = 'admin@cinepass.id';
  document.getElementById('authPassword').value = 'admin1234';
});

document.getElementById('authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errBox = document.getElementById('authError');
  errBox.classList.add('hidden');

  const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
  const payload = {
    email: document.getElementById('authEmail').value,
    password: document.getElementById('authPassword').value
  };
  if (authMode === 'register') {
    payload.name = document.getElementById('authName').value;
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Autentikasi gagal.');

    state.token = data.token;
    state.user = data.user;
    localStorage.setItem('cinepass_token', data.token);
    renderNavAuth();
    closeModal('authModal');
    showToast(`Selamat datang, ${data.user.name.split(' ')[0]}!`, 'success');

    if (typeof state.pendingAfterLogin === 'function') {
      const fn = state.pendingAfterLogin;
      state.pendingAfterLogin = null;
      fn();
    }
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove('hidden');
  }
});

async function logoutUser() {
  await fetch('/api/auth/logout', { method: 'POST', headers: authHeaders() }).catch(() => {});
  state.token = null;
  state.user = null;
  localStorage.removeItem('cinepass_token');
  renderNavAuth();
  showToast('Anda telah keluar dari akun.', 'info');
}

// ---------------- MOVIES & INTERACTIVE HERO ----------------
function renderMovieSkeletons() {
  const grid = document.getElementById('moviesGrid');
  grid.innerHTML = Array.from({ length: 6 })
    .map(
      () => `
      <div class="skeleton-card" aria-hidden="true">
        <div class="skeleton-box skeleton-poster"></div>
        <div class="skeleton-box skeleton-line"></div>
        <div class="skeleton-box skeleton-line short"></div>
      </div>
    `
    )
    .join('');
}

async function fetchMovies() {
  renderMovieSkeletons();
  const params = new URLSearchParams();
  if (state.city !== 'all') params.set('city', state.city);
  if (state.status !== 'all') params.set('status', state.status);
  if (state.query.trim()) params.set('q', state.query.trim());

  const res = await fetch(`/api/movies?${params.toString()}`);
  const data = await res.json();
  state.movies = data.movies || [];

  const featuredList = state.movies.filter((m) => Number(m.is_featured) === 1);
  state.featuredMovies = featuredList.length > 0 ? featuredList : state.movies.slice(0, 4);
  if (state.featuredMovies.length > 0 && !state.heroTimer) {
    startHeroRotation();
  }
  renderHero();
  renderMovies();
}

function renderHero() {
  const list = state.featuredMovies.length > 0 ? state.featuredMovies : state.movies;
  if (list.length === 0) return;

  const featured = list[state.heroIndex % list.length];
  document.getElementById('heroBackdrop').style.backgroundImage = `url('${featured.backdrop_url}')`;
  document.getElementById('heroFormatPill').textContent = (featured.formats || []).join(' / ') || '2D';
  document.getElementById('heroRating').textContent = featured.rating.toFixed(1);
  document.getElementById('heroDuration').textContent = `${featured.duration_min} MIN`;
  document.getElementById('heroAge').textContent = featured.age_rating;
  document.getElementById('heroTitle').textContent = featured.title;
  document.getElementById('heroSynopsis').textContent = featured.synopsis;
  document.getElementById('heroBookBtn').onclick = () => openMovieDetail(featured.id);

  const heroTrailerBtn = document.getElementById('heroTrailerBtn');
  const heroEmbed = toYoutubeEmbedUrl(featured.trailer_url);
  if (heroEmbed) {
    heroTrailerBtn.classList.remove('hidden');
    heroTrailerBtn.onclick = () => {
      document.getElementById('heroTrailerModalTitle').textContent = `Trailer — ${featured.title}`;
      document.getElementById('heroTrailerIframe').src = heroEmbed;
      openModal('heroTrailerModal');
    };
  } else {
    heroTrailerBtn.classList.add('hidden');
  }

  const dotsWrap = document.getElementById('heroDots');
  dotsWrap.innerHTML = list
    .map(
      (_, i) =>
        `<button type="button" class="hero-dot-btn ${i === state.heroIndex % list.length ? 'active' : ''}" onclick="setHeroIndex(${i})" aria-label="Slide ${i + 1}"></button>`
    )
    .join('');

  CineMotion.animateHero();
}

window.setHeroIndex = function (idx) {
  const list = state.featuredMovies.length > 0 ? state.featuredMovies : state.movies;
  if (list.length === 0) return;
  state.heroIndex = (idx + list.length) % list.length;
  renderHero();
};

function startHeroRotation() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (state.heroTimer) clearInterval(state.heroTimer);
  state.heroTimer = setInterval(() => {
    setHeroIndex(state.heroIndex + 1);
  }, 6000);
}

const heroSec = document.getElementById('heroSection');
heroSec.addEventListener('mouseenter', () => {
  if (state.heroTimer) clearInterval(state.heroTimer);
});
heroSec.addEventListener('mouseleave', startHeroRotation);

document.getElementById('heroPrevBtn').addEventListener('click', () => setHeroIndex(state.heroIndex - 1));
document.getElementById('heroNextBtn').addEventListener('click', () => setHeroIndex(state.heroIndex + 1));

function renderMovies() {
  const grid = document.getElementById('moviesGrid');
  const filtered =
    state.formatFilter === 'all'
      ? state.movies
      : state.movies.filter((m) => (m.formats || []).includes(state.formatFilter));

  document.getElementById('catalogCount').textContent = `${filtered.length} film tersedia`;

  if (filtered.length === 0) {
    grid.innerHTML =
      '<div style="color: var(--text-muted); padding: 20px 0; grid-column: 1 / -1;">Tidak ada film yang cocok dengan filter Anda.</div>';
    return;
  }

  grid.innerHTML = filtered
    .map((m) => {
      const formatHtml = (m.formats || []).slice(0, 3).map((f) => `<span class="format-chip">${f}</span>`).join('');
      const priceLabel = m.min_price > 0 ? `Mulai ${formatRupiah(m.min_price)}` : 'Segera Tayang';
      const comingSoonRibbon =
        m.status === 'coming_soon' ? '<span class="coming-soon-ribbon">SEGERA HADIR</span>' : '';
      return `
        <article class="movie-card" onclick="openMovieDetail(${m.id})">
          <div class="poster-frame">
            <img src="${m.poster_url}" alt="${m.title}" loading="lazy" />
            ${comingSoonRibbon}
            <div class="poster-top-tags">
              <span class="poster-age">${m.age_rating}</span>
              <span class="poster-rating">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                ${m.rating.toFixed(1)}
              </span>
            </div>
            <div class="poster-formats">${formatHtml}</div>
          </div>
          <h3 class="movie-title">${m.title}</h3>
          <p class="movie-sub">${m.genre} &bull; ${m.duration_min} mnt</p>
          <div class="movie-card-foot">
            <span class="movie-price mono">${priceLabel}</span>
            <span class="movie-cta-text">Jadwal &rarr;</span>
          </div>
        </article>
      `;
    })
    .join('');

  CineMotion.animateCards('.movie-card');
}

function toYoutubeEmbedUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  const watchMatch = /[?&]v=([a-zA-Z0-9_-]{11})/.exec(trimmed);
  const shortMatch = /youtu\.be\/([a-zA-Z0-9_-]{11})/.exec(trimmed);
  const embedMatch = /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/.exec(trimmed);
  const vid = (watchMatch && watchMatch[1]) || (shortMatch && shortMatch[1]) || (embedMatch && embedMatch[1]);
  return vid
    ? `https://www.youtube.com/embed/${vid}?autoplay=1&rel=0&origin=${encodeURIComponent(window.location.origin)}`
    : '';
}

// ---------------- MOVIE DETAIL & SHOWTIMES ----------------
window.openMovieDetail = async function (movieId) {
  const params = new URLSearchParams();
  if (state.city !== 'all') params.set('city', state.city);

  const res = await fetch(`/api/movies/${movieId}?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) return;

  const movie = data.movie;
  state.currentMovie = movie;

  document.getElementById('detailPoster').src = movie.poster_url;
  document.getElementById('detailPoster').alt = movie.title;
  document.getElementById('detailAge').textContent = movie.age_rating;
  document.getElementById('detailRating').textContent = movie.rating.toFixed(1);
  document.getElementById('detailDuration').textContent = `${movie.duration_min} MIN`;
  document.getElementById('detailTitle').textContent = movie.title;
  document.getElementById('detailGenreDirector').textContent = `${movie.genre} • Sutradara: ${movie.director}`;
  document.getElementById('detailSynopsis').textContent = movie.synopsis;

  const trailerWrap = document.getElementById('detailTrailerWrap');
  const trailerIframe = document.getElementById('detailTrailerIframe');
  const watchBtn = document.getElementById('watchTrailerBtn');
  trailerWrap.classList.add('hidden');
  trailerIframe.src = '';

  const embedUrl = toYoutubeEmbedUrl(movie.trailer_url);
  const ytLink = document.getElementById('openYoutubeLink');
  if (ytLink) ytLink.href = movie.trailer_url || '#';
  if (embedUrl) {
    watchBtn.classList.remove('hidden');
    watchBtn.onclick = () => {
      trailerIframe.src = embedUrl;
      trailerWrap.classList.remove('hidden');
    };
  } else {
    watchBtn.classList.add('hidden');
  }

  document.getElementById('closeTrailerBtn').onclick = () => {
    trailerIframe.src = '';
    trailerWrap.classList.add('hidden');
  };

  const dates = [...new Set(movie.showtimes.map((s) => s.show_date))];
  state.selectedDate = dates[0] || null;
  renderDateTabs(dates);
  renderCinemaBranches();
  openModal('movieModal');
};

function renderDateTabs(dates) {
  const wrap = document.getElementById('dateTabs');
  if (dates.length === 0) {
    wrap.innerHTML = '';
    return;
  }
  wrap.innerHTML = dates
    .map((d) => {
      const label = new Date(d + 'T00:00:00').toLocaleDateString('id-ID', {
        weekday: 'short',
        day: 'numeric',
        month: 'short'
      });
      return `<button type="button" class="date-tab ${d === state.selectedDate ? 'active' : ''}" onclick="selectShowDate('${d}')">${label}</button>`;
    })
    .join('');
}

window.selectShowDate = function (d) {
  state.selectedDate = d;
  const dates = [...new Set(state.currentMovie.showtimes.map((s) => s.show_date))];
  renderDateTabs(dates);
  renderCinemaBranches();
};

function renderCinemaBranches() {
  const container = document.getElementById('cinemaBranches');
  const filtered = state.currentMovie.showtimes.filter((s) => s.show_date === state.selectedDate);

  if (filtered.length === 0) {
    container.innerHTML = '<div style="color: var(--text-muted); padding: 12px 0;">Belum ada jadwal tayang di kota ini.</div>';
    return;
  }

  const byCinema = {};
  for (const st of filtered) {
    const key = `${st.cinema_name}|${st.city}`;
    if (!byCinema[key]) byCinema[key] = [];
    byCinema[key].push(st);
  }

  container.innerHTML = Object.entries(byCinema)
    .map(([key, sts]) => {
      const [cinemaName, city] = key.split('|');
      const pills = sts
        .map(
          (st) => `
          <button type="button" class="showtime-pill" onclick="openSeatMap(${st.id})">
            <span class="st-time">${st.show_time}</span>
            <span class="st-meta">${st.format} &bull; ${formatRupiah(st.price)}</span>
          </button>
        `
        )
        .join('');
      return `
        <div class="branch-card">
          <div class="branch-head">
            <strong>${cinemaName}</strong>
            <span class="branch-city">${city}</span>
          </div>
          <div class="showtime-pills">${pills}</div>
        </div>
      `;
    })
    .join('');

  CineMotion.animateCards('.branch-card');
}

// ---------------- INTERACTIVE SEAT MAP (3D & 2D) ----------------
function setSeatViewMode(mode) {
  state.seatViewMode = mode;
  document.querySelectorAll('.view-switch-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.seatview === mode);
  });

  const stage3d = document.getElementById('seat3dStage');
  const stage2d = document.getElementById('seat2dStage');

  if (mode === '3d') {
    stage3d.classList.remove('hidden');
    stage2d.classList.add('hidden');
    if (state.seat3d) {
      state.seat3d.start();
      state.seat3d.resize();
    }
  } else {
    stage3d.classList.add('hidden');
    stage2d.classList.remove('hidden');
    if (state.seat3d) state.seat3d.stop();
  }
}

document.querySelectorAll('.view-switch-btn').forEach((btn) => {
  btn.addEventListener('click', () => setSeatViewMode(btn.dataset.seatview));
});

document.querySelectorAll('.cam-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!state.seat3d) return;
    document.querySelectorAll('.cam-pill').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const mode = btn.dataset.cam;
    const lastSeat = state.selectedSeats[state.selectedSeats.length - 1];
    state.seat3d.setCameraMode(mode, lastSeat);
  });
});

function ensureSeat3D() {
  if (state.seat3d) return true;
  const host = document.getElementById('seat3dCanvasHost');
  const tooltip = document.getElementById('seat3dTooltip');
  try {
    state.seat3d = new CinemaSeat3D(host, {
      onSeatToggle: (code) => window.toggleSeat(code),
      onHoverChange: (info) => {
        if (!info) {
          tooltip.classList.add('hidden');
          return;
        }
        const label =
          info.status === 'occupied'
            ? 'Terisi'
            : info.status === 'selected'
            ? 'Dipilih'
            : 'Tersedia';
        tooltip.textContent = `Kursi ${info.code} • ${label}`;
        tooltip.style.left = `${info.x}px`;
        tooltip.style.top = `${info.y}px`;
        tooltip.classList.remove('hidden');
      }
    });
    window.addEventListener('resize', () => {
      if (state.seat3d && document.getElementById('seatModal').classList.contains('open')) {
        state.seat3d.resize();
      }
    });
    return true;
  } catch (err) {
    setSeatViewMode('2d');
    return false;
  }
}

window.openSeatMap = async function (showtimeId) {
  closeModal('movieModal');
  document.getElementById('seatGrid').innerHTML =
    '<div class="skeleton-box" style="width: 420px; height: 220px;"></div>';
  openModal('seatModal');

  const res = await fetch(`/api/showtimes/${showtimeId}/seats`);
  const data = await res.json();
  if (!res.ok) return;

  state.currentShowtime = data.showtime;
  state.occupiedSeats = data.occupiedSeats || [];
  state.selectedSeats = [];
  state.selectedAddons = {};
  state.appliedPromo = null;

  document.getElementById('promoCodeInput').value = '';
  document.getElementById('promoFeedback').classList.add('hidden');
  const rowsCnt = data.showtime.rows_count || 6;
  const colsCnt = data.showtime.cols_count || 10;
  const totalCap = rowsCnt * colsCnt;
  const fmtUpper = String(data.showtime.format || '2D').toUpperCase();
  const fmtBadgeText =
    fmtUpper === 'PREMIERE'
      ? `PREMIERE RECLINER • ${totalCap} KURSI`
      : fmtUpper === '4DX'
      ? `4DX MOTION • ${totalCap} KURSI`
      : fmtUpper === 'IMAX'
      ? `IMAX • ${totalCap} KURSI`
      : `2D REGULAR • ${totalCap} KURSI`;
  document.getElementById('seatFormatBadge').textContent = fmtBadgeText;
  document.getElementById('seatMovieTitle').textContent = data.showtime.movie_title;
  document.getElementById('seatShowtimeMeta').textContent =
    `${data.showtime.cinema_name} (${data.showtime.studio_name}) • ${data.showtime.show_date} ${data.showtime.show_time}`;
  document.getElementById('seatError').classList.add('hidden');

  renderAddons();
  renderSeatGrid();
  updateSeatSummary();

  // Real-time SSE seat subscription
  if (state.seatStream) state.seatStream.close();
  state.seatStream = new EventSource(`/api/showtimes/${showtimeId}/stream`);
  state.seatStream.addEventListener('seats_updated', (ev) => {
    try {
      const payload = JSON.parse(ev.data);
      const nextOccupied = payload.occupiedSeats || [];
      state.occupiedSeats = nextOccupied;

      const takenFromMe = state.selectedSeats.filter((s) => nextOccupied.includes(s));
      if (takenFromMe.length > 0) {
        state.selectedSeats = state.selectedSeats.filter((s) => !nextOccupied.includes(s));
        showToast(`Kursi ${takenFromMe.join(', ')} baru saja dipesan pengguna lain.`, 'error');
      }
      renderSeatGrid();
      if (state.seat3d) state.seat3d.updateSeats(state.occupiedSeats, state.selectedSeats);
      updateSeatSummary();
    } catch (_) {}
  });

  const has3d = ensureSeat3D();
  if (has3d) {
    state.seat3d.configureStudio({
      format: data.showtime.format,
      rowsCount: data.showtime.rows_count,
      colsCount: data.showtime.cols_count,
      title: data.showtime.movie_title
    });
    state.seat3d.updateSeats(state.occupiedSeats, state.selectedSeats);
    document.querySelectorAll('.cam-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.cam === 'overview');
    });
    setSeatViewMode(state.seatViewMode);
  }
};

function getAislesForFormat(format) {
  const f = String(format || '2D').toUpperCase();
  if (f === 'IMAX') return [3, 11];
  if (f === '4DX') return [4, 8];
  if (f === 'PREMIERE') return [2, 4];
  return [5];
}

function renderSeatGrid() {
  const grid = document.getElementById('seatGrid');
  const rowsCount = state.currentShowtime.rows_count || 6;
  const cols = state.currentShowtime.cols_count || 10;
  const fmt = String(state.currentShowtime.format || '2D').toUpperCase();
  const aislesAfter = getAislesForFormat(fmt);

  grid.className = 'seat-grid';
  if (fmt === 'PREMIERE') grid.classList.add('seat-grid-premiere');
  else if (fmt === 'IMAX') grid.classList.add('seat-grid-imax');
  else if (fmt === '4DX') grid.classList.add('seat-grid-4dx');

  const rows = Array.from({ length: rowsCount }, (_, i) => String.fromCharCode(65 + i));

  grid.innerHTML = rows
    .map((row) => {
      let rowHtml = `<div class="seat-row"><span class="row-label">${row}</span>`;
      for (let c = 1; c <= cols; c++) {
        const code = `${row}${c}`;
        const isOccupied = state.occupiedSeats.includes(code);
        const isSelected = state.selectedSeats.includes(code);
        rowHtml += `
          <button type="button"
            class="seat-btn ${isOccupied ? 'occupied' : ''} ${isSelected ? 'selected' : ''}"
            ${isOccupied ? 'disabled' : ''}
            onclick="toggleSeat('${code}')"
            aria-label="Kursi ${code}">
            ${code}
          </button>
        `;
        if (aislesAfter.includes(c)) rowHtml += `<span class="seat-aisle"></span>`;
      }
      rowHtml += `<span class="row-label">${row}</span></div>`;
      return rowHtml;
    })
    .join('');
}

window.toggleSeat = function (code) {
  const err = document.getElementById('seatError');
  err.classList.add('hidden');

  const idx = state.selectedSeats.indexOf(code);
  if (idx >= 0) {
    state.selectedSeats.splice(idx, 1);
  } else {
    if (state.selectedSeats.length >= 8) {
      showToast('Maksimal 8 kursi per transaksi.', 'error');
      return;
    }
    state.selectedSeats.push(code);
    state.selectedSeats.sort();
  }
  renderSeatGrid();
  if (state.seat3d) {
    state.seat3d.updateSeats(state.occupiedSeats, state.selectedSeats);
  }
  updateSeatSummary();
};

function pickBestSeats(qty) {
  if (!state.currentShowtime) return [];
  const rowsCount = state.currentShowtime.rows_count || 6;
  const colsCount = state.currentShowtime.cols_count || 10;
  const centerRow = (rowsCount - 1) / 2;
  const centerCol = (colsCount + 1) / 2;

  const candidates = [];
  for (let r = 0; r < rowsCount; r++) {
    const rowLabel = String.fromCharCode(65 + r);
    for (let startCol = 1; startCol <= colsCount - qty + 1; startCol++) {
      const group = [];
      let valid = true;
      for (let k = 0; k < qty; k++) {
        const code = `${rowLabel}${startCol + k}`;
        if (state.occupiedSeats.includes(code)) {
          valid = false;
          break;
        }
        group.push(code);
      }
      if (valid) {
        const midCol = startCol + (qty - 1) / 2;
        const score = Math.abs(r - centerRow) * 2.2 + Math.abs(midCol - centerCol);
        candidates.push({ group, score });
      }
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  return candidates.length > 0 ? candidates[0].group : [];
}

document.getElementById('pickBestSeatsBtn').addEventListener('click', () => {
  const qty = Number(document.getElementById('bestSeatsQty').value) || 2;
  const best = pickBestSeats(qty);
  if (best.length === 0) {
    showToast(`Tidak ada ${qty} kursi bersebelahan yang kosong.`, 'error');
    return;
  }
  state.selectedSeats = best;
  renderSeatGrid();
  if (state.seat3d) {
    state.seat3d.updateSeats(state.occupiedSeats, state.selectedSeats);
    state.seat3d.setCameraMode('overview');
  }
  updateSeatSummary();
  showToast(`Kursi terbaik dipilih: ${best.join(', ')}`, 'success');
});

function renderAddons() {
  const grid = document.getElementById('addonsGrid');
  if (!grid) return;
  if (state.concessions.length === 0) {
    grid.innerHTML = '<span style="font-size:0.78rem;color:var(--text-muted);">Menu F&amp;B tidak tersedia.</span>';
    return;
  }
  grid.innerHTML = state.concessions
    .map((item) => {
      const qty = state.selectedAddons[item.id] || 0;
      return `
        <div class="addon-card">
          <div class="addon-info">
            <strong>${item.name}</strong>
            <span class="mono">${formatRupiah(item.price)}</span>
          </div>
          <div class="qty-stepper">
            <button type="button" class="qty-btn" onclick="changeAddonQty(${item.id}, -1)" aria-label="Kurangi ${item.name}">-</button>
            <span class="qty-val mono">${qty}</span>
            <button type="button" class="qty-btn" onclick="changeAddonQty(${item.id}, 1)" aria-label="Tambah ${item.name}">+</button>
          </div>
        </div>
      `;
    })
    .join('');
}

window.changeAddonQty = function (id, delta) {
  const curr = state.selectedAddons[id] || 0;
  const next = Math.max(0, Math.min(10, curr + delta));
  if (next === 0) delete state.selectedAddons[id];
  else state.selectedAddons[id] = next;
  renderAddons();
  updateSeatSummary();
};

function getAddonsPayloadAndTotal() {
  let addonsTotal = 0;
  const addons = [];
  for (const [idStr, qty] of Object.entries(state.selectedAddons)) {
    const item = state.concessions.find((c) => c.id === Number(idStr));
    if (item && qty > 0) {
      addons.push({ id: item.id, qty });
      addonsTotal += item.price * qty;
    }
  }
  return { addons, addonsTotal };
}

document.getElementById('applyPromoBtn').addEventListener('click', async () => {
  const code = document.getElementById('promoCodeInput').value.trim().toUpperCase();
  const fb = document.getElementById('promoFeedback');
  const subtotal = state.selectedSeats.length * (state.currentShowtime?.price || 0);

  if (!code) {
    state.appliedPromo = null;
    fb.classList.add('hidden');
    updateSeatSummary();
    return;
  }

  const res = await fetch('/api/promos/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, subtotal })
  });
  const data = await res.json();

  fb.classList.remove('hidden', 'ok', 'err');
  if (!res.ok) {
    state.appliedPromo = null;
    fb.classList.add('err');
    fb.textContent = data.error || 'Kode promo tidak valid.';
  } else {
    state.appliedPromo = { code: data.code, discountAmount: data.discountAmount };
    fb.classList.add('ok');
    fb.textContent = `${data.code} diterapkan: hemat ${formatRupiah(data.discountAmount)}!`;
  }
  updateSeatSummary();
});

function updateSeatSummary() {
  const count = state.selectedSeats.length;
  const countEl = document.getElementById('selectedCount');
  countEl.textContent = count;
  countEl.classList.toggle('pulse', count > 0);
  document.getElementById('selectedSeatsText').textContent = count > 0 ? state.selectedSeats.join(', ') : 'Belum ada kursi dipilih';

  const ticketSubtotal = count * (state.currentShowtime?.price || 0);
  const { addonsTotal } = getAddonsPayloadAndTotal();
  document.getElementById('addonsTotalBadge').textContent = formatRupiah(addonsTotal);

  const discount = state.appliedPromo ? Math.min(state.appliedPromo.discountAmount, ticketSubtotal) : 0;
  const estimated = Math.max(0, ticketSubtotal + addonsTotal - discount);
  document.getElementById('seatSubtotal').textContent = formatRupiah(estimated);
  document.getElementById('proceedPaymentBtn').disabled = count === 0;

  const povBtn = document.getElementById('camPovBtn');
  if (povBtn) {
    povBtn.disabled = count === 0;
    if (count === 0 && state.seat3d && state.seat3d.cameraMode === 'pov') {
      state.seat3d.setCameraMode('overview');
      document.querySelectorAll('.cam-pill').forEach((b) => {
        b.classList.toggle('active', b.dataset.cam === 'overview');
      });
    }
  }
}

document.getElementById('proceedPaymentBtn').addEventListener('click', () => {
  if (!state.user) {
    state.pendingAfterLogin = () => createBookingAndOpenGateway();
    openAuthModal('login');
    return;
  }
  createBookingAndOpenGateway();
});

async function createBookingAndOpenGateway() {
  const err = document.getElementById('seatError');
  err.classList.add('hidden');
  const { addons } = getAddonsPayloadAndTotal();

  try {
    const res = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({
        showtimeId: state.currentShowtime.id,
        seats: state.selectedSeats,
        addons,
        promoCode: state.appliedPromo ? state.appliedPromo.code : null
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal mengunci kursi.');

    closeModal('seatModal');
    openPaymentGateway(data.booking);
  } catch (e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
  }
}

// ---------------- MIDTRANS PAYMENT GATEWAY ----------------
function openPaymentGateway(booking) {
  state.currentBooking = booking;
  state.selectedPaymentMethod = 'QRIS';

  document.getElementById('pgMovieTitle').textContent = booking.movie_title;
  document.getElementById('pgCinemaMeta').textContent =
    `${booking.cinema_name} (${booking.format}) • ${booking.show_date} ${booking.show_time}`;
  document.getElementById('pgSeatsList').innerHTML = booking.seats
    .map((s) => `<span class="seat-tag">${s}</span>`)
    .join('');
  document.getElementById('pgBookingCode').textContent = booking.booking_code;
  document.getElementById('pgSubtotal').textContent = formatRupiah(booking.subtotal);

  const addonsRow = document.getElementById('pgAddonsRow');
  if (booking.addons_total > 0) {
    addonsRow.classList.remove('hidden');
    document.getElementById('pgAddonsTotal').textContent = formatRupiah(booking.addons_total);
  } else {
    addonsRow.classList.add('hidden');
  }

  const discRow = document.getElementById('pgDiscountRow');
  if (booking.discount_amount > 0) {
    discRow.classList.remove('hidden');
    document.getElementById('pgDiscountAmount').textContent = `-${formatRupiah(booking.discount_amount)}`;
  } else {
    discRow.classList.add('hidden');
  }

  document.getElementById('pgAdminFee').textContent = formatRupiah(booking.admin_fee);
  document.getElementById('pgTotal').textContent = formatRupiah(booking.total_price);
  document.getElementById('pgError').classList.add('hidden');

  const banner = document.getElementById('midtransStatusBanner');
  const snapBtn = document.getElementById('midtransSnapBtn');
  const simBtn = document.getElementById('confirmPayBtn');

  if (state.midtransConfig.configured) {
    banner.className = 'midtrans-banner live';
    banner.textContent = 'Midtrans Snap Terhubung — Klik tombol di bawah untuk membuka popup pembayaran resmi Midtrans.';
    snapBtn.classList.remove('hidden');
    simBtn.classList.add('hidden');
  } else {
    banner.className = 'midtrans-banner';
    banner.innerHTML = 'Mode <strong>Midtrans Sandbox Simulator</strong> aktif. Untuk membuka popup Snap resmi, isi <code class="mono">MIDTRANS_SERVER_KEY</code> &amp; <code class="mono">MIDTRANS_CLIENT_KEY</code> di file <code class="mono">.env</code>.';
    snapBtn.classList.add('hidden');
    simBtn.classList.remove('hidden');
  }

  document.querySelectorAll('.method-card').forEach((c) => {
    c.classList.toggle('active', c.dataset.method === 'QRIS');
  });
  renderPaymentInstruction();
  startCountdown(booking.expires_at);
  openModal('paymentModal');
}

function startCountdown(expiresIso) {
  if (state.countdownTimer) clearInterval(state.countdownTimer);
  const el = document.getElementById('pgCountdown');
  const tick = () => {
    const diff = Math.max(0, Math.floor((new Date(expiresIso) - new Date()) / 1000));
    const m = String(Math.floor(diff / 60)).padStart(2, '0');
    const s = String(diff % 60).padStart(2, '0');
    el.textContent = `${m}:${s}`;
  };
  tick();
  state.countdownTimer = setInterval(tick, 1000);
}

document.querySelectorAll('.method-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.method-card').forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    state.selectedPaymentMethod = card.dataset.method;
    renderPaymentInstruction();
  });
});

function renderPaymentInstruction() {
  const box = document.getElementById('pgInstruction');
  const b = state.currentBooking;
  const m = state.selectedPaymentMethod;

  if (m === 'QRIS') {
    box.innerHTML = `
      <div class="qris-box">
        <div class="qris-svg-frame">
          <svg width="84" height="84" viewBox="0 0 24 24" fill="#0B0B0D" aria-hidden="true">
            <path d="M3 3h7v7H3V3zm2 2v3h3V5H5zm9-2h7v7h-7V3zm2 2v3h3V5h-3zM3 14h7v7H3v-7zm2 2v3h3v-3H5zm11 0h2v2h-2v-2zm-2 2h2v3h-2v-3zm4 0h3v2h-3v-2zm0 3h2v2h-2v-2zm-4-7h2v2h-2v-2zm3 0h4v2h-4v-2z"/>
          </svg>
        </div>
        <div>
          <strong>QRIS — Midtrans Gateway</strong>
          <p style="color: var(--text-muted); margin-top: 4px;">
            Pindai kode QR menggunakan GoPay, OVO, DANA, ShopeePay, atau m-banking.
          </p>
        </div>
      </div>
    `;
  } else if (m === 'VA_BCA' || m === 'VA_MANDIRI') {
    const prefix = m === 'VA_BCA' ? '3901' : '8950';
    const vaNum = `${prefix}0812${b.booking_code.replace('CP-', '').slice(0, 6)}`;
    const bankName = m === 'VA_BCA' ? 'BCA Virtual Account' : 'Mandiri Virtual Account';
    box.innerHTML = `
      <strong>${bankName}</strong>
      <div class="va-box">
        <span class="mono" style="font-size: 1rem; font-weight: 700;">${vaNum}</span>
        <button type="button" class="btn-link" onclick="copyText('${vaNum}', 'Nomor VA disalin')">Salin VA</button>
      </div>
      <p style="color: var(--text-muted); margin-top: 6px;">Transfer sesuai nominal total hingga digit terakhir.</p>
    `;
  } else {
    const walletName = m === 'GOPAY' ? 'GoPay' : 'OVO';
    box.innerHTML = `
      <strong>Pembayaran ${walletName}</strong>
      <p style="color: var(--text-muted); margin-top: 4px;">
        Tagihan <strong class="mono">${formatRupiah(b.total_price)}</strong> siap dikonfirmasi untuk <strong>${state.user?.email || ''}</strong>.
      </p>
    `;
  }
}

window.copyText = function (text, label) {
  navigator.clipboard.writeText(text);
  showToast(label || 'Teks disalin', 'success');
};

document.getElementById('midtransSnapBtn').addEventListener('click', async () => {
  const err = document.getElementById('pgError');
  err.classList.add('hidden');
  const btn = document.getElementById('midtransSnapBtn');
  btn.disabled = true;
  btn.textContent = 'Membuka Midtrans Snap...';

  try {
    const res = await fetch(`/api/payments/midtrans/token/${state.currentBooking.booking_code}`, {
      method: 'POST',
      headers: authHeaders()
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal mendapatkan token Snap.');

    if (data.snapToken && window.snap) {
      window.snap.pay(data.snapToken, {
        onSuccess: async () => {
          const check = await fetch(`/api/bookings/${state.currentBooking.booking_code}`);
          const updated = await check.json();
          closeModal('paymentModal');
          showToast('Pembayaran Midtrans berhasil!', 'success');
          if (updated.booking) showTicketStub(updated.booking);
        },
        onPending: () => {
          showToast('Menunggu penyelesaian pembayaran di Midtrans.', 'info');
        },
        onError: () => {
          err.textContent = 'Pembayaran Midtrans gagal diproses.';
          err.classList.remove('hidden');
        }
      });
    } else if (data.redirectUrl) {
      window.open(data.redirectUrl, '_blank', 'noopener');
    }
  } catch (e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Bayar dengan Midtrans Snap';
  }
});

document.getElementById('confirmPayBtn').addEventListener('click', async () => {
  const err = document.getElementById('pgError');
  err.classList.add('hidden');
  const btn = document.getElementById('confirmPayBtn');
  btn.disabled = true;
  btn.textContent = 'Memverifikasi Pembayaran...';

  try {
    const res = await fetch(`/api/bookings/${state.currentBooking.booking_code}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ paymentMethod: state.selectedPaymentMethod })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Pembayaran gagal.');

    closeModal('paymentModal');
    showToast('Pembayaran berhasil dikonfirmasi!', 'success');
    showTicketStub(data.booking);
  } catch (e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Konfirmasi Pembayaran (Sandbox)';
  }
});

document.getElementById('cancelOrderBtn').addEventListener('click', async () => {
  if (!state.currentBooking) return;
  await fetch(`/api/bookings/${state.currentBooking.booking_code}/cancel`, {
    method: 'POST',
    headers: authHeaders()
  }).catch(() => {});
  closeModal('paymentModal');
  showToast('Pesanan dibatalkan dan kursi dilepas.', 'info');
});

// ---------------- E-TICKET STUB & MY TICKETS ----------------
function buildQrSvg(code) {
  const size = 21;
  const cell = 6;
  let hash = 2166136261;
  for (let i = 0; i < code.length; i++) {
    hash ^= code.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const isFinder = (r, c) =>
    (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);

  let rects = '';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let on = false;
      if (isFinder(r, c)) {
        const lr = r >= size - 7 ? r - (size - 7) : r;
        const lc = c >= size - 7 ? c - (size - 7) : c;
        on = lr === 0 || lr === 6 || lc === 0 || lc === 6 || (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
      } else {
        const bit = ((hash >>> ((r * size + c) % 24)) ^ (r * 31 + c * 17)) & 1;
        on = bit === 1;
      }
      if (on) {
        rects += `<rect x="${c * cell}" y="${r * cell}" width="${cell}" height="${cell}" fill="#0B0B0D"/>`;
      }
    }
  }
  const px = size * cell;
  return `<svg width="${px}" height="${px}" viewBox="0 0 ${px} ${px}" aria-hidden="true">${rects}</svg>`;
}

function showTicketStub(b) {
  document.getElementById('stubPoster').src = b.poster_url;
  document.getElementById('stubPoster').alt = b.movie_title;
  document.getElementById('stubStatus').textContent =
    b.status === 'PAID' ? 'LUNAS' : b.status === 'USED' ? 'SUDAH DIPAKAI' : b.status;
  document.getElementById('stubMovieTitle').textContent = b.movie_title;
  document.getElementById('stubCinema').textContent = `${b.cinema_name} • ${b.studio_name} (${b.format})`;
  document.getElementById('stubDate').textContent = b.show_date;
  document.getElementById('stubTime').textContent = b.show_time;
  document.getElementById('stubSeats').textContent = b.seats.join(', ');
  document.getElementById('stubMethod').textContent = b.payment_method || '-';
  document.getElementById('stubCode').textContent = b.booking_code;
  document.getElementById('stubQrWrap').innerHTML = buildQrSvg(b.booking_code);
  document.getElementById('stubPayRef').textContent = `REF: ${b.payment_ref || '-'}`;
  openModal('ticketModal');
  CineMotion.animateTicketStub();
}

document.getElementById('printStubBtn').addEventListener('click', () => {
  window.print();
});

document.getElementById('copyStubBtn').addEventListener('click', () => {
  const code = document.getElementById('stubCode').textContent;
  copyText(code, 'Kode booking disalin ke clipboard');
});

async function openMyTickets() {
  document.getElementById('lookupError').classList.add('hidden');
  openModal('myTicketsModal');

  const list = document.getElementById('myTicketsList');
  if (!state.user) {
    list.innerHTML = '<div style="color: var(--text-muted);">Silakan login untuk melihat riwayat tiket Anda, atau masukkan kode booking di atas.</div>';
    return;
  }

  const res = await fetch('/api/bookings/my', { headers: authHeaders() });
  const data = await res.json();
  const bookings = data.bookings || [];

  if (bookings.length === 0) {
    list.innerHTML = '<div style="color: var(--text-muted);">Anda belum memiliki transaksi tiket.</div>';
    return;
  }

  list.innerHTML = bookings
    .map((b) => {
      const tagClass = b.status === 'PAID' ? 'paid' : b.status === 'PENDING_PAYMENT' ? 'pending' : 'cancelled';
      const tagText = b.status === 'PAID' ? 'LUNAS' : b.status === 'PENDING_PAYMENT' ? 'MENUNGGU BAYAR' : 'DIBATALKAN';
      const actionBtn =
        b.status === 'PAID'
          ? `<button class="btn btn-secondary" onclick="viewBookingStub('${b.booking_code}')">Lihat E-Ticket</button>`
          : b.status === 'PENDING_PAYMENT'
          ? `<button class="btn btn-primary" onclick="resumeBookingPay('${b.booking_code}')">Bayar Sekarang</button>`
          : '';
      return `
        <div class="ticket-row">
          <div class="ticket-row-info">
            <strong>${b.movie_title}</strong>
            <span>${b.cinema_name} • ${b.show_date} ${b.show_time} • Kursi: <b class="mono">${b.seats.join(', ')}</b></span>
            <span class="mono" style="margin-top: 3px;">${b.booking_code} • ${formatRupiah(b.total_price)}</span>
          </div>
          <div class="ticket-row-actions">
            <span class="status-tag ${tagClass}">${tagText}</span>
            ${actionBtn}
          </div>
        </div>
      `;
    })
    .join('');
}

window.viewBookingStub = async function (code) {
  const res = await fetch(`/api/bookings/${encodeURIComponent(code)}`);
  const data = await res.json();
  if (res.ok) {
    closeModal('myTicketsModal');
    showTicketStub(data.booking);
  }
};

window.resumeBookingPay = async function (code) {
  const res = await fetch(`/api/bookings/${encodeURIComponent(code)}`);
  const data = await res.json();
  if (res.ok) {
    closeModal('myTicketsModal');
    openPaymentGateway(data.booking);
  }
};

document.getElementById('lookupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('lookupError');
  err.classList.add('hidden');
  const code = document.getElementById('lookupInput').value.trim().toUpperCase();
  if (!code) return;

  const res = await fetch(`/api/bookings/${encodeURIComponent(code)}`);
  const data = await res.json();
  if (!res.ok) {
    err.textContent = data.error || 'Kode booking tidak ditemukan.';
    err.classList.remove('hidden');
    return;
  }
  closeModal('myTicketsModal');
  showTicketStub(data.booking);
});

// ---------------- GLOBAL FILTERS & MOBILE NAV ----------------
document.getElementById('citySelect').addEventListener('change', (e) => {
  state.city = e.target.value;
  fetchMovies();
});

document.getElementById('searchInput').addEventListener('input', (e) => {
  state.query = e.target.value;
  fetchMovies();
});

document.querySelectorAll('.status-tabs .tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.status-tabs .tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    state.status = tab.dataset.status;
    fetchMovies();
  });
});

document.querySelectorAll('.format-filter').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.format-filter').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.formatFilter = btn.dataset.format;
    renderMovies();
  });
});

document.getElementById('heroLookupBtn').addEventListener('click', openMyTickets);

// Mobile Bottom Nav Controls
document.getElementById('mobFilmBtn').addEventListener('click', () => {
  document.getElementById('catalogSection').scrollIntoView({ behavior: 'smooth' });
});
document.getElementById('mobSearchBtn').addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => document.getElementById('searchInput').focus(), 200);
});
document.getElementById('mobTicketsBtn').addEventListener('click', openMyTickets);
document.getElementById('mobAccountBtn').addEventListener('click', () => {
  if (state.user) {
    openMyTickets();
  } else {
    openAuthModal('login');
  }
});

async function fetchConcessions() {
  try {
    const res = await fetch('/api/concessions');
    const data = await res.json();
    state.concessions = data.concessions || [];
  } catch (_) {}
}

// Back to Top & '/' Search Shortcut
const backTopBtn = document.getElementById('backToTopBtn');
window.addEventListener('scroll', () => {
  if (backTopBtn) backTopBtn.classList.toggle('hidden', window.scrollY < 320);
});
if (backTopBtn) {
  backTopBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
}
document.addEventListener('keydown', (e) => {
  if (
    e.key === '/' &&
    document.activeElement.tagName !== 'INPUT' &&
    document.activeElement.tagName !== 'TEXTAREA'
  ) {
    e.preventDefault();
    document.getElementById('searchInput').focus();
  }
});

// Refresh catalog & hero banner automatically when returning from Admin tab
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !document.querySelector('.modal-backdrop.open')) {
    fetchMovies();
  }
});

// Init
CineMotion.initScrollReveals();
initMidtrans();
restoreSession();
fetchConcessions();
fetchMovies();
