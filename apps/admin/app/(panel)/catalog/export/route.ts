import type { NextRequest } from 'next/server';
import { unstable_rethrow } from 'next/navigation';
import { api, ApiError, describe } from '@/lib/api';

const TEMPLATE = '\uFEFFsku;nome;categoria;descricao;codigo_barras;preco;ativo;estoque_inicial\r\n';

/** CAT-004: file download. Authorization is the API's, from the session cookie. */
export async function GET(req: NextRequest) {
  const file = (name: string, csv: string) => new Response(csv, { headers: {
    'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  } });
  if (req.nextUrl.searchParams.get('modelo')) return file('modelo-catalogo.csv', TEMPLATE);
  try {
    const r = await api<{ filename: string; csv: string }>('GET', `/v1/admin/catalog/export?branchId=${encodeURIComponent(req.nextUrl.searchParams.get('branch') ?? '')}`);
    return file(r.filename, r.csv);
  } catch (e) {
    unstable_rethrow(e);
    return new Response(describe(e), { status: e instanceof ApiError ? e.status : 500, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}
