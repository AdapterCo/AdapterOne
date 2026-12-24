// CAT-005: foto do produto — limpeza de metadados, limites, papéis, isolamento e referência no catálogo assinado.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cleanJpeg } from '../src/catalog/jpeg.js';
import { adminSession, buildTenant, startApi, type Api } from './helpers.js';

let a: Api;
let base: string;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
before(async () => {
  a = await startApi();
  base = `http://127.0.0.1:${(a.api.app.getHttpServer().address() as { port: number }).port}`;
  A = await buildTenant(a, 'PA');
  B = await buildTenant(a, 'PB');
});
after(async () => { await a.close(); });

const seg = (marker: number, body: Buffer) => {
  const h = Buffer.from([0xff, marker, 0, 0]);
  h.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([h, body]);
};
/** Structurally valid JPEG (the pixels are noise): enough for a server that checks structure and never decodes. */
function jpeg(o: { w?: number; h?: number; data?: Buffer; exif?: boolean; components?: number; tail?: string } = {}) {
  const n = o.components ?? 3;
  const sof = Buffer.alloc(6 + 3 * n);
  sof[0] = 8; sof.writeUInt16BE(o.h ?? 400, 1); sof.writeUInt16BE(o.w ?? 600, 3); sof[5] = n;
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    ...(o.exif ? [seg(0xe1, Buffer.from('Exif\0\0GPS-SECRETO')), seg(0xfe, Buffer.from('COMENTARIO'))] : []),
    seg(0xdb, Buffer.alloc(65, 1)), seg(0xc0, sof), seg(0xc4, Buffer.alloc(20, 1)),
    seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), o.data ?? Buffer.concat([Buffer.alloc(200, 7), Buffer.from([0xff, 0, 1, 0xff, 0xd0, 2])]),
    Buffer.from([0xff, 0xd9]), Buffer.from(o.tail ?? ''),
  ]);
}
const raw = async (method: string, path: string, token: string, body?: Buffer, type = 'image/jpeg') => {
  const r = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': type } : {}) }, body: body && new Uint8Array(body) });
  return { status: r.status, type: r.headers.get('content-type'), bytes: Buffer.from(await r.arrayBuffer()) };
};
const url = (id = A.productId) => `/v1/admin/products/${id}/image`;
const put = (b: Buffer, token = A.admin, id = A.productId) => raw('PUT', url(id), token, b);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const catalog = async (T = A) => JSON.parse((await a.http('GET', '/v1/catalog', { token: T.kiosk.token })).body.payload);

test('JPEG check: keeps what is needed to decode, drops metadata and trailing bytes, refuses broken or unusual files', () => {
  const clean = cleanJpeg(jpeg({ exif: true, tail: '<script>x</script>' }))!;
  assert.deepEqual([clean.width, clean.height], [600, 400]);
  assert.deepEqual(clean.data, jpeg(), 'same file as one without metadata');
  assert.deepEqual(cleanJpeg(clean.data)!.data, clean.data, 'stable');
  const ok = jpeg();
  for (let n = 0; n < ok.length; n++) assert.equal(cleanJpeg(ok.subarray(0, n)), null, `truncated at ${n}`);
  assert.equal(cleanJpeg(Buffer.from('\x89PNG\r\n\x1a\n', 'latin1')), null);
  assert.equal(cleanJpeg(jpeg({ components: 4 })), null, 'CMYK');
});

test('photo: set, served identical to panel and terminal, announced by hash in the signed catalog, replaced and removed', async () => {
  const before = await catalog();
  assert.equal(before.products[0].image, null);
  const r = await put(jpeg({ exif: true }));
  assert.equal(r.status, 200, r.bytes.toString());
  const view = JSON.parse(r.bytes.toString());
  assert.deepEqual(view, { sha256: sha(jpeg()), width: 600, height: 400 });

  const after1 = await catalog();
  assert.ok(after1.version > before.version);
  assert.deepEqual(after1.products[0].image, view);
  assert.deepEqual((await a.http('GET', '/v1/admin/products', { token: A.admin })).body[0].image, view);
  for (const g of [await raw('GET', url(), A.admin), await raw('GET', `/v1/device/product-images/${view.sha256}`, A.kiosk.token)]) {
    assert.deepEqual([g.status, g.type, sha(g.bytes)], [200, 'image/jpeg', view.sha256]);
    assert.ok(!g.bytes.includes('GPS-SECRETO'));
  }
  await put(jpeg());
  assert.equal((await catalog()).version, after1.version, 'same photo again changes nothing');

  await put(jpeg({ w: 300 }));
  assert.equal((await raw('GET', `/v1/device/product-images/${view.sha256}`, A.kiosk.token)).status, 404, 'replaced photo is gone');
  assert.equal((await raw('DELETE', url(), A.admin)).status, 200);
  assert.equal((await raw('DELETE', url(), A.admin)).status, 404);
  assert.equal((await catalog()).products[0].image, null);
  const actions = (await a.http('GET', '/v1/admin/audit', { token: A.admin })).body.map((e: any) => e.action).filter((x: string) => x.startsWith('PRODUCT_IMAGE'));
  assert.deepEqual(actions, ['PRODUCT_IMAGE_REMOVED', 'PRODUCT_IMAGE_SET', 'PRODUCT_IMAGE_SET']);
});

test('photo limits: size, dimensions, type; other bodies keep the 64 KB limit', async () => {
  assert.equal((await put(jpeg({ w: 1201 }))).status, 400);
  assert.equal((await put(jpeg({ h: 99 }))).status, 400);
  assert.equal((await put(jpeg({ h: 1200, w: 100 }))).status, 200);
  assert.equal((await put(jpeg({ data: Buffer.alloc(205_000, 7) }))).status, 413, 'above the photo limit');
  assert.equal((await put(jpeg({ data: Buffer.alloc(400_000, 7) }))).status, 413, 'above the body limit');
  assert.equal((await put(Buffer.from('not an image'))).status, 400);
  assert.equal((await raw('PUT', url(), A.admin, Buffer.from('{}'), 'application/json')).status, 415);
  assert.equal((await raw('PUT', url(), A.admin, jpeg(), 'image/png')).status, 415);
  assert.equal((await a.http('POST', '/v1/admin/categories', { token: A.admin, body: { name: 'x'.repeat(70_000) } })).status, 413);
  assert.equal((await raw('POST', '/v1/admin/categories', A.admin, jpeg())).status, 400, 'a photo is not accepted as another body');
});

test('photo permissions: another tenant sees nothing; supervisor reads only; terminals cannot write', async () => {
  const view = JSON.parse((await put(jpeg({ w: 500 }))).bytes.toString());
  assert.equal((await put(jpeg(), B.admin)).status, 404);
  assert.equal((await raw('GET', url(), B.admin)).status, 404);
  assert.equal((await raw('DELETE', url(), B.admin)).status, 404);
  assert.equal((await raw('GET', `/v1/device/product-images/${view.sha256}`, B.kiosk.token)).status, 404);
  assert.equal((await raw('GET', '/v1/device/product-images/..%2Fx', A.kiosk.token)).status, 404);
  assert.equal((await put(jpeg(), A.kiosk.token)).status, 401);
  const email = `sup.${Date.now()}@example.test`;
  const u = await a.prov.createUser(email, 'Sup', 'Senha-de-teste-supervisor');
  await a.prov.addMembership(A.tenantId, u.id, 'SUPERVISOR');
  const s = (await adminSession(a.http, email, 'Senha-de-teste-supervisor', u.totpSecret)).accessToken;
  assert.equal((await raw('GET', url(), s)).status, 200);
  assert.equal((await put(jpeg(), s)).status, 403);
  assert.equal((await raw('DELETE', url(), s)).status, 403);
  assert.equal((await catalog()).products[0].image.sha256, view.sha256);
});
