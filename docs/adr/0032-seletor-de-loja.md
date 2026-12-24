# ADR 0032 — Menu em grupos e seletor de loja no One Manager

## Status

Aceita (parte do design system e de MORG-005). Sujeita ao aceite comercial.

## Decisão

1. **O servidor filtra.** As listagens aceitam `branchId` opcional. Ele só reduz o que a empresa da sessão já enxerga; loja de outra
   empresa resulta em lista vazia, e id malformado, em 404.
2. **A loja escolhida é uma preferência, não uma permissão.** Fica em um cookie de sessão e é conferida a cada página contra as lojas da
   empresa; se não existir mais, vale "Todas as lojas". Limitar gerente ou supervisor a uma loja é outro item (STAFF-004).
3. **Operadores e cupons de todas as lojas** aparecem também com uma loja escolhida, porque valem nela.
4. **Preço e estoque são sempre de uma loja.** Com "Todas as lojas", o Catálogo mostra a primeira e informa o nome dela.
5. **Páginas da empresa** (Equipe, Empresa e lojas, Auditoria) mostram "Toda a empresa" no lugar do seletor.
6. **Menu** em Operação, Negócio e Administração, definido em um só arquivo (`apps/admin/lib/nav.mjs`). Até 900 px vira gaveta.

## Consequências

- Os filtros de loja próprios de Turnos e Catálogo foram substituídos pelo seletor.
- Ao sair, os cookies do painel passam a ser removidos do navegador também em produção: a remoção anterior não levava o atributo
  `Secure`, exigido pelo prefixo `__Host-`. A sessão já era revogada no servidor.
- Busca e alertas na barra superior ficam para depois.
