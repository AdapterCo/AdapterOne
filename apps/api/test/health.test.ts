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
