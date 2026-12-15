# CinePass Portable Attacker Kit (Device Terpisah)

Folder ini berisi skrip serangan *bot flood* yang **berdiri sendiri (zero-dependency)** untuk dijalankan dari **laptop/VM Penyerang yang berbeda** dari laptop DevOps dan server AWS EC2.

## Prasyarat di Laptop Penyerang
- Terpasang **Node.js 18+** (`node -v`). Tidak perlu `npm install`.
- **Penting (Jaringan Berbeda):** Hubungkan laptop Penyerang ke **Hotspot HP / jaringan internet yang berbeda** dari laptop DevOps agar memiliki **Public IP yang berbeda**.

## Cara Menjalankan Serangan

1. Salin hanya file `flood-attacker.js` ke laptop Penyerang.
2. Jalankan serangan ke katalog film (`/api/movies`):
   ```bash
   node flood-attacker.js --target http://<EC2_PUBLIC_IP> --concurrency 80 --requests 600 --mode movies
   ```
3. Atau serang endpoint peta kursi (`/api/showtimes/1/seats`):
   ```bash
   node flood-attacker.js --target http://<EC2_PUBLIC_IP> --concurrency 60 --requests 500 --mode seats
   ```

## Membaca Hasil untuk Paper
- **Kondisi BEFORE (`nginx/vulnerable.conf`):** Mayoritas *request* mendapat `HTTP 200` atau `5xx/Timeout`, CPU EC2 melonjak, dan pengguna normal ikut melambat.
- **Kondisi AFTER (`nginx/hardened.conf`):** Sebagian besar *bot flood* langsung ditolak cepat oleh Nginx dengan `HTTP 429 (Blokir)`, sementara laptop DevOps & pengguna normal tetap mendapatkan `HTTP 200` dengan lancar.

## Benchmark Otomatis 3x Pengulangan untuk Paper (`benchmark.js`)
Untuk menghasilkan tabel laporan resmi (`Markdown` + `CSV`) dengan 3x pengulangan dan beberapa tingkat *concurrency*:
```bash
# Fase BEFORE (nginx/docker-vulnerable.conf)
node benchmark.js --target http://<EC2_PUBLIC_IP> --phase before --levels 50,100,200 --requests 300 --reps 3

# Fase AFTER (nginx/docker-hardened.conf)
node benchmark.js --target http://<EC2_PUBLIC_IP> --phase after --levels 50,100,200 --requests 300 --reps 3
```
Skrip akan menyimpan `benchmark-report-before.md`/`.csv` dan `benchmark-report-after.md`/`.csv` yang siap disalin ke bagian *Hasil dan Analisis* paper PDF.
