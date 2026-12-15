const os = require('os');

const IMDS_BASE = 'http://169.254.169.254/latest';
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedMetadata = null;
let cachedAt = 0;

async function fetchWithTimeout(url, options = {}, timeoutMs = 600) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getEc2Metadata() {
  if (cachedMetadata && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedMetadata;
  }

  const replicaId = process.env.REPLICA_ID || os.hostname();

  try {
    // 1. Probe IMDSv2 token endpoint
    const tokenRes = await fetchWithTimeout(`${IMDS_BASE}/api/token`, {
      method: 'PUT',
      headers: { 'X-aws-ec2-metadata-token-ttl-seconds': '21600' }
    });

    if (!tokenRes.ok) {
      throw new Error('Not on EC2');
    }

    const token = await tokenRes.text();
    const headers = { 'X-aws-ec2-metadata-token': token };

    const [idRes, typeRes, azRes, imdsv1Res] = await Promise.all([
      fetchWithTimeout(`${IMDS_BASE}/meta-data/instance-id`, { headers }),
      fetchWithTimeout(`${IMDS_BASE}/meta-data/instance-type`, { headers }),
      fetchWithTimeout(`${IMDS_BASE}/meta-data/placement/availability-zone`, { headers }),
      fetchWithTimeout(`${IMDS_BASE}/meta-data/instance-id`).catch(() => null)
    ]);

    const instanceId = idRes.ok ? await idRes.text() : 'unknown';
    const instanceType = typeRes.ok ? await typeRes.text() : 'unknown';
    const availabilityZone = azRes.ok ? await azRes.text() : 'unknown';
    const imdsv2Enforced = imdsv1Res ? imdsv1Res.status === 401 || imdsv1Res.status === 403 : false;

    cachedMetadata = {
      onEc2: true,
      replicaId,
      instanceId,
      instanceType,
      availabilityZone,
      imdsv2Enforced,
      imdsv2Status: imdsv2Enforced ? 'IMDSv2 Enforced (Aman)' : 'IMDSv1 Masih Aktif (Peringatan)'
    };
  } catch (_) {
    cachedMetadata = {
      onEc2: false,
      replicaId,
      instanceId: 'local-host',
      instanceType: `${os.platform()} ${os.arch()}`,
      availabilityZone: 'localhost',
      imdsv2Enforced: null,
      imdsv2Status: 'Local / Non-EC2'
    };
  }

  cachedAt = Date.now();
  return cachedMetadata;
}

module.exports = { getEc2Metadata };
