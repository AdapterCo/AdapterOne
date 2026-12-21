# ADR 0007 — Offline seguro no terminal

## Status

Aceita para F3; sujeita aos testes físicos de Windows/Android e ao aceite comercial.

## Contexto

O DMR permite catálogo em cache e carrinho offline, mas proíbe novos pagamentos sem confirmação segura. Uma queda de rede não pode ser interpretada como recusa, aprovação ou autorização para repetir cobrança.

## Decisão

- O terminal conserva somente catálogo assinado/cacheado e carrinho local para consulta.
- O heartbeat marca a sessão como `OFFLINE` quando falha e retorna a `ONLINE` somente após resposta válida da API.
- Enquanto offline, o checkout não cria pedido nem inicia intenção de pagamento.
- O cabeçalho anuncia o estado de conexão e a tela informa o bloqueio de pagamento.
- Estado financeiro incerto continua bloqueando nova cobrança até consulta/reconciliação autoritativa.
- Nenhuma confirmação pode ser forçada pelo cliente, timeout, painel, imagem ou operador.

## Consequências

A experiência offline é limitada, porém evita venda sem preço/estoque autoritativos e cobrança duplicada. O comportamento precisa ser validado em Windows e Android com crash, reinício, atraso e recuperação de rede antes de qualquer aceite comercial.
