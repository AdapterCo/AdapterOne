// CAT-011: disponibilidade por canal e por horário, verificada pelo servidor no fuso da loja.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { buildTenant, key, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;

before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'AV');
});
after(async () => { await a.close(); });

/** Current weekday and minute in the branch's zone (test branches use the default America/Sao_Paulo). */
function localNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map(p => [p.type, p.value]));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday!);
  return { weekday, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

const op = { 'x-operator-token': '' };
const product = async () => (await a.http('GET', '/v1/admin/products', { token: A.admin })).body.find((p: any) => p.id === A.productId);
const patch = async (body: Record<string, unknown>) =>
  a.http('PATCH', `/v1/admin/products/${A.productId}`, { token: A.admin, body: { expectedVersion: (await product()).version, ...body } });
const items = () => ({ items: [{ variantId: A.variant, quantity: 1 }] });
const kioskQuote = () => a.http('POST', '/v1/orders/quote', { token: A.kiosk.token, body: items() });
const pdvQuote = () => a.http('POST', '/v1/orders/quote', { token: A.pdv.token, headers: op, body: items() });
const catalog = async (token: string) => JSON.parse((await a.http('GET', '/v1/catalog', { token })).body.payload);

test('channels: a product sold only at the POS disappears from the kiosk catalog and is refused there', async () => {
  op['x-operator-token'] = A.pdv.operator;
  assert.equal((await a.http('POST', '/v1/device/shift/open', { token: A.pdv.token, headers: op })).status, 201);

  assert.deepEqual((await product()).channels, ['KIOSK', 'PDV'], 'default: both channels');
  assert.equal((await kioskQuote()).status, 200);

  assert.equal((await patch({ channels: ['PDV'] })).status, 200);
  const kc = await catalog(A.kiosk.token);
  assert.ok(!kc.products.some((p: any) => p.id === A.productId), 'kiosk catalog omits it');
  assert.ok((await catalog(A.pdv.token)).products.some((p: any) => p.id === A.productId), 'POS catalog keeps it');

  // A stale kiosk (old cached catalog) still cannot sell it: the server decides.
  assert.equal((await kioskQuote()).body.error, 'PRODUCT_UNAVAILABLE');
  const o = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: items() });
  assert.equal(o.body.error, 'PRODUCT_UNAVAILABLE');
  assert.equal((await pdvQuote()).status, 200);

  assert.equal((await patch({ channels: ['KIOSK', 'PDV'] })).status, 200);
  assert.equal((await kioskQuote()).status, 200);
});

test('time windows are checked by the server in the branch time zone', async () => {
  const now = localNow();
  const covering = { weekday: now.weekday, startMinute: Math.max(0, now.minute - 60), endMinute: Math.min(1440, now.minute + 60) };
  const otherDay = { weekday: (now.weekday + 3) % 7, startMinute: 0, endMinute: 1440 };

  assert.equal((await patch({ availability: [otherDay, covering] })).status, 200);
  const p = await product();
  assert.deepEqual(p.availability, [covering, otherDay].sort((x, y) => x.weekday - y.weekday), 'stored sorted');
  assert.equal((await kioskQuote()).status, 200, 'inside today\'s window');

  const cat = await catalog(A.kiosk.token);
  assert.equal(cat.timezone, 'America/Sao_Paulo');
  assert.equal(cat.products.find((x: any) => x.id === A.productId).availability.length, 2, 'windows travel with the catalog');

  assert.equal((await patch({ availability: [otherDay] })).status, 200);
  assert.equal((await kioskQuote()).body.error, 'PRODUCT_UNAVAILABLE', 'no window today');
  assert.equal((await pdvQuote()).body.error, 'PRODUCT_UNAVAILABLE', 'applies to every channel');
  const o = await a.http('POST', '/v1/orders', { token: A.kiosk.token, headers: { 'idempotency-key': key() }, body: items() });
  assert.equal(o.body.error, 'PRODUCT_UNAVAILABLE');
  assert.ok(cat.products.some((x: any) => x.id === A.productId), 'still listed so the terminal can show the hours');

  assert.equal((await patch({ availability: [] })).status, 200);
  assert.equal((await kioskQuote()).status, 200, 'no windows = always available');
});

test('invalid channels and windows are refused', async () => {
  const st = async (body: Record<string, unknown>) => (await patch(body)).status;
  assert.equal(await st({ channels: [] }), 400);
  assert.equal(await st({ channels: ['DELIVERY'] }), 400);
  assert.equal(await st({ availability: [{ weekday: 1, startMinute: 1320, endMinute: 120 }] }), 400, 'crosses midnight: split it');
  assert.equal(await st({ availability: [{ weekday: 7, startMinute: 0, endMinute: 60 }] }), 400);
  assert.equal(await st({ availability: [{ weekday: 1, startMinute: 600, endMinute: 900 }, { weekday: 1, startMinute: 840, endMinute: 1000 }] }), 400, 'overlap');
  assert.equal(await st({ availability: [{ weekday: 1, startMinute: 600, endMinute: 900 }, { weekday: 1, startMinute: 900, endMinute: 1000 }] }), 200, 'adjacent is fine');
  assert.equal(await st({ availability: [] }), 200);

  assert.equal((await a.http('POST', '/v1/device/shift/close', { token: A.pdv.token, headers: op })).status, 200);
});
