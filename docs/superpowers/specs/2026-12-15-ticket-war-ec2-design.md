# Desain Proyek: Pengujian Keamanan Ketersediaan (Rate Limiting & Mitigasi DDoS/Bot Flood) pada Aplikasi Ticket War di AWS EC2

**Mata Kuliah:** Komputasi Awan (BBK3CAB3) — Tugas Besar Topik C (Security Layanan Cloud)  
**Tanggal:** 15 Desember 2026  

---

## 1. Tujuan & Konteks
Membangun aplikasi web **Ticket War** (simulasi pembelian tiket konser/bioskop dengan kuota terbatas) yang di-deploy pada **AWS EC2**, lalu melakukan pengujian keamanan dengan fokus **Ketersediaan** (*rate limiting* dan mitigasi serangan DDoS / *bot flood*) sesuai alur Topik C:
1. Identifikasi aset, risiko, dan skenario ancaman.
2. Uji kondisi awal (sebelum diamankan).
3. Terapkan pengamanan (*hardening* Nginx + `fail2ban`).
4. Uji ulang (sesudah diamankan) dan bandingkan hasilnya untuk bahan paper PDF dan demo presentasi.

### Non-Goals
- Tidak membangun integrasi *payment gateway* sungguhan (cukup simulasi *checkout* & pengurangan stok).
- Tidak menggunakan layanan AWS berbayar di luar *Free Tier* (seperti ALB + AWS WAF).

---

## 2. Pendekatan yang Dipilih
**Pendekatan A: Aplikasi Ticket War (Node.js/Express + SQLite) + Nginx Reverse Proxy di 1 Instance EC2.**

- **Alasan pemilihan:** Cukup 1 instance EC2 (*Free Tier* `t2.micro`/`t3.micro`), tanpa biaya tambahan, konfigurasi transparan untuk dijelaskan di bagian Metodologi paper, dan mudah didemokan *live* menggunakan *load/flood testing tool* (`k6` atau `Locust`).
- **Alternatif yang ditolak:** Pendekatan B (EC2 + ALB + AWS WAF) ditolak karena ALB dan AWS WAF berbayar serta lebih kompleks untuk iterasi demo cepat.

---

## 3. Arsitektur & Komponen

```
[User / Bot Attacker]
        │
        ▼ (HTTP :80)
[Nginx Reverse Proxy]  ──► Kondisi Awal: Tanpa limit_req / limit_conn
        │                  Kondisi Aman: limit_req_zone + limit_conn + fail2ban
        ▼ (127.0.0.1:3000)
[Aplikasi Ticket War (Node.js + Express)]
        │
        ▼
[Database SQLite] (tabel: events, tickets/orders)
```

### Fitur Aplikasi Ticket War (Production-Ready)
- **UI/UX:** Dirancang menggunakan referensi **Mobbin** dan sistem desain **UI/UX Pro Max** (responsif, aksesibel, *dark/light* atau tema modern konser/hiburan).
- **Halaman Utama (`/`):** Katalog event konser & bioskop dengan filter kategori, pencarian, status kuota *real-time*, dan *countdown timer* untuk sesi *ticket war*.
- **Detail Event & Pemilihan Tiket:** Pilihan kategori/tier tiket (misal VIP, Regular, Festival), jumlah tiket, dan *seat/tier availability* secara *real-time*.
- **Checkout & E-Ticket:** Form data pembeli, ringkasan pesanan, simulasi pembayaran instan, serta halaman **E-Ticket / Riwayat Pesanan** dengan kode booking unik (QR/booking code).
- **Endpoint API:**
  - `GET /api/events` & `GET /api/events/:id` — Daftar event, tier tiket, dan sisa stok.
  - `POST /api/tickets/buy` — Membeli tiket (mengurangi stok secara atomik di SQLite).
  - `GET /api/orders/:bookingCode` — Melihat detail e-ticket berdasarkan kode booking.
  - `GET /api/health` — *Health check* untuk memantau responsivitas server saat diserang.

---

## 4. Skenario Pengujian Keamanan (Before vs After)
1. **Kondisi Awal (Rentan):**
   - Nginx meneruskan semua *request* ke aplikasi tanpa pembatasan.
   - Simulasi serangan *bot flood* (misalnya 200–500 *concurrent virtual users* menembak `POST /api/tickets/buy` dan `GET /api/events` secara terus-menerus).
   - **Metrik yang dicatat:** *Response time* (avg, p95), *error rate* (502/504/timeout), CPU & Memory EC2 (`htop`/CloudWatch), dan apakah *user* normal masih bisa membeli tiket.
2. **Penerapan Pengamanan (Hardening):**
   - Konfigurasi **Nginx `limit_req_zone`** (membatasi *request* per IP, misal `10r/s` dengan `burst=20 nodelay`, mengembalikan `429 Too Many Requests` bagi pelanggar) dan **`limit_conn`** (membatasi koneksi simultan per IP).
   - (Opsional/Tambahan) **`fail2ban`** membaca *access/error log* Nginx untuk memblokir sementara IP yang terus-menerus memicu `429`.
3. **Uji Ulang (Setelah Pengamanan):**
   - Menjalankan skenario serangan yang sama persis.
   - **Metrik yang dicatat:** *Request* penyerang ditolak cepat oleh Nginx (`429`), penggunaan CPU/RAM EC2 tetap stabil, dan *user* normal tetap bisa mengakses halaman serta membeli tiket dengan lancar.

---

## 5. Rencana Struktur Proyek
Direktori proyek: `C:\Users\aryas\.gemini\antigravity\scratch\ticket-war-ec2-security`
- `src/` — Kode aplikasi Node.js/Express + UI sederhana.
- `nginx/` — File konfigurasi Nginx (`vulnerable.conf` untuk kondisi awal & `hardened.conf` untuk kondisi aman).
- `tests/` — Skrip pengujian serangan (`k6` / `Locust`) untuk kondisi *before* dan *after*.
- `docs/` — Dokumentasi desain, panduan deploy EC2, dan bahan tabel/analisis untuk paper.
