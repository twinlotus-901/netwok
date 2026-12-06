# Network Monitor Realtime — Arsitektur Hybrid (Server + Agent)

Aplikasi monitoring perangkat jaringan secara realtime untuk sidang KP.
Karena server di-hosting **online** (Railway/VPS) sedangkan perangkat yang di-ping ada di **jaringan lokal**, server tidak bisa melakukan ping sendiri. Maka dipakai arsitektur **agent-based**:

```
┌────────────────────────┐         HTTPS + API key          ┌─────────────────────────┐
│  SERVER (online)       │  <──────────────────────────────>│  AGENT (laptop lokal)   │
│  - Docker container    │   GET  /agent/devices  [{id,ip}] │  - Node.js, TANPA Docker│
│  - Dashboard + API     │   POST /agent/report hasil ping  │  - ping ICMP semua IP   │
│  - MySQL/MariaDB       │                                  │  - tiap 5 detik         │
│  - TIDAK ping lagi     │                                  │  - Promise.all paralel  │
└────────────────────────┘                                  └─────────────────────────┘
        ▲
        │ HTTP polling tiap 5 detik
   Browser (index.html / topology.html / alert.html)
   + banner "Agent offline" jika agent > 15 detik tidak lapor
```

- **Server**: dashboard, API CRUD, database. Tidak melakukan ping.
- **Agent**: script Node.js di laptop dalam jaringan lokal (tanpa Docker). Mengambil daftar device dari server, ping semuanya (paralel, timeout 2 detik), lalu kirim hasilnya ke server lewat HTTPS dengan API key.
- **Frontend**: polling `/devices/test` untuk data device, dan `/agent/status` untuk kesehatan agent. Kalau agent offline, semua status device ditampilkan `unknown` (abu-abu) + banner peringatan, karena data status tidak terbaru.

---

## Struktur

| Path | Fungsi |
|---|---|
| `server.js` | Server Express: static frontend, API `/devices`, login admin, mount `/agent` |
| `routes/devices.js` | CRUD perangkat (POST/PUT/DELETE wajib login admin) |
| `routes/agent.js` | Endpoint agent: `GET /agent/devices`, `POST /agent/report`, publik `GET /agent/status` |
| `services/monitor.js` | **USANG** — dulu dipakai server untuk ping. Kini logika ping ada di `agent/agent.js`. File disimpan hanya agar `require()` lama tidak error |
| `agent/agent.js` | Agent ping (Node.js ≥ 18, tanpa Docker) |
| `agent/package.json` | Dependensi agent sendiri (`ping`, `dotenv`) |
| `prisma/schema.prisma` | Tabel `devices`, `end_devices`, `agent_status` (lastSeen agent) |
| `public/` | `index.html`, `topology.html`, `alert.html`, `login.html` (vanilla JS) |
| `Dockerfile` | Image server (node:22-slim + openssl untuk Prisma) |
| `docker-compose.yml` | Tes lokal/VPS: service `db` (mariadb:11) + `app` |

## Endpoint penting

| Endpoint | Auth | Fungsi |
|---|---|---|
| `GET /agent/devices` | header `x-api-key` | Daftar `[{id, ip}]` untuk di-ping agent |
| `POST /agent/report` | header `x-api-key` | Laporan `[{id, status, latency}]`; id yang sudah dihapus diabaikan |
| `GET /agent/status` | **publik** | `{lastSeen, online}` — agent offline bila tidak lapor > 15 detik |
| `GET /devices`, `GET /devices/test` | publik | Data device untuk dashboard/topologi/alert |
| `POST /devices`, `PUT /devices/:id`, `DELETE /devices/:id` | **login admin** | Aksi tulis |
| `POST /login`, `POST /logout`, `GET /session` | publik | Login admin (bcrypt + session) |

---

## 0. Setup pertama kali (WAJIB setelah clone)

```powershell
npm install
npm run setup
```

`npm run setup` (script `scripts/setup-env.js`) akan otomatis:
- Membuat `AGENT_KEY` dan `SESSION_SECRET` acak.
- Menanyakan username & password admin (input password tersembunyi, minimal 8 karakter + konfirmasi), lalu membuat `ADMIN_PASS_HASH` (bcrypt cost 10).
- Membuat password acak untuk database lokal docker-compose.
- Menulis **`.env`** (server, termasuk `MARIADB_*` untuk docker-compose dan `DATABASE_URL` menunjuk ke service `db`) dan **`agent/.env`** (`SERVER_URL=http://localhost:3000`, `AGENT_KEY` sama dengan server).
- Kalau `.env`/`agent/.env` sudah ada, script bertanya dulu apakah mau ditimpa (default: **tidak**).
- Di akhir menampilkan daftar variabel yang harus disalin ke Railway.

`.env.example` dan `agent/.env.example` tetap ada sebagai contoh tanpa nilai rahasia.

## 1. Menjalankan SERVER lokal (Windows, via Docker)

```powershell
docker compose up -d --build
# Dashboard: http://localhost:3000
```

`docker-compose.yml` membaca semua variabel dari `.env` lewat `env_file` (termasuk `MARIADB_*` untuk service db, dan `DATABASE_URL` yang menunjuk ke host `db`).

## 2. Menjalankan AGENT di laptop jaringan lokal (tanpa Docker)

```powershell
cd agent
npm install
node agent.js
```

`agent/.env` sudah dibuat oleh `npm run setup` (`SERVER_URL=http://localhost:3000`, `AGENT_KEY` sama dengan server). Untuk terhubung ke server online, ganti `SERVER_URL` menjadi domain Railway.

Agent akan log per siklus, contoh:
```
[agent] 10:36:01 — 4 device (1 online, 3 offline), tersimpan: 4
```

> Catatan Windows: library `ping` otomatis memakai `ping.exe` bawaan Windows, jadi output ping Windows didukung langsung.

## 3. Deploy ke Railway (hanya Dockerfile, tanpa compose)

1. Push project ke GitHub (pastikan `.env` TIDAK ikut — sudah ada di `.gitignore`).
2. Di Railway: **New Project → Deploy from GitHub repo**. Railway otomatis memakai `Dockerfile`.
3. Tambahkan variabel di Railway → Variables (nilai yang sama dengan di `.env` lokal, dibuat oleh `npm run setup`):
   - `AGENT_KEY`
   - `SESSION_SECRET`
   - `ADMIN_USER`
   - `ADMIN_PASS_HASH`
   - `DATABASE_URL` — isi dengan referensi plugin: `${{MySQL.MYSQL_URL}}` (bukan nilai manual).
   - (opsional) `PORT` — Railway menyuntik sendiri; `server.js` memakai `process.env.PORT`.
   - Catatan: `MARIADB_*` hanya untuk docker-compose lokal, tidak diisi di Railway.
4. Setelah deploy, salin URL publik (mis. `https://xxxx.up.railway.app`) ke `agent/.env` sebagai `SERVER_URL`, lalu jalankan agent di laptop lokal. (Pengingat ini juga ditampilkan `npm run setup` di akhir.)
5. Buka dashboard dari URL Railway; login di `/login.html` untuk bisa tambah/ubah/hapus device.

## Variabel environment

### Server (`.env` / variabel Railway)
| Variabel | Keterangan |
|---|---|
| `DATABASE_URL` | Koneksi MySQL/MariaDB (`mysql://user:pass@host:port/db`) |
| `AGENT_KEY` | API key yang wajib dikirim agent di header `x-api-key` |
| `SESSION_SECRET` | Secret cookie session login |
| `ADMIN_USER` | Username admin |
| `ADMIN_PASS_HASH` | Hash bcrypt password admin |
| `PORT` | (opsional, default 3000; Railway otomatis) |

### Agent (`agent/.env`)
| Variabel | Keterangan |
|---|---|
| `SERVER_URL` | Alamat server tanpa garis miring di akhir |
| `AGENT_KEY` | Harus sama dengan server |
| `INTERVAL_MS` | (opsional, default 5000) jeda antar siklus ping |

## Keamanan

- Endpoint `/agent/*` memakai **API key** (header `x-api-key`), bukan login.
- Aksi tulis device (POST/PUT/DELETE) wajib **login admin** (session + bcrypt); halaman dashboard/topologi/alert tetap bisa dilihat tanpa login.
- Password admin disimpan sebagai **hash bcrypt** di env, bukan plaintext.
- `.env` (server dan agent) masuk `.gitignore` dan `.dockerignore` — jangan pernah di-commit.
