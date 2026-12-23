// CAT-004: importação/exportação de itens por CSV, com simulação, relatório por linha, tudo-ou-nada e auditoria.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ROWS, parseCsv, parseImport, parsePrice, writeCsv } from '../src/catalog/catalog-csv.js';
import { adminSession, buildTenant, startApi, type Api } from './helpers.js';

let a: Api;
let A: Awaited<ReturnType<typeof buildTenant>>;
let B: Awaited<ReturnType<typeof buildTenant>>;
before(async () => {
  a = await startApi();
  A = await buildTenant(a, 'IA');
  B = await buildTenant(a, 'IB');
});
after(async () => { await a.close(); });

const HEAD = 'sku;nome;categoria;descricao;codigo_barras;preco;ativo;estoque_inicial';
const file = (...lines: string[]) => [HEAD, ...lines].join('\r\n');
const send = (csv: string, dryRun = false, T = A, branchId = T.branchId) =>
  a.http('POST', '/v1/admin/catalog/import', { token: T.admin, body: { branchId, csv, dryRun } });
const products = async (T = A) => (await a.http('GET', '/v1/admin/products', { token: T.admin })).body as any[];
const bySku = async (sku: string, T = A) => {
  const p = (await products(T)).find(x => x.variants.some((v: any) => v.sku === sku));
  return p && { ...p, v: p.variants.find((v: any) => v.sku === sku) };
};
const codes = (r: any) => r.body.errors.map((e: any) => [e.line, e.column, e.code]);

test('CSV: quotes, separators, line numbers, prices in cents and formula-safe export', () => {
  assert.deepEqual(parseCsv('a;"b;""c""\nd"\n\nx;y', ';'), [{ line: 1, cells: ['a', 'b;"c"\nd'] }, { line: 4, cells: ['x', 'y'] }]);
  assert.equal(parseCsv('a;"b', ';'), null, 'unclosed quote');
  assert.equal(parseCsv('"a"b;c', ';'), null, 'text after the closing quote');
  assert.deepEqual(['12', '12,9', '12.90', 'R$ 1.234,90', '100000', '0', '1,234', '-5', '1.234', 'abc', '100001'].map(parsePrice),
    [1200, 1290, 1290, 123490, 10_000_000, null, null, null, null, null, null]);
  const p = parseImport('\uFEFFSKU,Nome,Código barras,Preço,Descrição\nab-1,"Pão, francês",78910001,"1,50",\n');
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.rows, [{ line: 2, sku: 'AB-1', name: 'Pão, francês', category: undefined, description: undefined, barcode: '78910001', priceMinor: 150 }]);
  const out = writeCsv([['X1', '=HYPERLINK("x")', 'Cat', '', '', '1,00', 'sim']]);
  assert.match(out, /"'=HYPERLINK\(""x""\)"/);
  assert.equal(parseImport(out).rows[0]!.name, '=HYPERLINK("x")', 'the guard is removed on the way back');
  const first = (csv: string) => parseImport(csv).errors[0]!.code;
  assert.equal(first('sku;nomee\nA1;x'), 'UNKNOWN_COLUMN');
  assert.equal(first('sku;sku\nA1;x'), 'DUPLICATE_COLUMN');
  assert.equal(first('nome\nx'), 'MISSING_COLUMN');
  assert.equal(first('sku\n'), 'EMPTY_FILE');
  assert.equal(first('sku\n"A1'), 'MALFORMED_CSV');
  assert.equal(first('sku\n' + Array.from({ length: MAX_ROWS + 1 }, (_, i) => `S${1000 + i}`).join('\n')), 'TOO_MANY_ROWS');
});

test('preview writes nothing; any invalid line blocks the whole file; each problem points at its line and column', async () => {
  const good = file('PAO-1;Pão francês;Padaria;Fresquinho;78920001;1,50;sim;100', 'BOLO-1;Bolo;padaria;;;12,00;;');
  const before = (await products()).length;
  const dry = await send(good, true);
  assert.equal(dry.status, 200, JSON.stringify(dry.body));
  assert.deepEqual([dry.body.applied, dry.body.created, dry.body.errorCount, dry.body.newCategories], [false, 2, 0, ['Padaria']]);
  assert.equal((await products()).length, before);

  const bad = await send(file('PAO-1;Pão francês;Padaria;;78920001;1,50;sim;100', 'X;Item;Padaria;;;1,00;;', 'PAO-1;Outro;Padaria;;;1,00;;',
    'NOVO-1;;;;7,89E+12;-1;talvez;1,5', 'NOVO-2;Item;Padaria;;78920001;1,00;;', 'NOVO-3;;;;;1,00;;', 'NOVO-4;Item;Padaria;;;1,00;;;sobra'));
  assert.equal(bad.body.applied, false);
  assert.deepEqual(codes(bad), [[3, 'sku', 'INVALID'], [4, 'sku', 'DUPLICATE_IN_FILE'], [5, 'codigo_barras', 'INVALID'], [5, 'preco', 'INVALID'],
    [5, 'ativo', 'INVALID'], [5, 'estoque_inicial', 'INVALID'], [6, 'codigo_barras', 'DUPLICATE_IN_FILE'], [7, 'nome', 'REQUIRED'], [7, 'categoria', 'REQUIRED'],
    [8, null, 'TOO_MANY_CELLS']]);
  assert.equal((await products()).length, before, 'nothing written, not even the valid line');
});

test('import creates and updates by SKU, keeps blank cells, never re-adds stock, and is audited', async () => {
  const csv = file('PAO-1;Pão francês;Padaria;Fresquinho;78920001;1,50;sim;100', 'BOLO-1;Bolo;padaria;;;;;');
  const r = await send(csv);
  assert.deepEqual([r.status, r.body.applied, r.body.created], [200, true, 2], JSON.stringify(r.body));
  assert.deepEqual(r.body.warnings.map((w: any) => [w.line, w.code]), [[3, 'NO_PRICE']]);
  let pao = await bySku('PAO-1');
  assert.deepEqual([pao.name, pao.description, pao.v.barcode, pao.v.prices[0].amountMinor, pao.v.stock[0].onHand], ['Pão francês', 'Fresquinho', '78920001', 150, 100]);
  const cats = (await a.http('GET', '/v1/admin/categories', { token: A.admin })).body;
  assert.equal(cats.filter((c: any) => c.name.toLowerCase() === 'padaria').length, 1, 'one category, any case');
  const kiosk = JSON.parse((await a.http('GET', '/v1/catalog', { token: A.kiosk.token })).body.payload);
  assert.ok(kiosk.products.some((p: any) => p.name === 'Pão francês'));
  assert.ok(!kiosk.products.some((p: any) => p.name === 'Bolo'), 'no price, not sold');

  const again = await send(csv);
  assert.deepEqual([again.body.applied, again.body.unchanged, again.body.updated], [true, 2, 0]);
  assert.deepEqual(again.body.warnings.map((w: any) => w.code), ['STOCK_IGNORED']);
  const upd = await send('sku;preco;ativo;nome\nPAO-1;1,75;não;\nBOLO-1;;;Bolo de milho');
  assert.deepEqual(upd.body.changes.map((c: any) => [c.sku, c.action, c.fields, c.previousPriceMinor, c.priceMinor]),
    [['PAO-1', 'UPDATE', ['ativo', 'preco'], 150, 175], ['BOLO-1', 'UPDATE', ['nome'], null, null]]);
  pao = await bySku('PAO-1');
  assert.deepEqual([pao.active, pao.name, pao.description, pao.v.barcode, pao.v.prices[0].amountMinor, pao.v.stock[0].onHand],
    [false, 'Pão francês', 'Fresquinho', '78920001', 175, 100]);
  const bolo = await bySku('BOLO-1');
  assert.deepEqual([bolo.name, bolo.v.name], ['Bolo de milho', 'Bolo de milho']);

  assert.deepEqual(codes(await send('sku;codigo_barras\nBOLO-1;78920001')), [[2, 'codigo_barras', 'BARCODE_IN_USE']]);
  const audit = (await a.http('GET', '/v1/admin/audit', { token: A.admin })).body;
  const events = (audit.items ?? audit).map((e: any) => e.action);
  for (const e of ['CATALOG_IMPORTED', 'PRODUCT_CREATED', 'PRICE_SET', 'STOCK_ADJUSTED']) assert.ok(events.includes(e), e);
});

test('products with several variants: name and price per line, shared fields refused; export goes back unchanged', async () => {
  assert.deepEqual(codes(await send('sku;categoria\nBURGER-IA-DUP;Outra')), [[2, 'categoria', 'SHARED_PRODUCT']]);
  const ok = await send('sku;nome;preco\nBURGER-IA-DUP;Duplo com queijo;34,90');
  assert.equal(ok.body.applied, true, JSON.stringify(ok.body));
  const p = await bySku('BURGER-IA-DUP');
  assert.deepEqual([p.name, p.v.name, p.v.prices[0].amountMinor], ['Burger', 'Duplo com queijo', 3490]);

  const ex = await a.http('GET', `/v1/admin/catalog/export?branchId=${A.branchId}`, { token: A.admin });
  assert.equal(ex.status, 200);
  assert.equal(ex.body.rows, 4);
  assert.ok(!ex.body.csv.includes('-IB'));
  const back = await send(ex.body.csv, true);
  assert.deepEqual([back.body.unchanged, back.body.errorCount], [4, 0], JSON.stringify(back.body));
});

test('isolation, roles and concurrency', async () => {
  assert.equal((await send('sku;nome\nX1;Y1', true, A, B.branchId)).status, 404, 'another company\'s branch');
  assert.equal((await a.http('GET', `/v1/admin/catalog/export?branchId=${B.branchId}`, { token: A.admin })).status, 404);
  const u = await a.prov.createUser('sup.import@example.test', 'Supervisor', 'Senha-de-teste-supervisor');
  await a.prov.addMembership(A.tenantId, u.id, 'SUPERVISOR');
  const sup = (await adminSession(a.http, 'sup.import@example.test', 'Senha-de-teste-supervisor', u.totpSecret)).accessToken;
  assert.equal((await a.http('POST', '/v1/admin/catalog/import', { token: sup, body: { branchId: A.branchId, csv: 'sku\nX1', dryRun: true } })).status, 403);
  assert.equal((await a.http('GET', `/v1/admin/catalog/export?branchId=${A.branchId}`, { token: sup })).status, 403);
  const same = await send('sku;nome;categoria;preco\nBURGER-IA;Meu;Lanches;5,00', false, B);
  assert.deepEqual([same.body.applied, same.body.created], [true, 1], 'the same SKU in another company is a different item');
  assert.equal((await bySku('BURGER-IA')).v.prices[0].amountMinor, 2290);

  const race = await Promise.all([1, 2, 3].map(() => send('sku;nome;categoria;preco;estoque_inicial\nRACE-1;Corrida;Nova;9,90;10')));
  assert.deepEqual(race.map(r => r.body.applied), [true, true, true]);
  assert.equal(race.filter(r => r.body.created === 1).length, 1);
  assert.equal((await bySku('RACE-1')).v.stock[0].onHand, 10, 'stock loaded once');

  const big = await send('sku;nome;categoria;preco;estoque_inicial\n' + Array.from({ length: MAX_ROWS }, (_, i) => `LOTE-${i};Item ${i};Lote;1,00;5`).join('\n'));
  assert.deepEqual([big.status, big.body.applied, big.body.created], [200, true, MAX_ROWS]);
  assert.equal((await send('sku\n' + 'x'.repeat(48_001))).status, 400);
});
