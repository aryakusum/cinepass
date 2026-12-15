/**
 * CinePass Standalone Bot Flood Attacker Kit (Zero-Dependency, Node.js 18+)
 * Cukup salin file ini ke laptop/VM penyerang (tanpa perlu npm install).
 *
 * Contoh penggunaan:
 *   node flood-attacker.js --target http://<EC2_PUBLIC_IP> --concurrency 80 --requests 600 --mode movies
 *   node flood-attacker.js --target http://<EC2_PUBLIC_IP> --concurrency 60 --requests 500 --mode seats
 */

function parseArgs(argv) {
  const opts = {
    target: process.env.TARGET_URL || '',
    concurrency: Number(process.env.CONCURRENCY || 50),
    requests: Number(process.env.TOTAL_REQUESTS || 500),
    mode: process.env.ATTACK_MODE || 'movies'
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--target' && argv[i + 1]) opts.target = argv[++i];
    else if (arg === '--concurrency' && argv[i + 1]) opts.concurrency = Number(argv[++i]);
    else if (arg === '--requests' && argv[i + 1]) opts.requests = Number(argv[++i]);
    else if (arg === '--mode' && argv[i + 1]) opts.mode = argv[++i];
  }
  return opts;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

async function hitEndpoint(url) {
  const start = performance.now();
  try {
    const res = await fetch(url);
    await res.arrayBuffer();
    return { status: res.status, latency: performance.now() - start };
  } catch (err) {
    return { status: 'NET_ERR', latency: performance.now() - start };
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.target) {
    console.error('Error: --target http://<EC2_PUBLIC_IP> wajib diisi.');
    console.error('Contoh: node flood-attacker.js --target http://54.123.45.67 --concurrency 80 --requests 600');
    process.exit(1);
  }

  const base = opts.target.replace(/\/+$/, '');
  const endpointPath = opts.mode === 'seats' ? '/api/showtimes/1/seats' : '/api/movies';
  const targetUrl = `${base}${endpointPath}`;

  console.log('\n==================================================');
  console.log(' CINEPASS BOT FLOOD ATTACKER (DEVICE PENYERANG)');
  console.log('==================================================');
  console.log(` Target URL   : ${targetUrl}`);
  console.log(` Mode         : ${opts.mode}`);
  console.log(` Concurrency  : ${opts.concurrency} virtual bots`);
  console.log(` Total Req    : ${opts.requests}`);
  console.log('==================================================\n');

  const results = [];
  const t0 = performance.now();

  for (let i = 0; i < opts.requests; i += opts.concurrency) {
    const batch = [];
    for (let j = 0; j < opts.concurrency && i + j < opts.requests; j++) {
      batch.push(hitEndpoint(targetUrl));
    }
    const batchRes = await Promise.all(batch);
    results.push(...batchRes);
  }

  const durationSec = Math.max(0.001, (performance.now() - t0) / 1000);
  const latencies = results.map((r) => r.latency).sort((a, b) => a - b);

  let ok200 = 0;
  let blocked429 = 0;
  let err5xx = 0;
  let netErr = 0;
  let other = 0;

  for (const r of results) {
    if (r.status === 200 || r.status === 201) ok200++;
    else if (r.status === 429) blocked429++;
    else if (typeof r.status === 'number' && r.status >= 500) err5xx++;
    else if (r.status === 'NET_ERR') netErr++;
    else other++;
  }

  const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const p95 = percentile(latencies, 0.95);
  const p99 = percentile(latencies, 0.99);
  const rps = results.length / durationSec;

  console.log('---------------- HASIL SERANGAN ------------------');
  console.log(` Durasi Total      : ${durationSec.toFixed(2)} detik`);
  console.log(` Throughput        : ${rps.toFixed(1)} req/detik`);
  console.log(` HTTP 200 (Lolos)  : ${ok200}`);
  console.log(` HTTP 429 (Blokir) : ${blocked429}`);
  console.log(` HTTP 5xx (Server) : ${err5xx}`);
  console.log(` Network Error     : ${netErr}`);
  if (other > 0) console.log(` Status Lain       : ${other}`);
  console.log(` Avg Latency       : ${avg.toFixed(2)} ms`);
  console.log(` p95 Latency       : ${p95.toFixed(2)} ms`);
  console.log(` p99 Latency       : ${p99.toFixed(2)} ms`);
  console.log('--------------------------------------------------\n');
}

main();
