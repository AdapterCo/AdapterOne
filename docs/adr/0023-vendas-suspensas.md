# ADR 0023 — Vendas suspensas no caixa

## Status

Aceita para F3 (POS-008). Sujeita ao aceite comercial.

## Contexto

O operador precisa pôr uma venda de lado e atender outra pessoa. O DMR proíbe suspender pagamento incerto.

## Decisão

1. **Suspende-se o carrinho, não o pedido.** `suspended_sales` guarda itens, opções, observações e o código do cupom digitado.
   Não há preço, reserva de estoque ou de cupom, nem pagamento. Ao recuperar e cobrar, o servidor recalcula tudo.
2. **Pedido aberto bloqueia.** Com pedido aguardando pagamento, pendente, incerto ou pago e não concluído naquele caixa,
   suspender e recuperar são recusados (`ACTIVE_ORDER_EXISTS`).
3. **Visível para todos os caixas da loja**, por 24 horas, até 50 ao mesmo tempo. Exige PDV, operador e turno aberto.
   Suspensa em um turno, pode ser recuperada em outro. Vencida, sai da lista; a linha fica no banco.
4. **Só um caixa recupera.** A linha é travada e muda de estado uma vez. Quem venceu pode repetir com a mesma
   `Idempotency-Key` e recebe o mesmo carrinho (resposta perdida); outra tentativa recebe conflito.
5. **O carrinho só sai da tela depois da confirmação do servidor.** Com itens no carrinho, não se recupera outra venda.
6. **O que não volta é avisado.** Item, opção ou unidade sem estoque no catálogo atual fica de fora, com a contagem na tela.
7. **Auditoria:** `SALE_SUSPENDED`, `SALE_RESUMED` e `SALE_DISCARDED`, com o operador.

## Consequências

- O estoque pode acabar enquanto a venda está suspensa.
- Depois de recuperada, a venda existe só naquele caixa: se o app fechar antes de cobrar ou suspender de novo, os itens
  precisam ser lançados outra vez.
- Não funciona offline. Não há consulta das vendas suspensas no One Manager, só a auditoria.
