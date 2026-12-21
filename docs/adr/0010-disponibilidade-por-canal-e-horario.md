# ADR 0010 — Disponibilidade de produto por canal e horário

## Status

Aceita para F3 (CAT-011). Sujeita ao aceite comercial.

## Contexto

O DMR pede disponibilidade por horário, filial e canal (ex.: café da manhã só até 11h, item vendido só no caixa). O terminal trabalha com catálogo em cache e relógio próprio, então não pode ser a autoridade: um totem com catálogo antigo ou relógio errado não pode vender fora da regra.

## Decisão

1. **Canal** (`products.channels`, totem e/ou caixa, ao menos um). O catálogo assinado de cada dispositivo só traz produtos do seu canal.
2. **Horário semanal** (`product_availability_windows`): janelas `[início, fim)` em minutos por dia da semana (0 = domingo), no **fuso da loja** (`branches.timezone`). Sem janelas = sempre disponível. Período que passa da meia-noite vira duas janelas; janelas sobrepostas no mesmo dia são recusadas.
3. **Filial**: continua definida pelo preço da loja (sem preço na loja, o produto não aparece nem é vendido ali). Não foi criada uma segunda regra para a mesma coisa.
4. **Servidor decide.** Cotação e criação de pedido verificam canal e janela com `now()` convertido para o fuso da loja, na mesma transação do preço. Fora da regra: `PRODUCT_UNAVAILABLE` (409), o mesmo erro de produto inativo — o terminal já trata recarregando o catálogo.
5. **Pedido já criado não é afetado.** A regra vale para colocar o pedido; o pagamento de um pedido existente segue normalmente, para não deixar cobrança pela metade.
6. **Terminal só exibe.** O catálogo leva as janelas e o fuso; o terminal mostra "Hoje: 11:00–15:00", o selo "Fora do horário" e bloqueia toque e leitura de código de barras fora da janela, usando o relógio do aparelho.
7. **Auditoria.** `PRODUCT_UPDATED` registra os canais e as janelas novos.

## Consequências

- O terminal avalia a janela com o relógio e o fuso do aparelho; se diferirem da loja, a exibição pode errar, mas o servidor recusa. O fuso da loja vai no catálogo para uma checagem futura.
- O painel edita um período por dia; mais períodos no mesmo dia são aceitos pela API e o painel avisa que salvar manteria só o primeiro.
- Feriados e exceções de data não fazem parte desta entrega.
