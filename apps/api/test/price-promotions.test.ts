// PRICE-002 / KUI-007: preço promocional por período, autoritativo no servidor, nunca acima do preço normal.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'PA');
  B = await buildTenant(a, 'PB');
});
after(async () => { await a.close(); });

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const promo = (T: typeof A, body: Record<string, unknown>) =>
  a.http('POST', '/v1/admin/promotions', { token: T.admin, body: { branchId: T.branchId, variantId: T.variant, ...body } });
const quote = (variantId = A.variant, quantity = 1) =>
  a.http('POST', '/v1/orders/quote', { token: A.kiosk.token, body: { items: [{ variantId, quantity }] } });
const catalogVariant = async (id: string) => {
  const c = JSON.parse((await a.http('GET', '/v1/catalog', { token: A.kiosk.token })).body.payload);
  return c.products.flatMap((p: any) => p.variants).find((v: any) => v.id === id);
};

test('creation rules: below the regular price, a branch price, not over, at most 366 days, no overlap', async () => {
  const base = { amountMinor: 1990, startsAt: at(60), endsAt: at(120) };
  assert.equal((await promo(A, { ...base, amountMinor: 2290 })).status, 400, 'equal to the regular price');
  assert.equal((await promo(A, { ...base, amountMinor: 2500 })).status, 400, 'above the regular price');
  assert.equal((await promo(A, { ...base, startsAt: at(-120), endsAt: at(-60) })).status, 400, 'already over');
  assert.equal((await promo(A, { ...base, endsAt: base.startsAt })).status, 400, 'empty period');
  assert.equal((await promo(A, { ...base, endsAt: at(60 * 24 * 367) })).status, 400, 'longer than 366 days');
  assert.equal((await promo(A, { ...base, label: 'a\u0007b' })).status, 400, 'control character');
  assert.equal((await promo(A, { ...base, branchId: B.branchId })).status, 400, 'another tenant\'s branch has no price here');

  const ok = await promo(A, { ...base, label: '  Semana do burger ' });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.deepEqual([ok.body.status, ok.body.label, ok.body.regularPriceMinor], ['SCHEDULED', 'Semana do burger', 2290]);
  assert.equal((await promo(A, { ...base, startsAt: at(90), endsAt: at(150) })).status, 409, 'overlap');
  assert.equal((await promo(A, { ...base, startsAt: base.endsAt, endsAt: at(180) })).status, 201, 'adjacent is fine');
  assert.equal((await promo(A, { ...base, variantId: A.variant2, amountMinor: 2990 })).status, 201, 'other variant is independent');

  // Concurrent overlapping creations: the branch price row lock lets exactly one through.
  const rs = await Promise.all([0, 1, 2].map(() => promo(A, { amountMinor: 1500, startsAt: at(600), endsAt: at(660) })));
  assert.deepEqual(rs.map(r => r.status).sort(), [201, 409, 409]);

  const list = (await a.http('GET', '/v1/admin/promotions', { token: A.admin })).body;
  assert.equal(list.length, 4);
  assert.equal((await a.http('GET', '/v1/admin/promotions', { token: B.admin })).body.length, 0, 'tenant isolation');
  assert.equal((await a.http('POST', `/v1/admin/promotions/${ok.body.id}/cancel`, { token: B.admin })).status, 404, 'B cannot cancel A\'s');
  for (const p of list) assert.equal((await a.http('POST', `/v1/admin/promotions/${p.id}/cancel`, { token: A.admin })).status, 200);
});

test('active promotion is charged by the server and snapshotted; scheduled is not; cancel restores the price', async () => {
  const scheduled = await promo(A, { amountMinor: 1500, startsAt: at(30), endsAt: at(90) });
  assert.equal(scheduled.status, 201);
  let q = await quote(A.variant, 2);
  assert.deepEqual([q.body.items[0].unitPriceMinor, q.body.items[0].regularUnitPriceMinor, q.body.totalMinor], [2290, null, 4580]);

  const active = await promo(A, { amountMinor: 1990, label: 'Oferta', startsAt: at(-1), endsAt: at(20) });
  assert.equal(active.status, 201, JSON.stringify(active.body));
  assert.equal(active.body.status, 'ACTIVE');
  q = await quote(A.variant, 2);
  assert.deepEqual([q.body.items[0].unitPriceMinor, q.body.items[0].regularUnitPriceMinor, q.body.subtotalMinor, q.body.totalMinor],
    [1990, 2290, 3980, 3980]);

  // The catalog keeps the regular price and carries the promotions that have not ended, by start.
  const v = await catalogVariant(A.variant);
  assert.equal(v.priceMinor, 2290);
  assert.deepEqual(v.promotions.map((x: any) => [x.priceMinor, x.label]), [[1990, 'Oferta'], [1500, '']]);

  const o = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { items: [{ variantId: A.variant, quantity: 2 }] } });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  assert.deepEqual([o.body.items[0].unitPriceMinor, o.body.items[0].regularUnitPriceMinor, o.body.totalMinor], [1990, 2290, 3980]);

  const c = await a.http('POST', `/v1/admin/promotions/${active.body.id}/cancel`, { token: A.admin });
  assert.deepEqual([c.status, c.body.status], [200, 'CANCELLED']);
  assert.equal((await a.http('POST', `/v1/admin/promotions/${active.body.id}/cancel`, { token: A.admin })).status, 200, 'idempotent');
  assert.equal((await quote()).body.items[0].unitPriceMinor, 2290);
  assert.deepEqual((await catalogVariant(A.variant)).promotions.map((x: any) => x.priceMinor), [1500]);

  // The order placed during the promotion keeps its snapshot.
  const again = await a.http('GET', `/v1/orders/${o.body.id}`, { token: A.kiosk.token });
  assert.deepEqual([again.body.items[0].unitPriceMinor, again.body.totalMinor], [1990, 3980]);
  assert.equal((await a.http('POST', `/v1/orders/${o.body.id}/cancel`, { token: A.kiosk.token })).status, 200);
  await a.http('POST', `/v1/admin/promotions/${scheduled.body.id}/cancel`, { token: A.admin });
});

test('a promotion never raises the price: lowering the regular price below it wins', async () => {
  const p = await promo(A, { variantId: A.variant2, amountMinor: 2990, startsAt: at(-1), endsAt: at(30) });
  assert.equal(p.status, 201);
  assert.equal((await quote(A.variant2)).body.items[0].unitPriceMinor, 2990);
  assert.equal((await a.http('PUT', '/v1/admin/prices', { token: A.admin, body: { branchId: A.branchId, variantId: A.variant2, amountMinor: 2490 } })).status, 200);
  const q = await quote(A.variant2);
  assert.deepEqual([q.body.items[0].unitPriceMinor, q.body.items[0].regularUnitPriceMinor], [2490, null]);
  assert.deepEqual((await catalogVariant(A.variant2)).promotions, [], 'not advertised either');
});

/** Current weekday in the branch's zone (test branches use the default America/Sao_Paulo). */
const localWeekday = () => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short' }).format(new Date()));

test('PRICE-007 happy hour: charged only inside its weekly windows; validated, listed and published', async () => {
  const today = localWeekday(), other = (today + 1) % 7;
  const base = { amountMinor: 1790, startsAt: at(-1), endsAt: at(60) };
  assert.equal((await promo(A, { ...base, hours: [{ weekday: today, startMinute: 1020, endMinute: 960 }] })).status, 400, 'end before start');
  assert.equal((await promo(A, { ...base, hours: [{ weekday: 7, startMinute: 0, endMinute: 60 }] })).status, 400, 'bad weekday');
  assert.equal((await promo(A, { ...base, hours: [
    { weekday: today, startMinute: 600, endMinute: 720 }, { weekday: today, startMinute: 700, endMinute: 800 }] })).status, 400, 'overlapping windows');

  // Window on another weekday only: inside the period but outside the happy hour → regular price.
  const closed = await promo(A, { ...base, label: 'Happy hour', hours: [{ weekday: other, startMinute: 1020, endMinute: 1140 }] });
  assert.equal(closed.status, 201, JSON.stringify(closed.body));
  assert.deepEqual(closed.body.hours, [{ weekday: other, startMinute: 1020, endMinute: 1140 }]);
  let q = await quote(A.variant, 2);
  assert.deepEqual([q.body.items[0].unitPriceMinor, q.body.items[0].regularUnitPriceMinor, q.body.totalMinor], [2290, null, 4580]);
  const v = await catalogVariant(A.variant);
  assert.deepEqual(v.promotions.map((x: any) => [x.priceMinor, x.label, x.hours]), [[1790, 'Happy hour', [{ weekday: other, startMinute: 1020, endMinute: 1140 }]]]);
  const listed = (await a.http('GET', '/v1/admin/promotions', { token: A.admin })).body.find((x: any) => x.id === closed.body.id);
  assert.deepEqual([listed.status, listed.hours.length, listed.inHoursNow], ['ACTIVE', 1, false], 'in the period, outside the happy hour');
  assert.equal((await a.http('POST', `/v1/admin/promotions/${closed.body.id}/cancel`, { token: A.admin })).status, 200);

  // Window covering the whole of today: charged, snapshotted, and the period overlap rule still applies.
  const open = await promo(A, { ...base, hours: [{ weekday: other, startMinute: 0, endMinute: 60 }, { weekday: today, startMinute: 0, endMinute: 1440 }] });
  assert.equal(open.status, 201, JSON.stringify(open.body));
  assert.deepEqual(open.body.hours.map((w: any) => w.weekday), [today, other].sort((x, y) => x - y), 'sorted by weekday');
  assert.equal((await promo(A, { ...base, amountMinor: 1500 })).status, 409, 'same period overlaps even with hours');
  assert.equal((await a.http('GET', '/v1/admin/promotions', { token: A.admin })).body.find((x: any) => x.id === open.body.id).inHoursNow, true);
  q = await quote(A.variant, 2);
  assert.deepEqual([q.body.items[0].unitPriceMinor, q.body.items[0].regularUnitPriceMinor, q.body.totalMinor], [1790, 2290, 3580]);
  const o = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: { items: [{ variantId: A.variant, quantity: 1 }] } });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  assert.deepEqual([o.body.items[0].unitPriceMinor, o.body.items[0].regularUnitPriceMinor], [1790, 2290], 'snapshotted');
  assert.equal((await a.http('POST', `/v1/orders/${o.body.id}/cancel`, { token: A.kiosk.token })).status, 200);

  // Tenant B never sees A's windows; cancelling keeps the hours in the view.
  assert.equal((await a.http('GET', '/v1/admin/promotions', { token: B.admin })).body.length, 0);
  const c = await a.http('POST', `/v1/admin/promotions/${open.body.id}/cancel`, { token: A.admin });
  assert.deepEqual([c.status, c.body.status, c.body.hours.length], [200, 'CANCELLED', 2]);
  assert.equal((await quote()).body.items[0].unitPriceMinor, 2290);
});
