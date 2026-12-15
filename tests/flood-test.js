/**
 * Zero-dependency Node.js Bot Flood Simulator untuk Pengujian Before vs After di EC2.
 * Jalankan: TARGET_URL=http://<EC2_IP> node tests/flood-test.js
 */
const TARGET_URL = process.env.TARGET_URL || 'http://127.0.0.1:3000';
const CONCURRENCY = Number(process.env.CONCURRENCY || 50);
const TOTAL_REQUESTS = Number(process.env.TOTAL_REQUESTS || 500);

async function sendRequest() {
  const start = performance.now();
  try {
    const res = await fetch(`${TARGET_URL}/api/movies`);
    const latency = performance.now() - start;
    return { status: res.status, latency };
  } catch (err) {
    return { status: 'ERR', latency: performance.now() - start };
  }
}

async function runFlood() {
  console.log(`\nMemulai Bot Flood Test ke ${TARGET_URL}/api/movies`);
  console.log(`Concurrency: ${CONCURRENCY} | Total Requests: ${TOTAL_REQUESTS}\n`);

  const results = [];
  const startAll = performance.now();

  for (let i = 0; i < TOTAL_REQUESTS; i += CONCURRENCY) {
    const batch = [];
    for (let j = 0; j < CONCURRENCY && i + j < TOTAL_REQUESTS; j++) {
      batch.push(sendRequest());
    }
    const batchResults = await Promise.all(batch);
    results.push(...batchResults);
  }

  const totalTimeSec = ((performance.now() - startAll) / 1000).toFixed(2);
  const counts = {};
  const latencies = results.map((r) => r.latency).sort((a, b) => a - b);

  for (const r of results) {
    counts[r.status] = (counts[r.status] || 0) + 1;
  }

  const avg = (latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2);
  const p95 = latencies[Math.floor(latencies.length * 0.95)].toFixed(2);

  console.log('=== HASIL PENGUJIAN FLOOD ===');
  console.log(`Durasi Total   : ${totalTimeSec} detik`);
  console.log(`Status Codes   :`, counts);
  console.log(`Avg Latency    : ${avg} ms`);
  console.log(`p95 Latency    : ${p95} ms`);
  console.log('=============================\n');
}

runFlood();
