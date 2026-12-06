#!/usr/bin/env node
// ============================================================
// scripts/setup-env.js
// Setup environment otomatis untuk Network Monitor Realtime.
//
// - Membuat AGENT_KEY dan SESSION_SECRET acak (crypto).
// - Membuat password acak untuk database lokal (docker-compose).
// - Membuat hash bcrypt password admin (dimasukkan via terminal,
//   input tidak ditampilkan).
// - Menulis .env (server) dan agent/.env (agent).
//
// Jalankan: npm run setup
// ============================================================
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const bcrypt = require('bcryptjs');

const ROOT = path.join(__dirname, '..');
const ENV_PATH = path.join(ROOT, '.env');
const AGENT_ENV_PATH = path.join(ROOT, 'agent', '.env');

function randomHex() {
  return crypto.randomBytes(32).toString('hex');
}

// Password acak 24 karakter (alphanumeric saja — aman di URL dan env_file,
// tanpa karakter yang perlu di-escape).
function randomDbPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(24);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

// readline dengan input TIDAK ditampilkan (cross-platform, termasuk Windows).
// Trik resmi Node: override rl._writeToOutput agar echo dikendalikan sendiri.
// Memakai rl utama yang sama (jangan buat interface kedua di stdin yang sama).
function makeHiddenAsker(rl) {
  const originalWrite = rl._writeToOutput
    ? rl._writeToOutput.bind(rl)
    : process.stdout.write.bind(process.stdout);
  let mute = false;
  rl._writeToOutput = function _writeToOutput(stringToWrite) {
    if (mute) return;
    originalWrite(stringToWrite);
  };

  return function askHidden(query) {
    return new Promise((resolve) => {
      mute = true;
      originalWrite(query);
      rl.question('', (answer) => {
        mute = false;
        originalWrite('\n');
        resolve(answer.trim());
      });
    });
  };
}

function askVisible(rl, query, defaultValue = '') {
  return new Promise((resolve) => {
    rl.question(query, (answer) => resolve(answer.trim() || defaultValue));
  });
}

// Password yang harus diulang sampai valid & konfirmasinya cocok.
async function askPassword(askHidden) {
  for (; ;) {
    const pw = (await askHidden('Password admin (min. 8 karakter, input tersembunyi): ')).trim();
    if (!pw || pw.length < 8) {
      console.log('  ✗ Password wajib diisi, minimal 8 karakter.\n');
      continue;
    }
    const pw2 = (await askHidden('Ketik ulang password untuk konfirmasi: ')).trim();
    if (pw !== pw2) {
      console.log('  ✗ Konfirmasi tidak cocok, ulangi.\n');
      continue;
    }
    return pw;
  }
}

async function confirmOverwrite(rl, filePath) {
  if (!fs.existsSync(filePath)) return true;
  const ans = (await askVisible(rl, `${path.relative(ROOT, filePath)} sudah ada. Timpa? (y/N): `)).toLowerCase();
  return ans === 'y' || ans === 'ya' || ans === 'yes';
}

async function main() {
  console.log('\n=== Setup Environment — Network Monitor Realtime ===\n');

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });

  // ---- Konfirmasi timpa file yang sudah ada (default: tidak) ----
  const overwriteEnv = await confirmOverwrite(rl, ENV_PATH);
  if (!overwriteEnv) {
    console.log('  → .env dilewati (tidak ditimpa).');
  }
  const overwriteAgent = await confirmOverwrite(rl, AGENT_ENV_PATH);
  if (!overwriteAgent) {
    console.log('  → agent/.env dilewati (tidak ditimpa).');
  }
  if (!overwriteEnv && !overwriteAgent) {
    console.log('\nTidak ada file yang diubah. Selesai.');
    rl.close();
    return;
  }

  // ---- Input admin ----
  const askHidden = makeHiddenAsker(rl);
  const adminUser = await askVisible(rl, 'Username admin [admin]: ', 'admin');
  const adminPass = await askPassword(askHidden);
  rl.close();

  console.log('\nMembuat hash bcrypt (cost 10)...');
  const adminPassHash = await bcrypt.hash(adminPass, 10);

  // ---- Kunci acak ----
  const agentKey = randomHex();
  const sessionSecret = randomHex();
  const dbPassword = randomDbPassword();

  const created = [];

  // ---- .env server ----
  if (overwriteEnv) {
    const serverEnv = [
      '# Dibuat otomatis oleh scripts/setup-env.js — jangan commit file ini.',
      '',
      '# Database (service "db" di docker-compose).',
      `MARIADB_ROOT_PASSWORD=${dbPassword}`,
      'MARIADB_DATABASE=networkreal',
      'MARIADB_USER=networkmon',
      `MARIADB_PASSWORD=${dbPassword}`,
      '',
      '# Koneksi database yang dipakai server + Prisma.',
      `DATABASE_URL=mysql://networkmon:${dbPassword}@db:3306/networkreal`,
      '',
      '# API key agent (HARUS sama dengan AGENT_KEY di agent/.env).',
      `AGENT_KEY=${agentKey}`,
      '',
      '# Login admin.',
      `SESSION_SECRET=${sessionSecret}`,
      `ADMIN_USER=${adminUser}`,
      // Kutip tunggal: mencegah docker compose menginterpolasi '$' di bcrypt
      // hash (mis. $2b$10$...), dan dotenv tetap membacanya tanpa kutip.
      `ADMIN_PASS_HASH='${adminPassHash}'`,
      '',
    ].join('\n');
    fs.writeFileSync(ENV_PATH, serverEnv, 'utf8');
    created.push('.env');
  }

  // ---- agent/.env ----
  if (overwriteAgent) {
    const agentEnv = [
      '# Dibuat otomatis oleh scripts/setup-env.js — jangan commit file ini.',
      'SERVER_URL=http://localhost:3000',
      `AGENT_KEY=${agentKey}`,
      'INTERVAL_MS=5000',
      '',
    ].join('\n');
    fs.writeFileSync(AGENT_ENV_PATH, agentEnv, 'utf8');
    created.push('agent/.env');
  }

  // ---- Ringkasan ----
  console.log('\n=== SELESAI ===\n');
  if (created.length) {
    console.log('File dibuat:');
    created.forEach((f) => console.log(`  ✓ ${f}`));
  }

  console.log('\n--- Untuk deploy ke Railway (tab Variables) ---');
  console.log('Salin variabel berikut dari .env ke Railway (nilai TIDAK ditampilkan di sini):');
  console.log('  • AGENT_KEY');
  console.log('  • SESSION_SECRET');
  console.log(`  • ADMIN_USER   (${adminUser})`);
  console.log('  • ADMIN_PASS_HASH');
  console.log('  DATABASE_URL di Railway tidak perlu diisi manual — pakai referensi plugin:');
  console.log('    ${{MySQL.MYSQL_URL}}');
  console.log('  (MARIADB_* hanya untuk docker-compose lokal, tidak untuk Railway.)');

  console.log('\n--- Setelah deploy ---');
  console.log('Ganti SERVER_URL di agent/.env menjadi domain Railway, contoh:');
  console.log('  SERVER_URL=https://nama-app-anda.up.railway.app');
  console.log('lalu jalankan ulang agent (node agent.js) di laptop jaringan lokal.\n');
}

main().catch((err) => {
  console.error('Setup gagal:', err.message);
  process.exit(1);
});
