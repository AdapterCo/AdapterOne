'use server';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { api, ApiError, describe } from '@/lib/api';

/** CAT-004. `csv` is what was validated: confirming sends exactly the same text back to the API, which checks it again. */
export type ImportState =
  | { step: 'pick'; error?: string }
  | { step: 'review'; report: any; csv: string; branchId: string; fileName: string; error?: string }
  | { step: 'done'; report: any };

const MAX_BYTES = 48_000;

/** UTF-8 when valid; otherwise Windows-1252, the default of spreadsheets saving "CSV" on Windows in Brazil. */
function decode(buf: ArrayBuffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

export async function importCatalogAction(prev: ImportState, d: FormData): Promise<ImportState> {
  const intent = String(d.get('intent') ?? '');
  if (intent === 'restart') return { step: 'pick' };
  try {
    if (intent === 'apply') {
      if (prev.step !== 'review') return { step: 'pick', error: 'Escolha o arquivo novamente.' };
      const report = await api('POST', '/v1/admin/catalog/import', { branchId: prev.branchId, csv: prev.csv, dryRun: false });
      // The catalog may have changed since the preview: show the new problems instead of importing.
      if (!report.applied) return { ...prev, report, error: 'O catálogo mudou desde a conferência. Nada foi importado; revise abaixo.' };
      revalidatePath('/catalog');
      return { step: 'done', report };
    }
    const f = d.get('file');
    if (!(f instanceof File) || f.size === 0) return { step: 'pick', error: 'Escolha um arquivo CSV.' };
    if (/\.xlsx?$/i.test(f.name)) return { step: 'pick', error: 'Este é um arquivo do Excel. No Excel, use Salvar como → CSV e envie o arquivo CSV.' };
    if (f.size > MAX_BYTES) return { step: 'pick', error: 'Arquivo maior que 48 KB. Divida em arquivos menores, cada um com a linha de cabeçalho.' };
    const csv = decode(await f.arrayBuffer());
    const branchId = String(d.get('branchId') ?? '');
    const report = await api('POST', '/v1/admin/catalog/import', { branchId, csv, dryRun: true });
    return { step: 'review', report, csv, branchId, fileName: f.name };
  } catch (e) {
    unstable_rethrow(e);
    const error = e instanceof ApiError && e.status === 413 ? 'Arquivo grande demais. Divida em arquivos menores.'
      : e instanceof ApiError && e.code === 'CONFLICT' ? 'O catálogo mudou durante a importação. Nada foi importado; tente de novo.' : describe(e);
    return prev.step === 'review' ? { ...prev, error } : { step: 'pick', error };
  }
}
