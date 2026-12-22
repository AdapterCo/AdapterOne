# ADR 0016 — Happy hour: promoções por dia da semana e horário

## Status

Aceita para F3 (PRICE-007). Sujeita ao aceite comercial.

## Contexto

O PRICE-007 pede happy hour e promoções por horário ("terça e sexta, das 20h à meia-noite, burger por R$ 17,90"). Já
existem promoções por período (ADR 0012), cobradas pelo servidor, e janelas semanais de disponibilidade no fuso da loja
(ADR 0010). Faltava limitar uma promoção a dias e horários dentro do seu período.

## Decisão

1. **Janelas na promoção** (`price_promotion_windows`): dia da semana (0 = domingo) e intervalo `[início, fim)` em
   minutos, no fuso da loja — o mesmo formato da disponibilidade (CAT-011). Passar da meia-noite = duas janelas.
   Sem janelas, a promoção vale o período inteiro (comportamento anterior, sem mudança). RLS e FK composta.
2. **Gravadas uma vez.** Promoções não são editadas (ADR 0012): as janelas são inseridas com a promoção, no mesmo
   INSERT transacional, e não há permissão de UPDATE/DELETE. Para mudar, encerra-se e cria-se outra.
3. **Cálculo no servidor.** Na cotação e no pedido, a promoção só é aplicada se, além de estar no período e abaixo do
   preço normal, a hora local da loja (`now() AT TIME ZONE branches.timezone`) cair numa janela. O relógio do
   terminal nunca decide o preço.
4. **Sobreposição continua por período.** Duas promoções do mesmo item na mesma loja não podem ter períodos
   sobrepostos, mesmo com janelas diferentes. Mais simples de entender e de auditar; combinar dois happy hours no mesmo
   período fica para depois, se for pedido.
5. **Status.** `ACTIVE` continua significando "dentro do período". A listagem do painel traz `inHoursNow`, e o painel
   mostra "Fora do horário" quando o período está valendo mas a janela não.
6. **Terminal.** O catálogo assinado leva as janelas de cada promoção. O terminal aplica o preço promocional na tela
   só dentro da janela (relógio do aparelho) e, antes dela, anuncia "Happy hour 22:00–23:30: R$ 17,90" no cartão.
   Se a tela divergir do servidor, vale o aviso de preços atualizados (ADR 0013).
7. **Auditoria.** A criação registra as janelas em forma compacta (`hours`).

## Consequências

- O painel cria o mesmo horário para os dias marcados; horários diferentes por dia só pela API.
- O terminal exibe pelo relógio e fuso do aparelho; se o fuso do aparelho diferir do da loja, a tela pode errar, mas o
  servidor cobra pelo fuso da loja.
- Campanhas sazonais (PRICE-008) e combos (PRICE-006) continuam pendentes.
