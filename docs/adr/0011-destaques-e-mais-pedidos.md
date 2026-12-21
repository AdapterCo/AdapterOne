# ADR 0011 — Destaques e mais pedidos no terminal

## Status

Aceita para F3 (KUI-007, parcial). Sujeita ao aceite comercial.

## Contexto

KUI-007 pede produtos em destaque, mais pedidos e promoções no terminal. Destaque é escolha do estabelecimento; "mais pedidos" precisa vir de dados reais de venda; promoções dependem de preços promocionais (PRICE-002), ainda não implementados.

## Decisão

1. **Destaque** é um campo do produto (`products.featured`), marcado no One Manager e auditado em `PRODUCT_UPDATED`. Vai no catálogo assinado.
2. **Mais pedidos** é calculado pelo servidor ao emitir o catálogo: unidades de pedidos **pagos** da própria loja nos últimos 30 dias, mínimo de 3 unidades, no máximo 6 produtos, do mais vendido para o menos. Só entram produtos que o aparelho pode ver (canal e preço na loja). O catálogo leva apenas a lista de IDs — nenhum dado de cliente, pedido ou quantidade.
3. O terminal exibe "★ Destaques" e "Mais pedidos" como filtros ao lado das categorias, só quando houver itens, e uma estrela no cartão do produto em destaque. Disponibilidade, preço e estoque continuam valendo normalmente.
4. **Promoções** ficam para PRICE-002; KUI-007 continua parcial até lá.

## Consequências

- A lista de mais pedidos é atualizada quando o terminal recebe um novo catálogo (mudança de catálogo ou nova sessão), não a cada venda.
- Mais pedidos é por loja; uma loja nova começa sem a lista até acumular vendas.
- Os parâmetros (30 dias, 3 unidades, 6 itens) são constantes no código; torná-los configuráveis fica para quando houver pedido do negócio.
