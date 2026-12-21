'use server';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import type { ActionResult } from '@/components/ActionForm';
import { api, describe } from '@/lib/api';
import { parseMoney } from '@/lib/format';

/**
 * Panel mutations. The panel only forwards intent; tenant, role and object ownership are
 * decided by the API from the session. There is deliberately no action that sets a payment status.
 */
const s = (d: FormData, k: string) => String(d.get(k) ?? '').trim();

async function run(path: string, fn: () => Promise<string | ActionResult>): Promise<ActionResult> {
  try {
    const out = await fn();
    revalidatePath(path);
    return typeof out === 'string' ? { ok: true, message: out } : out;
  } catch (e) {
    unstable_rethrow(e);
    return { ok: false, message: describe(e) };
  }
}

export async function createBranch(_: ActionResult | null, d: FormData) {
  return run('/branches', async () => {
    await api('POST', '/v1/admin/branches', { name: s(d, 'name'), code: s(d, 'code').toUpperCase() });
    return 'Loja criada.';
  });
}

export async function createCategory(_: ActionResult | null, d: FormData) {
  return run('/catalog', async () => {
    await api('POST', '/v1/admin/categories', { name: s(d, 'name'), sortOrder: Number(s(d, 'sortOrder') || 0) });
    return 'Categoria criada.';
  });
}

export async function createProduct(_: ActionResult | null, d: FormData) {
  return run('/catalog', async () => {
    const barcode = s(d, 'barcode');
    await api('POST', '/v1/admin/products', {
      categoryId: s(d, 'categoryId'), name: s(d, 'name'), description: s(d, 'description'),
      variants: [{ sku: s(d, 'sku').toUpperCase(), barcode: barcode || null, name: s(d, 'name') }],
    });
    return 'Produto criado. Defina preço e estoque por loja.';
  });
}

export async function toggleProduct(_: ActionResult | null, d: FormData) {
  return run('/catalog', async () => {
    await api('PATCH', `/v1/admin/products/${encodeURIComponent(s(d, 'id'))}`, {
      expectedVersion: Number(s(d, 'version')), active: s(d, 'active') === 'true',
    });
    return 'Produto atualizado.';
  });
}

export async function setPrice(_: ActionResult | null, d: FormData) {
  return run('/catalog', async () => {
    const amountMinor = parseMoney(s(d, 'amount'));
    if (amountMinor === null || amountMinor <= 0) return { ok: false, message: 'Preço inválido. Use o formato 22,90.' };
    await api('PUT', '/v1/admin/prices', { branchId: s(d, 'branchId'), variantId: s(d, 'variantId'), amountMinor });
    return 'Preço atualizado. Os dispositivos recebem o novo catálogo assinado.';
  });
}

export async function adjustStock(_: ActionResult | null, d: FormData) {
  return run('/catalog', async () => {
    const delta = Number(s(d, 'delta'));
    if (!Number.isInteger(delta) || delta === 0) return { ok: false, message: 'Informe uma quantidade inteira diferente de zero.' };
    const r = await api('POST', '/v1/admin/stock/adjustments', { branchId: s(d, 'branchId'), variantId: s(d, 'variantId'), delta, reason: s(d, 'reason') || 'Ajuste manual' });
    return `Estoque: ${r.onHand} em mãos, ${r.reserved} reservado.`;
  });
}

export async function createEnrollmentCode(_: ActionResult | null, d: FormData) {
  return run('/devices', async () => {
    const r = await api('POST', '/v1/admin/devices/enrollment-codes', { branchId: s(d, 'branchId'), mode: s(d, 'mode'), name: s(d, 'name') });
    return { ok: true, message: 'Código de ativação (uso único, expira em 30 min). Digite-o no dispositivo:', secret: r.code };
  });
}

export async function revokeDevice(_: ActionResult | null, d: FormData) {
  return run('/devices', async () => {
    await api('POST', `/v1/admin/devices/${encodeURIComponent(s(d, 'id'))}/revoke`);
    return 'Dispositivo revogado. Tokens e sessões de operador foram encerrados.';
  });
}

export async function createOperator(_: ActionResult | null, d: FormData) {
  return run('/devices', async () => {
    await api('POST', '/v1/admin/operators', { name: s(d, 'name'), branchId: s(d, 'branchId') || null, accessCode: s(d, 'accessCode') });
    return 'Operador criado. Entregue o código de acesso pessoalmente.';
  });
}

export async function setOperatorStatus(_: ActionResult | null, d: FormData) {
  return run('/operators', async () => {
    const block = s(d, 'status') === 'DISABLED';
    const r = await api<{ revokedSessions: number }>('POST', `/v1/admin/operators/${encodeURIComponent(s(d, 'id'))}/${block ? 'disable' : 'enable'}`);
    return block ? `Operador bloqueado. ${r.revokedSessions} sessão(ões) encerrada(s).` : 'Operador desbloqueado.';
  });
}

export async function closeShift(_: ActionResult | null, d: FormData) {
  const id = s(d, 'id');
  return run(`/shifts/${encodeURIComponent(id)}`, async () => {
    await api('POST', `/v1/admin/shifts/${encodeURIComponent(id)}/close`);
    revalidatePath('/shifts');
    revalidatePath('/operators');
    return 'Turno encerrado pela administração.';
  });
}

export async function queryPayment(_: ActionResult | null, d: FormData) {
  return run('/incidents', async () => {
    const r = await api('POST', `/v1/admin/payments/${encodeURIComponent(s(d, 'paymentId'))}/query`);
    revalidatePath('/orders');
    return `Resposta do provedor aplicada: ${r.status}${r.resultCode ? ` (${r.resultCode})` : ''}.`;
  });
}
