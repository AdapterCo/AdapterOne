/**
 * One Manager menu, in the groups of docs/05-frontend.md. `store`: the page follows the store picked in the top bar.
 * `owner`: hidden from other roles for convenience only; the API is what refuses them.
 * @type {{ title: string, items: { href: string, label: string, store?: boolean, owner?: boolean }[] }[]}
 */
export const GROUPS = [
  { title: 'Operação', items: [
    { href: '/', label: 'Visão geral', store: true },
    { href: '/orders', label: 'Pedidos', store: true },
    { href: '/incidents', label: 'Incidentes', store: true },
    { href: '/shifts', label: 'Turnos', store: true },
    { href: '/devices', label: 'Dispositivos', store: true },
  ] },
  { title: 'Negócio', items: [
    { href: '/catalog', label: 'Catálogo', store: true },
    { href: '/promotions', label: 'Promoções', store: true },
    { href: '/price-changes', label: 'Preços agendados', store: true },
    { href: '/coupons', label: 'Cupons', store: true },
  ] },
  { title: 'Administração', items: [
    { href: '/operators', label: 'Operadores', store: true },
    { href: '/team', label: 'Equipe', owner: true },
    { href: '/branches', label: 'Empresa e lojas' },
    { href: '/audit', label: 'Auditoria' },
  ] },
];

/** @param {string} path */
export function locate(path) {
  for (const group of GROUPS) for (const item of group.items) {
    if (path === item.href || (item.href !== '/' && path.startsWith(item.href + '/'))) return { group: group.title, item, exact: path === item.href };
  }
  return null;
}

/** The remembered store only counts while it is one of the company's stores.
 * @param {{ id: string }[]} branches @param {string} saved */
export function pickBranch(branches, saved) {
  return branches.length > 1 && branches.some(b => b.id === saved) ? saved : '';
}
