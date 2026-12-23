# ADR 0020 — Combos personalizáveis

## Status

Aceita para F3 (KSEL-006, CAT-008 e a parte "combos promocionais" do PRICE-006). Sujeita ao aceite comercial.

## Contexto

O DMR pede combos com regras de componentes e limites ("escolha o lanche", "escolha a bebida"), kits e combos no
catálogo e combos promocionais. Já existem grupos de escolha com mínimo, máximo e acréscimo (ADR 0014), estoque por
variação e loja com reserva no pedido, e preço por loja. Falta ligar a escolha a um item real do cardápio, para o
estoque baixar do que o cliente levou.

## Decisão

1. **Combo é um tipo de produto** (`products.kind = 'COMBO'`, fixado na criação). Tem variação, SKU e preço próprio
   por loja, como qualquer produto, e usa os mesmos grupos de escolha.
2. **Opção ligada a um item.** `modifiers.component_variant_id` (FK composta para `variants`) aponta a variação que a
   escolha consome. Só combos aceitam essas opções; o item precisa ser de um produto comum (sem combo dentro de
   combo) e da mesma empresa. Opções sem item continuam valendo no combo ("sem gelo").
3. **Preço.** Preço do combo na loja + acréscimos das opções (ex.: "Suco + R$ 3,00"), calculados no servidor pela
   regra da ADR 0014. Promoção, desconto por quantidade, leve-pague e cupom se aplicam ao combo como a qualquer item.
4. **Estoque.** O combo não tem estoque próprio (ajuste recusado com 409). Cada unidade reserva uma unidade de cada
   item escolhido; a reserva soma com os mesmos itens vendidos avulsos no pedido. As linhas de estoque são travadas
   em ordem estável, incluindo os componentes, antes do cálculo. A reserva por componente fica em
   `order_item_components` (snapshot), e cancelamento, expiração e pagamento liberam ou baixam esses itens. O item do
   combo grava `stock_tracked = false`; pedidos antigos continuam `true` e não mudam.
5. **Disponibilidade.** Item ou produto desativado some das opções; um grupo obrigatório sem nenhuma opção disponível
   torna o produto indisponível (catálogo mostra esgotado, pedido recusado com `PRODUCT_UNAVAILABLE`). O catálogo
   assinado leva `kind`, e em cada opção `componentVariantId` e `available` (estoque do item na loja); o `available`
   do combo é o menor, entre os grupos obrigatórios com itens, do item mais abastecido — só para exibição, limitado
   a 99; quem decide é o servidor.
6. **Terminal.** Selo "Combo" no cartão; item esgotado aparece como "(esgotado)" e não pode ser escolhido.
7. **Painel.** Tipo "Combo" no novo produto; na página do combo, cada opção pode ser ligada a um item do cardápio;
   a lista do catálogo mostra "pelos itens" no estoque e não oferece ajuste.

## Consequências

- Não há quantidade por componente (ex.: "2 burgers"): cada escolha consome 1 unidade por combo; um grupo com máximo
  maior que 1 consome 1 unidade de cada opção marcada.
- Não há preço do combo derivado da soma dos itens nem "economize R$ X": o preço é o cadastrado.
- O `available` de combos com itens repetidos entre grupos é um limite superior; o servidor recusa o excesso.
- Cozinha (F5) e comprovante ainda não mostram os itens, mas eles estão no snapshot do pedido.
