# ADR 0025 — Modo manutenção do equipamento

## Status

Aceita para F2 (DEV-008). Sujeita ao aceite comercial.

## Contexto

O DMR pede modo manutenção e bloqueio remoto autorizado. Até aqui só existia revogar, que exige nova ativação. O bloqueio
não pode interromper um pagamento.

## Decisão

1. **O servidor bloqueia.** Com a manutenção ligada, cotação, pedido novo, abertura de turno e recuperação de venda suspensa
   são recusados com `DEVICE_MAINTENANCE`. A tela do terminal só informa.
2. **Pedido que já existe vai até o fim:** pagar, consultar, cancelar e concluir continuam permitidos. A recuperação de um
   pedido aberto tem prioridade sobre a recusa.
3. **No caixa**, o operador ainda pode suspender a venda (para outro caixa continuar) e fechar o turno.
4. **No totem**, a tela "Em manutenção" descarta o carrinho e as janelas abertas, mas espera a tela de pagamento terminar.
5. **Quem pode:** OWNER e MANAGER. SUPERVISOR vê, mas não altera. O motivo é opcional e interno: aparece no painel e na
   auditoria, nunca no terminal. Repetir o pedido não muda nem audita de novo.
6. **O terminal descobre pelo heartbeat** (60 s), pela configuração ao iniciar, ou pela recusa do servidor.
7. **O painel mostra "Pedido em andamento"**, para ninguém desligar o equipamento no meio de um pagamento.

## Consequências

- A tela pode levar até 1 minuto para mudar; a recusa de vendas novas vale na hora.
- Se o totem reiniciar com um pedido aberto e em manutenção, o pedido só volta à tela quando ela terminar. O painel continua
  mostrando o pedido e permite consultar o pagamento.
- Uma versão antiga do app também é bloqueada, mas mostra só um erro genérico.
- Agendamento e manutenção de uma loja inteira não fazem parte desta entrega.
