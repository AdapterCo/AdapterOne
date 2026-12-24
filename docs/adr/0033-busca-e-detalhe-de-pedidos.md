# ADR 0033 — Busca e detalhe de pedidos no One Manager

## Status

Aceita (parte do design system, PLAT-011 e GUAUD-001). Sujeita ao aceite comercial.

## Decisão

1. **O período usa o dia da loja** (`business_date`), o mesmo da numeração das senhas e da Visão geral. Os horários aparecem no fuso da loja.
2. **Páginas de 50, a partir do último pedido visto**, em vez de número de página: uma venda feita durante a consulta não repete nem
   esconde linhas. Não há total de resultados.
3. **O formato da resposta mudou** de lista para `{ orders, hasMore }`. O painel é o único cliente dessa rota e é publicado junto com a API.
4. **O histórico vem da auditoria** do pedido, dos pagamentos e dos incidentes, com nomes no lugar de códigos e só com campos permitidos.
   Recibo, chave de idempotência e resposta bruta do provedor não saem da API; a referência do provedor aparece abreviada na tela.
5. **Nenhuma ação altera o pagamento.** Com resultado incerto, a página avisa para não repetir a cobrança e oferece só "Consultar provedor".

## Consequências

- Cancelar, estornar e imprimir segunda via pelo painel continuam fora; dependem de POS-010, do provedor e da impressão.
- A migration `0028` cria dois índices e não altera dados.
