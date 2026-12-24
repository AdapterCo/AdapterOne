# ADR 0029 — Sugestões de produtos no totem

## Status

Aceita para F3 (KUI-008 e a parte de produtos relacionados do CAT-009). Sujeita ao aceite comercial.

## Decisão

1. **O estabelecimento escolhe** até quatro produtos ou combos por produto, em ordem. Nada é inferido de vendas, de dados do cliente
   ou por IA.
2. **A relação tem um só sentido:** sugerir refrigerante no burger não sugere burger no refrigerante.
3. **O totem oferece uma vez por pedido**, ao tocar em "Finalizar", com recusa em um toque. Não aparece no caixa, onde há um operador.
4. **Só o que dá para vender:** o servidor tira do catálogo assinado o que está inativo, sem preço na loja ou fora do canal; o totem
   tira o que já está no pedido, esgotado ou fora do horário. São no máximo seis itens por vez, contando as variações.
5. **Adicionar pela sugestão é o mesmo que pelo cardápio:** pede as opções obrigatórias e mostra o selo de alergênicos. Preço e
   estoque continuam decididos pelo servidor ao criar o pedido.

## Consequências

- Trocar as sugestões gera nova versão do catálogo; os totens recebem na próxima sincronização.
- Versões antigas do app ignoram o campo novo.
- A ficha técnica, outra metade do CAT-009, continua pendente.
- Não há medição de quanto as sugestões vendem.
