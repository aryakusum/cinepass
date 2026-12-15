const adminState = {
  token: localStorage.getItem('cinepass_token') || null,
  user: null,
  pollTimer: null,
  movies: [],
  showtimes: [],
  concessions: [],
  promos: [],
  bookings: []
};

const formatRupiah = (n) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n);

function authHeaders() {
  return adminState.token ? { Authorization: `Bearer ${adminState.token}` } : {};
}

function openModal(id) {
  const el = document.getElementById(id);
  el.classList.add('open');
  if (window.CineMotion) window.CineMotion.animateModalOpen(el);
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.close));
});

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('fade-out');
    setTimeout(() => toast.remove(), 220);
  }, 2600);
}

async function initAdmin() {
  if (!adminState.token) {
    showLoginView();
    return;
  }

  try {
    const res = await fetch('/api/auth/me', { headers: authHeaders() });
    if (!res.ok) throw new Error('Invalid');
    const data = await res.json();
    if (data.user.role !== 'admin') {
      showLoginView('Akun Anda bukan Admin. Silakan login dengan akun Admin.');
      return;
    }
    adminState.user = data.user;
    showDashboardView();
  } catch (_) {
    showLoginView();
  }
}

function showLoginView(errMsg = '') {
  document.getElementById('adminLoginView').classList.remove('hidden');
  document.getElementById('adminDashboardView').classList.add('hidden');
  document.getElementById('adminLogoutBtn').classList.add('hidden');
  if (adminState.pollTimer) {
    clearInterval(adminState.pollTimer);
    adminState.pollTimer = null;
  }
  const errBox = document.getElementById('adminLoginError');
  if (errMsg) {
    errBox.textContent = errMsg;
    errBox.classList.remove('hidden');
  }
}

function showDashboardView() {
  document.getElementById('adminLoginView').classList.add('hidden');
  document.getElementById('adminDashboardView').classList.remove('hidden');
  document.getElementById('adminLogoutBtn').classList.remove('hidden');

  if (window.CineMotion) window.CineMotion.animateCards('.kpi-card');

  fetchMetrics();
  fetchMovies();
  fetchShowtimes();
  fetchConcessions();
  fetchPromos();
  fetchBookings();

  if (adminState.pollTimer) clearInterval(adminState.pollTimer);
  adminState.pollTimer = setInterval(fetchMetrics, 2000);
}

document.getElementById('fillAdminDemoBtn').addEventListener('click', () => {
  document.getElementById('adminEmail').value = 'admin@cinepass.id';
  document.getElementById('adminPassword').value = 'admin1234';
});

document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errBox = document.getElementById('adminLoginError');
  errBox.classList.add('hidden');

  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: document.getElementById('adminEmail').value,
      password: document.getElementById('adminPassword').value
    })
  });
  const data = await res.json();

  if (!res.ok) {
    errBox.textContent = data.error || 'Login gagal.';
    errBox.classList.remove('hidden');
    return;
  }
  if (data.user.role !== 'admin') {
    errBox.textContent = 'Akun ini tidak memiliki hak akses Admin.';
    errBox.classList.remove('hidden');
    return;
  }

  adminState.token = data.token;
  adminState.user = data.user;
  localStorage.setItem('cinepass_token', data.token);
  showToast('Login Admin berhasil.', 'success');
  showDashboardView();
});

document.getElementById('adminLogoutBtn').addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST', headers: authHeaders() }).catch(() => {});
  localStorage.removeItem('cinepass_token');
  adminState.token = null;
  adminState.user = null;
  showLoginView();
});

// Tabs
const TAB_IDS = ['security', 'checkin', 'movies', 'showtimes', 'fnb', 'transactions'];
document.querySelectorAll('[data-admintab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-admintab]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const target = btn.dataset.admintab;
    TAB_IDS.forEach((t) => {
      const panel = document.getElementById(`tab-${t}`);
      panel.classList.toggle('hidden', t !== target);
      if (t === target && window.CineMotion) window.CineMotion.animateTabPanel(panel);
    });
    if (target === 'movies') fetchMovies();
    if (target === 'showtimes') fetchShowtimes();
    if (target === 'fnb') {
      fetchConcessions();
      fetchPromos();
    }
    if (target === 'transactions') fetchBookings();
  });
});

// ---------------- SECURITY & METRICS ----------------
async function fetchMetrics() {
  try {
    const res = await fetch('/api/admin/metrics', { headers: authHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    const t = data.traffic;
    const b = data.business;
    const c = data.cloud || {};

    document.getElementById('kpiRps').textContent = t.currentRps;
    document.getElementById('kpiTotal').textContent = t.totalRequests;
    document.getElementById('kpiBlocked').textContent = t.buckets.blocked429;
    document.getElementById('kpiSystem').textContent =
      `${t.system.cpuPercent ?? 0}% • ${t.system.eventLoopLagMs ?? 0}ms • ${t.system.rssMb}MB`;

    const metaLine = document.getElementById('cloudMetaLine');
    const replicaChip = document.getElementById('cloudReplicaChip');
    const imdsBadge = document.getElementById('cloudImdsBadge');
    if (metaLine && replicaChip && imdsBadge) {
      replicaChip.textContent = `Worker: ${c.replicaId || '-'}`;
      if (c.onEc2) {
        metaLine.textContent = `Instance ${c.instanceId} (${c.instanceType}) • Zone ${c.availabilityZone} • Uptime ${t.uptimeSeconds}s`;
        imdsBadge.textContent = c.imdsv2Status;
        imdsBadge.className = `status-tag ${c.imdsv2Enforced ? 'paid' : 'pending'}`;
      } else {
        metaLine.textContent = `Lingkungan: ${c.instanceType || 'Local'} • Uptime ${t.uptimeSeconds}s (IMDSv2 aktif otomatis saat di EC2)`;
        imdsBadge.textContent = c.imdsv2Status || 'Local / Non-EC2';
        imdsBadge.className = 'status-tag pending';
      }
    }

    document.getElementById('rlEnabledToggle').checked = t.rateLimit.enabled;
    if (document.activeElement !== document.getElementById('rlMaxInput')) {
      document.getElementById('rlMaxInput').value = t.rateLimit.maxPerMinute;
    }

    document.getElementById('bizRevenue').textContent = formatRupiah(b.totalRevenue);
    document.getElementById('bizPaid').textContent = b.paidBookings;
    document.getElementById('bizUsed').textContent = b.usedBookings;
    document.getElementById('bizPending').textContent = b.pendingBookings;

    renderTrafficChart(t.perSecondHistory);
    renderAlerts(t.recentAlerts);
  } catch (_) {}
}

function renderTrafficChart(history) {
  const svg = document.getElementById('trafficChartSvg');
  if (!history || history.length === 0) return;

  const w = 600;
  const h = 160;
  const maxVal = Math.max(5, ...history.map((p) => p.total));
  const barWidth = w / history.length;

  let bars = '';
  history.forEach((pt, idx) => {
    const x = idx * barWidth + 3;
    const bw = Math.max(4, barWidth - 6);
    const totalH = (pt.total / maxVal) * (h - 20);
    const blockedH = (pt.blocked / maxVal) * (h - 20);
    const okH = Math.max(0, totalH - blockedH);

    bars += `<rect x="${x}" y="${h - totalH}" width="${bw}" height="${okH}" rx="2" fill="#d9a441" opacity="0.85"/>`;
    if (blockedH > 0) {
      bars += `<rect x="${x}" y="${h - blockedH}" width="${bw}" height="${blockedH}" rx="2" fill="#e11d48"/>`;
    }
  });
  svg.innerHTML = `<line x1="0" y1="${h - 1}" x2="${w}" y2="${h - 1}" stroke="rgba(255,255,255,0.12)"/>${bars}`;
}

function renderAlerts(alerts) {
  const tbody = document.getElementById('alertsTableBody');
  if (!alerts || alerts.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="4" style="color:var(--text-muted);">Belum ada aktivitas mencurigakan tercatat.</td></tr>';
    return;
  }
  tbody.innerHTML = alerts
    .map(
      (a) => `
      <tr>
        <td class="mono">${new Date(a.time).toLocaleTimeString('id-ID')}</td>
        <td class="mono">${a.ip}</td>
        <td class="mono">${a.path}</td>
        <td style="color:#fda4af;">${a.reason}</td>
      </tr>
    `
    )
    .join('');
}

async function saveRateLimit() {
  const enabled = document.getElementById('rlEnabledToggle').checked;
  const maxPerMinute = Number(document.getElementById('rlMaxInput').value) || 60;
  const res = await fetch('/api/admin/security/rate-limit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ enabled, maxPerMinute })
  });
  if (res.ok) {
    showToast(`Rate Limiter ${enabled ? 'diaktifkan' : 'dimatikan'} (${maxPerMinute} req/menit).`, 'success');
    fetchMetrics();
  }
}

document.getElementById('rlEnabledToggle').addEventListener('change', saveRateLimit);
document.getElementById('saveRlBtn').addEventListener('click', saveRateLimit);

// ---------------- CHECK-IN PETUGAS ----------------
document.getElementById('checkinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = document.getElementById('checkinCodeInput').value.trim().toUpperCase();
  const box = document.getElementById('checkinResultBox');
  box.classList.remove('hidden', 'valid', 'invalid');

  const res = await fetch('/api/admin/checkin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ bookingCode: code })
  });
  const data = await res.json();

  if (res.ok) {
    const bk = data.booking;
    box.classList.add('valid');
    box.innerHTML = `
      <strong style="color:var(--emerald); display:block; margin-bottom:6px;">TIKET VALID — CHECK-IN BERHASIL</strong>
      <div><strong>${bk.movie_title}</strong> (${bk.format})</div>
      <div style="font-size:0.84rem; color:var(--text-muted); margin-top:4px;">
        ${bk.cinema_name} • ${bk.studio_name} • ${bk.show_date} ${bk.show_time}
      </div>
      <div class="mono" style="margin-top:8px;">Kursi: ${bk.seats.join(', ')} • Pembeli: ${bk.buyer_name}</div>
    `;
    showToast('Check-in tiket berhasil!', 'success');
    fetchMetrics();
    fetchBookings();
  } else {
    box.classList.add('invalid');
    box.innerHTML = `
      <strong style="color:#fda4af; display:block; margin-bottom:4px;">CHECK-IN DITOLAK</strong>
      <div style="font-size:0.86rem;">${data.error || 'Tiket tidak valid.'}</div>
    `;
  }
});

// ---------------- CMS MOVIES ----------------
async function fetchMovies() {
  const res = await fetch('/api/admin/movies', { headers: authHeaders() });
  if (!res.ok) return;
  const data = await res.json();
  adminState.movies = data.movies || [];
  renderMoviesTable();
  populateShowtimeMovieSelect();
}

function renderMoviesTable() {
  const tbody = document.getElementById('moviesTableBody');
  tbody.innerHTML = adminState.movies
    .map(
      (m) => `
      <tr>
        <td><img src="${m.poster_url}" alt="${m.title}" class="thumb-mini"/></td>
        <td>
          <strong>${m.title}</strong>
          ${m.is_featured ? '<span class="pill-gold" style="margin-left:6px;">HERO</span>' : ''}
          <br/><small style="color:var(--text-muted);">${m.director} • ${m.age_rating} • ★ ${m.rating}</small>
        </td>
        <td>${m.genre}<br/><small class="mono" style="color:var(--text-muted);">${m.duration_min} mnt</small></td>
        <td><span class="status-tag ${m.status === 'now_showing' ? 'paid' : 'pending'}">${m.status === 'now_showing' ? 'TAYANG' : 'SEGERA'}</span></td>
        <td class="mono">${m.showtime_count}</td>
        <td>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="editMovie(${m.id})">Edit</button>
            <button type="button" class="btn btn-danger-ghost btn-sm" onclick="deleteMovie(${m.id})">Hapus</button>
          </div>
        </td>
      </tr>
    `
    )
    .join('');
}

document.getElementById('openNewMovieBtn').addEventListener('click', () => {
  document.getElementById('cmsMovieModalTitle').textContent = 'Tambah Film Baru';
  document.getElementById('cmsMovieForm').reset();
  document.getElementById('mvEditId').value = '';
  document.getElementById('mvAutoQuery').value = '';
  document.getElementById('mvAutoResults').innerHTML = '';
  document.getElementById('mvInitialPriceGroup').classList.remove('hidden');
  openModal('cmsMovieModal');
});

let lookupResultsCache = [];
document.getElementById('mvAutoSearchBtn').addEventListener('click', async () => {
  const q = document.getElementById('mvAutoQuery').value.trim();
  const box = document.getElementById('mvAutoResults');
  if (q.length < 2) {
    showToast('Masukkan minimal 2 karakter judul film.', 'error');
    return;
  }
  box.innerHTML = '<span style="font-size:0.78rem;color:var(--text-muted);">Mencari data film...</span>';
  const res = await fetch(`/api/admin/movies/lookup?q=${encodeURIComponent(q)}`, {
    headers: authHeaders()
  });
  const data = await res.json();
  if (!res.ok) {
    box.innerHTML = `<span style="font-size:0.78rem;color:#fda4af;">${data.error || 'Gagal mencari.'}</span>`;
    return;
  }
  lookupResultsCache = data.results || [];
  if (lookupResultsCache.length === 0) {
    box.innerHTML = '<span style="font-size:0.78rem;color:var(--text-muted);">Film tidak ditemukan.</span>';
    return;
  }
  box.innerHTML = lookupResultsCache
    .map(
      (item, idx) => `
      <button type="button" onclick="applyLookupMovie(${idx})" style="display:flex; align-items:center; gap:10px; padding:6px 8px; border-radius:6px; border:1px solid var(--border); background:var(--surface); color:var(--text); cursor:pointer; text-align:left;">
        <img src="${item.posterUrl}" alt="" style="width:32px; height:46px; object-fit:cover; border-radius:4px;"/>
        <div style="flex:1;">
          <strong style="font-size:0.82rem; display:block;">${item.title} ${item.year ? `(${item.year})` : ''}</strong>
          <small style="font-size:0.72rem; color:var(--text-muted);">${item.cast ? `Pemeran: ${item.cast}` : item.genre} • ${item.source}</small>
        </div>
        <span class="pill-gold">Pakai</span>
      </button>
    `
    )
    .join('');
});

window.applyLookupMovie = function (idx) {
  const item = lookupResultsCache[idx];
  if (!item) return;
  document.getElementById('mvTitle').value = item.title || '';
  document.getElementById('mvGenre').value = item.genre || '';
  document.getElementById('mvDirector').value = item.director || '';
  document.getElementById('mvDirector').placeholder = item.director ? '' : 'Isi nama sutradara (misal: Denis Villeneuve)';
  document.getElementById('mvDuration').value = item.durationMin || 120;
  document.getElementById('mvRating').value = item.rating || 8.4;
  document.getElementById('mvPosterUrl').value = item.posterUrl || '';
  document.getElementById('mvBackdropUrl').value = item.backdropUrl || '';
  document.getElementById('mvSynopsis').value = item.synopsis || '';
  document.getElementById('mvAutoResults').innerHTML = '';
  showToast(`Data "${item.title}" diisikan otomatis!`, 'success');
};

window.editMovie = function (id) {
  const m = adminState.movies.find((x) => x.id === id);
  if (!m) return;
  document.getElementById('cmsMovieModalTitle').textContent = `Edit Film: ${m.title}`;
  document.getElementById('mvEditId').value = m.id;
  document.getElementById('mvTitle').value = m.title;
  document.getElementById('mvGenre').value = m.genre;
  document.getElementById('mvDirector').value = m.director;
  document.getElementById('mvDuration').value = m.duration_min;
  document.getElementById('mvAgeRating').value = m.age_rating;
  document.getElementById('mvRating').value = m.rating;
  document.getElementById('mvStatus').value = m.status;
  document.getElementById('mvPosterUrl').value = m.poster_url;
  document.getElementById('mvBackdropUrl').value = m.backdrop_url;
  document.getElementById('mvTrailerUrl').value = m.trailer_url || '';
  document.getElementById('mvSynopsis').value = m.synopsis;
  document.getElementById('mvIsFeatured').checked = Boolean(m.is_featured);
  document.getElementById('mvInitialPriceGroup').classList.add('hidden');
  openModal('cmsMovieModal');
};

document.getElementById('cmsMovieForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('mvEditId').value;
  const payload = {
    title: document.getElementById('mvTitle').value,
    genre: document.getElementById('mvGenre').value,
    director: document.getElementById('mvDirector').value,
    durationMin: Number(document.getElementById('mvDuration').value),
    ageRating: document.getElementById('mvAgeRating').value,
    rating: Number(document.getElementById('mvRating').value),
    status: document.getElementById('mvStatus').value,
    posterUrl: document.getElementById('mvPosterUrl').value,
    backdropUrl: document.getElementById('mvBackdropUrl').value,
    trailerUrl: document.getElementById('mvTrailerUrl').value,
    synopsis: document.getElementById('mvSynopsis').value,
    isFeatured: document.getElementById('mvIsFeatured').checked
  };
  if (!editId) payload.price = Number(document.getElementById('mvPrice').value) || 0;

  const url = editId ? `/api/admin/movies/${editId}` : '/api/admin/movies';
  const method = editId ? 'PUT' : 'POST';
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (res.ok) {
    closeModal('cmsMovieModal');
    showToast(editId ? 'Film diperbarui.' : 'Film baru diterbitkan.', 'success');
    fetchMovies();
    fetchShowtimes();
  } else {
    showToast(data.error || 'Gagal menyimpan film.', 'error');
  }
});

window.deleteMovie = async function (id) {
  if (!confirm('Hapus film ini beserta seluruh jadwal tayangnya?')) return;
  const res = await fetch(`/api/admin/movies/${id}`, { method: 'DELETE', headers: authHeaders() });
  if (res.ok) {
    showToast('Film dihapus.', 'info');
    fetchMovies();
    fetchShowtimes();
  }
};

// ---------------- CMS SHOWTIMES ----------------
function populateShowtimeMovieSelect() {
  const sel = document.getElementById('stMovieId');
  if (!sel) return;
  sel.innerHTML = adminState.movies.map((m) => `<option value="${m.id}">${m.title}</option>`).join('');
}

async function fetchShowtimes() {
  const res = await fetch('/api/admin/showtimes', { headers: authHeaders() });
  if (!res.ok) return;
  const data = await res.json();
  adminState.showtimes = data.showtimes || [];
  renderShowtimesTable();
}

function renderShowtimesTable() {
  const tbody = document.getElementById('showtimesTableBody');
  tbody.innerHTML = adminState.showtimes
    .map(
      (s) => `
      <tr>
        <td><strong>${s.movie_title}</strong></td>
        <td>${s.cinema_name}<br/><small style="color:var(--text-muted);">${s.city}</small></td>
        <td>${s.studio_name} <span class="format-chip">${s.format}</span></td>
        <td class="mono">${s.show_date}<br/>${s.show_time}</td>
        <td class="mono">${formatRupiah(s.price)}</td>
        <td class="mono">${s.booked_count || 0}/${(s.rows_count || 6) * (s.cols_count || 10)}</td>
        <td>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="editShowtime(${s.id})">Edit</button>
            <button type="button" class="btn btn-danger-ghost btn-sm" onclick="deleteShowtime(${s.id})">Hapus</button>
          </div>
        </td>
      </tr>
    `
    )
    .join('');
}

document.getElementById('openNewShowtimeBtn').addEventListener('click', () => {
  populateShowtimeMovieSelect();
  document.getElementById('cmsShowtimeModalTitle').textContent = 'Tambah Jadwal Tayang';
  document.getElementById('stEditId').value = '';
  document.getElementById('stShowDate').value = new Date().toISOString().slice(0, 10);
  openModal('cmsShowtimeModal');
});

window.editShowtime = function (id) {
  const s = adminState.showtimes.find((x) => x.id === id);
  if (!s) return;
  populateShowtimeMovieSelect();
  document.getElementById('cmsShowtimeModalTitle').textContent = 'Edit Jadwal Tayang';
  document.getElementById('stEditId').value = s.id;
  document.getElementById('stMovieId').value = s.movie_id;
  document.getElementById('stCinemaName').value = s.cinema_name;
  document.getElementById('stCity').value = s.city;
  document.getElementById('stStudioName').value = s.studio_name;
  document.getElementById('stFormat').value = s.format;
  document.getElementById('stShowDate').value = s.show_date;
  document.getElementById('stShowTime').value = s.show_time;
  document.getElementById('stPrice').value = s.price;
  openModal('cmsShowtimeModal');
};

document.getElementById('cmsShowtimeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('stEditId').value;
  const payload = {
    movieId: Number(document.getElementById('stMovieId').value),
    cinemaName: document.getElementById('stCinemaName').value,
    city: document.getElementById('stCity').value,
    studioName: document.getElementById('stStudioName').value,
    format: document.getElementById('stFormat').value,
    showDate: document.getElementById('stShowDate').value,
    showTime: document.getElementById('stShowTime').value,
    price: Number(document.getElementById('stPrice').value)
  };
  const url = editId ? `/api/admin/showtimes/${editId}` : '/api/admin/showtimes';
  const method = editId ? 'PUT' : 'POST';
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (res.ok) {
    closeModal('cmsShowtimeModal');
    showToast(editId ? 'Jadwal diperbarui.' : 'Jadwal ditambahkan.', 'success');
    fetchShowtimes();
    fetchMovies();
  } else {
    showToast(data.error || 'Gagal menyimpan jadwal.', 'error');
  }
});

window.deleteShowtime = async function (id) {
  if (!confirm('Hapus jadwal tayang ini?')) return;
  const res = await fetch(`/api/admin/showtimes/${id}`, { method: 'DELETE', headers: authHeaders() });
  if (res.ok) {
    showToast('Jadwal dihapus.', 'info');
    fetchShowtimes();
    fetchMovies();
  }
};

// ---------------- CMS CONCESSIONS & PROMOS ----------------
async function fetchConcessions() {
  const res = await fetch('/api/admin/concessions', { headers: authHeaders() });
  if (!res.ok) return;
  const data = await res.json();
  adminState.concessions = data.concessions || [];
  document.getElementById('concessionsTableBody').innerHTML = adminState.concessions
    .map(
      (c) => `
      <tr>
        <td><strong>${c.name}</strong></td>
        <td><span class="format-chip">${c.category}</span></td>
        <td style="color:var(--text-muted);">${c.description}</td>
        <td class="mono">${formatRupiah(c.price)}</td>
        <td>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="editConcession(${c.id})">Edit</button>
            <button type="button" class="btn btn-danger-ghost btn-sm" onclick="deleteConcession(${c.id})">Hapus</button>
          </div>
        </td>
      </tr>
    `
    )
    .join('');
}

document.getElementById('openNewConcessionBtn').addEventListener('click', () => {
  document.getElementById('cmsConcessionModalTitle').textContent = 'Tambah Menu F&B';
  document.getElementById('cmsConcessionForm').reset();
  document.getElementById('cnEditId').value = '';
  openModal('cmsConcessionModal');
});

window.editConcession = function (id) {
  const c = adminState.concessions.find((x) => x.id === id);
  if (!c) return;
  document.getElementById('cmsConcessionModalTitle').textContent = 'Edit Menu F&B';
  document.getElementById('cnEditId').value = c.id;
  document.getElementById('cnName').value = c.name;
  document.getElementById('cnCategory').value = c.category;
  document.getElementById('cnPrice').value = c.price;
  document.getElementById('cnDesc').value = c.description;
  openModal('cmsConcessionModal');
};

document.getElementById('cmsConcessionForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('cnEditId').value;
  const payload = {
    name: document.getElementById('cnName').value,
    category: document.getElementById('cnCategory').value,
    price: Number(document.getElementById('cnPrice').value),
    description: document.getElementById('cnDesc').value
  };
  const url = editId ? `/api/admin/concessions/${editId}` : '/api/admin/concessions';
  const method = editId ? 'PUT' : 'POST';
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(payload)
  });
  if (res.ok) {
    closeModal('cmsConcessionModal');
    showToast('Menu F&B disimpan.', 'success');
    fetchConcessions();
  }
});

window.deleteConcession = async function (id) {
  if (!confirm('Hapus menu F&B ini?')) return;
  const res = await fetch(`/api/admin/concessions/${id}`, { method: 'DELETE', headers: authHeaders() });
  if (res.ok) {
    showToast('Menu F&B dihapus.', 'info');
    fetchConcessions();
  }
};

async function fetchPromos() {
  const res = await fetch('/api/admin/promos', { headers: authHeaders() });
  if (!res.ok) return;
  const data = await res.json();
  adminState.promos = data.promos || [];
  document.getElementById('promosTableBody').innerHTML = adminState.promos
    .map(
      (p) => `
      <tr>
        <td class="mono"><strong>${p.code}</strong></td>
        <td>${p.discount_percent}% (maks ${formatRupiah(p.max_discount)})</td>
        <td class="mono">${formatRupiah(p.min_subtotal)}</td>
        <td class="mono">${p.used_count}/${p.quota}</td>
        <td><span class="status-tag ${p.active ? 'paid' : 'cancelled'}">${p.active ? 'AKTIF' : 'NONAKTIF'}</span></td>
        <td>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="editPromo('${p.code}')">Edit</button>
            <button type="button" class="btn btn-danger-ghost btn-sm" onclick="deletePromo('${p.code}')">Hapus</button>
          </div>
        </td>
      </tr>
    `
    )
    .join('');
}

document.getElementById('openNewPromoBtn').addEventListener('click', () => {
  document.getElementById('cmsPromoModalTitle').textContent = 'Tambah Voucher Promo';
  document.getElementById('cmsPromoForm').reset();
  document.getElementById('prEditMode').value = '';
  document.getElementById('prCode').disabled = false;
  document.getElementById('prActive').checked = true;
  openModal('cmsPromoModal');
});

window.editPromo = function (code) {
  const p = adminState.promos.find((x) => x.code === code);
  if (!p) return;
  document.getElementById('cmsPromoModalTitle').textContent = `Edit Promo: ${p.code}`;
  document.getElementById('prEditMode').value = p.code;
  document.getElementById('prCode').value = p.code;
  document.getElementById('prCode').disabled = true;
  document.getElementById('prDesc').value = p.description;
  document.getElementById('prPct').value = p.discount_percent;
  document.getElementById('prMax').value = p.max_discount;
  document.getElementById('prMin').value = p.min_subtotal;
  document.getElementById('prQuota').value = p.quota;
  document.getElementById('prActive').checked = Boolean(p.active);
  openModal('cmsPromoModal');
};

document.getElementById('cmsPromoForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editCode = document.getElementById('prEditMode').value;
  const payload = {
    code: document.getElementById('prCode').value.trim().toUpperCase(),
    description: document.getElementById('prDesc').value,
    discountPercent: Number(document.getElementById('prPct').value),
    maxDiscount: Number(document.getElementById('prMax').value),
    minSubtotal: Number(document.getElementById('prMin').value),
    quota: Number(document.getElementById('prQuota').value),
    active: document.getElementById('prActive').checked
  };
  const url = editCode ? `/api/admin/promos/${encodeURIComponent(editCode)}` : '/api/admin/promos';
  const method = editCode ? 'PUT' : 'POST';
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (res.ok) {
    closeModal('cmsPromoModal');
    showToast('Voucher promo disimpan.', 'success');
    fetchPromos();
  } else {
    showToast(data.error || 'Gagal menyimpan promo.', 'error');
  }
});

window.deletePromo = async function (code) {
  if (!confirm(`Hapus kode promo ${code}?`)) return;
  const res = await fetch(`/api/admin/promos/${encodeURIComponent(code)}`, {
    method: 'DELETE',
    headers: authHeaders()
  });
  if (res.ok) {
    showToast('Voucher promo dihapus.', 'info');
    fetchPromos();
  }
};

// ---------------- TRANSACTIONS & CSV EXPORT ----------------
async function fetchBookings() {
  const status = document.getElementById('txStatusFilter').value;
  const q = document.getElementById('txSearchInput').value.trim();
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (q) params.set('q', q);

  const res = await fetch(`/api/admin/bookings?${params.toString()}`, { headers: authHeaders() });
  if (!res.ok) return;
  const data = await res.json();
  adminState.bookings = data.bookings || [];
  document.getElementById('bookingsTableBody').innerHTML = adminState.bookings
    .map(
      (b) => `
      <tr>
        <td class="mono">${b.booking_code}</td>
        <td>${b.buyer_name}<br/><small style="color:var(--text-muted)">${b.buyer_email}</small></td>
        <td>${b.movie_title}<br/><small style="color:var(--text-muted)">${b.cinema_name} • ${b.show_time}</small></td>
        <td class="mono">${b.seats.join(', ')}</td>
        <td class="mono">${formatRupiah(b.total_price)}</td>
        <td><span class="status-tag ${b.status === 'PAID' || b.status === 'USED' ? 'paid' : b.status === 'PENDING_PAYMENT' ? 'pending' : 'cancelled'}">${b.status}</span></td>
      </tr>
    `
    )
    .join('');
}

document.getElementById('txStatusFilter').addEventListener('change', fetchBookings);
document.getElementById('txSearchInput').addEventListener('input', fetchBookings);

document.getElementById('exportCsvBtn').addEventListener('click', () => {
  if (adminState.bookings.length === 0) {
    showToast('Tidak ada data untuk diekspor.', 'error');
    return;
  }
  const headers = ['booking_code', 'buyer_name', 'buyer_email', 'movie_title', 'cinema_name', 'show_date', 'show_time', 'seats', 'total_price', 'status'];
  const rows = adminState.bookings.map((b) =>
    [
      b.booking_code,
      `"${String(b.buyer_name).replace(/"/g, '""')}"`,
      b.buyer_email,
      `"${String(b.movie_title).replace(/"/g, '""')}"`,
      `"${String(b.cinema_name).replace(/"/g, '""')}"`,
      b.show_date,
      b.show_time,
      `"${b.seats.join(' ')}"`,
      b.total_price,
      b.status
    ].join(',')
  );
  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `cinepass-transaksi-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  showToast('File CSV transaksi diunduh.', 'success');
});

initAdmin();
