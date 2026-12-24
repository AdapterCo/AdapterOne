'use server';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { unstable_rethrow } from 'next/navigation';
import type { ActionResult } from '@/components/ActionForm';
import { api, ApiError, apiPutJpeg, describe } from '@/lib/api';
import { setBranchPreference } from '@/lib/session';
import { toWindows, type Period } from '@/lib/hours';
import { ALLERGENS, NUTRIENTS, WEEKDAYS, parseClock, parseMoney, parseNutrient, parsePercentBp } from '@/lib/format';

/**
 * Panel mutations. The panel only forwards intent; tenant, role and object ownership are
 * decided by the API from the session. There is deliberately no action that sets a payment status.
 */
const s = (d: FormData, k: string) => String(d.get(k) ?? '').trim();

/** Top bar store. Every page re-checks it against the stores the API returns, so an unknown id means "all". */
export async function selectBranch(id: string): Promise<void> {
  await setBranchPreference(/^[0-9a-f-]{36}$/.test(String(id)) ? id : '');
  revalidatePath('/', 'layout');
}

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

/** CAT-005: `photo` was resized to JPEG in the browser; the API validates and cleans it. */
export async function setProductImage(d: FormData): Promise<ActionResult> {
  const id = s(d, 'id');
  return run(`/catalog/${id}`, async () => {
    const f = d.get('photo');
    if (!(f instanceof File) || !f.size) return { ok: false, message: 'Escolha uma foto.' };
    await apiPutJpeg(`/v1/admin/products/${encodeURIComponent(id)}/image`, await f.arrayBuffer());
    return 'Foto salva. Os terminais recebem na próxima sincronização do catálogo.';
  });
}

export async function removeProductImage(id: string): Promise<ActionResult> {
  return run(`/catalog/${id}`, async () => {
    await api('DELETE', `/v1/admin/products/${encodeURIComponent(id)}/image`);
    return 'Foto removida.';
  });
}

export async function createBranch(_: ActionResult | null, d: FormData) {
  return run('/branches', async () => {
    await api('POST', '/v1/admin/branches', { name: s(d, 'name'), code: s(d, 'code').toUpperCase() });
    return 'Loja criada.';
  });
}

const BUSINESS_FIELDS: Record<string, string> = {
  legalName: 'Razão social', taxId: 'CNPJ', phone: 'Telefone', email: 'E-mail', postalCode: 'CEP', street: 'Rua', number: 'Número',
  complement: 'Complemento', district: 'Bairro', city: 'Cidade', state: 'UF',
};

/** MORG-001/003: with `id`, one store; without it, the company. A blank field is saved as not informed. */
export async function updateBusiness(_: ActionResult | null, d: FormData) {
  return run('/branches', async () => {
    const id = s(d, 'id');
    const details = Object.fromEntries(Object.keys(BUSINESS_FIELDS).map(k => [k, s(d, k) || null]));
    try {
      await api('PATCH', id ? `/v1/admin/branches/${encodeURIComponent(id)}` : '/v1/admin/company', { name: s(d, 'name'), details });
    } catch (e) {
      const wrong = e instanceof ApiError ? e.paths.map(p => (p === 'name' ? 'Nome' : BUSINESS_FIELDS[p.replace('details.', '')])).filter(Boolean) : [];
      if (wrong.length) return { ok: false, message: `Revise: ${[...new Set(wrong)].join(', ')}.` };
      throw e;
    }
    revalidatePath('/', 'layout');
    return 'Dados salvos. Uma mudança de nome aparece nos terminais quando o aplicativo reiniciar.';
  });
}

/** MORG-002: two periods a day; one that ends before it starts goes on into the next day. */
export async function updateBranchHours(_: ActionResult | null, d: FormData) {
  const byDay: Period[][] = [];
  for (let day = 0; day < 7; day++) {
    const periods: Period[] = [];
    for (const n of [0, 1]) {
      const from = s(d, `from_${day}_${n}`), to = s(d, `to_${day}_${n}`);
      if (!from && !to) continue;
      const start = parseClock(from), end = parseClock(to);
      if (start === null || end === null) return { ok: false, message: `${WEEKDAYS[day]}: informe início e fim (HH:MM).` };
      periods.push({ start, end });
    }
    byDay.push(periods);
  }
  const restricted = s(d, 'mode') === 'RESTRICTED';
  const hours = restricted ? toWindows(byDay) : [];
  if (restricted && !hours.length) return { ok: false, message: 'Informe ao menos um dia com horário, ou escolha "Sempre aberta".' };
  for (const a of hours) {
    if (hours.some(b => a !== b && a.weekday === b.weekday && a.startMinute <= b.startMinute && b.startMinute < a.endMinute)) {
      return { ok: false, message: `${WEEKDAYS[a.weekday]}: há períodos que se sobrepõem. Confira também o fim do dia anterior.` };
    }
  }
  return run('/branches', async () => {
    await api('PUT', `/v1/admin/branches/${encodeURIComponent(s(d, 'id'))}/hours`, { hours });
    return hours.length ? 'Horário salvo. Já vale no servidor; os totens mostram em até 1 minuto.' : 'Loja sempre aberta para o totem.';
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
    const kind = s(d, 'kind') === 'COMBO' ? 'COMBO' : 'STANDARD';
    await api('POST', '/v1/admin/products', {
      categoryId: s(d, 'categoryId'), kind, name: s(d, 'name'), description: s(d, 'description'),
      variants: [{ sku: s(d, 'sku').toUpperCase(), barcode: barcode || null, name: s(d, 'name') }],
    });
    return kind === 'COMBO'
      ? 'Combo criado. Defina o preço por loja e, na página do combo, os grupos de escolha com os itens.'
      : 'Produto criado. Defina preço e estoque por loja.';
  });
}

const taken = (what: string) => (e: unknown) => {
  if (e instanceof ApiError && e.code === 'CONFLICT') {
    return { ok: false, message: /at most/.test(e.message) ? 'Este produto já tem o máximo de 30 variações.' : `${what} já está em uso.` };
  }
  throw e;
};

/** CAT-002/010: rename and reorder, or activate/deactivate when the form sends `active`. */
export async function updateCategory(_: ActionResult | null, d: FormData) {
  const active = s(d, 'active');
  return run('/catalog', () => api('PATCH', `/v1/admin/categories/${encodeURIComponent(s(d, 'id'))}`,
    active ? { active: active === 'true' } : { name: s(d, 'name'), sortOrder: Number(s(d, 'sortOrder') || 0) })
    .then(() => 'Categoria atualizada.', taken('Este nome de categoria')));
}

/** CAT-001: name, description and category of one product. */
export async function updateProductDetails(_: ActionResult | null, d: FormData) {
  const id = s(d, 'id');
  return run(`/catalog/${id}`, async () => {
    await api('PATCH', `/v1/admin/products/${encodeURIComponent(id)}`, {
      expectedVersion: Number(s(d, 'version')), name: s(d, 'name'), description: s(d, 'description'), categoryId: s(d, 'categoryId'),
    });
    return 'Dados salvos. Os terminais recebem no próximo catálogo; pedidos já feitos não mudam.';
  });
}

/** KUI-008 / CAT-009: empty fields are skipped and repeated ones count once. */
export async function updateRelatedProducts(_: ActionResult | null, d: FormData) {
  const id = s(d, 'id');
  return run(`/catalog/${id}`, async () => {
    const relatedProductIds = [...new Set([0, 1, 2, 3].map(n => s(d, `related_${n}`)).filter(Boolean))];
    await api('PATCH', `/v1/admin/products/${encodeURIComponent(id)}`, { expectedVersion: Number(s(d, 'version')), relatedProductIds });
    return relatedProductIds.length ? 'Sugestões salvas. Os totens recebem no próximo catálogo.' : 'Este produto não sugere mais nenhum outro.';
  });
}

/** CAT-007 */
export async function createVariant(_: ActionResult | null, d: FormData) {
  const id = s(d, 'productId');
  return run(`/catalog/${id}`, () => api('POST', `/v1/admin/products/${encodeURIComponent(id)}/variants`,
    { sku: s(d, 'sku').toUpperCase(), barcode: s(d, 'barcode') || null, name: s(d, 'name') })
    .then(() => 'Variação criada. Ela só é vendida depois de ter preço (e estoque) na loja, no Catálogo.', taken('Este SKU ou código de barras')));
}

/** CAT-003/010: name and barcode, or activate/deactivate when the form sends `active`. */
export async function updateVariant(_: ActionResult | null, d: FormData) {
  const active = s(d, 'active');
  return run(`/catalog/${s(d, 'productId')}`, () => api('PATCH', `/v1/admin/variants/${encodeURIComponent(s(d, 'id'))}`,
    active ? { active: active === 'true' } : { name: s(d, 'name'), barcode: s(d, 'barcode') || null })
    .then(() => 'Variação atualizada.', taken('Este código de barras')));
}

/** KSEL-007/008: replaces the declared allergens and nutrition table of one product. */
export async function updateProductInfo(_: ActionResult | null, d: FormData) {
  const id = s(d, 'id');
  const allergens = ALLERGENS.filter(([code]) => s(d, `al_${code}`) === 'CONTAINS').map(([code]) => code);
  const mayContain = ALLERGENS.filter(([code]) => s(d, `al_${code}`) === 'MAY_CONTAIN').map(([code]) => code);
  const portion = s(d, 'portion');
  const values: Record<string, number> = {};
  for (const [key, label, unit] of NUTRIENTS) {
    const raw = s(d, key);
    if (!raw) continue;
    const v = parseNutrient(raw, unit);
    if (v === null) return { ok: false, message: `${label}: valor inválido (use ${unit === 'g' ? 'gramas com até 1 casa decimal, ex.: 12,5' : 'número inteiro'}).` };
    values[key] = v;
  }
  const informed = Object.keys(values).length > 0;
  if (informed && !portion) return { ok: false, message: 'Informe a porção a que os valores se referem.' };
  if (!informed && portion) return { ok: false, message: 'Informe ao menos um nutriente ou deixe a porção em branco.' };
  return run(`/catalog/${id}`, async () => {
    await api('PATCH', `/v1/admin/products/${encodeURIComponent(id)}`, {
      expectedVersion: Number(s(d, 'version')), allergens, mayContain, nutrition: informed ? { portion, ...values } : null,
    });
    return 'Informações ao consumidor salvas. Os terminais recebem no próximo catálogo.';
  });
}

/** CAT-011: channels and weekly hours (branch local time) of one product. */
export async function updateProductAvailability(_: ActionResult | null, d: FormData) {
  const id = s(d, 'id');
  const channels = (['KIOSK', 'PDV'] as const).filter(ch => d.get(`ch_${ch}`) === 'on');
  if (!channels.length) return { ok: false, message: 'Escolha ao menos um canal (totem ou caixa).' };
  const availability: { weekday: number; startMinute: number; endMinute: number }[] = [];
  if (s(d, 'mode') === 'RESTRICTED') {
    for (let day = 0; day < 7; day++) {
      const from = s(d, `from_${day}`), to = s(d, `to_${day}`);
      if (!from && !to) continue;
      const start = parseClock(from), end = parseClock(to, true);
      if (start === null || end === null) return { ok: false, message: `${WEEKDAYS[day]}: informe início e fim (HH:MM).` };
      if (end <= start) {
        return { ok: false, message: `${WEEKDAYS[day]}: o fim deve ser depois do início. Para passar da meia-noite, use até 00:00 e continue no dia seguinte.` };
      }
      availability.push({ weekday: day, startMinute: start, endMinute: end });
    }
    if (!availability.length) return { ok: false, message: 'Informe ao menos um dia com horário, ou escolha "Sempre disponível".' };
  }
  return run(`/catalog/${id}`, async () => {
    await api('PATCH', `/v1/admin/products/${encodeURIComponent(id)}`, { expectedVersion: Number(s(d, 'version')), channels, availability });
    return 'Disponibilidade salva. O servidor passa a aplicar agora; os terminais exibem no próximo catálogo.';
  });
}

/** KUI-007: shows the product under "Destaques" on terminals. */
// ---------- KSEL-004: adicionais e ingredientes ----------
const productPath = (d: FormData) => `/catalog/${encodeURIComponent(s(d, 'productId'))}`;

export async function createModifierGroup(_: ActionResult | null, d: FormData) {
  return run(productPath(d), async () => {
    const minSelect = Number(s(d, 'minSelect')), maxSelect = Number(s(d, 'maxSelect'));
    if (!Number.isInteger(minSelect) || !Number.isInteger(maxSelect) || minSelect < 0 || maxSelect < 1 || maxSelect > 10 || minSelect > maxSelect) {
      return { ok: false, message: 'Mínimo e máximo inválidos: o máximo vai de 1 a 10 e o mínimo não pode passar do máximo.' };
    }
    try {
      await api('POST', '/v1/admin/modifier-groups', {
        productId: s(d, 'productId'), name: s(d, 'name'), minSelect, maxSelect, sortOrder: Number(s(d, 'sortOrder') || 0),
      });
    } catch (e) {
      if (e instanceof ApiError && /already has a group/.test(e.message)) return { ok: false, message: 'Este produto já tem um grupo com esse nome.' };
      if (e instanceof ApiError && /at most 10/.test(e.message)) return { ok: false, message: 'Um produto tem no máximo 10 grupos ativos.' };
      throw e;
    }
    return 'Grupo criado. Adicione as opções; ele aparece no totem quando tiver pelo menos uma opção ativa.';
  });
}

export async function createModifier(_: ActionResult | null, d: FormData) {
  return run(productPath(d), async () => {
    const raw = s(d, 'price');
    const priceMinor = raw === '' ? 0 : parseMoney(raw);
    if (priceMinor === null || priceMinor < 0 || priceMinor > 100000) return { ok: false, message: 'Acréscimo inválido. Use o formato 4,00 (até R$ 1.000,00) ou deixe em branco.' };
    try {
      const component = s(d, 'componentVariantId');
      await api('POST', '/v1/admin/modifiers', { groupId: s(d, 'groupId'), name: s(d, 'name'), priceMinor, componentVariantId: component || null });
    } catch (e) {
      if (e instanceof ApiError && /combo cannot be a component/.test(e.message)) return { ok: false, message: 'Um combo não pode ser item de outro combo.' };
      if (e instanceof ApiError && /Only combos/.test(e.message)) return { ok: false, message: 'Só combos têm opções ligadas a itens do cardápio.' };
      if (e instanceof ApiError && /already has an option/.test(e.message)) return { ok: false, message: 'Este grupo já tem uma opção com esse nome.' };
      if (e instanceof ApiError && /at most 30/.test(e.message)) return { ok: false, message: 'Um grupo tem no máximo 30 opções ativas.' };
      throw e;
    }
    return 'Opção adicionada. Os terminais recebem no próximo catálogo.';
  });
}

export async function setModifierActive(_: ActionResult | null, d: FormData) {
  return run(productPath(d), async () => {
    const path = s(d, 'kind') === 'group' ? 'modifier-groups' : 'modifiers';
    const on = s(d, 'active') === 'true';
    await api('POST', `/v1/admin/${path}/${encodeURIComponent(s(d, 'id'))}/${on ? 'enable' : 'disable'}`);
    return on ? 'Reativado.' : 'Desativado. Pedidos já feitos mantêm o que foi escolhido.';
  });
}

// ---------- PRICE-003: desconto por quantidade ----------
export async function createQuantityDiscount(_: ActionResult | null, d: FormData) {
  return run(productPath(d), async () => {
    const minQuantity = Number(s(d, 'minQuantity'));
    const percentBp = parsePercentBp(s(d, 'percent'));
    if (!Number.isInteger(minQuantity) || minQuantity < 2 || minQuantity > 99) return { ok: false, message: 'Quantidade inválida: de 2 a 99 unidades.' };
    if (percentBp === null || percentBp > 9000) return { ok: false, message: 'Desconto inválido: use um percentual como 10 ou 12,5 (até 90%).' };
    try {
      await api('POST', '/v1/admin/quantity-discounts', { productId: s(d, 'productId'), minQuantity, percentBp });
    } catch (e) {
      if (e instanceof ApiError && /already has a tier/.test(e.message)) return { ok: false, message: 'Já existe uma faixa para essa quantidade. Desative-a antes de criar outra.' };
      if (e instanceof ApiError && /progressive/.test(e.message)) return { ok: false, message: 'As faixas precisam ser progressivas: quantidade maior, desconto maior.' };
      if (e instanceof ApiError && /at most 5/.test(e.message)) return { ok: false, message: 'Um produto tem no máximo 5 faixas ativas.' };
      if (e instanceof ApiError && /buy X, pay Y/.test(e.message)) return { ok: false, message: 'Este produto tem uma oferta "leve X, pague Y" ativa. Desative-a antes de criar faixas.' };
      throw e;
    }
    return 'Faixa criada. Os terminais recebem no próximo catálogo.';
  });
}

export async function createMultibuyOffer(_: ActionResult | null, d: FormData) {
  return run(productPath(d), async () => {
    const buyQuantity = Number(s(d, 'buyQuantity'));
    const payQuantity = Number(s(d, 'payQuantity'));
    if (!Number.isInteger(buyQuantity) || buyQuantity < 2 || buyQuantity > 20) return { ok: false, message: 'Quantidade "leve" inválida: de 2 a 20 unidades.' };
    if (!Number.isInteger(payQuantity) || payQuantity < 1 || payQuantity >= buyQuantity) return { ok: false, message: 'Quantidade "pague" inválida: de 1 até uma unidade a menos que o "leve".' };
    try {
      await api('POST', '/v1/admin/multibuy-offers', { productId: s(d, 'productId'), buyQuantity, payQuantity });
    } catch (e) {
      if (e instanceof ApiError && /quantity discount tiers/.test(e.message)) return { ok: false, message: 'Este produto tem desconto por quantidade ativo. Desative as faixas antes de criar o "leve X, pague Y".' };
      if (e instanceof ApiError && /already has an active offer/.test(e.message)) return { ok: false, message: 'Este produto já tem uma oferta ativa. Desative-a antes de criar outra.' };
      throw e;
    }
    return `Oferta criada: leve ${buyQuantity}, pague ${payQuantity}. Os terminais recebem no próximo catálogo.`;
  });
}

export async function disableMultibuyOffer(_: ActionResult | null, d: FormData) {
  return run(productPath(d), async () => {
    await api('POST', `/v1/admin/multibuy-offers/${encodeURIComponent(s(d, 'id'))}/disable`);
    return 'Oferta desativada. Pedidos já feitos mantêm as unidades grátis que tiveram.';
  });
}

export async function disableQuantityDiscount(_: ActionResult | null, d: FormData) {
  return run(productPath(d), async () => {
    await api('POST', `/v1/admin/quantity-discounts/${encodeURIComponent(s(d, 'id'))}/disable`);
    return 'Faixa desativada. Pedidos já feitos mantêm o desconto que tiveram.';
  });
}

export async function toggleFeatured(_: ActionResult | null, d: FormData) {
  return run('/catalog', async () => {
    const featured = s(d, 'featured') === 'true';
    await api('PATCH', `/v1/admin/products/${encodeURIComponent(s(d, 'id'))}`, { expectedVersion: Number(s(d, 'version')), featured });
    return featured ? 'Produto em destaque nos terminais.' : 'Destaque removido.';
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

export async function setDeviceMaintenance(_: ActionResult | null, d: FormData) {
  return run('/devices', async () => {
    const start = s(d, 'on') === '1';
    const reason = s(d, 'reason').trim();
    const r = await api<{ openOrder: boolean }>('POST', `/v1/admin/devices/${encodeURIComponent(s(d, 'id'))}/maintenance${start ? '' : '/end'}`, start && reason ? { reason } : {});
    if (!start) return 'Manutenção encerrada. O equipamento volta a vender em até 1 minuto.';
    return r.openOrder
      ? 'Vendas novas bloqueadas. Há um pedido em andamento neste equipamento: espere terminar antes de desligá-lo.'
      : 'Equipamento em manutenção. Vendas novas estão bloqueadas.';
  });
}

/** STAFF-001: the link is shown once. Next.js already checked that this Origin is the panel itself. */
export async function inviteMember(_: ActionResult | null, d: FormData) {
  return run('/team', async () => {
    const origin = (await headers()).get('origin') ?? '';
    try {
      const r = await api('POST', '/v1/admin/member-invites', { name: s(d, 'name'), email: s(d, 'email'), role: s(d, 'role') });
      return {
        ok: true, link: `${origin}/convite#${r.token}`,
        message: 'Convite criado. Envie este link só para a pessoa: vale 48 horas, uma única vez, e não será mostrado de novo.',
      };
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CONFLICT') return { ok: false, message: 'Este e-mail já tem conta. Se a pessoa está na lista acima, desbloqueie o acesso dela; senão, use outro e-mail.' };
      throw e;
    }
  });
}

export async function revokeInvite(_: ActionResult | null, d: FormData) {
  return run('/team', async () => {
    await api('POST', `/v1/admin/member-invites/${encodeURIComponent(s(d, 'id'))}/revoke`);
    return 'Convite cancelado.';
  });
}

/** Role or access, whichever the form sends. */
export async function updateMember(_: ActionResult | null, d: FormData) {
  return run('/team', async () => {
    const role = s(d, 'role'), status = s(d, 'status');
    await api('PATCH', `/v1/admin/members/${encodeURIComponent(s(d, 'id'))}`, { ...(role ? { role } : {}), ...(status ? { status } : {}) });
    if (role) return 'Perfil salvo. Já vale para a sessão aberta.';
    return status === 'DISABLED' ? 'Acesso bloqueado e sessões encerradas.' : 'Acesso liberado.';
  });
}

export async function createOperator(_: ActionResult | null, d: FormData) {
  return run('/devices', async () => {
    await api('POST', '/v1/admin/operators', { name: s(d, 'name'), branchId: s(d, 'branchId') || null, accessCode: s(d, 'accessCode') });
    return 'Operador criado. Entregue o código de acesso pessoalmente.';
  });
}

/** "2026-12-24T18:00" typed in the form is Brasília time (UTC−03:00, no DST since 2019). */
const brasilia = (v: string) => (v ? new Date(`${v}:00-03:00`).toISOString().replace(/\.\d{3}Z$/, 'Z') : null);

export async function createCoupon(_: ActionResult | null, d: FormData) {
  return run('/coupons', async () => {
    const kind = s(d, 'kind') === 'FIXED' ? 'FIXED' : 'PERCENT';
    const body: Record<string, unknown> = {
      code: s(d, 'code'), description: s(d, 'description'), kind,
      minSubtotalMinor: s(d, 'minSubtotal') ? parseMoney(s(d, 'minSubtotal')) : 0,
      channels: d.getAll('channels').map(String),
      branchId: s(d, 'branchId') || null,
      startsAt: brasilia(s(d, 'startsAt')), endsAt: brasilia(s(d, 'endsAt')),
      maxUses: s(d, 'maxUses') ? Number(s(d, 'maxUses')) : null,
    };
    if (body.minSubtotalMinor === null) return { ok: false, message: 'Pedido mínimo inválido. Use o formato 30,00.' };
    if (kind === 'PERCENT') {
      const bp = parsePercentBp(s(d, 'value'));
      if (bp === null) return { ok: false, message: 'Percentual inválido. Use, por exemplo, 10 ou 12,5.' };
      body.percentBp = bp;
      if (s(d, 'maxDiscount')) {
        const cap = parseMoney(s(d, 'maxDiscount'));
        if (cap === null || cap <= 0) return { ok: false, message: 'Desconto máximo inválido. Use o formato 15,00.' };
        body.maxDiscountMinor = cap;
      }
    } else {
      const m = parseMoney(s(d, 'value'));
      if (m === null || m <= 0) return { ok: false, message: 'Valor inválido. Use o formato 5,00.' };
      body.amountMinor = m;
    }
    await api('POST', '/v1/admin/coupons', body);
    return `Cupom ${String(body.code).toUpperCase()} criado.`;
  });
}

/** PRICE-002: API reasons the manager can act on, in Portuguese. */
const PROMOTION_REASONS: [RegExp, string][] = [
  [/no price at this branch/, 'O item não tem preço nesta loja. Defina o preço no Catálogo antes.'],
  [/below the regular price/, 'O preço promocional precisa ser menor que o preço normal da loja.'],
  [/already be over/, 'O fim da promoção já passou.'],
  [/overlaps/, 'Já existe uma promoção deste item nesta loja nesse período. Encerre a outra ou escolha outras datas.'],
];

export async function createPromotion(_: ActionResult | null, d: FormData) {
  return run('/promotions', async () => {
    const amountMinor = parseMoney(s(d, 'price'));
    if (amountMinor === null || amountMinor <= 0) return { ok: false, message: 'Preço inválido. Use o formato 19,90.' };
    const startsAt = brasilia(s(d, 'startsAt')), endsAt = brasilia(s(d, 'endsAt'));
    if (!startsAt || !endsAt) return { ok: false, message: 'Informe início e fim.' };
    if (endsAt <= startsAt) return { ok: false, message: 'O fim precisa ser depois do início.' };
    // PRICE-007 happy hour: the same time range on each chosen weekday (loja local time). None chosen = the whole period.
    const days = [0, 1, 2, 3, 4, 5, 6].filter(day => d.get(`hh_day_${day}`) === 'on');
    const hours: { weekday: number; startMinute: number; endMinute: number }[] = [];
    if (days.length) {
      const start = parseClock(s(d, 'hh_from')), end = parseClock(s(d, 'hh_to'), true);
      if (start === null || end === null) return { ok: false, message: 'Happy hour: informe início e fim (HH:MM).' };
      if (end <= start) return { ok: false, message: 'Happy hour: o fim deve ser depois do início, no mesmo dia (até 00:00).' };
      for (const day of days) hours.push({ weekday: day, startMinute: start, endMinute: end });
    } else if (s(d, 'hh_from') || s(d, 'hh_to')) {
      return { ok: false, message: 'Happy hour: marque os dias da semana em que o horário vale.' };
    }
    try {
      await api('POST', '/v1/admin/promotions', {
        branchId: s(d, 'branchId'), variantId: s(d, 'variantId'), amountMinor, label: s(d, 'label'), startsAt, endsAt, hours,
      });
    } catch (e) {
      const reason = e instanceof ApiError ? PROMOTION_REASONS.find(([re]) => re.test(e.message))?.[1] : undefined;
      if (reason) return { ok: false, message: reason };
      throw e;
    }
    return 'Promoção criada. Os terminais mostram no próximo catálogo; a API já cobra o preço no período.';
  });
}

export async function cancelPromotion(_: ActionResult | null, d: FormData) {
  return run('/promotions', async () => {
    await api('POST', `/v1/admin/promotions/${encodeURIComponent(s(d, 'id'))}/cancel`);
    return 'Promoção encerrada. Pedidos já feitos mantêm o preço.';
  });
}

const PRICE_CHANGE_REASONS: [RegExp, string][] = [
  [/no price at this branch/, 'O item não tem preço nesta loja. Defina o preço no Catálogo antes.'],
  [/in the future/, 'A data e hora precisam ser futuras. Para trocar agora, use o preço no Catálogo.'],
  [/366 days/, 'Dá para agendar no máximo 366 dias à frente.'],
  [/already scheduled at that time/, 'Já existe uma mudança deste item nesta loja nesse mesmo horário.'],
];

export async function createPriceChange(_: ActionResult | null, d: FormData) {
  return run('/price-changes', async () => {
    const amountMinor = parseMoney(s(d, 'price'));
    if (amountMinor === null || amountMinor <= 0) return { ok: false, message: 'Preço inválido. Use o formato 24,90.' };
    const effectiveAt = brasilia(s(d, 'effectiveAt'));
    if (!effectiveAt) return { ok: false, message: 'Informe a data e a hora.' };
    try {
      await api('POST', '/v1/admin/price-changes', { branchId: s(d, 'branchId'), variantId: s(d, 'variantId'), amountMinor, effectiveAt });
    } catch (e) {
      const reason = e instanceof ApiError ? PRICE_CHANGE_REASONS.find(([re]) => re.test(e.message))?.[1] : undefined;
      if (reason) return { ok: false, message: reason };
      throw e;
    }
    return 'Mudança agendada. A API aplica no horário marcado; pedidos já feitos mantêm o preço.';
  });
}

export async function cancelPriceChange(_: ActionResult | null, d: FormData) {
  return run('/price-changes', async () => {
    try {
      await api('POST', `/v1/admin/price-changes/${encodeURIComponent(s(d, 'id'))}/cancel`);
    } catch (e) {
      if (e instanceof ApiError && /already been applied/.test(e.message)) return { ok: false, message: 'Essa mudança já foi aplicada. Para voltar ao preço anterior, troque no Catálogo.' };
      throw e;
    }
    return 'Mudança cancelada. O preço atual continua valendo.';
  });
}

export async function setCouponActive(_: ActionResult | null, d: FormData) {
  return run('/coupons', async () => {
    const on = s(d, 'active') === 'true';
    await api('POST', `/v1/admin/coupons/${encodeURIComponent(s(d, 'id'))}/${on ? 'enable' : 'disable'}`);
    return on ? 'Cupom reativado.' : 'Cupom desativado. Pedidos já criados mantêm o desconto.';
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

/** PAY-016: records the decision; the payment itself never changes here. */
export async function resolveIncident(_: ActionResult | null, d: FormData) {
  return run('/incidents', async () => {
    const note = s(d, 'note');
    if (note.length < 5) return { ok: false, message: 'Escreva o que foi decidido (pelo menos 5 letras).' };
    try {
      await api('POST', `/v1/admin/incidents/${encodeURIComponent(s(d, 'id'))}/resolve`, { note });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PAYMENT_BLOCKED') return { ok: false, message: 'O pagamento ainda está sem resposta final. Consulte o provedor primeiro.' };
      throw e;
    }
    revalidatePath('/');
    return 'Incidente encerrado.';
  });
}

export async function queryPayment(_: ActionResult | null, d: FormData) {
  return run('/incidents', async () => {
    const r = await api('POST', `/v1/admin/payments/${encodeURIComponent(s(d, 'paymentId'))}/query`);
    revalidatePath('/orders');
    return `Resposta do provedor aplicada: ${r.status}${r.resultCode ? ` (${r.resultCode})` : ''}.`;
  });
}
