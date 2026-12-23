// Deployment: the client IP used by the rate limiter comes from X-Forwarded-For only when the peer is a trusted
// proxy (TRUST_PROXY). Behind the shared gateway, panel logins arrive through the admin BFF, which forwards it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApi } from './helpers.js';

const body = { code: 'ABCD-EFGH-JKLM', platform: 'ANDROID', appVersion: '1.0.0' };
const enrollFrom = (a: Awaited<ReturnType<typeof startApi>>, ip: string) =>
  a.http('POST', '/v1/devices/enroll', { body, headers: { 'x-forwarded-for': ip } });

test('trusted proxy: limits are per forwarded client IP', async () => {
  const a = await startApi({ TRUST_PROXY: 'loopback' });
  try {
    const first = await Promise.all(Array.from({ length: 11 }, () => enrollFrom(a, '203.0.113.10')));
    assert.ok(first.some(r => r.status === 429), 'the 11th attempt from one client is limited');
    const other = await enrollFrom(a, '203.0.113.20');
    assert.notEqual(other.status, 429, 'another client behind the same proxy is not');
  } finally { await a.close(); }
});

test('untrusted peer: X-Forwarded-For is ignored (cannot dodge the limit by spoofing)', async () => {
  const a = await startApi({ TRUST_PROXY: 'false' });
  try {
    const rs = await Promise.all(Array.from({ length: 11 }, (_, i) => enrollFrom(a, `198.51.100.${i + 1}`)));
    assert.ok(rs.some(r => r.status === 429), 'spoofed addresses all count as the same peer');
  } finally { await a.close(); }
});
