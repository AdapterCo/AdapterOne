# ADR 0014 — Adicionais e retirada de ingredientes

## Status

Aceita para F3 (KSEL-004). Sujeita ao aceite comercial.

## Contexto

O KSEL-004 pede adicionar e remover ingredientes autorizados. Até aqui, o cliente só podia escrever uma observação livre ("sem cebola"), que não muda o preço e não é conferida. Um adicional cobrado ("+ bacon") precisa de preço vindo do servidor, e uma escolha obrigatória ("ponto da carne") precisa ser garantida pelo servidor, não só pela tela.

## Decisão

1. **Grupos por produto** (`modifier_groups`): nome, mínimo e máximo de escolhas (0 a 10), ordem e situação. Mínimo 1 torna a escolha obrigatória; mínimo e máximo 1 vira escolha única. As **opções** (`modifiers`) têm nome, acréscimo em centavos (0 a R$ 1.000,00; 0 para retirar) e ordem. RLS e FK composta como as demais tabelas; nomes únicos por produto e por grupo, sem diferenciar maiúsculas.
2. **Valem para todas as variações do produto.** Composição diferente por variação continua sendo cadastrada como outro produto.
3. **Nada é apagado.** Grupos e opções são desativados; os pedidos guardam nome e preço do que foi escolhido, e a auditoria registra criação e ativação.
4. **O servidor decide.** A requisição leva só os ids das opções (`modifierIds`). Na cotação e no pedido, o servidor confere que cada opção pertence a um grupo ativo do produto e está ativa, e que cada grupo respeita mínimo e máximo, inclusive grupos obrigatórios que o terminal não enviou. Opção desconhecida ou desativada responde `PRODUCT_UNAVAILABLE` (o terminal atualiza o catálogo); regra de quantidade violada responde 400.
5. **Preço.** O preço unitário do item é o preço da loja (ou da promoção em vigor) mais a soma das opções. Quando há promoção, o preço normal guardado também inclui as opções, então o desconto continua sendo só o da promoção. Cupons se aplicam sobre o total.
6. **Snapshot e identidade da linha.** O item do pedido guarda as opções escolhidas (`modifiers`, com grupo, nome e preço) e a soma por unidade (`modifiers_minor`). O mesmo item com opções diferentes é outra linha; a ordem das opções não importa. O formato da impressão digital de idempotência só muda quando há opções, então pedidos antigos continuam repetindo igual.
7. **Catálogo e terminal.** O catálogo assinado leva os grupos ativos com opções ativas. No totem, um produto com grupos abre uma janela de escolha; "Adicionar" só fica disponível quando todos os mínimos foram atendidos, e as caixas param no máximo. O carrinho mostra as opções e estima o preço com elas; o total cobrado é sempre o do servidor.

## Consequências

- Não há estoque por ingrediente; o estoque continua sendo do produto.
- A cozinha (F5) e o comprovante ainda não exibem as opções, mas os dados estão no pedido.
- Não testado no caixa (PDV) nem no app Windows.
