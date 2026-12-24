# ADR 0026 — Horário de funcionamento da loja

## Status

Aceita para F2 (parte de horários do MORG-002). Sujeita ao aceite comercial.

## Contexto

Um totem ligado fora do expediente venderia pedidos que ninguém vai preparar. O horário do produto (ADR 0010) não resolve: teria
de ser repetido em cada item.

## Decisão

1. **Horário semanal por loja**, no fuso dela, no mesmo formato da ADR 0010. Sem horário cadastrado, a loja está sempre aberta;
   nada muda para as lojas atuais.
2. **O servidor decide.** Fora do horário, cotação e pedido novo de um totem são recusados com `STORE_CLOSED`. O relógio do
   aparelho não interfere: o heartbeat e a configuração trazem se a loja está aberta e a próxima abertura.
3. **Dez minutos para finalizar.** Quem já estava escolhendo quando a loja fechou ainda pode concluir. A tolerância é fixa e só
   existe depois do fechamento.
4. **Pedido que já existe não é afetado:** pagar, cancelar e concluir continuam permitidos.
5. **O caixa (PDV) não é limitado:** há um operador presente que decide.
6. **No painel**, até dois períodos por dia. Um fim anterior ao início (18:00 até 02:00) continua no dia seguinte e é gravado como
   duas janelas. OWNER e MANAGER alteram, com auditoria.

## Consequências

- A tela do totem pode levar até 1 minuto para mudar.
- Feriados e exceções de data não existem ainda; até lá, use o modo manutenção (ADR 0025) ou ajuste o horário.
- O fuso continua sendo definido só na criação da loja, pela API.
