const os = require('os');
const { monitorEventLoopDelay } = require('node:perf_hooks');

function createSecurityMetrics() {
  const loopMonitor = monitorEventLoopDelay({ resolution: 20 });
  loopMonitor.enable();

  let lastCpuUsage = process.cpuUsage();
  let lastCpuTime = Date.now();

  const state = {
    startedAt: Date.now(),
    totalRequests: 0,
    buckets: { ok2xx: 0, client4xx: 0, blocked429: 0, server5xx: 0 },
    perSecondHistory: Array.from({ length: 30 }, () => ({ ts: 0, total: 0, blocked: 0 })),
    recentAlerts: [],
    rateLimit: {
      enabled: false,
      maxPerMinute: 60
    },
    ipHits: new Map()
  };

  function recordSecond(isBlocked) {
    const sec = Math.floor(Date.now() / 1000);
    const last = state.perSecondHistory[state.perSecondHistory.length - 1];
    if (last && last.ts === sec) {
      last.total += 1;
      if (isBlocked) last.blocked += 1;
    } else {
      state.perSecondHistory.push({ ts: sec, total: 1, blocked: isBlocked ? 1 : 0 });
      if (state.perSecondHistory.length > 30) {
        state.perSecondHistory.shift();
      }
    }
  }

  function pushAlert(ip, path, reason) {
    state.recentAlerts.unshift({
      time: new Date().toISOString(),
      ip,
      path,
      reason
    });
    if (state.recentAlerts.length > 25) {
      state.recentAlerts.pop();
    }
  }

  function middleware(req, res, next) {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const isProtectedApi =
      req.path.startsWith('/api/') &&
      !req.path.startsWith('/api/admin') &&
      req.path !== '/api/health';

    if (state.rateLimit.enabled && isProtectedApi) {
      const now = Date.now();
      const windowStart = now - 60000;
      const hits = (state.ipHits.get(clientIp) || []).filter((t) => t > windowStart);
      hits.push(now);
      state.ipHits.set(clientIp, hits);

      if (hits.length > state.rateLimit.maxPerMinute) {
        state.totalRequests += 1;
        state.buckets.blocked429 += 1;
        recordSecond(true);
        pushAlert(clientIp, req.path, `Melebihi batas ${state.rateLimit.maxPerMinute} req/menit`);
        return res.status(429).json({
          error: 'Terlalu banyak permintaan (Rate Limit 429). Coba lagi beberapa saat.'
        });
      }
    }

    res.on('finish', () => {
      state.totalRequests += 1;
      const code = res.statusCode;
      if (code === 429) {
        state.buckets.blocked429 += 1;
        recordSecond(true);
        pushAlert(clientIp, req.path, 'HTTP 429 Too Many Requests');
      } else {
        recordSecond(false);
        if (code >= 500) state.buckets.server5xx += 1;
        else if (code >= 400) state.buckets.client4xx += 1;
        else state.buckets.ok2xx += 1;
      }
    });

    next();
  }

  function getSnapshot() {
    const mem = process.memoryUsage();
    const nowMs = Date.now();
    const elapsedMs = Math.max(100, nowMs - lastCpuTime);
    const cpuDiff = process.cpuUsage(lastCpuUsage);
    lastCpuUsage = process.cpuUsage();
    lastCpuTime = nowMs;

    const cpuPercent = Number(
      Math.min(100, ((cpuDiff.user + cpuDiff.system) / 1000 / elapsedMs) * 100).toFixed(1)
    );
    const eventLoopLagMs = Number((loopMonitor.mean / 1e6).toFixed(2));
    loopMonitor.reset();

    const nowSec = Math.floor(nowMs / 1000);
    const recentSec = state.perSecondHistory.find((p) => p.ts === nowSec) || { total: 0, blocked: 0 };

    return {
      uptimeSeconds: Math.floor((nowMs - state.startedAt) / 1000),
      totalRequests: state.totalRequests,
      currentRps: recentSec.total,
      buckets: { ...state.buckets },
      perSecondHistory: state.perSecondHistory.slice(-24),
      recentAlerts: state.recentAlerts,
      rateLimit: { ...state.rateLimit },
      system: {
        rssMb: Math.round(mem.rss / 1024 / 1024),
        heapMb: Math.round(mem.heapUsed / 1024 / 1024),
        cpuPercent,
        eventLoopLagMs: Number.isFinite(eventLoopLagMs) ? eventLoopLagMs : 0,
        loadAvg1m: Number((os.loadavg()[0] || 0).toFixed(2))
      }
    };
  }

  function setRateLimitConfig({ enabled, maxPerMinute }) {
    if (typeof enabled === 'boolean') state.rateLimit.enabled = enabled;
    const parsedMax = Number(maxPerMinute);
    if (Number.isInteger(parsedMax) && parsedMax >= 5 && parsedMax <= 5000) {
      state.rateLimit.maxPerMinute = parsedMax;
    }
    state.ipHits.clear();
    return { ...state.rateLimit };
  }

  return { middleware, getSnapshot, setRateLimitConfig };
}

module.exports = { createSecurityMetrics };
