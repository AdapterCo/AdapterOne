import test from 'node:test';
import assert from 'node:assert/strict';
import { readFilter, storeDay, toQuery } from '../lib/order-filter.mjs';

test('invalid filters are dropped and an inverted period is put in order', () => {
  const f = readFilter({ status: 'NOPE', channel: 'PDV', from: '2026-12-24', to: '2026-12-20', number: '0', before: 'x' });
  assert.deepEqual(f, { status: '', channel: 'PDV', from: '2026-12-20', to: '2026-12-24', number: '', before: '' });
  assert.equal(readFilter({ from: '2026-02-31' }).from, '');
  assert.equal(readFilter({ status: ['PAID', 'CANCELLED'] }).status, '');
  assert.equal(toQuery(f), '?channel=PDV&from=2026-12-20&to=2026-12-24');
  assert.equal(toQuery(readFilter({})), '');
});

test('the day is the one of the store, not UTC', () => {
  const now = new Date('2026-12-25T01:30:00Z'); // 22:30 of the 24th in São Paulo
  assert.equal(storeDay('America/Sao_Paulo', 0, now), '2026-12-24');
  assert.equal(storeDay('America/Sao_Paulo', 6, now), '2026-12-18');
  assert.equal(storeDay('UTC', 0, now), '2026-12-25');
});
