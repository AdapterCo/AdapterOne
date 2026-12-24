# ADR 0024 — Consulta das próprias vendas e atalhos no caixa

## Status

Aceita para F3 (POS-012, POS-013). Sujeita ao aceite comercial.

## Contexto

O DMR pede consulta de vendas anteriores "conforme permissão" e atalhos de teclado. Operadores não têm papéis; os papéis
OWNER, MANAGER e SUPERVISOR existem só no One Manager. `docs/05` proíbe atalho que aprove dinheiro ou ignore erro.

## Decisão

1. **O operador vê só as próprias vendas**, feitas em qualquer caixa da loja, de hoje e dos 30 dias anteriores. As dos
   outros operadores ficam no One Manager. Venda alheia, de outra loja ou mais antiga responde 404.
2. **Um dia de operação por vez**, no fuso da loja, com busca pelo número do pedido e até 100 vendas por dia na lista.
3. **Somente leitura e sem exigir turno aberto.** Exige PDV e operador autenticado.
4. **`GET /v1/orders` no caixa** deixa de listar pedidos encerrados de outros operadores. O pedido aberto do caixa continua
   visível para qualquer operador, porque é usado na recuperação.
5. **Atalhos fazem só o que um botão visível e habilitado faz:** F1 lista, F2 busca, F3 leitor, F4 suspender, F6 vendas
   suspensas, F7 minhas vendas, F9 cobrar. Tecla mantida pressionada é ignorada, assim como combinações com Ctrl, Alt, Shift
   ou Windows. Com janela aberta ou na tela de pagamento, nenhum funciona. F9 abre a cobrança; a forma de pagamento continua
   sendo escolhida na tela. O totem ignora todos.

## Consequências

- Um supervisor não consulta a venda de outro operador no caixa; usa o One Manager.
- Segunda via e estorno não fazem parte desta entrega.
- Não funciona offline.
