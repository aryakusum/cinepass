# Panduan Lengkap Deploy dari Nol di AWS EC2 (Fresh Setup → Docker/Nginx → Uji Keamanan Multi-Device)

Panduan ini disusun langkah demi langkah mulai dari **belum punya server EC2 sama sekali**, hingga aplikasi **CinePass** berjalan di balik **Nginx** dan siap diuji dengan **3 perangkat terpisah** untuk Tugas Besar Topik C (Ketersediaan).

---

## 1. Push Proyek ke GitHub (Dari Laptop Dev)

Proyek sudah dilengkapi `.gitignore` yang mengecualikan `node_modules/`, `ticketwar.db*`, dan `.env` agar repository bersih dan kunci rahasia tidak ikut ter-upload.

```bash
cd C:\Users\aryas\.gemini\antigravity\scratch\ticket-war-ec2-security
git init
git add .
git commit -m "CinePass EC2 Security & 3D Cinema App"
git branch -M main
git remote add origin <URL_REPO_GITHUB_ANDA>
git push -u origin main
```

---

## 2. Membuat Instance AWS EC2 Baru dari Nol (AWS Console)

1. Masuk ke **AWS Management Console** → cari layanan **EC2** → klik **Launch instance**.
2. **Name and tags:** isi `cinepass-ec2`.
3. **Application and OS Images (AMI):** pilih **Ubuntu** → **Ubuntu Server 24.04 LTS (HVM)** *(Free tier eligible)*.
4. **Instance type:** pilih **`t2.micro`** atau **`t3.micro`** *(Free tier eligible)*.
5. **Key pair (login):**
   - Klik **Create new key pair**.
   - Name: `cinepass-key` | Type: `RSA` | Format: **`.pem`** → klik **Create key pair** (file `cinepass-key.pem` akan terunduh, simpan di folder aman, misal `C:\Users\aryas\.ssh\cinepass-key.pem`).
6. **Network settings (Firewall / Security Group):**
   - Klik **Edit** atau centang langsung:
     - **Allow SSH traffic from** → pilih **My IP** (Port `22`).
     - **Allow HTTP traffic from the internet** (Port `80`, source `0.0.0.0/0` — wajib agar User & Penyerang bisa mengakses web).
7. **Configure storage:** ubah ukuran ke **`20 GiB` `gp3`** (aman dalam kuota Free Tier 30 GiB, cukup untuk image Docker).
8. Klik **Launch instance** → tunggu status berubah menjadi **Running**, lalu catat **Public IPv4 address** instance Anda (misal `54.169.xxx.xxx`).

---

## 3. Masuk ke EC2 via SSH

### Dari Windows (PowerShell):
Atur izin file `.pem` dulu (sekali saja), lalu konek ke user `ubuntu`:
```powershell
icacls "C:\Users\aryas\.ssh\cinepass-key.pem" /inheritance:r
icacls "C:\Users\aryas\.ssh\cinepass-key.pem" /grant:r "$($env:USERNAME):(R)"
ssh -i "C:\Users\aryas\.ssh\cinepass-key.pem" ubuntu@<EC2_PUBLIC_IP>
```

### Dari macOS / Linux:
```bash
chmod 400 ~/.ssh/cinepass-key.pem
ssh -i ~/.ssh/cinepass-key.pem ubuntu@<EC2_PUBLIC_IP>
```

---

## 4. Instalasi Fresh di EC2 Ubuntu

Setelah masuk ke terminal Ubuntu EC2, pilih salah satu cara berikut:

### Opsi A (Rekomendasi): Install Docker + Nginx di Container
Pada opsi ini, **Nginx berjalan otomatis di dalam container** (`cinepass-nginx`) sehingga Anda tidak perlu mengonfigurasi Nginx di host Ubuntu. *(Pastikan tidak ada Nginx host yang memakai port `80`.)*

```bash
# 1. Update sistem & install Git
sudo apt update && sudo apt upgrade -y
sudo apt install -y git ca-certificates curl

# 2. Install Docker Engine & Docker Compose Plugin
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER

# 3. Terapkan grup docker (atau logout lalu SSH masuk lagi)
newgrp docker

# 4. Pastikan Docker & Compose aktif
docker --version
docker compose version

# 5. Tarik repo CinePass dari GitHub
git clone <URL_REPO_GITHUB_ANDA> ~/cinepass
cd ~/cinepass

# 6. (Opsional) Jika pakai Midtrans Snap asli, salin .env.example dan isi key Sandbox:
# cp .env.example .env && nano .env

# 7. Build & jalankan container App + Nginx
docker compose up -d --build
docker compose ps
```
Cek kesehatan container:
```bash
curl http://127.0.0.1/api/health
```
Jika muncul `{"status":"ok","database":"connected",...}`, berarti **CinePass + Nginx + SQLite** sudah aktif di `http://<EC2_PUBLIC_IP>`!

*(Catatan: Jika di kemudian hari Anda melakukan `git push` update dari laptop, cukup jalankan di EC2: `cd ~/cinepass && git pull origin main && docker compose up -d --build`.)*

---

### Opsi B (Alternatif Tanpa Docker): Install Nginx & Node.js 24 Langsung di Host Ubuntu
Gunakan opsi ini jika Anda ingin menginstal Nginx langsung sebagai layanan sistem Ubuntu (`systemctl`):

```bash
# 1. Update sistem & install Nginx + Git
sudo apt update && sudo apt upgrade -y
sudo apt install -y nginx git curl

# 2. Install Node.js 24 & PM2
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2

# 3. Tarik repo & jalankan aplikasi
git clone <URL_REPO_GITHUB_ANDA> /var/www/cinepass
cd /var/www/cinepass
npm install --omit=dev
npm run seed
pm2 start src/server.js --name cinepass
pm2 save
pm2 startup

# 4. Aktifkan Nginx Reverse Proxy
sudo cp nginx/vulnerable.conf /etc/nginx/sites-available/cinepass
sudo ln -sf /etc/nginx/sites-available/cinepass /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl enable --now nginx
```

---

## 5. Arsitektur Pengujian 3 Device (Server EC2 + DevOps + Penyerang)

```
+-----------------------------+          +-----------------------------+
|   DEVICE 2: DEV / DEVOPS    |          |   DEVICE 3: PENYERANG       |
|   (Wi-Fi Kampus / Rumah)    |          |   (Hotspot HP / Tethering)  |
|   Public IP: A.A.A.A        |          |   Public IP: B.B.B.B        |
|                             |          |                             |
| - SSH ke EC2 (ubah Nginx)   |          | - Hanya bawa file:          |
| - Buka /admin.html (Monitor)|          |   attacker-kit/             |
| - Simulasi User Normal      |          |   flood-attacker.js         |
+--------------+--------------+          +--------------+--------------+
               |                                        |
               | HTTP (Trafik Sah + Admin)              | HTTP Flood (Bot)
               +--------------------+-------------------+
                                    |
                                    v
               +----------------------------------------+
               |      DEVICE 1: AWS EC2 INSTANCE        |
               |      (Ubuntu 24.04 - Public IP :80)    |
               |                                        |
               |  [Nginx :80] -> Rate Limit per IP      |
               |       │                                |
               |       ▼                                |
               |  [CinePass Node.js :3000 + SQLite]     |
               +----------------------------------------+
```

> **Penting:** Jangan hubungkan Device DevOps dan Device Penyerang ke Wi-Fi yang sama! Gunakan **Hotspot HP** pada Device Penyerang agar Public IP berbeda, sehingga pemblokiran IP penyerang tidak ikut memblokir Device DevOps/User Normal.

---

## 6. Skenario Demo Live (Before vs After)

### Tahap A — Kondisi Awal (Rentan / BEFORE)
1. **Di Device 2 (SSH ke EC2):** Pasang konfigurasi Nginx **tanpa** *rate limiting*:
   - **Opsi A (Docker):**
     ```bash
     cd ~/cinepass
     NGINX_CONF=docker-vulnerable.conf docker compose up -d --force-recreate nginx
     ```
   - **Opsi B (Host Nginx):**
     ```bash
     sudo cp /var/www/cinepass/nginx/vulnerable.conf /etc/nginx/sites-available/cinepass
     sudo nginx -t && sudo systemctl reload nginx
     ```
2. **Di Device 2 (Browser):**
   - Tab 1: Buka `http://<EC2_PUBLIC_IP>/admin.html` (login `admin@cinepass.id` / `admin1234`), buka tab **Security & Traffic**.
   - Tab 2: Buka `http://<EC2_PUBLIC_IP>` sebagai User Normal.
3. **Di Device 3 (Laptop Penyerang — Hotspot HP):** Jalankan serangan menggunakan `attacker-kit/flood-attacker.js`:
   ```bash
   node flood-attacker.js --target http://<EC2_PUBLIC_IP> --concurrency 80 --requests 600 --mode movies
   ```
4. **Amati Hasil BEFORE:** Mayoritas *request* penyerang diteruskan ke server (`HTTP 200` atau `5xx/Timeout`), `HTTP 429 = 0`, grafik trafik di `/admin.html` melonjak, dan beban CPU EC2 (`docker stats` / `htop`) meningkat tajam.

### Tahap B — Penerapan Pengamanan (Hardened / AFTER)
1. **Di Device 2 (SSH ke EC2):** Aktifkan konfigurasi *hardened* (`limit_req_zone` `10r/s`, `burst=20`, `limit_conn 10`, status `429`):
   - **Opsi A (Docker):**
     ```bash
     cd ~/cinepass
     NGINX_CONF=docker-hardened.conf docker compose up -d --force-recreate nginx
     ```
   - **Opsi B (Host Nginx):**
     ```bash
     sudo cp /var/www/cinepass/nginx/hardened.conf /etc/nginx/sites-available/cinepass
     sudo nginx -t && sudo systemctl reload nginx
     ```
   *(Opsional pada Opsi B)* Pasang `fail2ban` dengan menyalin `nginx/fail2ban-cinepass.conf` ke `/etc/fail2ban/jail.d/cinepass.conf` lalu `sudo systemctl restart fail2ban`.
2. **Di Device 3 (Laptop Penyerang):** Jalankan ulang serangan yang sama persis:
   ```bash
   node flood-attacker.js --target http://<EC2_PUBLIC_IP> --concurrency 80 --requests 600 --mode movies
   ```
3. **Amati Hasil AFTER untuk Paper:**
   - **Terminal Penyerang:** Mayoritas *bot flood* ditolak cepat oleh Nginx dengan **`HTTP 429 (Blokir)`**.
   - **Admin Console (`/admin.html` di Device 2):** Grafik batang merah (`429`) dan tabel log IP penyerang muncul *real-time*, sementara dashboard Admin tetap responsif karena `/api/admin/` dipisahkan dari *rate limit* publik.
   - **User Normal (Device 2):** Tetap bisa menjelajahi film, memilih kursi **3D Auditorium**, dan memesan tiket (`HTTP 200`).
