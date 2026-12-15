/**
 * CinePass Automated Paper Benchmark & Report Generator (Zero-Dependency, Node.js 18+)
 * Menjalankan pengujian berulang (default 3x) pada beberapa tingkat concurrency dan
 * menghasilkan laporan Markdown (.md) + CSV (.csv) siap tempel ke paper Tugas Besar.
 *
 * Contoh penggunaan:
 *   node benchmark.js --target http://<EC2_PUBLIC_IP> --phase before --levels 50,100,200 --requests 300 --reps 3
 *   node benchmark.js --target http://<EC2_PUBLIC_IP> --phase after  --levels 50,100,200 --requests 300 --reps 3
 */

const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const opts = {
    target: process.env.TARGET_URL || '',
    phase: 'before',
    levels: [50, 100, 200],
    requests: 300,
    reps: 3,
    mode: 'movies',
    adminEmail: 'admin@cinepass.id',
    adminPass: 'admin1234',
    outDir: process.cwd()
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--target' && argv[i + 1]) opts.target = argv[++i];
    else if (a === '--phase' && argv[i + 1]) opts.phase = argv[++i];
    else if (a === '--levels' && argv[i + 1]) {
      opts.levels = argv[++i]
        .split(',')
        .map((n) => Number(n.trim()))
        .filter((n) => n > 0);
    } else if (a === '--requests' && argv[i + 1]) opts.requests = Number(argv[++i]);
    else if (a === '--reps' && argv[i + 1]) opts.reps = Number(argv[++i]);
    else if (a === '--mode' && argv[i + 1]) opts.mode = argv[++i];
    else if (a === '--admin-pass' && argv[i + 1]) opts.adminPass = argv[++i];
    else if (a === '--out-dir' && argv[i + 1]) opts.outDir = argv[++i];
  }
  return opts;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

async function hitOnce(url) {
  const t0 = performance.now();
  try {
    const res = await fetch(url);
    await res.arrayBuffer();
    return { status: res.status, latency: performance.now() - t0 };
  } catch (_) {
    return { status: 'NET_ERR', latency: performance.now() - t0 };
  }
}

async function runSingleTrial(url, concurrency, totalRequests) {
  const results = [];
  const t0 = performance.now();

  for (let i = 0; i < totalRequests; i += concurrency) {
    const batch = [];
    for (let j = 0; j < concurrency && i + j < totalRequests; j++) {
      batch.push(hitOnce(url));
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

  for (const r of results) {
    if (r.status === 200 || r.status === 201) ok200++;
    else if (r.status === 429) blocked429++;
    else if (typeof r.status === 'number' && r.status >= 500) err5xx++;
    else if (r.status === 'NET_ERR') netErr++;
  }

  return {
    durationSec,
    rps: results.length / durationSec,
    ok200,
    blocked429,
    err5xx,
    netErr,
    avgMs: latencies.reduce((a, b) => a + b, 0) / latencies.length,
    p95Ms: percentile(latencies, 0.95),
    p99Ms: percentile(latencies, 0.99)
  };
}

async function fetchServerSnapshot(baseUrl, email, password) {
  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    if (!loginRes.ok) return null;
    const loginData = await loginRes.json();
    const metricsRes = await fetch(`${baseUrl}/api/admin/metrics`, {
      headers: { Authorization: `Bearer ${loginData.token}` }
    });
    if (!metricsRes.ok) return null;
    return await metricsRes.json();
  } catch (_) {
    return null;
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.target) {
    console.error('Error: --target http://<EC2_PUBLIC_IP> wajib diisi.');
    process.exit(1);
  }

  const base = opts.target.replace(/\/+$/, '');
  const endpoint = opts.mode === 'seats' ? '/api/showtimes/1/seats' : '/api/movies';
  const targetUrl = `${base}${endpoint}`;

  console.log(`\nMemulai Automated Paper Benchmark [${opts.phase.toUpperCase()}] -> ${targetUrl}`);
  console.log(`Concurrency Levels: ${opts.levels.join(', ')} | Requests/trial: ${opts.requests} | Repetisi: ${opts.reps}x\n`);

  const summaryRows = [];

  for (const conc of opts.levels) {
    const trials = [];
    for (let r = 1; r <= opts.reps; r++) {
      process.stdout.write(`  Running C=${conc}, Rep ${r}/${opts.reps}... `);
      const res = await runSingleTrial(targetUrl, conc, opts.requests);
      trials.push(res);
      console.log(`200:${res.ok200} 429:${res.blocked429} avg:${res.avgMs.toFixed(1)}ms`);
    }

    const avgOf = (fn) => trials.reduce((s, t) => s + fn(t), 0) / trials.length;
    summaryRows.push({
      concurrency: conc,
      requests: opts.requests,
      reps: opts.reps,
      rps: avgOf((t) => t.rps),
      ok200: Math.round(avgOf((t) => t.ok200)),
      blocked429: Math.round(avgOf((t) => t.blocked429)),
      err5xx: Math.round(avgOf((t) => t.err5xx)),
      netErr: Math.round(avgOf((t) => t.netErr)),
      avgMs: avgOf((t) => t.avgMs),
      p95Ms: avgOf((t) => t.p95Ms),
      p99Ms: avgOf((t) => t.p99Ms)
    });
  }

  const serverSnap = await fetchServerSnapshot(base, opts.adminEmail, opts.adminPass);

  const mdLines = [
    `# Laporan Benchmark Keamanan CinePass — Fase: ${opts.phase.toUpperCase()}`,
    '',
    `- **Target URL:** \`${targetUrl}\``,
    `- **Waktu Pengujian:** ${new Date().toISOString()}`,
    `- **Pengulangan per Skenario:** ${opts.reps}x (${opts.requests} request per uji)`,
    ''
  ];

  if (serverSnap) {
    const sys = serverSnap.traffic.system;
    const cld = serverSnap.cloud || {};
    mdLines.push(
      '## Kondisi Server Saat Pengujian',
      `- **Lingkungan:** ${cld.onEc2 ? `AWS EC2 (${cld.instanceId} • ${cld.instanceType} • ${cld.availabilityZone})` : cld.instanceType || 'Local'}`,
      `- **Worker / Replica:** \`${cld.replicaId || '-'}\` | **IMDSv2:** ${cld.imdsv2Status || '-'}`,
      `- **CPU Node.js:** ${sys.cpuPercent ?? 0}% | **Event Loop Lag:** ${sys.eventLoopLagMs ?? 0} ms | **RAM RSS:** ${sys.rssMb} MB`,
      ''
    );
  }

  mdLines.push(
    '## Tabel Hasil Rata-Rata (Siap Tempel ke Paper)',
    '',
    '| Concurrency | Total Req | HTTP 200 (Lolos) | HTTP 429 (Diblokir) | 5xx/Err | Throughput (req/s) | Avg Latency (ms) | p95 (ms) | p99 (ms) |',
    '|---:|---:|---:|---:|---:|---:|---:|---:|---:|'
  );

  const csvLines = [
    'phase,concurrency,requests,http_200,http_429,errors,throughput_rps,avg_ms,p95_ms,p99_ms'
  ];

  for (const row of summaryRows) {
    const errs = row.err5xx + row.netErr;
    mdLines.push(
      `| ${row.concurrency} | ${row.requests} | ${row.ok200} | ${row.blocked429} | ${errs} | ${row.rps.toFixed(1)} | ${row.avgMs.toFixed(2)} | ${row.p95Ms.toFixed(2)} | ${row.p99Ms.toFixed(2)} |`
    );
    csvLines.push(
      `${opts.phase},${row.concurrency},${row.requests},${row.ok200},${row.blocked429},${errs},${row.rps.toFixed(1)},${row.avgMs.toFixed(2)},${row.p95Ms.toFixed(2)},${row.p99Ms.toFixed(2)}`
    );
  }

  fs.mkdirSync(opts.outDir, { recursive: true });
  const mdPath = path.join(opts.outDir, `benchmark-report-${opts.phase}.md`);
  const csvPath = path.join(opts.outDir, `benchmark-report-${opts.phase}.csv`);

  fs.writeFileSync(mdPath, mdLines.join('\n') + '\n', 'utf8');
  fs.writeFileSync(csvPath, csvLines.join('\n') + '\n', 'utf8');

  console.log(`\nSelesai! Laporan tersimpan di:`);
  console.log(`  - Markdown : ${mdPath}`);
  console.log(`  - CSV      : ${csvPath}\n`);
}

main();
