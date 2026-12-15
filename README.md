# CinePass — Cinema Ticket Booking & AWS EC2 Security Testing

Aplikasi pemesanan tiket bioskop *production-ready* berbasis **Node.js**, **Express**, **SQLite (`node:sqlite`)**, **Three.js (3D Auditorium)**, **GSAP**, dan **Midtrans Snap Payment Gateway**, dirancang khusus untuk demonstrasi dan pengujian keamanan **Tugas Besar Komputasi Awan — Topik C (Ketersediaan: Rate Limiting & Mitigasi Bot Flood/DDoS di AWS EC2)**.

---

## Fitur Utama

### 1. Storefront & Pengalaman Penonton (`/`)
- **3D Auditorium Interaktif (Three.js):** Pemilih kursi 3D bertingkat dengan fitur **POV "Lihat dari Kursi"** serta tata letak otomatis sesuai format studio:
  - **IMAX (`8 × 14` = 112 kursi):** Layar melengkung lebar & 2 lorong.
  - **4DX (`6 × 12` = 72 kursi):** 3 pod kursi gerak hidrolik per baris.
  - **The Premiere (`4 × 6` = 24 kursi):** Sofa *recliner* lebar dengan meja pasangan.
  - **2D Regular (`6 × 10` = 60 kursi):** Tata letak studio klasik.
- **Sinkronisasi Kursi Real-Time (SSE):** Kursi yang baru dipesan atau dilepas oleh pengguna lain langsung diperbarui di peta 3D & 2D tanpa *refresh*.
- **Midtrans Snap & Sandbox Simulator:** Mendukung popup resmi Midtrans Snap (`.env`) sekaligus *Sandbox Simulator* (QRIS, BCA VA, Mandiri VA, GoPay, OVO) + webhook notifikasi berverifikasi `SHA-512`.
- **F&B Add-ons, Kode Promo & E-Ticket QR:** Penambahan paket *popcorn/minuman*, validasi promo (`CINEPASS20`, `WAR50`), QR SVG check-in, dan cetak PDF.

### 2. Admin & EC2 Security Console (`/admin.html`)
- **Security & Traffic Monitor:** Grafik trafik *real-time* (Total Request vs `HTTP 429`), metrik server, sakelar *App Rate Limiter*, dan log IP penyerang.
- **Check-In Petugas:** Validasi kode booking/QR E-Ticket (`PAID` → `USED`) untuk mencegah pemakaian ganda.
- **CMS Lengkap (CRUD):** Kelola **Film**, **Jadwal Tayang** (otomatis menyesuaikan kapasitas format studio), **Menu F&B**, **Voucher Promo**, dan **Laporan Transaksi + Export CSV**.
- **Auto-Release Sweeper:** Melepas kursi dari pesanan `PENDING_PAYMENT` yang kedaluwarsa (>10 menit) secara otomatis.

### 3. Perangkat Pengujian Keamanan EC2 (Before vs After)
- **Nginx Reverse Proxy Configs:**
  - `nginx/vulnerable.conf` & `nginx/docker-vulnerable.conf` (Kondisi Awal / Rentan)
  - `nginx/hardened.conf` & `nginx/docker-hardened.conf` (Kondisi Aman dengan `limit_req_zone` `10r/s`, `burst=20`, `limit_conn 10`, HTTP `429`)
  - `nginx/fail2ban-cinepass.conf` (Opsional blokir IP berulang di host EC2)
- **Portable Attacker Kit (`attacker-kit/flood-attacker.js`):** Skrip *bot flood* *zero-dependency* untuk dijalankan dari device penyerang terpisah.

---

## Akun Demo
- **User:** `demo@cinepass.id` / `demo1234`
- **Admin Console (`/admin.html`):** `admin@cinepass.id` / `admin1234`

---

## Menjalankan Secara Lokal
```bash
npm install
npm run seed
npm test
npm start
```
Buka `http://localhost:3000` untuk storefront dan `http://localhost:3000/admin.html` untuk Admin & Security Console.

---

## Deploy ke AWS EC2 & Panduan Pengujian Multi-Device
Ikuti panduan lengkap mulai dari pembuatan instance AWS EC2 baru, SSH, instalasi Docker + Nginx, hingga skenario demo 3 device di:
- **[Panduan Deploy & Uji Keamanan AWS EC2](docs/ec2-deployment-guide.md)**
- **[Panduan Portable Attacker Kit](attacker-kit/README.md)**
