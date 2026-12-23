# ADR 0018 — "Leve X, pague Y"

## Status

Aceita para F3 (PRICE-006, parte "compre X e leve Y"). Sujeita ao aceite comercial. Combos promocionais (a outra
parte do PRICE-006, ligada ao KSEL-006) foram entregues depois, na ADR 0020.

## Contexto

O PRICE-006 pede ofertas do tipo "compre X e leve Y". Já existem promoções por período e happy hour (ADR 0012 e
0016), desconto por quantidade (ADR 0015), adicionais (ADR 0014) e cupons (ADR 0008). É preciso uma regra que o
servidor calcule sozinho e que não se some de forma ambígua às anteriores.

## Decisão

1. **Uma oferta por produto** (`multibuy_offers`): "leve X, pague Y", com X de 2 a 20 e 1 ≤ Y < X. No máximo uma
   oferta ativa por produto (índice único parcial). Vale para todas as lojas e canais. RLS e FK composta como as
   demais tabelas. Ofertas não são apagadas: são desativadas, com auditoria.
2. **Exclusiva com o desconto por quantidade.** O mesmo produto não pode ter faixas ativas e uma oferta ativa; as
   duas criações travam a linha do produto (`FOR UPDATE`) e recusam com 409. Assim não há dupla vantagem nem ordem
   de aplicação ambígua.
3. **Cálculo no servidor.** Somam-se as unidades do produto em todas as linhas elegíveis (variações, observações e
   adicionais diferentes); a cada X unidades, X − Y saem de graça: `floor(unidades / X) × (X − Y)`.
4. **Quais unidades saem de graça.** As de menor preço base (sem adicionais), empate pela ordem das linhas. O
   desconto é `unidades grátis × preço base`; **os adicionais continuam cobrados** em todas as unidades.
5. **Promoção tem precedência e não conta.** Linhas com promoção ativa não recebem a oferta e, diferente do desconto
   por quantidade, **não contam** para fechar o "leve X": a promoção já é a vantagem daquele item.
6. **Cupom vem depois**, sobre o subtotal já líquido da oferta.
7. **Snapshot.** O item do pedido guarda `multibuy_offer_id`, `multibuy_free_units` e `multibuy_discount_minor`. O
   CHECK impede oferta em item com promoção ou com desconto por quantidade, desconto acima do subtotal e unidades
   grátis acima da quantidade. Desativar a oferta não muda pedidos feitos.
8. **Terminal.** O catálogo assinado leva `multibuy` por produto (ausente em catálogos antigos). O cartão mostra
   "Leve 3, pague 2", o carrinho estima as unidades grátis com a mesma regra, e o total cobrado é sempre o do
   servidor; divergência dispara o aviso de preços atualizados (ADR 0013).

## Consequências

- Não há "leve X do produto A, ganhe o produto B", oferta por loja/canal, nem combos; entram como evolução com
  migration nova.
- A precedência promoção → (quantidade | leve-pague) → cupom é fixa no código; o PRICE-010 completo (configurar
  acumulação) continua pendente.
