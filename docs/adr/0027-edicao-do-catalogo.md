# ADR 0027 — Edição de produtos, categorias e variações

## Status

Aceita para F3 (CAT-001, CAT-003, CAT-007, CAT-010 e a parte de categorias do CAT-002). Sujeita ao aceite comercial.

## Contexto

O painel criava produtos e categorias, mas não corrigia nome, descrição, categoria ou código de barras, nem criava uma segunda
variação. A única saída era a planilha CSV.

## Decisão

1. **Nada é apagado.** Produto, categoria e variação são desativados. Pedidos guardam nome e preço do momento e não mudam.
2. **Categoria desativada esconde e recusa** todos os produtos dela, no terminal e no servidor.
3. **O SKU é fixo depois de criado:** identifica o item na planilha (ADR 0021). Um SKU errado é corrigido desativando a variação e
   criando outra.
4. **Variação nova nasce sem preço**, portanto não é vendida até o preço ser definido na loja.
5. **Produto com uma só variação de mesmo nome:** ao renomear o produto, a variação acompanha. Com duas ou mais, cada uma mantém
   o próprio nome.
6. **Edição de produto usa versão otimista**; categoria e variação, que têm poucos campos, usam a última gravação. Só mudanças
   reais geram catálogo novo e auditoria, com a lista de campos alterados.
7. Limite de 30 variações por produto, conferido com o produto travado.

## Consequências

- Subcategorias e marcas (CAT-002) e grade automática de tamanho × cor (CAT-007) não fazem parte desta entrega.
- Alergênicos, foto e disponibilidade continuam sendo do produto inteiro, não da variação.
