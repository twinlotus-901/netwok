// ============================================================
// TIDAK DIPAKAI LAGI DI SERVER.
// Logika ping ICMP dipindahkan ke agent/agent.js (agent berjalan
// di laptop dalam jaringan lokal, tanpa Docker). File ini hanya
// disimpan sebagai referensi agar require() lama tidak error.
// ============================================================

/**
 * (USANG) Dulu: monitor semua perangkat dengan ICMP ping tiap 5 detik.
 * Sekarang tidak melakukan apa-apa; logika ping pindah ke agent/agent.js.
 */
async function monitorDevices() {
  console.warn('monitorDevices() usang — tidak melakukan apa pun. Lihat agent/agent.js.');
}

/**
 * (USANG) Dulu: mulai interval monitoring. Tidak dipanggil dari server.js lagi.
 */
function startMonitoring(intervalMs = 5000) {
  console.log('startMonitoring usang: monitoring sekarang dilakukan oleh agent/.');
}

module.exports = { monitorDevices, startMonitoring };
