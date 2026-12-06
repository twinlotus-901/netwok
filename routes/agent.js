const express = require('express');
const router = express.Router();
const { prisma } = require('../prisma/client');

const AGENT_OFFLINE_AFTER_MS = 15000;

function requireAgentKey(req, res, next) {
  const key = req.header('x-api-key');
  if (!process.env.AGENT_KEY) {
    console.error('AGENT_KEY tidak diset di environment.');
    return res.status(500).json({ error: 'Server belum dikonfigurasi (AGENT_KEY).' });
  }
  if (!key || key !== process.env.AGENT_KEY) {
    return res.status(401).json({ error: 'API key tidak valid.' });
  }
  next();
}

// Update (atau buat) baris lastSeen agent di database.
async function touchAgentLastSeen() {
  await prisma.agentStatus.upsert({
    where: { id: 1 },
    update: { lastSeen: new Date() },
    create: { id: 1, lastSeen: new Date() },
  });
}

// GET /agent/devices - daftar device untuk di-ping oleh agent
router.get('/devices', requireAgentKey, async (req, res) => {
  try {
    const devices = await prisma.device.findMany({
      select: { id: true, ip: true },
      orderBy: { id: 'asc' },
    });
    res.json(devices);
  } catch (error) {
    console.error('GET /agent/devices error:', error.message);
    res.status(500).json({ error: 'Gagal mengambil daftar device.' });
  }
});

// POST /agent/report - hasil ping dari agent: [{id, status, latency}]
router.post('/report', requireAgentKey, async (req, res) => {
  try {
    const reports = req.body;
    if (!Array.isArray(reports)) {
      return res.status(400).json({ error: 'Body harus array laporan.' });
    }

    // Validasi isi laporan (array kosong valid — cukup update lastSeen)
    const valid = [];
    for (const r of reports) {
      const id = Number(r && r.id);
      const status = r && r.status;
      const latencyRaw = r ? r.latency : undefined;
      if (!Number.isInteger(id) || id <= 0) continue;
      if (status !== 'online' && status !== 'offline') continue;
      let latency = null;
      if (status === 'online') {
        const n = Number(latencyRaw);
        latency = Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
      }
      valid.push({ id, status, latency });
    }

    await prisma.$transaction(async (tx) => {
      // Abaikan id yang sudah tidak ada: cek yang benar-benar ada dulu.
      const existing = await tx.device.findMany({
        where: { id: { in: valid.map((v) => v.id) } },
        select: { id: true },
      });
      const existingIds = new Set(existing.map((d) => d.id));

      for (const v of valid) {
        if (!existingIds.has(v.id)) continue;
        await tx.device.update({
          where: { id: v.id },
          data: {
            status: v.status,
            latency: v.status === 'online' ? v.latency : null,
          },
        });
      }

      await tx.agentStatus.upsert({
        where: { id: 1 },
        update: { lastSeen: new Date() },
        create: { id: 1, lastSeen: new Date() },
      });
    });

    res.json({ ok: true, updated: valid.length });
  } catch (error) {
    console.error('POST /agent/report error:', error.message);
    res.status(500).json({ error: 'Gagal menyimpan laporan agent.' });
  }
});

// GET /agent/status - PUBLIK (tanpa API key): status agent untuk frontend
router.get('/status', async (req, res) => {
  try {
    const row = await prisma.agentStatus.findUnique({ where: { id: 1 } });
    if (!row) {
      return res.json({ lastSeen: null, online: false });
    }
    const age = Date.now() - new Date(row.lastSeen).getTime();
    res.json({
      lastSeen: row.lastSeen,
      online: age <= AGENT_OFFLINE_AFTER_MS,
    });
  } catch (error) {
    console.error('GET /agent/status error:', error.message);
    res.status(500).json({ lastSeen: null, online: false });
  }
});

// Simpan lastSeen juga saat agent hanya "check in" (opsional dipakai agent)
router.post('/checkin', requireAgentKey, async (req, res) => {
  try {
    await touchAgentLastSeen();
    res.json({ ok: true });
  } catch (error) {
    console.error('POST /agent/checkin error:', error.message);
    res.status(500).json({ error: 'Gagal checkin.' });
  }
});

module.exports = router;
