# ADR 0013 — Mudanças agendadas do preço normal

## Status

Aceita para F3. Com a ADR 0012, cobre o PRICE-002 (preços promocionais e agendamento de alterações). Sujeita ao aceite comercial.

## Contexto

O PRICE-002 pede agendamento de alterações de preço. Até aqui, trocar o preço no Catálogo valia na hora. O servidor é a autoridade do preço; os terminais guardam o catálogo em cache e só o atualizam a cada 5 minutos ou quando algo falha.

## Decisão

1. **Entidade própria** `price_changes`: loja, variação, novo preço em centavos e o instante em que passa a valer (UTC). RLS e FK composta como as demais tabelas. Uma única mudança viva por item, loja e instante (índice único parcial).
2. **Sem edição.** Uma mudança pendente só pode ser cancelada (`cancelled_at`). Depois de aplicada, guarda o preço anterior (`previous_minor`) e o horário (`applied_at`), e não pode ser cancelada: para voltar, agenda-se outra ou troca-se no Catálogo. Auditoria: `PRICE_CHANGE_SCHEDULED`, `PRICE_CHANGE_CANCELLED` e `PRICE_CHANGE_APPLIED` (autor "Sistema").
3. **Regras na criação**: o item precisa já ter preço na loja; o instante precisa ser futuro e estar a no máximo 366 dias, pelo relógio do banco.
4. **Aplicação sob demanda, sem job.** Antes de precificar uma cotação ou pedido, gerar o catálogo de um terminal, listar produtos ou mudanças no painel, trocar um preço ou criar uma promoção, o servidor aplica, na mesma transação, as mudanças vencidas (`effective_at <= now()`), da mais antiga para a mais nova. Assim nenhum pedido é cobrado com o preço antigo depois do horário, mesmo com a API recém-iniciada. Ao aplicar, a versão do catálogo da loja sobe e os terminais recebem o preço novo na próxima sincronização.
5. **Uma vez só.** As linhas vencidas são travadas (`FOR UPDATE`) antes da linha de preço da loja, sempre nessa ordem. Uma transação que esperou relê a linha e pula a que já foi aplicada.
6. **Convivência.** Uma troca feita no Catálogo depois da mudança aplicada vale por cima dela. A promoção continua valendo enquanto estiver abaixo do preço normal (ADR 0012). Pedidos já criados nunca mudam.
7. **Terminal.** O catálogo não leva mudanças futuras. Se o servidor calcular um subtotal diferente da estimativa do carrinho, a tela de pagamento mostra um aviso com o valor que o carrinho exibia e o terminal atualiza o catálogo. O valor cobrado é sempre o do servidor.

## Consequências

- Durante até 5 minutos depois do horário, um terminal pode exibir o preço antigo no cardápio. O cliente vê o valor correto e o aviso antes de pagar.
- Não há aprovação de mudança de preço nem histórico consolidado por item; isso é PRICE-004.
- O formulário do painel usa o horário de Brasília, como cupons e promoções.
