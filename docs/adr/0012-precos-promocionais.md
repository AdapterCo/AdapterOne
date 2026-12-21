# ADR 0012 — Preços promocionais por período

## Status

Aceita para F3 (PRICE-002 parcial; completa a parte de promoções de KUI-007). Sujeita ao aceite comercial.

## Contexto

PRICE-002 pede preços promocionais e agendamento de alterações; KUI-007 pede mostrar produtos em promoção no terminal. O terminal guarda o catálogo em cache e tem relógio próprio, então não pode decidir quanto cobrar.

## Decisão

1. **Entidade própria** `price_promotions`: loja, variação, preço em centavos, chamada opcional (até 40 caracteres), início e fim `[início, fim)` em UTC, no máximo 366 dias. RLS e FK composta como as demais tabelas.
2. **Sem edição.** Uma promoção só pode ser encerrada (`cancelled_at`); para mudar, encerra-se e cria-se outra. O histórico fica na tabela e na auditoria (`PROMOTION_CREATED`, `PROMOTION_CANCELLED`).
3. **Regras na criação**: o item precisa ter preço na loja, o preço promocional precisa ser menor que o normal, o fim não pode ter passado e não pode haver outra promoção viva do mesmo item na mesma loja no mesmo período. A linha de preço da loja é travada (`FOR UPDATE`) durante a checagem, para duas criações simultâneas não passarem juntas.
4. **O servidor cobra** o menor preço entre o normal e a promoção em vigor no momento da cotação/pedido (`now()` do banco). Uma promoção **nunca aumenta** o preço: se o preço normal baixar para menos que a promoção, vale o preço normal e a promoção deixa de ser anunciada.
5. **Snapshot no item do pedido**: `unit_price_minor` (cobrado), `regular_unit_price_minor` e `promotion_id`, preenchidos só quando houve promoção. Encerrar ou mudar a promoção não altera pedidos já feitos.
6. **Catálogo**: cada variação leva o preço normal e as promoções que ainda não terminaram (até 10). O terminal escolhe a promoção em vigor pelo relógio do aparelho só para exibir: preço riscado, preço promocional, chamada e o filtro "Promoções". O total do pedido continua vindo do servidor.
7. **Cupons** se aplicam sobre o subtotal já com o preço promocional (uma regra de acumulação mais rica é PRICE-010).

## Consequências

- Se o relógio do aparelho estiver errado, o totem pode exibir o preço errado antes de fechar o pedido; o valor cobrado é sempre o do servidor e aparece na tela de pagamento.
- O painel recebe início e fim no horário de Brasília (como os cupons). Lojas em outro fuso precisam de ajuste no painel; a API trabalha em UTC.
- **Pendente em PRICE-002:** agendar uma mudança permanente do preço normal (sem fim). Até lá, mudanças de preço continuam imediatas pelo Catálogo.
