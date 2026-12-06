const express = require('express');
const router = express.Router();
const { prisma } = require('../prisma/client');

/*
  Example payload from end device:
  {
    "ip": "192.168.1.50",
    "hostname": "Laptop-Andi",
    "mac": "00:1A:2B:3C:4D:5E",
    "ap": "192.168.1.1"
  }
*/

router.post('/', async (req, res) => {
  try {
    const { ip, hostname, mac, ap } = req.body || {};

    if (!ip || typeof ip !== 'string' || !ip.trim()) {
      return res.status(400).json({ error: 'IP wajib diisi.' });
    }

    const endDevice = await prisma.endDevice.upsert({
      where: { ip_ap: { ip: ip.trim(), ap: ap && typeof ap === 'string' ? ap.trim() : '' } },
      update: {
        hostname: hostname && typeof hostname === 'string' ? hostname.trim() : null,
        mac: mac && typeof mac === 'string' ? mac.trim() : null,
        ap: ap && typeof ap === 'string' ? ap.trim() : null,
      },
      create: {
        ip: ip.trim(),
        hostname: hostname && typeof hostname === 'string' ? hostname.trim() : null,
        mac: mac && typeof mac === 'string' ? mac.trim() : null,
        ap: ap && typeof ap === 'string' ? ap.trim() : null,
      },
    });

    res.status(201).json(endDevice);
  } catch (error) {
    console.error('Client endpoint error:', error.message);
    res.status(500).json({ error: 'Gagal menyimpan data client.', detail: error.message });
  }
});

module.exports = router;
