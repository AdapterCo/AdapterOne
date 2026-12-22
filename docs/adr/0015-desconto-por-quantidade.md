# ADR 0015 — Desconto por quantidade e progressivo

## Status

Aceita para F3 (PRICE-003). Sujeita ao aceite comercial. As regras de acumulação daqui são uma parte do PRICE-010.

## Contexto

O PRICE-003 pede descontos por quantidade e progressivos ("leve 3, pague 10% menos; leve 5, 15% menos"). Já existem promoções por período (ADR 0012), adicionais com acréscimo (ADR 0014) e cupons (ADR 0008). É preciso definir como o desconto por quantidade convive com eles, sem que o terminal decida valores.

## Decisão

1. **Faixas por produto** (`quantity_discounts`): quantidade mínima (2 a 99) e percentual em pontos-base (1 a 9000, até 90%). Até 5 faixas ativas por produto. Valem para todas as lojas e canais. RLS e FK composta como as demais tabelas.
2. **Progressivas.** Uma quantidade maior precisa de um percentual maior. A criação trava a linha do produto (`FOR UPDATE`), então duas criações simultâneas não passam juntas pela verificação; uma faixa por quantidade (índice único parcial). Faixas não são apagadas: são desativadas, com auditoria.
3. **Cálculo no servidor.** Na cotação e no pedido, soma-se as unidades do produto em todas as linhas (variações, observações e adicionais diferentes) e aplica-se a maior faixa atingida.
4. **Base e acumulação.**
   - O percentual incide sobre o preço base da loja, sem os adicionais.
   - **Promoção tem precedência:** o item em promoção não recebe o desconto por quantidade (não acumulam). Suas unidades ainda contam para atingir a faixa dos outros itens do mesmo produto.
   - **Cupom vem depois:** é calculado sobre o subtotal já com o desconto por quantidade.
5. **Arredondamento.** Para baixo, por linha, em centavos inteiros.
6. **Snapshot.** O item do pedido guarda o desconto da linha (`quantity_discount_minor`) e o percentual (`quantity_discount_bp`); o valor líquido da linha é `subtotal_minor - quantity_discount_minor`. O CHECK impede desconto em item com promoção e desconto maior ou igual ao subtotal da linha. Desativar a faixa depois não muda pedidos feitos.
7. **Terminal.** O catálogo assinado leva as faixas ativas. O cartão mostra a primeira faixa ("3+ un.: -10% (até -15%)"), o carrinho estima o desconto por linha com a mesma regra, e o total cobrado é sempre o do servidor. Se a estimativa divergir, a tela de pagamento já mostra o aviso de preços atualizados (ADR 0013).

## Consequências

- Não há faixa por loja ou por canal, nem por variação isolada; se for preciso, entra como evolução com uma migration nova.
- "Compre X e leve Y" e combos (PRICE-006) são outra regra e não estão aqui.
- A precedência entre promoção, quantidade e cupom é fixa no código; o PRICE-010 completo (configurar acumulação) continua pendente.
