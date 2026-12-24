# ADR 0031 — Encerramento de incidentes e resumo do dia

## Status

Aceita (PAY-016, ANA-001 e PLAT-011, parciais). Sujeita ao aceite comercial.

## Decisão

1. **Pagamento desconhecido se encerra sozinho** quando o provedor dá uma resposta final, na mesma transação que aplica a resposta.
   Ninguém o encerra à mão: a API recusa enquanto o pagamento estiver incerto.
2. **Os outros incidentes** (resposta conflitante, pagamento tardio) são encerrados por proprietário ou gerente, com anotação obrigatória.
   Encerrar registra a decisão e não altera pagamento, pedido nem estoque. Não existe reabertura.
3. **A auditoria** guarda quem encerrou e o tipo; a anotação fica só no incidente.
4. **"Hoje" é o dia de cada loja**, no fuso dela, contado no banco sobre todos os pedidos pagos. Vale a data em que o pedido foi criado.

## Consequências

- A migration `0027` encerra incidentes antigos cujo pagamento já tinha resposta final.
- Estorno continua fora do sistema: a anotação não prova que o dinheiro foi devolvido.
- Valor divergente e conciliação dependem do provedor real (F4).
