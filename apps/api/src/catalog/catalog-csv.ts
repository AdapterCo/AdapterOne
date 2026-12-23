/** CAT-004: CSV reading/writing and per-cell rules for the catalog import. Pure functions, no database. */
import type { CatalogImportColumn, CatalogImportIssue } from '@adapter/contracts';

export const COLUMNS: readonly CatalogImportColumn[] = ['sku', 'nome', 'categoria', 'descricao', 'codigo_barras', 'preco', 'ativo', 'estoque_inicial'];
export const EXPORT_COLUMNS = COLUMNS.filter(c => c !== 'estoque_inicial');
export const MAX_ROWS = 500;

/** Absent or blank cells are undefined: "keep as it is" for an existing item. */
export interface ImportRow {
  line: number; sku: string;
  name?: string; category?: string; description?: string; barcode?: string; priceMinor?: number; active?: boolean; initialStock?: number;
}
export interface ParsedImport { rows: ImportRow[]; errors: CatalogImportIssue[]; totalRows: number }

/** RFC 4180 reader. Returns null when a quoted cell never closes or has text after its closing quote. */
export function parseCsv(text: string, sep: string): { line: number; cells: string[] }[] | null {
  const out: { line: number; cells: string[] }[] = [];
  let cells: string[] = [], cell = '', line = 1, start = 1, i = 0;
  const end = () => { cells.push(cell); cell = ''; if (cells.some(c => c.trim() !== '')) out.push({ line: start, cells }); cells = []; };
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '"' && cell.trim() === '') {
      cell = '';
      for (i++; ; i++) {
        if (i >= text.length) return null;
        if (text[i] === '"') { if (text[i + 1] === '"') { cell += '"'; i++; continue; } i++; break; }
        if (text[i] === '\n') line++;
        cell += text[i];
      }
      while (text[i] === ' ') i++;
      if (i < text.length && text[i] !== sep && text[i] !== '\n') return null;
      continue;
    }
    if (ch === sep) { cells.push(cell); cell = ''; } else if (ch === '\n') { end(); line++; start = line; } else cell += ch;
    i++;
  }
  end();
  return out;
}

/** Cells starting with these run as formulas in spreadsheets; exported with a leading ' and accepted back without it. */
const FORMULA = /^[=+\-@\t]/;
const unguard = (s: string) => (s.startsWith("'") && FORMULA.test(s.slice(1)) ? s.slice(1) : s);

function csvCell(v: string) {
  const s = FORMULA.test(v) ? `'${v}` : v;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Semicolon, CRLF and BOM: opens correctly in spreadsheets set to pt-BR. */
export function writeCsv(rows: string[][]) {
  return '\uFEFF' + [[...EXPORT_COLUMNS], ...rows].map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

export const priceCell = (minor: number) => `${Math.floor(minor / 100)},${String(minor % 100).padStart(2, '0')}`;

/** "12", "12,9", "12.90", "R$ 1.234,90" -> cents, without floating point. */
export function parsePrice(raw: string): number | null {
  let s = raw.replace(/\s|R\$/g, '');
  if (/^\d{1,3}(\.\d{3})+,\d{2}$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(s)) return null;
  const [int = '0', frac = ''] = s.split(/[.,]/);
  const v = Number(int) * 100 + Number(frac.padEnd(2, '0'));
  return v >= 1 && v <= 10_000_000 ? v : null;
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const CONTROL = /[\u0000-\u001f\u007f]/;

export function parseImport(csv: string): ParsedImport {
  const text = csv.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const fail = (code: CatalogImportIssue['code'], line = 1, value: string | null = null): ParsedImport =>
    ({ rows: [], errors: [{ line, column: null, code, value }], totalRows: 0 });
  const first = text.split('\n').find(l => l.trim() !== '') ?? '';
  const sep = first.includes(';') ? ';' : ',';
  const table = parseCsv(text, sep);
  if (!table) return fail('MALFORMED_CSV');
  if (!table.length) return fail('EMPTY_FILE');

  // An unknown header is an error: a misspelled column must not be silently ignored.
  const head = table[0]!;
  const columns = head.cells.map(h => fold(h).replace(/[\s-]+/g, '_'));
  while (columns.length && columns.at(-1) === '') columns.pop();
  for (const [i, c] of columns.entries()) {
    if (!(COLUMNS as readonly string[]).includes(c)) return fail('UNKNOWN_COLUMN', head.line, head.cells[i]!.trim().slice(0, 60));
    if (columns.indexOf(c) !== i) return fail('DUPLICATE_COLUMN', head.line, c);
  }
  if (!columns.includes('sku')) return fail('MISSING_COLUMN', head.line, 'sku');
  const data = table.slice(1);
  if (!data.length) return fail('EMPTY_FILE');
  if (data.length > MAX_ROWS) return fail('TOO_MANY_ROWS', data[MAX_ROWS]!.line, String(data.length));

  const errors: CatalogImportIssue[] = [];
  const rows: ImportRow[] = [];
  const skus = new Set<string>(), barcodes = new Set<string>();
  for (const { line, cells } of data) {
    const before = errors.length;
    const bad = (column: CatalogImportColumn, code: CatalogImportIssue['code'], value = '') => {
      errors.push({ line, column, code, value: value.slice(0, 60) || null });
    };
    if (cells.slice(columns.length).some(c => c.trim() !== '')) {
      errors.push({ line, column: null, code: 'TOO_MANY_CELLS', value: null });
      continue;
    }
    const get = (c: CatalogImportColumn) => {
      const i = columns.indexOf(c);
      return i < 0 ? undefined : unguard((cells[i] ?? '').trim()) || undefined;
    };
    const sku = (get('sku') ?? '').toUpperCase();
    if (!sku) bad('sku', 'REQUIRED');
    else if (!/^[A-Z0-9._-]{2,40}$/.test(sku)) bad('sku', 'INVALID', sku);
    else if (skus.has(sku)) bad('sku', 'DUPLICATE_IN_FILE', sku);
    skus.add(sku);
    const row: ImportRow = { line, sku };
    const textCell = (c: CatalogImportColumn, min: number, max: number) => {
      const v = get(c);
      if (v !== undefined && (v.length < min || v.length > max || CONTROL.test(c === 'descricao' ? v.replace(/\n/g, '') : v))) { bad(c, 'INVALID', v); return undefined; }
      return v;
    };
    row.name = textCell('nome', 2, 80);
    row.category = textCell('categoria', 2, 60);
    row.description = textCell('descricao', 1, 400);
    const barcode = get('codigo_barras');
    if (barcode !== undefined) {
      if (!/^\d{8,14}$/.test(barcode)) bad('codigo_barras', 'INVALID', barcode);
      else if (barcodes.has(barcode)) bad('codigo_barras', 'DUPLICATE_IN_FILE', barcode);
      else { barcodes.add(barcode); row.barcode = barcode; }
    }
    const price = get('preco');
    if (price !== undefined) {
      const v = parsePrice(price);
      if (v === null) bad('preco', 'INVALID', price); else row.priceMinor = v;
    }
    const active = get('ativo');
    if (active !== undefined) {
      const v = fold(active);
      if (['sim', 's', '1', 'true'].includes(v)) row.active = true;
      else if (['nao', 'n', '0', 'false'].includes(v)) row.active = false;
      else bad('ativo', 'INVALID', active);
    }
    const stock = get('estoque_inicial');
    if (stock !== undefined) {
      if (!/^\d{1,6}$/.test(stock) || Number(stock) > 100_000) bad('estoque_inicial', 'INVALID', stock);
      else row.initialStock = Number(stock);
    }
    if (errors.length === before) rows.push(row);
  }
  return { rows, errors, totalRows: data.length };
}
