# ADR 0021 — Importação e exportação do catálogo por CSV

## Status

Aceita para F3 (CAT-004; cobre a parte de catálogo do API-003). Sujeita ao aceite comercial.

## Contexto

O DMR pede importação em lote e exportação de produtos com pré-validação, relatório de erros e auditoria. Cadastrar um
cardápio ou uma loja item a item no painel não é viável, e uma planilha errada não pode deixar o catálogo pela metade.

## Decisão

1. **CSV, uma linha por item, SKU como chave.** Colunas: `sku`, `nome`, `categoria`, `descricao`, `codigo_barras`, `preco`,
   `ativo`, `estoque_inicial`. Separador `;` ou `,`. Coluna desconhecida é erro, para um nome digitado errado não ser
   ignorado em silêncio. O painel aceita UTF-8 e Windows-1252 (padrão do Excel em português).
2. **Célula vazia mantém o valor atual.** A importação não apaga descrição, código de barras nem preço.
3. **Conferência obrigatória no painel e tudo ou nada.** `dryRun` devolve problemas por linha e coluna, avisos e o que
   muda, sem gravar. A importação refaz toda a validação na mesma transação da gravação; qualquer problema impede o
   arquivo inteiro. Uma importação por vez por empresa (advisory lock) e produtos travados durante a gravação.
4. **Preço e estoque são da loja escolhida.** Preço em centavos inteiros, sem ponto flutuante. `estoque_inicial` só vale
   para item novo; em item existente é ignorado com aviso, para reenviar o mesmo arquivo não duplicar estoque.
5. **Produto com várias variações:** a linha altera nome, código de barras e preço da variação. Categoria, descrição e
   ativo são do produto inteiro e são recusados na linha. Item novo é sempre um produto com uma variação.
6. **Limites:** 500 itens e 48 KB por arquivo, dentro do limite global de 64 KB por requisição da API, que não foi
   alterado; até 2.000 produtos por empresa, o mesmo limite da lista do painel. Catálogos maiores vão em partes.
7. **Exportação** com as mesmas colunas (menos estoque), `;` e BOM. Textos iniciados por `=`, `+`, `-` ou `@` saem com
   apóstrofo, para a planilha não executar como fórmula; a importação remove esse apóstrofo.
8. **Acesso e auditoria:** só proprietário e gerente. Cada produto, preço e estoque gera seu próprio evento, além de
   `CATALOG_IMPORTED` e `CATALOG_EXPORTED`.

## Consequências

- Sem migration: usa as tabelas existentes.
- Não importa `.xlsx`, fotos, combos, adicionais, alergênicos, nutrição, horários nem canais.
- A planilha pode estragar códigos de barras (notação científica, zeros à esquerda). O primeiro caso é recusado com
  orientação; zeros à esquerda perdidos não têm como ser detectados se sobrarem 8 dígitos ou mais.
