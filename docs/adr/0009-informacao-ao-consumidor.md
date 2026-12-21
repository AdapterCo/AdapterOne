# ADR 0009 — Alergênicos e informação nutricional declarados pelo estabelecimento

## Status

Aceita para F3 (KSEL-007, KSEL-008). Sujeita ao aceite comercial. Adequação a normas de rotulagem e de informação ao consumidor (por exemplo, ANVISA) deve ser avaliada com especialista; este ADR não alega conformidade.

## Contexto

O DMR pede exibir informação nutricional cadastrada "sem inferir dados" e alergênicos cadastrados, destacando avisos reais. Uma informação errada sobre alergênicos pode causar dano à saúde, então o sistema não pode completar, presumir ou esconder dados.

## Decisão

1. **Só o que foi declarado.** O estabelecimento declara no One Manager; a API guarda e o terminal exibe exatamente isso. Nada é calculado, estimado ou herdado de outro produto.
2. **Alergênicos em lista fechada**, com dois níveis: "Contém" (ingrediente presente) e "Pode conter" (contaminação cruzada). Um mesmo alergênico não pode estar nos dois níveis (validado no contrato e por CHECK no banco). A lista segue os alergênicos de declaração obrigatória mais glúten e lactose; nova entrada exige migration.
3. **Ausência é diferente de zero.** Nutriente não informado é `NULL` e não aparece; `0` é um valor declarado e aparece. Sem porção não há tabela, e porção sem nenhum nutriente é recusada. O terminal informa "não declarado" / "não cadastrada" em vez de esconder a seção.
4. **Sem ponto flutuante.** Gramas em decigramas (12,5 g = 125), sódio em mg, energia em kcal, todos inteiros. O painel converte texto com no máximo uma casa decimal.
5. **Nível do produto, por porção declarada.** Variações do mesmo produto compartilham a declaração; a porção é texto livre ("1 unidade (210 g)").
6. **Distribuição pelo catálogo assinado.** Os campos entram no snapshot assinado; alterar incrementa a versão do catálogo e os terminais recebem na próxima sincronização. Catálogos antigos sem os campos são lidos como "nada declarado".
7. **Aviso visível antes do detalhe.** O cartão do produto mostra o selo "Alergênicos" quando há declaração, e o leitor de tela anuncia "contém alergênicos declarados". Código desconhecido (servidor mais novo) é exibido como veio, nunca omitido.
8. **Auditoria.** A alteração registra `PRODUCT_UPDATED` com quais blocos mudaram (`allergens`, `mayContain`, `nutrition`).

## Consequências

- Produtos com variações de composição diferente (ex.: sabores) precisam ser cadastrados como produtos separados enquanto a declaração for por produto.
- O terminal fica com a última versão do catálogo que recebeu: até sincronizar, mostra a declaração anterior. O mesmo vale para preço e disponibilidade (ADR 0005).
- O conteúdo é responsabilidade do estabelecimento; o painel deixa isso explícito.
