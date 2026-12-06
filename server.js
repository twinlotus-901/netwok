const express = require('express');
const path = require('path');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { prisma } = require('./prisma/client');
const devicesRouter = require('./routes/devices');
const agentRouter = require('./routes/agent');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Session untuk login admin
if (!process.env.SESSION_SECRET) {
  console.warn('PERINGATAN: SESSION_SECRET tidak diset — pakai secret sementara. Set SESSION_SECRET di .env untuk produksi.');
}
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-ganti-di-produksi',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 }, // 8 jam
}));

// ==================== LOGIN ADMIN ====================
// Username & password hash dari environment (lihat .env.example).
app.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!process.env.ADMIN_USER || !process.env.ADMIN_PASS_HASH) {
      return res.status(500).json({ error: 'Server belum dikonfigurasi (ADMIN_USER / ADMIN_PASS_HASH).' });
    }
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      return res.status(400).json({ error: 'Username dan password wajib diisi.' });
    }
    if (username !== process.env.ADMIN_USER) {
      return res.status(401).json({ error: 'Username atau password salah.' });
    }
    const ok = await bcrypt.compare(password, process.env.ADMIN_PASS_HASH);
    if (!ok) {
      return res.status(401).json({ error: 'Username atau password salah.' });
    }
    req.session.admin = true;
    res.json({ ok: true });
  } catch (error) {
    console.error('Login error:', error.message);
    res.status(500).json({ error: 'Gagal login.' });
  }
});

app.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// Cek apakah sedang login (dipakai frontend untuk tampilkan tombol login/logout)
app.get('/session', (req, res) => {
  const loggedIn = !!(req.session && req.session.admin);
  res.json({ loggedIn, username: loggedIn ? process.env.ADMIN_USER || 'admin' : null });
});

// Serve static files dari folder public
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.use('/devices', devicesRouter);
app.use('/agent', agentRouter);

// GET /devices/test - shared source for dashboard and topology
app.get('/devices/test', async (req, res) => {
  try {
    const devices = await prisma.device.findMany({ orderBy: { id: 'asc' } });
    res.json(devices);
  } catch (error) {
    console.error('Error fetching devices test route:', error.message);
    res.status(500).json({ error: 'Gagal mengambil data perangkat.' });
  }
});

// Health check / ping endpoint (untuk frontend polling)
const ping = require('ping');
app.post('/ping', async (req, res) => {
  const { ip } = req.body || {};
  if (!ip || typeof ip !== 'string' || !ip.trim()) {
    return res.status(400).json({ error: 'IP diperlukan.' });
  }
  try {
    const result = await ping.promise.probe(ip.trim(), { timeout: 2 });
    const alive = !!result.alive;
    let latency = null;
    if (alive && typeof result.time === 'number' && Number.isFinite(result.time)) {
      latency = Math.round(result.time);
    } else if (alive && typeof result.time === 'string') {
      const n = Number(result.time);
      latency = Number.isFinite(n) ? Math.round(n) : null;
    }
    res.json({ ip: ip.trim(), status: alive ? 'online' : 'offline', latency });
  } catch (e) {
    res.json({ ip: ip.trim(), status: 'offline', latency: null });
  }
});

// Redirect root ke /index.html
app.get('/', (req, res) => {
  res.redirect('/index.html');
});

// Start server
async function start() {
  try {
    // Ping ICMP dilakukan oleh agent di jaringan lokal (folder agent/), bukan server.
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Network Monitor berjalan di port ${PORT}`);
      console.log(`  - Index   : http://localhost:${PORT}/index.html`);
      console.log(`  - Topology: http://localhost:${PORT}/topology.html`);
      console.log(`  - API     : http://localhost:${PORT}/devices`);
    });
  } catch (error) {
    console.error('Gagal memulai server:', error.message);
    process.exit(1);
  }
}

start();
