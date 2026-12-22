// PRICE-002: mudança agendada do preço normal, aplicada pelo servidor no horário marcado, uma única vez.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'CA');
  B = await buildTenant(a, 'CB');
});
after(async () => { await a.close(); });

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const schedule = (T: typeof A, body: Record<string, unknown>) =>
  a.http('POST', '/v1/admin/price-changes', { token: T.admin, body: { branchId: T.branchId, variantId: T.variant, ...body } });
const list = (T: typeof A) => a.http('GET', '/v1/admin/price-changes', { token: T.admin });
const quote = (variantId = A.variant) =>
  a.http('POST', '/v1/orders/quote', { token: A.kiosk.token, body: { items: [{ variantId, quantity: 1 }] } });
const catalog = async () => {
  const c = JSON.parse((await a.http('GET', '/v1/catalog', { token: A.kiosk.token })).body.payload);
  return { version: c.version as number, price: (id: string) => c.products.flatMap((p: any) => p.variants).find((v: any) => v.id === id)?.priceMinor };
};
/** Simulates the passage of time: moves the changes' moment into the past, bypassing RLS as the test superuser. */
const makeDue = async (...ids: string[]) => {
  const su = new pg.Client({ connectionString: a.db.superuserUrl });
  await su.connect();
  try {
    for (const [i, id] of ids.entries()) {
      await su.query(`UPDATE price_changes SET effective_at = now() - make_interval(secs => $2) WHERE id = $1`, [id, 60 - i]);
    }
  } finally { await su.end(); }
};
const appliedAudits = async () => (await a.http('GET', '/v1/admin/audit', { token: A.admin })).body
  .filter((e: any) => e.action === 'PRICE_CHANGE_APPLIED');

test('scheduling rules: an existing branch price, in the future, at most 366 days, one per instant, tenant isolation', async () => {
  assert.equal((await schedule(A, { amountMinor: 2590, effectiveAt: at(-5) })).status, 400, 'in the past');
  assert.equal((await schedule(A, { amountMinor: 2590, effectiveAt: at(60 * 24 * 367) })).status, 400, 'too far ahead');
  assert.equal((await schedule(A, { amountMinor: 25.9, effectiveAt: at(60) })).status, 400, 'money is integer cents');
  assert.equal((await schedule(A, { amountMinor: 0, effectiveAt: at(60) })).status, 400, 'positive price');
  assert.equal((await schedule(A, { amountMinor: 2590, effectiveAt: at(60), extra: 1 })).status, 400, 'strict body');
  assert.equal((await schedule(A, { amountMinor: 2590, effectiveAt: at(60), branchId: B.branchId })).status, 400, 'no price at another tenant\'s branch');

  const when = at(60);
  const ok = await schedule(A, { amountMinor: 2590, effectiveAt: when });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.deepEqual([ok.body.status, ok.body.currentPriceMinor, ok.body.previousMinor], ['PENDING', 2290, null]);
  assert.equal((await schedule(A, { amountMinor: 2490, effectiveAt: when })).status, 409, 'same item, same instant');
  assert.equal((await schedule(A, { variantId: A.variant2, amountMinor: 3590, effectiveAt: when })).status, 201, 'other item is independent');

  // Concurrent creations at one instant: the partial unique index lets exactly one through.
  const later = at(120);
  const rs = await Promise.all([0, 1, 2].map(() => schedule(A, { amountMinor: 2790, effectiveAt: later })));
  assert.deepEqual(rs.map(r => r.status).sort(), [201, 409, 409]);

  assert.equal((await quote()).body.items[0].unitPriceMinor, 2290, 'a pending change does not affect the price');
  const mine = (await list(A)).body;
  assert.equal(mine.length, 3);
  assert.equal((await list(B)).body.length, 0, 'tenant isolation');
  assert.equal((await a.http('POST', `/v1/admin/price-changes/${ok.body.id}/cancel`, { token: B.admin })).status, 404, 'B cannot cancel A\'s');
  for (const c of mine) {
    const r = await a.http('POST', `/v1/admin/price-changes/${c.id}/cancel`, { token: A.admin });
    assert.deepEqual([r.status, r.body.status], [200, 'CANCELLED']);
  }
  assert.equal((await a.http('POST', `/v1/admin/price-changes/${ok.body.id}/cancel`, { token: A.admin })).status, 200, 'idempotent');
  assert.equal((await schedule(A, { amountMinor: 2490, effectiveAt: when })).status, 201, 'a cancelled change frees its instant');
  for (const c of (await list(A)).body.filter((x: any) => x.status === 'PENDING')) {
    await a.http('POST', `/v1/admin/price-changes/${c.id}/cancel`, { token: A.admin });
  }
});

test('due changes are applied once, in order, before pricing; orders keep their snapshot; catalog version moves', async () => {
  const placed = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { items: [{ variantId: A.variant, quantity: 1 }] } });
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  assert.equal(placed.body.items[0].unitPriceMinor, 2290);

  const first = (await schedule(A, { amountMinor: 2590, effectiveAt: at(60) })).body;
  const second = (await schedule(A, { amountMinor: 2690, effectiveAt: at(90) })).body;
  const before = await catalog();
  assert.equal(before.price(A.variant), 2290);
  await makeDue(first.id, second.id);

  // Three concurrent quotes race to apply the same due changes: each change is applied exactly once.
  const qs = await Promise.all([0, 1, 2].map(() => quote()));
  assert.deepEqual(qs.map(q => q.body.items[0].unitPriceMinor), [2690, 2690, 2690]);
  const audits = await appliedAudits();
  assert.equal(audits.length, 2, JSON.stringify(audits));
  assert.ok(audits.every((e: any) => e.actorType === 'SYSTEM'));

  const byId = new Map<string, any>((await list(A)).body.map((c: any) => [c.id, c]));
  assert.deepEqual([byId.get(first.id).status, byId.get(first.id).previousMinor], ['APPLIED', 2290]);
  assert.deepEqual([byId.get(second.id).status, byId.get(second.id).previousMinor], ['APPLIED', 2590]);
  assert.equal(byId.get(second.id).currentPriceMinor, 2690);
  assert.equal((await a.http('POST', `/v1/admin/price-changes/${first.id}/cancel`, { token: A.admin })).status, 409, 'applied cannot be cancelled');

  const now = await catalog();
  assert.equal(now.price(A.variant), 2690);
  assert.ok(now.version > before.version, 'terminals see a new catalog version');

  const again = await a.http('GET', `/v1/orders/${placed.body.id}`, { token: A.kiosk.token });
  assert.deepEqual([again.body.items[0].unitPriceMinor, again.body.totalMinor], [2290, 2290], 'existing order unchanged');
  assert.equal((await a.http('POST', `/v1/orders/${placed.body.id}/cancel`, { token: A.kiosk.token })).status, 200);
});

test('a due change is applied by the terminal catalog itself, and an immediate price still works alongside', async () => {
  const c = (await schedule(A, { variantId: A.variant2, amountMinor: 3190, effectiveAt: at(30) })).body;
  await makeDue(c.id);
  const cat = await catalog(); // no order or admin call in between
  assert.equal(cat.price(A.variant2), 3190);
  const set = await a.http('PUT', '/v1/admin/prices', { token: A.admin, body: { branchId: A.branchId, variantId: A.variant2, amountMinor: 2990 } });
  assert.equal(set.status, 200);
  assert.equal((await quote(A.variant2)).body.items[0].unitPriceMinor, 2990, 'a manual change after the scheduled one wins');
});
