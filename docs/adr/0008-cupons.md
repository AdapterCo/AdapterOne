# ADR 0008 — Cupons com cálculo autoritativo no servidor

## Status

Aceita para F3 (KEND-002, PRICE-005; PRICE-009 e PRICE-010 parcialmente). Sujeita ao aceite comercial e à validação fiscal (F7) do tratamento de desconto no documento fiscal.

## Contexto

O DMR exige cupons percentuais ou de valor fixo, com limites de uso, início/fim, elegibilidade por canal e prevenção de manipulação com cálculo autoritativo. O totem e o caixa não são confiáveis para definir preço, desconto ou total, e o limite de usos precisa valer com vários terminais vendendo ao mesmo tempo.

## Decisão

1. **Só o código trafega.** `couponCode` é opcional em `quote` e na criação do pedido; o contrato é estrito, então `discountMinor`/`totalMinor` enviados pelo cliente são rejeitados (400).
2. **Valores inteiros.** Percentual em pontos-base (`percent_bp`, 1000 = 10%); valor fixo em centavos. O desconto percentual é arredondado **para baixo** no centavo e pode ter teto (`max_discount_minor`).
3. **Um cupom por pedido**, sem acumulação. Promoções automáticas (PRICE-002/003/006/007) ainda não existem; quando existirem, a precedência será definida em nova ADR.
4. **Nunca zera o pedido.** Não há fluxo de pedido de valor zero; um desconto que cobriria o total é recusado (`ZERO_TOTAL`). Restrição no banco: `discount_minor < subtotal_minor` e `total = subtotal − desconto`.
5. **Snapshot no pedido:** `subtotal_minor`, `discount_minor` e `coupon_code`. Desativar ou alterar o cupom depois não muda pedidos já criados.
6. **Limite de usos sob concorrência.** Na criação do pedido o cupom é lido `FOR UPDATE` (depois das linhas de estoque, mesma ordem do cancelamento) e `uses_count` só sobe se `uses_count < max_uses`; um `CHECK` no banco garante o teto. Cada pedido gera uma linha em `coupon_redemptions`.
7. **Devolução do uso.** Pedido cancelado ou expirado marca a redenção como `RELEASED` e devolve o uso, de forma idempotente. Pedido pago mantém o uso; estorno (F4) decidirá se devolve.
8. **Motivo da recusa** em `COUPON_INVALID` (422): `NOT_FOUND`, `NOT_STARTED`, `EXPIRED`, `CHANNEL`, `BRANCH`, `MIN_SUBTOTAL`, `EXHAUSTED`, `ZERO_TOTAL`, `NO_DISCOUNT`. Cupom desativado responde `NOT_FOUND` para não revelar códigos desligados. Tentativas limitadas a 30/min por dispositivo.
9. **Idempotência.** A impressão digital do pedido inclui o código quando há cupom; pedidos sem cupom mantêm o formato anterior.
10. **Terminal.** O desconto exibido no carrinho vem de uma cotação do servidor e é descartado a cada alteração do carrinho. Se o servidor recusar o cupom ao criar o pedido, nada é criado: o terminal remove o cupom e volta ao carrinho mostrando o motivo.
11. **Painel.** Datas de início/fim digitadas são interpretadas no horário de Brasília (UTC−03:00, sem horário de verão desde 2019) e gravadas em UTC.

## Consequências

- Limitador de tentativas em memória (mesma limitação das demais rotas; vale só com uma instância da API).
- Ainda não há limite de uso por cliente (exigiria identificação opcional, KEND-003) nem aprovação de mudança de preço/campanha (PRICE-004).
- Fuso fixo de Brasília no formulário: lojas em outros fusos precisarão de ajuste quando o fuso da filial for usado na tela.
