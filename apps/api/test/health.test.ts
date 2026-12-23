import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthController } from '../src/health.controller.js';

test('health reports pending peripherals without exposing driver data', async () => {
  const controller = new HealthController(
    { pool: { query: async () => ({ rows: [] }) } } as never,
    { capabilities: () => ({ providerId: 'PIX_PSP', simulated: false }) } as never,
  );
  const out = await controller.health();
  assert.equal(out.status, 'ok');
  assert.equal(out.simulation, false);
  assert.deepEqual(out.peripherals.map(p => p.kind), ['PIN_PAD', 'PRINTER', 'SCANNER']);
  assert.ok(out.peripherals.every(p => p.health.status === 'NOT_CONFIGURED'));
  assert.ok(out.peripherals.every(p => Object.keys(p.health).sort().join(',') === 'adapterId,checkedAt,detail,kind,status'));
});

test('liveness has no dependencies; readiness needs the database and every shipped migration', async () => {
  const reply = () => { const r = { code: 200, status(c: number) { r.code = c; return r; } }; return r; };
  const ok = new HealthController({ pool: { query: async () => ({ rows: [{ version: '0001_a.sql' }, { version: '0002_b.sql' }] }) } } as never, {} as never);
  ok.migrations = () => ['0001_a.sql', '0002_b.sql'];
  assert.deepEqual(ok.live(), { status: 'live' });
  let r = reply();
  const ready = await ok.ready(r as never);
  assert.deepEqual([r.code, ready.status, Object.keys(ready).sort().join(',')], [200, 'ready', 'checkedAt,status,version'], 'minimal public body');

  ok.migrations = () => ['0001_a.sql', '0002_b.sql', '0003_c.sql'];
  r = reply();
  assert.deepEqual([(await ok.ready(r as never)).reason, r.code], ['MIGRATIONS_PENDING', 503]);

  const down = new HealthController({ pool: { query: async () => { throw new Error('ECONNREFUSED 10.0.0.5:5432 password=x'); } } } as never, {} as never);
  r = reply();
  const out = await down.ready(r as never);
  assert.deepEqual([out.reason, r.code], ['DATABASE', 503]);
  assert.ok(!JSON.stringify(out).includes('10.0.0.5'), 'driver details never leak');
  const behind = new HealthController({ pool: { query: async () => { throw Object.assign(new Error('permission denied'), { code: '42501' }); } } } as never, {} as never);
  r = reply();
  assert.deepEqual([(await behind.ready(r as never)).reason, r.code], ['MIGRATIONS_PENDING', 503], 'schema older than the image');
});
