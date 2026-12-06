// ============================================================
// AGENT — ping ICMP di jaringan lokal, lapor hasil ke server.
// Berjalan di laptop dalam jaringan lokal (TANPA Docker).
// Node.js >= 18 (pakai fetch bawaan).
// ============================================================
require('dotenv').config();

const ping = require('ping');

const SERVER_URL = (process.env.SERVER_URL || 'http://localhost:3000').replace(/\/+$/, '');
const AGENT_KEY = process.env.AGENT_KEY || '';
const INTERVAL_MS = Number(process.env.INTERVAL_MS || 5000);

if (!AGENT_KEY) {
  console.error('[agent] AGENT_KEY belum diisi di agent/.env. Agent tidak bisa lapor ke server.');
  process.exit(1);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Ambil daftar device dari server: [{id, ip}]
async function fetchDevices() {
  const res = await fetch(`${SERVER_URL}/agent/devices`, {
    headers: { 'x-api-key': AGENT_KEY },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GET /agent/devices ${res.status} ${text}`);
  }
  const devices = await res.json();
  if (!Array.isArray(devices)) throw new Error('Respons /agent/devices bukan array');
  return devices.filter((d) => d && typeof d.ip === 'string' && d.ip.trim());
}

// Ping semua IP secara PARALEL, timeout 2 detik.
// Library 'ping' otomatis pakai perintah ping bawaan OS (Windows/Linux).
async function pingAll(devices) {
  return Promise.all(
    devices.map(async (device) => {
      const id = Number(device.id);
      try {
        const res = await ping.promise.probe(device.ip.trim(), { timeout: 2 });
        let latency = null;
        if (res.alive) {
          if (typeof res.time === 'number' && Number.isFinite(res.time)) {
            latency = Math.round(res.time);
          } else if (typeof res.time === 'string') {
            const n = Number(res.time);
            latency = Number.isFinite(n) ? Math.round(n) : null;
          }
        }
        return { id, status: res.alive ? 'online' : 'offline', latency: res.alive ? latency : null };
      } catch (err) {
        console.error(`[agent] ping ${device.ip} gagal: ${err.message}`);
        return { id, status: 'offline', latency: null };
      }
    })
  );
}

// Kirim hasil ping ke server.
async function sendReport(reports) {
  const res = await fetch(`${SERVER_URL}/agent/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': AGENT_KEY },
    body: JSON.stringify(reports),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`POST /agent/report ${res.status} ${text}`);
  }
  return res.json();
}

// Satu siklus lengkap: ambil daftar -> ping semua -> lapor.
async function runCycle() {
  const cycleStart = Date.now();
  try {
    const devices = await fetchDevices();
    if (devices.length === 0) {
      // Tetap lapor array kosong supaya lastSeen ter-update di server
      // dan dashboard tidak menampilkan "Agent offline".
      await sendReport([]);
      console.log('[agent] Tidak ada device terdaftar — lastSeen tetap diperbarui.');
      return;
    }
    const reports = await pingAll(devices);
    const result = await sendReport(reports);
    const online = reports.filter((r) => r.status === 'online').length;
    console.log(
      `[agent] ${new Date().toLocaleTimeString()} — ${reports.length} device ` +
      `(${online} online, ${reports.length - online} offline), tersimpan: ${result.updated ?? '?'}`
    );
  } catch (err) {
    // Server tidak bisa dihubungi / error lain: log, jangan crash.
    console.error(`[agent] Siklus gagal: ${err.message}`);
  } finally {
    const elapsed = Date.now() - cycleStart;
    const wait = Math.max(0, INTERVAL_MS - elapsed);
    // setTimeout berantai: siklus baru mulai setelah siklus sebelumnya selesai + jeda.
    setTimeout(runCycle, wait);
  }
}

console.log(`[agent] Agent dimulai. Server: ${SERVER_URL}, interval: ${INTERVAL_MS} ms.`);
runCycle();
