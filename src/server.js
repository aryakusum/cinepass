const fs = require('fs');
const path = require('path');

function loadEnv() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    if (typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(envPath);
      return;
    }
  } catch (_) {}
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnv();

const { createDatabase } = require('./db/database');
const { seedDatabase } = require('./db/seed');
const { createApp } = require('./app');
const { startSeatSweeper } = require('./services/sweeper');

const PORT = process.env.PORT || 3000;
const db = createDatabase();
seedDatabase(db);
startSeatSweeper(db, 30000);

const app = createApp(db);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`CinePass server running on http://0.0.0.0:${PORT}`);
});
