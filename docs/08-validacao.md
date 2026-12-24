# Adapter One — Relatório de validação 0.1.0
**Norma de escopo:** DOCUMENTO-MESTRE.md v1.0 e BACKLOG.json. Esta especificação detalha a execução, não substitui ou reduz nenhum ID do documento mestre.
Ambiente Node.js 24.24.0, Linux. Sem dependências npm externas. Testes executados por npm test: 11 passaram, 0 falharam.
- Preço calculado no servidor, reserva/repetição e chave conflitante.
- Isolamento empresa/dispositivo, estoque compartilhado por empresa; autorização de audit.
- Idempotência financeira e bloqueio após aprovação.
- Recusa permite outra tentativa; indeterminado bloqueia repetição e cancelamento.
- Cancelamento restaura estoque uma vez, entradas inválidas/estoque insuficiente.
- Reinício preserva venda e recupera pendência como desconhecida.
- Pedido pago não reconhecido recuperado até confirmação do recibo.
- HTTP: autenticação, CSRF, origem, header CSP, autorização e logout; produção bloqueada.
Sintaxe dos módulos e frontend verificada com node --check. A tentativa de teste E2E em Chromium headless falhou porque o executável do navegador não está instalado (link do sistema sem binário); portanto não há validação visual, touch ou E2E de navegador concluída. Não há Flutter/Dart no ambiente. Nenhuma comunicação com provedor ou terminal real realizada.
## Limitações específicas
- A UI permite selecionar resultado de teste, claramente identificado. Não existe QR real ou coleta de cartões.
- Login por código temporário gerado no console e sessão em memória, sem MFA, HTTPS, rotação, OAuth e MDM de produção; cookie sem Secure por ser HTTP local. Não expor o servidor.
- As empresas e dispositivos são fixtures fixas; SQLite não implementa RLS Postgres. Auditoria mínima não é log inviolável. Sem painel SaaS, importações, credenciamento, fiscal, conciliação/estorno reais, variantes ou KDS.
- Sem auto-expiração ou resolução fictícia de pagamento indeterminado; operador deve testar deliberadamente em banco descartável. Não há suporte para operação real.
- Testes atuais não substituem fuzzing, concorrência distribuída, testes nativos, homologação, análise de segurança ou pentest. A arquitetura comercial permanece a meta da fase 2 em diante.

## Revisão Adapter One — kit documental 1.0 (2026-12-20)
A fundação original foi preservada em novo pacote, com nome no package.json, interface web e mensagem de inicialização atualizados. Nenhuma integração real adicionada. Regresso npm test: 11 passaram, 0 falharam. Sintaxe de src/server.mjs, src/store.mjs e public/app.js verificada. Nenhum novo teste nativo ou visual realizado; limitações da fundação continuam válidas. DMR/BACKLOG: 317 IDs em 41 grupos; verificação de unicidade, correspondência textual entre ambos, fases e critérios de aceite realizada na embalagem. Estado comercial de todos os IDs permanece pendente de validação/implementação, mesmo quando a fundação demonstra parte da função.

## Validação do monorepo — revisão Claude (2026-12-20, 23:10)
Ambiente: Windows 10 Pro, Node 26.1, pnpm 10.13, Flutter 3.41.9, PostgreSQL 18 embarcado; Android físico
moto g 20 (Android 11) via USB com `adb reverse` (a API não foi exposta na rede).

| Suíte | Resultado |
|---|---|
| Fundação (`tests/`) | 11/11 |
| `packages/contracts` | 6/6 |
| `packages/payment-adapters` | 5/5 |
| `packages/peripheral-adapters` | 4/4 |
| `packages/payment-simulator` | 3/3 |
| `apps/api` (PostgreSQL real, RLS) | **38/38** — inclui corrida fechamento de turno × início de pagamento e congelamento de migrations |
| `apps/terminal` (`flutter test`) | **10/10** (o registro anterior citava 11/11; a contagem real é 10) |

`pnpm typecheck` e `flutter analyze` sem problemas.

**E2E manual no Android físico (`apps/terminal`, APK debug com simulação):** ativação, catálogo assinado,
busca/categorias, carrinho (R$ 48,70 = 2 × 11,90 + 24,90), pedido calculado pelo servidor, Pix simulado
aprovado com senha. Pagamento **incerto** (`unknown_then_approved`): terminal ficou em "Confirmando",
sem nova cobrança, pediu atendente após 30 s; a consulta ao provedor pela API administrativa aplicou
`CONFIRMED` e o terminal avançou sozinho para "Pagamento aprovado".

**Defeitos encontrados e corrigidos nesta revisão**
1. Corrida turno × pagamento: fechar turno e iniciar pagamento simultaneamente podia deixar turno fechado
   com pagamento em curso. Correção: `FOR SHARE` no turno ao vender/pagar e `FOR UPDATE` antes de fechar.
2. Migration `0001_init.sql` editada após aplicada (renomeação no comentário) — o banco de desenvolvimento
   recusava iniciar (`MIGRATION_CHECKSUM_MISMATCH`). Linha original restaurada; teste novo congela o hash
   das migrations aplicadas e `.gitattributes` impede conversão de fim de linha.
3. Cabeçalho do terminal estourava 84 px e escondia marca/loja em telas estreitas; seletor de cenário do
   simulador estourava 22 px. Corrigidos e conferidos no aparelho.

**Não validado:** PayGo/PPC930/PSP (bloqueado), Docker Compose e CI (sem Docker; repositório sem commits),
build release Android assinado, turno do PDV em aparelho físico.


## Turnos e operadores — SHIFT-002 e STAFF-003 (2026-12-20)

**Implementado:** migration `0004_shift_orders.sql` (pedido do PDV guarda o turno; FK composta
`(tenant_id, shift_id)`; CHECK impede turno em venda de totem), resumo do turno, listagem e bloqueio de
operadores com revogação imediata de sessões, e encerramento de turno pela administração com a mesma trava
do PDV (não encerra com pagamento pendente ou incerto).

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4,
simulador 3/3, API 41/41. Os 3 novos em `staff-shifts.test.ts` cobrem: totais por forma só com CONFIRMED,
venda de totem excluída, pedido cancelado contado à parte, 404 entre empresas; bloqueio com token 401,
login recusado, fechamento administrativo e desbloqueio; e fechamento recusado com pagamento incerto.
`pnpm typecheck` e `next build` sem erros; OpenAPI regenerado (39 caminhos).

**Manual no One Manager (dev local, simulação):** turno com Pix R$ 11,90 + Débito R$ 49,80; o resumo mostrou
R$ 61,70 recebidos e o aviso de pagamentos simulados. Bloquear o operador encerrou 1 sessão; o turno ficou
aberto até o fechamento pela tela do turno ("encerrado … pela administração"); a auditoria registrou
OPERATOR_DISABLED e SHIFT_CLOSED_BY_ADMIN; o desbloqueio restaurou o acesso.

**Observação do teste:** cliques disparados por script injetado no navegador de teste chegam com
`origin: null` e o Next recusa a Server Action (proteção CSRF funcionando); cliques reais funcionam.

**Não validado:** estes fluxos no PDV físico (Windows/Android). SHIFT-002 e STAFF-003 continuam
`PENDENTE_VALIDACAO_COMERCIAL` no BACKLOG até aceite.


## Cupons — KEND-002, PRICE-005, PRICE-009/010 parciais (2026-12-20)

**Implementado:** migration `0005_coupons.sql` (tabelas `coupons` e `coupon_redemptions` com RLS e FK
composta; snapshot `subtotal_minor`/`discount_minor`/`coupon_code` no pedido com CHECK
`total = subtotal − desconto` e desconto menor que o subtotal), cálculo e reserva de uso no servidor,
telas de cupons no One Manager e entrada de cupom no terminal. Decisões na ADR 0008.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4,
simulador 3/3, API 47/47 (6 novos em `coupons.test.ts`: arredondamento e teto; cotação e pedido com
snapshot e cobrança do total com desconto; recusa de desconto enviado pelo cliente; 7 motivos de recusa;
3 totens concorrentes disputando cupom de 1 uso — exatamente 1 vence; cancelamento devolve o uso uma única
vez; idempotência com e sem cupom; isolamento entre empresas). Terminal: `flutter analyze` sem problemas,
`flutter test` 11/11. `next build` sem erros; OpenAPI regenerado (42 caminhos).

**Banco de desenvolvimento:** a migration 0005 aplicou sobre pedidos existentes (subtotal = total).

**E2E no moto g 20 (APK debug, simulação, API local via USB):** cupom BEMVINDO10 (10%, teto R$ 15,00,
100 usos) criado pelo One Manager. Código inexistente mostrou "Cupom não encontrado."; código em minúsculas
foi aceito; carrinho de R$ 61,70 virou R$ 55,53 (−R$ 6,17); pedido nº 9 mostrou subtotal, desconto e total
do servidor; Pix simulado aprovado; o painel exibiu o desconto no pedido e 1/100 usos (cotações não
consomem uso). Com o cupom aplicado no carrinho, ele foi desativado no painel: ao finalizar, nenhum pedido
foi criado, o cupom saiu do carrinho e o aviso apareceu na tela.

**Defeito encontrado no aparelho e corrigido:** confirmar o cupom com Enter derrubava a tela
(`_dependents.isEmpty`). O controlador do campo era descartado durante a animação de saída do diálogo;
o diálogo passou a ser um widget próprio que descarta o controlador no próprio `dispose`. Também foi
corrigido "1 itens" no carrinho compacto.

**Não validado:** cupom no caixa (PDV) em aparelho; app Windows com cupom; tratamento fiscal do desconto
(F7). KEND-002 e PRICE-005 continuam `PENDENTE_VALIDACAO_COMERCIAL` no BACKLOG até aceite.

## Comer aqui / para levar e observações — KEND-004, KSEL-005 (2026-12-20)

**Implementado:** migration `0006_order_notes.sql` (`orders.fulfillment` DINE_IN/TAKEAWAY, `orders.note` até 200
e `order_items.note` até 140 caracteres, com CHECK contra caracteres de controle). O texto é do cliente: entra no
snapshot do pedido, não altera preço e é exibido como texto (o One Manager não interpreta HTML). O mesmo produto com
observações diferentes fica em linhas separadas; linhas idênticas são somadas; o estoque é conferido pela soma do
produto. Pedidos sem esses campos mantêm a impressão de idempotência anterior.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 51/51 (4 novos em `order-notes.test.ts`: separação e soma de linhas, snapshot e cancelamento; estoque somado
entre linhas; validação de tamanho, caracteres de controle, texto em branco e tipo desconhecido; idempotência com
e sem os campos). Terminal: `flutter analyze` sem problemas, `flutter test` 12/12. Typecheck e `next build`
sem erros. Migration 0006 aplicada ao banco de desenvolvimento com pedidos existentes.

**E2E no moto g 20 (APK debug, simulação, API local via USB):** 2 Chicken Crispy com "sem cebola" e mais 1 sem
observação, em linhas separadas; ao finalizar, "Para levar" com a observação "Retirar no balcao"; pedido nº 10 de
R$ 74,70 mostrou "Para levar"; Pix simulado aprovado. A lista de pedidos do One Manager exibiu o tipo de consumo,
a observação da linha e a do pedido.

**Não validado:** app Windows e caixa (PDV) com esses campos; exibição na cozinha e no comprovante (dependem de
KDS e impressora, F5/periféricos). KEND-004 e KSEL-005 continuam `PENDENTE_VALIDACAO_COMERCIAL` no BACKLOG.

## Alergênicos e informação nutricional — KSEL-007, KSEL-008 (2026-12-21)

**Implementado:** migration `0007_product_info.sql` (`products.allergens` e `may_contain` em lista fechada, sem o
mesmo alergênico nos dois níveis; nutrientes inteiros por porção, gramas em decigramas, com CHECK de porção ⇔ ao
menos um nutriente). Página do produto no One Manager para declarar; campos no catálogo assinado; selo e detalhe no
terminal. Decisões na ADR 0009. Nenhum dado é inferido: o que não foi declarado aparece como não declarado.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 55/55 (4 novos em `product-info.test.ts`: produto sem declaração; declaração, deduplicação, catálogo assinado com
nova versão, renomear sem perder dados e limpar; 7 recusas de entrada inválida e sobreposição barrada pelo banco
quando só uma lista é enviada; criação com declaração e isolamento entre empresas). Terminal: `flutter analyze` sem
problemas, `flutter test` 13/13 (catálogo antigo sem os campos, formatação de decigramas, código desconhecido
exibido). Typecheck e `next build` sem erros. Migration 0007 aplicada ao banco de desenvolvimento.

**E2E (One Manager + moto g 20, simulação):** declarado no Chicken Crispy: contém glúten, leite e trigo; pode conter
ovos; porção "1 unidade (210 g)" com 540 kcal, 48 g de carboidratos, 28,5 g de proteínas, 24,3 g de gorduras totais e
980 mg de sódio. Ao recarregar, o painel mostrou os mesmos valores; "3,25" g foi recusado com mensagem. No celular, só
o Chicken Crispy exibiu o selo "Alergênicos"; o detalhe mostrou as duas listas e a tabela só com os nutrientes
declarados; "Adicionar" no detalhe incluiu o item no carrinho. O Classic Burger, sem declaração, mostrou "não declarou
alergênicos" e "não cadastrada".

**Não validado:** app Windows; revisão por especialista em rotulagem/informação ao consumidor; variações com
composição diferente (declaração é por produto). KSEL-007 e KSEL-008 continuam `PENDENTE_VALIDACAO_COMERCIAL`.

## Disponibilidade por canal e horário — CAT-011 (2026-12-21)

**Implementado:** migration `0008_product_availability.sql` (`products.channels` com CHECK; tabela
`product_availability_windows` com RLS e FK composta). O catálogo assinado de cada dispositivo só traz produtos do
seu canal e leva janelas e fuso da loja. Cotação e pedido verificam canal e janela no servidor (fuso da loja); fora da
regra, `PRODUCT_UNAVAILABLE`. Painel com canais e um período por dia; terminal mostra horário e bloqueia fora dele.
Decisões na ADR 0010. Filial continua definida pelo preço da loja.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 58/58 (3 novos em `product-availability.test.ts`: produto só do caixa some do catálogo do totem e é recusado
mesmo com catálogo antigo, enquanto o caixa vende; janela que cobre agora permite, janela só em outro dia recusa no
totem e no caixa, sem janelas volta a permitir, catálogo leva janelas e fuso; 6 entradas inválidas e janelas
adjacentes aceitas). Terminal: `flutter analyze` sem problemas, `flutter test` 14/14 (mapeamento de dia da semana,
fim exclusivo, rótulos). Typecheck e `next build` sem erros. Migration 0008 aplicada ao banco de desenvolvimento.

**E2E (One Manager + moto g 20, simulação, 21/12 às 00:30, segunda-feira):** Classic Burger restrito a segunda
11:00–15:00 e Onion Rings só no caixa. No celular, o Classic Burger mostrou "Hoje: 11:00–15:00" e "Fora do horário"
e o toque não adicionou nada; o Onion Rings sumiu do totem. No painel, 15:00–11:00 foi recusado com mensagem; dois
salvamentos seguidos na mesma página funcionaram. Os dois produtos foram restaurados ao estado original ao final.

**Não validado:** caixa (PDV) em aparelho; app Windows; aparelho com fuso diferente da loja; feriados e exceções de
data (fora do escopo desta entrega). CAT-011 continua `PENDENTE_VALIDACAO_COMERCIAL`.

## Destaques e mais pedidos — KUI-007 parcial (2026-12-21)

**Implementado:** migration `0009_featured.sql` (`products.featured`). O catálogo assinado leva o destaque de cada
produto e `bestSellers`: IDs dos produtos com mais unidades em pedidos pagos da loja nos últimos 30 dias (mínimo 3
unidades, até 6), só entre os produtos que o aparelho vê. One Manager com botão "★ Destacar" na lista do catálogo;
terminal com filtros "★ Destaques" e "Mais pedidos" (só aparecem quando há itens) e estrela no cartão. Promoções
dependem de preços promocionais (PRICE-002) e ficam pendentes. Decisões na ADR 0011.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 60/60 (2 novos em `product-featured.test.ts`: destaque salvo e levado no catálogo; mais pedidos ignora pedido não
pago e abaixo do mínimo, soma variações do mesmo produto, ordena por unidades, retira produto fora do canal do aparelho
e não mostra vendas de outra empresa). Terminal: `flutter analyze` sem problemas, `flutter test` 15/15 (catálogo
antigo sem os campos; ordem do servidor mantida; ID desconhecido ignorado). Typecheck e `next build` sem erros.

**E2E (One Manager + moto g 20, simulação):** "★ Destacar" no Veggie Garden mostrou a mensagem de sucesso e a estrela na
lista. No celular, os filtros "★ Destaques" e "Mais pedidos" apareceram; Destaques listou só o Veggie Garden com a
estrela; Mais pedidos listou Chicken Crispy e Batata crocante, os produtos com vendas simuladas dos testes anteriores.

**Não validado:** caixa (PDV) e app Windows; atualização de mais pedidos durante uma sessão longa (a lista muda com o
próximo catálogo). KUI-007 continua `PENDENTE_VALIDACAO_COMERCIAL`.

## Preços promocionais por período — PRICE-002 parcial, KUI-007 (2026-12-21)

**Implementado:** migration `0010_price_promotions.sql` (tabela `price_promotions` com RLS e FK composta;
`order_items.regular_unit_price_minor` e `promotion_id` com CHECK de coerência). API `/v1/admin/promotions` (listar,
criar, encerrar), auditada. A cotação e o pedido cobram o menor entre o preço normal e a promoção em vigor (relógio do
banco); o item do pedido guarda o preço normal e a promoção aplicada. O catálogo leva as promoções não terminadas; o
terminal mostra preço riscado, chamada e filtro "Promoções" e estima o carrinho com o preço promocional. Página
"Promoções" no One Manager e indicação "promoção (normal R$ …)" na lista de pedidos. Decisões na ADR 0012.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 63/63 (3 novos em `price-promotions.test.ts`: 7 entradas inválidas recusadas, inclusive loja de outra empresa;
sobreposição recusada e período adjacente aceito; três criações simultâneas sobrepostas → exatamente uma aceita;
isolamento entre empresas na listagem e no encerramento; promoção agendada não é cobrada, a em vigor é cobrada na
cotação e no pedido com snapshot; encerrar volta ao preço normal sem alterar o pedido feito; encerrar de novo é
idempotente; baixar o preço normal abaixo da promoção faz valer o preço normal). Terminal: `flutter analyze` sem
problemas, `flutter test` 16/16 (início inclusivo, fim exclusivo, menor promoção vence, nunca acima do normal,
entrada malformada ignorada, catálogo antigo sem promoções). Typecheck e `next build` sem erros.

**E2E (One Manager + moto g 20, simulação, 21/12):** o painel recusou R$ 25,00 para o Classic Burger (normal
R$ 22,90) com mensagem em português e aceitou R$ 17,90 "Oferta do dia" para o dia, já "Em vigor". No celular apareceu
o filtro "Promoções" com o cartão R$ 22,90 riscado, R$ 17,90 e a chamada; 2 unidades deram R$ 35,80 no carrinho e no
total calculado pelo servidor; Pix simulado aprovado (pedido nº 1). No painel o pedido mostra "promoção (normal
R$ 22,90)". "Encerrar" deixou a promoção como Cancelada; no celular o filtro sumiu e o preço voltou a R$ 22,90.

**Não validado:** caixa (PDV) e app Windows; aparelho com relógio errado (o servidor cobra o valor certo, mas a
exibição antes do pagamento pode divergir); lojas fora do horário de Brasília no formulário do painel. Agendamento de
mudança permanente de preço continua pendente. PRICE-002 e KUI-007 continuam `PENDENTE_VALIDACAO_COMERCIAL`.

## Mudanças de preço agendadas — PRICE-002 (2026-12-21)

**Implementado:** migration `0011_price_changes.sql` (tabela `price_changes` com RLS, FK composta, índice único
parcial por item, loja e instante, e CHECK de estado). API `/v1/admin/price-changes` (listar, agendar, cancelar),
auditada. `applyDuePriceChanges` aplica as mudanças vencidas na mesma transação antes de cotar ou criar pedido, gerar
o catálogo do terminal, listar produtos e mudanças, trocar preço ou criar promoção; grava o preço anterior, sobe a
versão do catálogo e audita como "Sistema". O terminal mostra um aviso na tela de pagamento quando o subtotal do
servidor difere do carrinho e atualiza o catálogo. Página "Preços agendados" no One Manager. A auditoria passou a
guardar também `previousMinor`, `regularMinor`, `effectiveAt`, `startsAt` e `endsAt` (antes, as datas das
promoções eram descartadas pela lista de campos permitidos). Decisões na ADR 0013.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 66/66 (3 novos em `price-changes.test.ts`: data passada, mais de 366 dias, valor fracionário, zero, campo extra e
loja de outra empresa recusados; mesmo item e instante recusado; três agendamentos simultâneos no mesmo instante →
exatamente um aceito; mudança pendente não altera o preço; isolamento entre empresas na listagem e no cancelamento;
cancelar é idempotente e libera o instante; duas mudanças vencidas aplicadas em ordem por três cotações simultâneas,
cada uma exatamente uma vez, com preço anterior correto e autor "Sistema"; aplicada não pode ser cancelada; versão do
catálogo sobe; pedido feito antes mantém o preço; o próprio catálogo do terminal aplica a mudança vencida; troca manual
posterior vence). Terminal: `flutter analyze` sem problemas, `flutter test` 16/16. Typecheck e `next build` sem erros.

**E2E (One Manager + moto g 20, simulação, 21/12):** o painel recusou um horário no passado com mensagem em português.
Agendei o Classic Burger de R$ 22,90 para R$ 24,90 às 21:15; a lista mostrou "Agendada" e, depois do horário,
"Aplicada" com o preço anterior, e o celular passou a mostrar R$ 24,90. Agendei a volta para R$ 22,90 às 21:21 e pus o
item no carrinho às 21:18 (R$ 24,90 no celular). Finalizando às 21:21, o servidor cobrou R$ 22,90 e a tela de
pagamento mostrou "Os preços foram atualizados: o carrinho mostrava R$ 24,90"; Pix simulado aprovado (pedido nº 2). Na
auditoria, `PRICE_CHANGE_APPLIED` (Sistema) aparece logo antes do `ORDER_CREATED`, na mesma transação. O preço do
Classic Burger ficou de volta em R$ 22,90.

**Não validado:** caixa (PDV) e app Windows; aprovação de mudança de preço e histórico por item (PRICE-004). PRICE-002
continua `PENDENTE_VALIDACAO_COMERCIAL`.

## Adicionais e retirada de ingredientes — KSEL-004 (2026-12-21)

**Implementado:** migration `0012_modifiers.sql` (`modifier_groups` e `modifiers` com RLS, FK composta e nomes
únicos; `order_items.modifiers` e `modifiers_minor` com CHECK). API: `GET /v1/admin/products/{id}/modifiers`,
criação de grupos e opções e ativação/desativação, auditadas. A cotação e o pedido recebem só `modifierIds`, conferem
grupo, situação e mínimo/máximo (inclusive grupos obrigatórios omitidos) e somam os acréscimos ao preço unitário. O
catálogo assinado leva grupos e opções ativos. Totem: janela de escolha, opções no carrinho e na estimativa. Painel:
seção "Adicionais e ingredientes" na página do produto e opções na lista de pedidos. Decisões na ADR 0014.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 69/69 (3 novos em `modifiers.test.ts`: mínimo acima do máximo, máximo acima de 10, caractere de controle, produto
e grupo de outra empresa, nome repetido, acréscimo acima do teto e fracionário recusados; ordem e conteúdo no catálogo
assinado, sem vazar para outra empresa; grupo obrigatório omitido, excesso no grupo, opção repetida e opção de outra
empresa recusados; mesmas opções em outra ordem juntam, opções diferentes separam; preço e snapshot corretos; opção
desativada depois do pedido não altera o pedido e passa a ser recusada; grupo obrigatório desativado deixa de ser
exigido; promoção mantém o acréscimo por cima). Terminal: `flutter analyze` sem problemas, `flutter test` 17/17
(catálogo antigo sem grupos, entrada malformada ignorada, junção independente da ordem, estimativa com acréscimos,
requisição só com ids, incremento mantém as opções). Typecheck e `next build` sem erros.

**E2E (One Manager + moto g 20, simulação, 21/12):** no painel criei para o Classic Burger os grupos "Ponto da carne"
(escolha única obrigatória: Ao ponto, Bem passado), "Adicionais" (até 2: Bacon + R$ 4,00, Queijo extra + R$ 3,00) e
"Retirar" (até 3: Sem cebola, Sem picles); o acréscimo "abc" foi recusado com mensagem em português. No celular, tocar
no Classic Burger abriu a janela com "Adicionar" bloqueado até escolher o ponto; Ao ponto + Bacon + Sem cebola mostrou
"Adicionar · R$ 26,90". Um segundo, Bem passado, ficou em outra linha; aumentar a primeira para 2 manteve as opções.
Total do servidor R$ 76,70 (2 × 26,90 + 22,90), igual ao carrinho; Pix simulado aprovado (pedido nº 3). O painel mostra
"Ao ponto · + Bacon (R$ 4,00) · Sem cebola" no pedido.

**Não validado:** caixa (PDV) e app Windows; exibição na cozinha e no comprovante (F5/impressora). KSEL-004 continua
`PENDENTE_VALIDACAO_COMERCIAL`.

## Desconto por quantidade e progressivo — PRICE-003 (2026-12-21)

**Implementado:** migration `0013_quantity_discounts.sql` (`quantity_discounts` com RLS, FK composta e uma faixa
ativa por quantidade; `order_items.quantity_discount_minor` e `quantity_discount_bp` com CHECK). API:
`GET /v1/admin/products/{id}/quantity-discounts`, criação (progressiva, com trava no produto) e desativação, auditadas.
Cotação e pedido somam as unidades do produto em todas as linhas e aplicam a maior faixa ao preço base, exceto em itens
em promoção; o cupom é calculado depois. O catálogo assinado leva as faixas. Terminal: faixa no cartão, desconto
estimado por linha no carrinho. Painel: seção "Desconto por quantidade" no produto e desconto na lista de pedidos.
Decisões na ADR 0015.

**Defeito anterior corrigido no aparelho:** com o carrinho aberto (painel inferior), tocar em "+" ou "−" mudava a
quantidade mas a tela continuava mostrando o valor antigo até fechar e abrir de novo. O painel agora escuta as mudanças
do carrinho. Conferido no moto g 20 (2 → 3 com o desconto aparecendo na hora).

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 72/72 (3 novos em `quantity-discounts.test.ts`: quantidade mínima, teto de 90%, fracionário e campo desconhecido
recusados; produto de outra empresa 404; quantidade repetida 409; faixas não progressivas recusadas nos dois sentidos;
três criações simultâneas da mesma faixa, só uma aceita; isolamento entre empresas na lista, na desativação e no
catálogo; unidades somadas entre variações; maior faixa; arredondamento para baixo por linha; snapshot preservado após
desativar a faixa; promoção sem acúmulo; adicionais fora da base; cupom sobre o subtotal líquido). Terminal:
`flutter analyze` sem problemas, `flutter test` 18/18 (leitura tolerante, rótulo, formatação de percentual, mesmos
valores do teste da API, promoção e adicionais). Typecheck e `next build` sem erros.

**E2E (One Manager + moto g 20, simulação, 21/12):** no painel criei para o Chicken Crispy as faixas 3+ = 10% e
5+ = 15%; uma faixa 6+ = 12% foi recusada com "As faixas precisam ser progressivas". No celular o cartão mostrou
"3+ un.: -10% (até -15%)". Com 3 unidades o carrinho mostrou "-R$ 7,47 (10%)"; com 5, o servidor cobrou R$ 105,83
(5 × 24,90 − 15%, sem aviso de divergência) e o Pix simulado foi aprovado (pedido nº 4). O painel mostra
"desconto por quantidade −R$ 18,67 (15%)" no pedido.

**Não validado:** caixa (PDV) e app Windows; comprovante e fiscal (F7). PRICE-003 continua
`PENDENTE_VALIDACAO_COMERCIAL`.

## Happy hour: promoções por dia da semana e horário — PRICE-007 (2026-12-22)

**Implementado:** migration `0014_promotion_hours.sql` (`price_promotion_windows` com RLS e FK composta, só
SELECT/INSERT). `POST /v1/admin/promotions` aceita `hours` (janelas semanais no fuso da loja; sobrepostas, invertidas
ou com dia inválido são recusadas); a listagem traz `hours` e `inHoursNow`. Cotação e pedido só aplicam a promoção
dentro de uma janela, pela hora local da loja. O catálogo assinado leva as janelas. Terminal: preço promocional só
dentro da janela e anúncio "Happy hour HH:MM–HH:MM: R$ x" antes dela. Painel: dias e horário opcionais no formulário,
horário na lista e status "Fora do horário". Decisões na ADR 0016.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 73/73 (1 novo em `price-promotions.test.ts`: janela invertida, dia inválido e janelas sobrepostas recusadas;
janela em outro dia não cobra; janela de hoje cobra e fica no pedido; lista com `inHoursNow` falso e verdadeiro;
período sobreposto recusado mesmo com janelas; isolamento entre empresas; encerrar mantém as janelas na resposta).
Terminal: `flutter analyze` sem problemas, `flutter test` 19/19 (início inclusivo, fim exclusivo, outro dia, anúncio
antes, durante e depois, promoção sem janelas, leitura tolerante). Typecheck e `next build` sem erros.

**E2E (One Manager + moto g 20, simulação, terça 22/12, 20h30):**
- Marcar a terça sem informar o horário foi recusado com "Happy hour: informe início e fim (HH:MM)".
- Promoção do Classic Burger a R$ 17,90 na terça das 22:00 às 23:30: o painel mostrou "Fora do horário" e o celular
  manteve R$ 22,90 com "Happy hour 22:00–23:30: R$ 17,90" no cartão. Encerrei.
- Nova promoção na terça e sexta das 20:00 às 24:00: o painel mostrou "Ter, Sex 20:00–24:00 · Em vigor"; o celular
  mostrou R$ 22,90 riscado e R$ 17,90. Com Ao ponto + Bacon o servidor cobrou R$ 21,90, igual ao carrinho, e o Pix
  simulado foi aprovado. O pedido aparece no painel como "promoção". Encerrei a promoção no fim.

**Não validado:** caixa (PDV) e app Windows; comprovante e fiscal (F7). PRICE-007 continua
`PENDENTE_VALIDACAO_COMERCIAL`.

## Foto do produto — CAT-005 parcial (2026-12-23)

**Implementado:** migration `0019_product_images.sql` (RLS, FK composta, limites em CHECK). `jpeg.ts` confere a estrutura e
remove metadados e bytes após o fim; `ProductImagesService`; rotas `GET/PUT/DELETE /v1/admin/products/:id/image` e
`GET /v1/device/product-images/:sha256`. Catálogo assinado com `image` (hash e dimensões). Painel: seção "Foto" com redução no
navegador e prévia. Terminal: download em segundo plano, conferência do hash, foto no cartão e nas informações do produto.
Decisões na ADR 0022.

**Testes automáticos:** API 97/97 (4 novos em `product-images.test.ts`: limpeza de EXIF, arquivo cortado em qualquer ponto
recusado, CMYK e PNG recusados; mesma foto para painel e terminal; troca e remoção; limites de tamanho, dimensão e tipo, com os
outros corpos ainda em 64 KB; isolamento entre empresas e papéis). Fundação 11/11 e demais pacotes 18/18. Terminal:
`flutter analyze` sem problemas, `flutter test` 22/22 (1 novo: hash errado, falha de rede, arquivo corrompido, limpeza).
Typecheck e `next build` sem erros.

**E2E (painel local e moto g 20):** um arquivo que não era imagem foi recusado com mensagem. Uma foto sintética de 3000×2250,
gravada deitada e com GPS no EXIF, saiu na orientação certa, com 800×600 e 20 KB, sem EXIF, e apareceu no cartão do Classic
Burger no celular. O teste levou a dois ajustes no cartão: selos sobre a foto e altura menor.

**Pendências anteriores fechadas no moto g 20:** pedido nº 2 com Combo Classic (Classic Burger e Suco, R$ 37,90) e 3
refrigerantes com "Leve 3, pague 2" (1 grátis): R$ 51,70 no carrinho e no servidor, Pix simulado aprovado, painel com os itens
do combo e a unidade grátis. **Defeito corrigido:** a busca e a categoria do cliente anterior continuavam na tela depois do
pagamento ou do abandono; agora voltam ao início.

**Não validado:** foto de uma câmera real, envio pela VPS, app Windows e caixa (PDV). Unidade de medida, também do CAT-005,
não foi feita. CAT-005 continua `PENDENTE_VALIDACAO_COMERCIAL`.

## Importação e exportação do catálogo por CSV — CAT-004 (2026-12-23)

**Implementado:** `POST /v1/admin/catalog/import` (`dryRun` para conferir) e `GET /v1/admin/catalog/export`; leitura do CSV
em `catalog-csv.ts` e gravação tudo-ou-nada em `catalog-import.service.ts`. Painel: "Importar planilha" com conferência
antes de gravar, modelo para baixar e "Exportar CSV". Sem migration. Decisões na ADR 0021.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 93/93 (5 novos em `catalog-import.test.ts`: aspas, separadores, preços em centavos, fórmula neutralizada e cabeçalhos
inválidos; simulação sem gravar e arquivo inteiro barrado por linha inválida; criação, atualização, célula vazia, estoque
que não duplica e auditoria; produto com variações e exportação reimportada sem mudanças; isolamento entre empresas,
supervisor recusado, três importações simultâneas e 500 itens num arquivo). Typecheck e `next build` sem erros. O
terminal não mudou; os testes Flutter não foram repetidos nesta entrega.

**E2E (One Manager, ambiente local, empresa demo):**
- CSV em Windows-1252 com código de barras "7,89E+12" e preço "grátis": os dois problemas apareceram com a linha e a
  orientação, sem opção de importar.
- Arquivo corrigido: a conferência mostrou "Pão de queijo" como novo, "Sundae" de R$ 12,90 para R$ 13,90, a categoria
  "Padaria" a criar e o aviso de estoque ignorado. Depois de confirmar, o catálogo mostrou os dois itens certos, com
  acentos e estoque 30 no item novo; o estoque do Sundae não mudou.
- A exportação trouxe os novos valores, o modelo baixou e a auditoria registrou a importação e cada mudança.

**Não validado:** arquivo salvo por um Excel real (a codificação foi simulada); envio pelo gateway da VPS. CAT-004
continua `PENDENTE_VALIDACAO_COMERCIAL`.

## Combos personalizáveis — KSEL-006, CAT-008 e PRICE-006 (2026-12-23)

**Implementado:** migration `0018_combos.sql` (`products.kind`, `modifiers.component_variant_id`,
`order_items.stock_tracked`, `order_item_components` com RLS e FKs compostas). Combo com preço próprio, opções ligadas
a itens do cardápio, reserva/liberação/baixa do estoque nos itens escolhidos, combo esgotado quando um grupo
obrigatório fica sem itens. Painel: tipo "Combo" no novo produto e item do cardápio nas opções. Terminal: selo
"Combo" e item esgotado bloqueado. Decisões na ADR 0020.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 88/88 (3 novos em `combos.test.ts`: combo sem ajuste de estoque, combo dentro de combo e item de outra empresa
recusados, item só em combo, isolamento do catálogo; preço com acréscimo, grupo obrigatório faltando, estoque
insuficiente inclusive somando bebida avulsa e do combo, reserva, liberação no cancelamento e baixa no pagamento;
item desativado some e combo fica indisponível). Flutter 21/21 e `flutter analyze` sem problemas. Typecheck e
`next build` sem erros.

**E2E (ambiente local, empresa demo):**
- Painel: criei "Combo Classic" (tipo Combo, R$ 34,90). A lista mostrou o selo, "pelos itens" no estoque e nenhum
  ajuste. Na página do combo criei "Lanche" e "Bebida" (escolha única obrigatória) e as opções Classic Burger, Chicken
  Crispy (+ R$ 2,00), Refrigerante e Suco de laranja (+ R$ 3,00), cada uma ligada ao item; a lista de itens não
  ofereceu o próprio combo.
- API com um totem de teste: o catálogo assinado trouxe o combo com 32 disponíveis e o estoque de cada item; sem a
  bebida o pedido foi recusado (400); 2 combos com Chicken e Suco deram R$ 79,80, reservaram 2 de cada item, e o Pix
  simulado baixou o estoque (Chicken 23 → 21, Suco 40 → 38).

**Não validado:** a tela do combo no aparelho (celular bloqueado na tela de bloqueio), no caixa (PDV) e no app
Windows; exibição na cozinha e no comprovante. KSEL-006, CAT-008 e PRICE-006 continuam `PENDENTE_VALIDACAO_COMERCIAL`.

## Troca de senha, troca do autenticador e recuperação de conta — GUAUTH-007 (2026-12-23)

**Implementado:** migration `0017_account_security.sql` (`password_must_change`, `password_changed_at`, MFA pendente
selado com prazo). Rotas `POST /v1/admin/auth/password`, `/mfa/rotation` e `/mfa/rotation/confirm`; sessão com
`mustChangePassword` e `passwordChangedAt`; `AdminGuard` bloqueia o resto com `PASSWORD_CHANGE_REQUIRED` enquanto a
senha for provisória. `provision-cli` marca a troca obrigatória e mostra a chave do MFA separada; `account-cli` e
`infra/scripts/account.sh` para recuperação de emergência. Painel: página `/password` no primeiro acesso, "Minha
conta" com troca de senha e do autenticador com QR. Decisões na ADR 0019.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 85/85 (4 novos em `account-security.test.ts`: senha curta, atual errada (403), igual à atual e com o e-mail
recusadas; outra sessão encerrada e senha antiga recusada; senha provisória bloqueia o painel e a troca de MFA, mas
deixa sessão, empresa e troca; troca de MFA com código errado, segredo novo pendente, código antigo não confirma,
confirmação, 409 depois, outra sessão encerrada, código antigo recusado no login e novo aceito; CLI com reset de senha e
MFA, sessões encerradas, troca obrigatória, eventos, e-mail inexistente e uso incorreto; `provision-cli.test.ts`
confere a troca obrigatória e a chave). Typecheck e `next build` sem erros.

**E2E (One Manager, ambiente local, conta de teste criada pelo `provision-cli`):**
- Depois do MFA o painel abriu "Troque a senha inicial"; abrir `/catalog` direto voltou para essa página.
- Senha atual errada: "Senha atual incorreta."; confirmação diferente: "A confirmação não é igual à nova senha.".
  Com os dados certos entrou no painel, e "Minha conta" mostrou a data da troca.
- Troca do autenticador: QR e chave exibidos; código do autenticador antigo na confirmação foi recusado; código do novo
  confirmou. Ao sair e entrar de novo, um código do cadastro antigo foi recusado e o do novo entrou no painel (o código
  antigo testado coincidia com um já usado, então essa recusa também valeria por replay; a recusa do segredo antigo
  está coberta no teste automático).

**Não validado:** `account.sh` dentro do Docker na VPS (o CLI foi testado fora do contêiner); leitura do QR por um
celular real. GUAUTH-007 continua `PENDENTE_VALIDACAO_COMERCIAL`.

## "Leve X, pague Y" — PRICE-006 parcial (2026-12-22)

**Implementado:** migration `0016_multibuy_offers.sql` (`multibuy_offers` com RLS, FK composta e uma oferta ativa
por produto; colunas de snapshot em `order_items` com CHECK). Rotas `GET /v1/admin/products/:id/multibuy-offers`,
`POST /v1/admin/multibuy-offers` e `POST /v1/admin/multibuy-offers/:id/disable`, com auditoria. Exclusiva com o
desconto por quantidade no mesmo produto. Cotação e pedido: a cada X unidades elegíveis, X − Y grátis, as de menor
preço base; adicionais cobrados; linhas em promoção fora da conta; cupom depois. Catálogo assinado com `multibuy`.
Terminal: selo "Leve 3, pague 2" no cartão e estimativa no carrinho. Painel: seção na página do produto e unidades
grátis na lista de pedidos. Decisões na ADR 0018.

**Testes automáticos:** fundação 11/11, contracts 6/6, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3,
API 81/81 (3 novos em `multibuy-offers.test.ts`: validação; três criações simultâneas → 201/409/409; exclusão mútua
com faixas nos dois sentidos; isolamento entre empresas; campo no catálogo assinado; auditoria; 3 e 6 unidades com
duas variações, grátis as mais baratas, total 13160; snapshot mantido após desativar; linhas em promoção fora da conta;
adicional cobrado na unidade grátis; cupom sobre o subtotal líquido). Terminal: `flutter analyze` sem problemas,
`flutter test` 20/20 (leitura tolerante, 3 e 7 unidades, promoção fora, adicional cobrado). Typecheck e `next build`
sem erros.

**E2E (One Manager, ambiente local):** na Chicken Crispy, que tem faixas, o painel mostra o aviso e não oferece o
formulário. No Refrigerante, "leve 3, pague 3" foi recusado com mensagem em português; "leve 3, pague 2" foi criado,
e o formulário de faixas do produto foi trocado pelo aviso da oferta.

**Não validado:** a venda no moto g 20 (o aparelho estava bloqueado; o APK com a mudança foi instalado), caixa (PDV) e
app Windows; comprovante e fiscal (F7); combos promocionais. PRICE-006 continua `PENDENTE_VALIDACAO_COMERCIAL`.

## Implantação na VPS atrás do gateway compartilhado — INF-001/002/005, GUDATA-001/005 parciais (2026-12-22)

**Implementado:** `infra/docker-compose.gateway.yml` (sem portas no host; banco só em `adapter-one-internal`;
API e painel na `proxy_network` com aliases `adapter-one-api`/`adapter-one-admin`; `PAYMENT_PROVIDER=none` fixo;
`read_only`, `cap_drop: ALL`, limites de memória). API: `TRUST_PROXY` como lista de redes (`true` proibido em
produção), segredos por `*_FILE`, `/health/live` e `/health/ready` (migration `0015_readiness_grant.sql`),
CLI `provision-cli` para o primeiro OWNER. Painel: saída standalone e repasse do IP do cliente à API. Scripts
`init-secrets`, `deploy`, `update`, `rollback`, `backup`, `restore`, `verify`, `provision`. Detalhes e comandos em
`docs/11-implantacao-vps.md`; decisões na ADR 0017.

**Testes executados:** API 78/78 em Node 24.24 e em Node 26 (5 novos: readiness/liveness, `TRUST_PROXY` com limite
por IP encaminhado e com cabeçalho forjado ignorado, `*_FILE`, CLI de cadastro). Pacote `pnpm deploy --prod` em modo
produção: provedor `none`, readiness 503 antes da migration e 200 depois, simulador recusado e ausente. Etapas dos
Dockerfiles reproduzidas numa cópia limpa (API 39 MB, painel standalone 21 MB servindo `/login` com CSP).
`bash -n` e `shellcheck` sem avisos nos scripts; compose analisado.

**Não validado:** nada foi executado em Docker (não há Docker na máquina de desenvolvimento nem acesso à VPS).
Montagem de segredos, permissões, volume PostgreSQL 18, gateway, domínios, backup e restauração reais e consumo de
memória dependem de `infra/scripts/verify.sh` e de um ensaio de restauração na VPS. Os itens continuam
`PENDENTE_VALIDACAO_COMERCIAL`.

## Suspender e recuperar venda no caixa — POS-008 (2026-12-23)

**Implementado:** migration `0020_suspended_sales.sql`; `GET/POST /v1/device/suspended-sales`, `POST .../:id/resume` e
`.../:id/discard` (só PDV, operador autenticado e turno aberto); janelas "Suspender venda" e "Vendas suspensas" no caixa.
Decisões na ADR 0023.

**Testes executados:** API 100/100 (3 novos: turno/operador/canal, repetição simultânea sem duplicar, preço do cliente
recusado, item de outra empresa, estoque não reservado, dois caixas disputando a mesma venda, resposta perdida, preço
recalculado, recusa com pedido aberto e com pagamento incerto, isolamento por empresa e loja, vencimento em 24 h).
Fundação 11/11; contracts 6/6; payment-adapters 5/5; peripheral-adapters 4/4; simulador 3/3. Terminal: `flutter analyze`
sem issues e `flutter test` 24/24 (2 novos).

**E2E (app Windows, build debug, ambiente local, pagamento simulado):** ativação como caixa, operador, turno; venda de
R$ 36,80 suspensa como "Mesa 4", listada, recuperada, cobrada pelo servidor em R$ 36,80 e aprovada com Pix simulado (pedido
nº 4). Com itens no carrinho, "Recuperar" fica desativado. Descarte confirmado e fechamento do turno.

**Defeito encontrado no E2E e corrigido:** "Sim, descartar" aparecia no lugar de "Descartar"; um duplo toque descartaria a
venda. A correção é coberta por teste de widget; não foi refeita à mão no app Windows.

**Ambiente:** o build Windows falhava nesta máquina por cache do CMake ainda apontando para `apps/totem` e pastas vazias em
`.plugin_symlinks`. Eram arquivos gerados, fora do Git.

**Não validado:** dois caixas físicos ao mesmo tempo (coberto só por teste automático), PDV em Android, build release e VPS.
POS-008 continua `PENDENTE_VALIDACAO_COMERCIAL`.

## Minhas vendas e atalhos de teclado no caixa — POS-012, POS-013 (2026-12-23)

**Implementado:** `GET /v1/device/sales` (`date`, `number`) e `GET /v1/device/sales/:id`; índice na migration
`0021_operator_sales_index.sql`; janela "Minhas vendas" com detalhe; atalhos F1, F2, F3, F4, F6, F7 e F9. No caixa,
`GET /v1/orders` não lista mais pedidos encerrados de outros operadores. Decisões na ADR 0024.

**Testes executados:** API 103/103 (3 novos: só as próprias vendas em dois caixas, totem recusado, busca por número, venda
de outro operador e de outra empresa, limite de 30 dias, parâmetros inválidos, recuperação de pedido aberto deixado por outro
operador). Fundação 11/11; contracts 6/6; payment-adapters 5/5; peripheral-adapters 4/4; simulador 3/3. Terminal:
`flutter analyze` sem issues e `flutter test` 28/28 (4 novos).

**E2E (app Windows, build debug, ambiente local, teclado real):** F7 listou o pedido nº 4 e abriu o detalhe; F1 e F2
funcionaram; F9 sem turno não fez nada; com turno, F9 três vezes seguidas abriu uma única janela e criou um só pedido (nº 5);
F9 e Esc na tela de pagamento foram ignorados. O pedido nº 5 foi cancelado e apareceu como "Cancelada". F4 e F6 suspenderam e
listaram a venda. O duplo clique em "Descartar", pendente da entrega POS-008, foi refeito à mão e não descartou a venda.

**Não validado:** F3 no app (coberto por teste de widget), navegação entre dias e busca por número no app (idem), leitor de
código de barras físico, PDV em Android, build release e VPS. POS-012 e POS-013 continuam `PENDENTE_VALIDACAO_COMERCIAL`.

## Modo manutenção do equipamento — DEV-008 (2026-12-23)

**Implementado:** migration `0022_device_maintenance.sql`; `POST /v1/admin/devices/:id/maintenance` e `.../maintenance/end`;
erro `DEVICE_MAINTENANCE`; `maintenance` na configuração e no heartbeat; `openOrder` na lista de dispositivos; controles em
Dispositivos no One Manager; tela "Em manutenção" no totem e aviso no caixa. Decisões na ADR 0025.

**Testes executados:** API 107/107 (4 novos: papéis e isolamento, motivo inválido, repetição, auditoria, pedido existente pago
e concluído, resposta perdida repetida, outro equipamento vendendo, suspensão e fechamento de turno permitidos, equipamento
revogado). Fundação 11/11; contracts 6/6; payment-adapters 5/5; peripheral-adapters 4/4; simulador 3/3. Terminal:
`flutter analyze` sem issues e `flutter test` 32/32 (4 novos). Build do painel sem erros.

**E2E (painel local e app Windows como totem, build debug, pagamento simulado):** a manutenção com motivo apareceu no painel e a
tela do totem mudou em menos de 1 minuto; reiniciar o app manteve o bloqueio; encerrar devolveu a venda. Com o pedido nº 1
(R$ 11,90) na tela de pagamento, a manutenção foi ligada: o painel avisou do pedido em andamento, a tela de pagamento seguiu
aberta por mais de um ciclo de heartbeat, o Pix simulado foi aprovado e só depois de "Concluir" apareceu "Em manutenção".

**Não validado:** caixa (PDV) no app (coberto por teste de widget), Android (aparelho bloqueado), build release e VPS. DEV-008
continua `PENDENTE_VALIDACAO_COMERCIAL`.

## Horário de funcionamento da loja — parte do MORG-002 (2026-12-23)

**Implementado:** migration `0023_branch_hours.sql`; `PUT /v1/admin/branches/:id/hours`; erro `STORE_CLOSED`; `store` na
configuração e no heartbeat; edição em Lojas no One Manager; tela "Estamos fechados" no totem. Decisões na ADR 0026.

**Testes executados:** API 110/110 (3 novos: regra e tolerância, inclusive na virada do dia e da semana; papéis, isolamento,
entradas inválidas e auditoria; pedido existente concluído com a loja fechada, caixa vendendo, reabertura imediata). Painel 2/2
(novos: conversão de períodos que passam da meia-noite). Terminal: `flutter analyze` sem issues e `flutter test` 37/37 (5 novos).
Fundação 11/11; contracts 6/6; payment-adapters 5/5; peripheral-adapters 4/4; simulador 3/3. Build do painel sem erros.

**E2E (painel local e app Windows como totem, build debug):** períodos sobrepostos foram recusados; quinta 11:00–15:00 e
18:00–02:00 foi salva e reaberta igual. Na quarta à noite o totem mostrou "Estamos fechados. Abrimos amanhã às 11:00." e, com a
loja de novo sempre aberta, voltou ao início.

**Defeitos do painel encontrados no E2E e corrigidos:**
- Um formulário recusado perdia tudo o que tinha sido digitado (todos os formulários do painel).
- Depois de salvar, seletores voltavam a mostrar o valor antigo; salvar de novo desfazia a mudança. Afetava a disponibilidade e
  os alergênicos do produto, já publicados. Conferido no painel nos três formulários.

**Não validado:** a tolerância de 10 minutos e a mudança no minuto exato no app (cobertas por testes automáticos), Android,
build release e VPS. MORG-002 continua `PENDENTE_VALIDACAO_COMERCIAL`.

## Edição do catálogo — CAT-001/003/007/010 e categorias do CAT-002 (2026-12-24)

**Implementado:** `PATCH /v1/admin/categories/:id`, `POST /v1/admin/products/:id/variants`, `PATCH /v1/admin/variants/:id`; "Dados do
produto" e "Variações" na página do produto; lista editável de categorias no Catálogo. Sem migration. Decisões na ADR 0027.

**Testes executados:** API 115/115 (5 novos: papéis e isolamento, SKU fixo e duplicado, categoria desativada recusada na venda,
variação sem preço fora do terminal, pedido antigo preservado e pago, versão desatualizada, auditoria, limite de 30 com criação
simultânea). Painel 2/2; terminal 37/37; fundação 11/11; contracts 6/6; payment-adapters 5/5; peripheral-adapters 4/4;
simulador 3/3. Typecheck e build do painel sem erros.

**E2E (painel local):** no Refrigerante, a variação foi renomeada; uma nova com SKU repetido foi recusada, mantendo o que foi
digitado, e aceita depois da correção; recebeu preço no Catálogo. Categoria e descrição do produto foram trocadas e conferidas.
Nome de categoria repetido foi recusado; desativar e reativar Bebidas marcou e desmarcou os produtos dela.

**Corrigido junto:** a página do Catálogo rolava inteira para o lado em telas de 1024 px; agora só a tabela rola.

**Não validado:** a exibição no app nesta entrega (o app não mudou e já mostrava "produto · variação") e a VPS. Os itens
continuam `PENDENTE_VALIDACAO_COMERCIAL`.

## Equipe do painel — STAFF-001 e parte do STAFF-004 (2026-12-24)

**Implementado:** migration `0024_member_invites.sql`; `/v1/admin/members`, `/v1/admin/member-invites`, `/v1/admin/auth/invite/*`;
página "Equipe" (só proprietário) e página pública `/convite`. Decisões na ADR 0028.

**Testes executados:** API 119/119 (4 novos: permissões por perfil, convite usado/substituído/cancelado/vencido, empresa suspensa,
aceite simultâneo, troca de perfil, bloqueio com sessões encerradas, isolamento entre empresas e recusa do banco a escritas diretas).
Painel 2/2; fundação 11/11; contracts 6/6; payment-adapters 5/5; peripheral-adapters 4/4; simulador 3/3. Typecheck e build do painel
sem erros. O terminal não mudou e não foi testado de novo.

**E2E (painel local):** convite de gerente; código errado recusado sem apagar a senha digitada; conta criada; perfil trocado para
supervisor; bloqueio e desbloqueio; login com a conta nova, sem o menu "Equipe" e com a página recusada.

**Não validado:** leitura do QR por um celular de verdade e o link na VPS. Os itens continuam `PENDENTE_VALIDACAO_COMERCIAL`.

## Sugestões de produtos — KUI-008 e parte do CAT-009 (2026-12-24)

**Implementado:** migration `0025_related_products.sql`; `relatedProductIds` em `PATCH /v1/admin/products/:id`, na lista de produtos e
no catálogo assinado; "Sugerir junto" na página do produto; janela "Que tal acompanhar?" no totem. Decisões na ADR 0029.

**Testes executados:** API 121/121 (2 novos: entradas inválidas, outra empresa, versão desatualizada, ordem, canal, preço e produto
desativado). Terminal 43/43 (6 novos). Painel 2/2; fundação 11/11; contracts 6/6; payment-adapters 5/5; peripheral-adapters 4/4;
simulador 3/3. `flutter analyze`, typecheck e build do painel sem erros.

**E2E (painel local e moto g 20):** três sugestões salvas no Classic Burger; no celular, a janela mostrou as três na ordem; o
refrigerante adicionado por ela levou o pedido a R$ 29,80, igual no servidor; Pix simulado aprovado.

**Corrigido junto (reinício por inatividade do totem, já publicado):**
- Toques dentro de uma janela não contavam: após 90 s o carrinho era apagado com o cliente ainda usando a janela, que ficava aberta
  sobre a tela inicial. O teste novo falha na versão anterior da tela.
- Ao voltar do pagamento sem pagar, a contagem só recomeçava no toque seguinte; um carrinho abandonado ali ficava para o próximo cliente.
- No moto g 20, uma janela abandonada foi fechada com o carrinho e o totem voltou à tela inicial.

**Não validado:** app Windows nesta entrega, build release e VPS. Os itens continuam `PENDENTE_VALIDACAO_COMERCIAL`.

## Dados cadastrais da empresa e das lojas — MORG-001 e parte do MORG-003 (2026-12-24)

**Implementado:** migration `0026_business_details.sql`; `GET`/`PATCH /v1/admin/company` e `PATCH /v1/admin/branches/:id`; página
"Empresa e lojas" no painel. Decisões na ADR 0030.

**Testes executados:** API 126/126 (5 novos: papéis, isolamento, limpeza e recusa por campo, auditoria sem valores e recusa do banco a
alterar outra empresa ou a situação da própria). Contracts 7/7 (1 novo, dígitos do CNPJ); painel 2/2; fundação 11/11;
payment-adapters 5/5; peripheral-adapters 4/4; simulador 3/3. Typecheck e build do painel sem erros. O terminal não mudou e não foi
testado de novo.

**E2E (painel local e moto g 20):** CNPJ e CEP errados recusados pelo nome do campo, mantendo o que foi digitado; dados corrigidos e
salvos; loja renomeada; nomes novos no celular depois de reiniciar o app.

**Não validado:** VPS. Os itens continuam `PENDENTE_VALIDACAO_COMERCIAL`.

## Correções da auditoria de conformidade — PAY-016, ANA-001, PLAT-011, KEND-011, PLAT-007 (2026-12-24)

**Implementado:** migration `0027_incident_resolution.sql`; `POST /v1/admin/incidents/:id/resolve` e `GET /v1/admin/overview`; tela de
incidentes com encerramento; Visão geral pelo dia de cada loja, com ticket médio; digitação conta como uso no totem; nome Adapter One na
janela e no executável do Windows; cores de texto e foco com contraste suficiente; CI do app em `apps/terminal`. Decisões na ADR 0031.

**Testes executados:** API 129/129 (3 novos: pagamento incerto não se encerra à mão e se encerra com a resposta do provedor; anotação
obrigatória, papéis, outra empresa e dois encerramentos ao mesmo tempo; dia da loja e isolamento na Visão geral). Terminal 44/44 (1 novo).
Painel 2/2; fundação 11/11; contracts 7/7; payment-adapters 5/5; peripheral-adapters 4/4; simulador 3/3. `flutter analyze`, typecheck
e build do painel sem erros.

**E2E:** no painel local, um incidente criado no banco de teste foi encerrado com anotação e o contador voltou a zero; a migration
encerrou um incidente antigo cujo pagamento já estava confirmado. O app Windows (debug) abriu com o título "Adapter One" e se conectou com
a ativação que já existia.

**Não validado:** execução do CI no GitHub, build release, digitação no teclado de um Android real e VPS.

## One Manager: menu em grupos e seletor de loja — MORG-005 parcial (2026-12-24)

**Implementado:** filtro `branchId` nas listagens de pedidos, incidentes, turnos, dispositivos, operadores, cupons, promoções e preços
agendados e na Visão geral; menu em Operação, Negócio e Administração; barra superior com caminho, loja e conta; gaveta até 900 px.
Sem migration. Decisões na ADR 0032.

**Testes executados:** API 133/133 (4 novos: filtro por loja e soma das lojas igual ao total; operador e cupom de todas as lojas; promoções
e preços; loja de outra empresa e id malformado). Painel 4/4 (2 novos), typecheck e build sem erros; contracts 7/7; payment-adapters 5/5;
peripheral-adapters 4/4; simulador 3/3; fundação 11/11. O app não mudou e não foi testado de novo.

**No navegador (local, 1024 e 375 px):** com uma loja só, o topo mostra o nome dela. Com duas, a escolha filtrou Pedidos, Turnos,
Dispositivos, Catálogo e Visão geral, continuou valendo entre as páginas e veio marcada nos formulários de Dispositivos. Troca por teclado, gaveta
com foco e Esc, e saída limpando os cookies conferidas.

**Não validado:** VPS, leitor de tela, zoom de 200% e navegadores além do Chromium.

## One Manager: busca, páginas e detalhe de pedidos (2026-12-24)

**Implementado:** migration `0028_order_search_indexes.sql` (só índices); `GET /v1/admin/orders` com período, canal, status, número e páginas
de 50; `GET /v1/admin/orders/:id` com itens, pagamentos, incidentes e histórico; telas correspondentes. Decisões na ADR 0033.

**Testes executados:** API 136/136 (3 novos: páginas sem repetir nem pular com venda no meio; filtros e valores inválidos; detalhe, histórico
e isolamento entre empresas). Na rodada completa falhou um teste antigo da Visão geral, que não esperava o campo novo; foi corrigido e
repetido isoladamente. Painel 6/6 (2 novos), typecheck e build sem erros; contracts 7/7; payment-adapters 5/5; peripheral-adapters 4/4; simulador 3/3; fundação 11/11. O app não
mudou e não foi testado de novo.

**No navegador (local, 1024 e 375 px):** filtro por canal, status e número; período invertido corrigido; continuação a partir de um pedido;
detalhe de uma venda do caixa com histórico; pedido inexistente.

**Não validado:** o link "Pedidos mais antigos" na tela (o banco local tem menos de 50 pedidos; a API foi testada), "Consultar
provedor" a partir do detalhe, e a VPS.
