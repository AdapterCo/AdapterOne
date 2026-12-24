# ADAPTER ONE — Especificação mestre de frontend
**Versão:** 1.0 | **Produto:** Adapter One | **Empresa:** Adapter Co | **Escopo:** Manager/Cloud, POS, Kiosk e superfícies complementares | **Data:** 2026-12-20

## 1. Instruções ao Codex
Este documento complementa o DOCUMENTO-MESTRE.md v1.0 (317 requisitos em 41 grupos), BACKLOG.json, AGENTS.md e demais especificações. Pode substituir docs/05-frontend.md porque preserva o seu escopo e o torna mais detalhado. Não reduz nenhum requisito, gate financeiro, autorização, fase ou critério de aceite. O arquivo index.html + styles.css + app.js é uma referência navegável de design com dados fictícios; não reutilize seu estado em memória, callbacks de simulação ou navegação como se fossem implementação comercial. Implemente Manager/Cloud/KDS/display em Next.js e POS/Kiosk em Flutter Windows/Android com contratos da API NestJS; compartilhe design tokens, não código de UI incompatível entre plataformas. Não copie layout/logotipo de marcas concorrentes. Nenhum cartão, Pix real ou dado pessoal deve ser inserido no protótipo.
Trabalhe por fase do roadmap, vinculando os IDs existentes. Nenhuma funcionalidade nova é dada como concluída por estar no protótipo. Módulos de expansão podem ter telas especificadas, mas só ficam habilitados com entitlement, permissões e implementação real. Dados fictícios nunca aparecem em produção.

## 2. Direção de arte: confiança, precisão e hospitalidade
A mesma identidade deve funcionar em gestão B2B e atendimento ao público: profissional, editorial e limpa, com tipografia clara, profundidade discreta e destaque de ação. Evitar neon, efeitos excessivos, gradientes decorativos, cartões muito arredondados, badges ornamentais, textos que repetem títulos, números enormes sem unidades, ícones sem rótulo e animações que prejudicam uso. Tema padrão branco/creme, navegação verde profundo, cor menta nas ações. Não confundir operador/cliente com interface SaaS: cada contexto tem densidade própria.
Marca de referência no protótipo: assinatura ADAPTER ONE, símbolo tipográfico "a." em quadrado verde-lima suave. É proposta de identidade para a interface, não logotipo registrado. A marca do cliente aparece no Kiosk e no POS conforme white label/entitlement. Manager e Cloud preservam produto e empresa contratante; diferenciação clara entre painel do cliente e console da Adapter Co.

### Design tokens (nome semântico, hex)
| Token | Hex | Aplicação |
|---|---|---|
| ink | #172826 | Títulos, corpo e total |
| secondary-text | #596963 | Legendas, contexto (era #657570, abaixo de 4,5:1 no canvas) |
| muted | #5F6F6A | Metadados não críticos (era #7C8C85, abaixo de 4,5:1) |
| brand-primary | #176C53 | Ação principal, foco e links de ação |
| brand-hover | #115A45 | Hover/pressed |
| brand-navigation | #142F29 | Barra lateral |
| brand-deep | #112E29 | Cabeçalho Kiosk/Cloud |
| brand-accent | #B8E377 | Destaque controlado |
| canvas | #F4F6F2 | Fundo Manager/POS |
| surface | #FFFFFF | Cartões, tabelas, diálogo |
| kiosk-canvas | #FCF9F1 | Fundo consumidor |
| border | #E2E8E1 | Separadores e campos |
| positive-bg | #E4F3E5 | Status confirmado/ativo |
| positive-ink | #216E47 | Texto positivo |
| caution-bg | #FFF2D8 | Pendência e atenção |
| caution-ink | #946323 | Texto de atenção |
| danger-bg | #FFF0ED | Falhas e recusas |
| danger-ink | #A9433B | Texto de erro |
| neutral-bg | #EDF0ED | Status neutro |
As cores de estado nunca são a única informação: incluir rótulo, ícone e, quando necessário, ação. Testar contraste WCAG AA no produto; não alegar conformidade antes de testar. Não empregar vermelho apenas para baixa de estoque, nem verde para conta a receber não liquidada.

### Tipografia
Inter (se licenciada/incorporada localmente; fallback Segoe UI/system UI). Flutter usa família equivalente e escala Material customizada. Títulos: peso 700–760, tracking discreto negativo. Corpo 400–500. Ações 600–750. Números financeiros tabulares, símbolo de moeda e separadores pt-BR.
Manager: H1 26–32px; H2 17–20px; H3 14–16px; corpo 13–15px; tabela 13–14px; auxiliares 12px quando legíveis; KPI 24–32px. POS: H1 24–30px; produto 15–18px; botão 15–17px; total 28–36px; corpo 14–16px. Kiosk: título 34–48px; produto 20–26px; descrição 16–18px; botão 18–22px; total 32–44px; ajustar à dimensão física da tela e escala do sistema. Não reduzir texto para resolver overflow; adaptar layout.

### Espaçamento, bordas, elevação
Grid 4/8px: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64. Raio: 8 campos/menu, 10–12 botões, 14 cards, 18–20 Kiosk/dialog; borda 1px. Sombras sutis, somente profundidade funcional. Divisórias entre linhas/tabelas. Área de clique: no mínimo 44px alvo padrão, POS 48px e Kiosk 56–64px onde cabível; elementos de quantidade grandes e separados. Em Kiosk, evitar ações críticas perto de borda física, garantir leitura e alcance em altura/largura reais e opção de acessibilidade.

### Componentes compartilhados
Button primary/secondary/tertiary/destructive/icon (aria-label, loading/disabled, focus); input/search/select/combobox/date range; checkbox/radio/switch; tabs/chips; table com sort/pagination/filter selecionados, sticky header e scroll horizontal; modal/drawer, confirmação com valor/objeto/consequência; inline alert, toast acessível (não substituir erro financeiro persistente), badge semântico, skeleton, empty state, error state; card, KPI, gráfico com unidades e rótulos; avatar sem dados desnecessários; menu contextual autorizado; breadcrumb; paginator; file uploader validado; stepper de checkout; carrinho e quantidade; product card; status de conexão; terminal status e pagamento. Ícones lineares coerentes, com licença; evitar emoji para ícones operacionais. Documentar variantes, estados e testes no Storybook/Widgetbook quando adotados. Não depender de assets remotos para uso local. Fotografias reais próprias/autorizadas; protótipo usa imagens geradas identificadas como ilustração, nunca publicar como foto de produto do cliente sem aprovação.

## 3. Layout mestre — One Manager (painel do estabelecimento)
### Desktop (1440x900 como referência)
Grid com sidebar fixa 224–244px, barra superior 64–72px e conteúdo fluido com padding 24–32px, máximo 1600px. Sidebar escura, logo/empresa/filial, grupos Operação, Negócio e Administração, menu ativo contrastante. Topbar breadcrumb, seletor de filial autorizado, busca (quando implementada), alertas, avatar e menu de sessão. Em <=1200 largura, sidebar compacta, KPIs quebram em 2 colunas; em <=900, sidebar recolhível/drawer com rótulos acessíveis; em mobile, menu drawer, filtros em sheet, tabelas roláveis ou cards com mesmos dados. Botões não podem sumir sem alternativa.
Dashboard: título Visão geral, filial e período. Quatro KPIs: faturamento bruto, pedidos confirmados, ticket médio, terminais online/total. Quando disponíveis, delta com período comparável; indicar dado atrasado/ausente — nunca zero inventado. Gráfico vendas confirmadas por período comparável com eixo BRL; breakdown Pix/débito/crédito como donut ou barra empilhada, critérios no tooltip; tabela pedidos recentes; atenção operacional (pagamento incerto, terminal offline, estoque baixo) com ação de consulta. Em filtros de filial e período reconsultar API autorizada; números desta referência são fictícios. Receita líquida apenas quando conciliada e explicitamente rotulada. Drill-down liga ao relatório já filtrado. Nenhum card "aprovado" por ação manual.

### Navegação e layouts completos (rotas propostas)
As seções abaixo são telas obrigatórias quando o módulo estiver habilitado; rotas finais podem variar por ADR. Listagens usam cabeçalho título/ação, filtros relevantes, tabela com colunas, estado/paginação, ações autorizadas e detalhe em drawer ou página. Formulários de cadastro usam grupos curtos e salvamento com validação, resumo de alterações e fallback em falha. Não inserir todos os menus no mesmo nível; módulos avançados aparecem em submenus com entitlement.

| Seção / rota sugerida | Telas e conteúdo |
|---|---|
| Visão geral /manager | KPIs, alertas, eventos recentes, faturamento, meios, status e atalhos |
| Pedidos /orders | Lista filtros status/canal/filial/período, detalhe pedido com snapshots, totais, histórico, pagamentos/preparo/fiscal separados, cancelamento quando permitido, devolução/troca, segunda via |
| Vendas suspensas/turnos /shifts | operadores/turnos, abertura/fechamento, divergência, total por meio, suspensão, aprovação de supervisor |
| Catálogo /catalog | tabela com miniatura, SKU, barcode, categoria, preço, disponibilidade; categorias, subcategorias, marcas, unidades, produto/serviço, mídia, grade de variantes, adicionais, combos/kits, ficha técnica, alergênicos/nutrição cadastrados, relacionados; importação com prévia/erros e exportação |
| Preços e promoções /pricing | tabelas por filial/canal, vigência/fuso, regras/acúmulo/quantidades, cupons, descontos, happy hour, preço futuro, aprovação/histórico; preview de preço efetivo calculado no backend |
| Estoque /inventory | posições, reservado/disponível, depósito/filial, lotes/validade, alertas, histórico/ledger, entrada/saída/perda/avaria, ajuste com motivo, inventário contagem e transferência origem/destino |
| Insumos e compras /purchases | fichas técnicas/receitas/unidades/rendimento/custo, matérias-primas, fornecedores, solicitação/ordem, recebimento/conferência parcial, documentos de entrada, relatórios |
| Produção /kitchen | fila por estação, configurar roteamento de itens, tickets, tempos/prioridade, preparo/entrega, alertas e históricos |
| Pagamentos /payments | tentativas com pedido/terminal/método/conta mascarada/estado/valor/referência autorizada; timeline, consultar, reconciliação, divergência, estorno/cancelamento/desfazimento conforme capability, disputa/chargeback |
| Configurações financeiras /providers | credenciamento, conta e terminal, capabilities, estado homologado, rotação de credencial protegida, autorização+MFA; segredos não reexibidos |
| Financeiro /finance | caixa gerencial, receitas/despesas, contas pagar/receber, calendário, centros de custo, recebíveis previstos versus liquidados, relatórios de taxas/estornos/margem, conciliação e exceções |
| Fiscal /fiscal | lista documento/pedido/tipo/status/data, detalhe, emissor, configurações por unidade, fiscal produto, certificado seguro, XML, falhas/contingência/cancelamento permitidos, exportação e segunda via |
| Analytics /reports | filtros período/fuso/filial/canal/operador/terminal/produto/TEF/método, vendas, ticket, margens, conversão/abandono, aprovação/cancelamento, horários, preparação, estoque, exportação CSV/XLSX/PDF e agendamento |
| Clientes /customers | lista minimizada, detalhe histórico e consentimento, telefone/CPF quando necessário; pontos, benefícios, resgates e reclamações/feedback; sem obrigar cadastro no Kiosk |
| Fidelidade /loyalty | regras, extrato de pontos, recompensa/resgate, cashback promocional, níveis, validade, segmentação, opt-out |
| Marketing /marketing | banners/imagens/vídeos de atração, campanhas e cupons, programação/filiais, canais/consentimentos, desempenho; prévia real de tela |
| Canais digitais /channels | cardápio QR, pedidos mobile, retirada agendada, loja virtual e delivery/reservas, sincronização e estado de integração |
| Terminais /devices | cards/lista de status com last seen, modo/version/filial/Pin Pad/impressora, detalhe saúde/heartbeat/credencial, cadastro/enrollment, configuração/catálogo/versão, manutenção, bloqueio/revogação autorizados |
| Funcionários /staff | convite/cadastro, escopo filial/role, permissões por ação, MFA/status, horários/turnos, bloqueio e revogação |
| Empresa/filiais /organization | cadastro CNPJ/dados/horário, filiais e franquias autorizadas, tema/canais/entitlements; nenhuma permissão implícita de rede |
| Integrações /integrations | cards de conectores com capability, credenciamento/estado/ambiente, configuração segura, webhook/chave escopada, eventos/falha/retry, documentação/sandbox |
| One AI /assistant | painel de sugestões com fonte/escopo e incerteza, consultas autorizadas, revisar sugestões, nunca chamar ferramenta financeira autônoma |
| Segurança e auditoria /security | eventos com identidade/ação/data, filtros, incidentes, acessos JIT, revogação, logs redigidos; export protegido |
| Plano e assinatura /subscription | plano, módulos e limites, licenças, cobrança SaaS separada, estado da assinatura, faturas, solicitar upgrade/cancelamento conforme política |
| Configurações e perfil /settings | tema, idioma, acessibilidade, senha/MFA via solução de identidade, preferências e sessão |

### Padrões de detalhe e formulários
Pedido: cabeçalho número, filial, canal, data, estado; resumo total e itens com quantidade, preço unitário, adicionais, descontos, snapshot; timeline; abas Pagamentos, Entrega, Fiscal e Auditoria; botão consulta, ação restrita com motivo e autorização. Pedido indeterminado tem faixa persistente "Não repetir cobrança", sem botão "Marcar como pago".
Produto: layout duas colunas (campos e preview), etapas dados principais, mídia, variantes/adicionais, preços por canal/filial, estoque/ficha técnica, fiscal, publicação versionada. Campos obrigatórios assinalados; upload autoriza mídia e valida tamanho/formato; informar erro específico, preservar rascunho. Mudanças de preço não alteram pedido existente.
Pagamento: referência autorizada mascarada, método, valor bruto, status e data, provedor, conta vinculada mascarada, tentativas e conciliação. Ações irreversíveis exibem valor, pedido, consequência, motivo, MFA/supervisor quando exigido. Nunca exibir PAN/PIN/CVV/trilha, resposta bruta SDK ou segredos. Estorno tem estado próprio e não é edição de status.
Terminal: status real, última comunicação, versão e capacidade; ações manutenção/atualização somente em estado seguro; sem "ligar pagamento" forçado.

## 4. One Cloud (console Adapter Co, separado do Manager)
Domínio de acesso e shell de identidade distintos; sinalizar "Console Adapter Co" no topo. Sidebar por Clientes, Licenças, Assinaturas, Planos, Entitlements, Parceiros/revendedores, Financeiro SaaS, Saúde global, Terminais, Atualizações, Suporte, Incidentes, Auditoria, Configuração. Dashboard: clientes/filiais/terminais ativos, receita SaaS confirmada, contratos a vencer, alertas, adoção por módulo, versões, chamados. Lista empresas com plano/limite/versão; detalhe por tenant (não mostrar dados de venda sem autorização explícita); suspensão controlada e não abandona pagamento ou evidência. Gestão de perfil/White Label/franquias e parceiros com grants explícitos. Suporte JIT por autorização, tempo, motivo e trilha, sem acesso irrestrito a segredos. Console não deve permitir marcar transação de cliente como paga.

## 5. Layout mestre — One POS
### Desktop paisagem (1920x1080, 1366x768; Android horizontal)
Sem sidebar pesada. Barra superior 68px: One POS, filial/terminal, turno, estado de Pin Pad e conectividade, operador e ações de turno. Área principal grid esquerda 64–68% (busca/scanner, categorias, produto, atalhos), direita 32–36% (carrinho sticky com total e ação). Em desktop 3–4 cards por linha conforme espaço; categoria com tabs, produto com foto opcional, nome, valor e adicionar. Busca sempre visível e foco restaurado após leitura. Scanner HID Enter, lookup exato do código e retorno visual/sonoro opcional; não adicionar desconhecidos. Para varejo intenso, modo lista compacta e atalhos; para restaurante, cards fotográficos. Em largura baixa/paisagem, reduzir colunas e mudar carrinho para painel acessível, não ocultar total. Orientação definida por configuração válida.
Carrinho: cabeçalho número/sessão/turno e quantidade, itens com nome, variante/adicionais, quantidade +/−, subtotal, remover com autorização conforme estado; ações Cliente, desconto, suspender, recuperar; resumo subtotal/descontos/total backend. Checkout único grande: valor e "Finalizar pagamento"; F9 aciona quando seguro. F2 buscar, Enter scanner, Escape modal somente quando etapa permite; não usar atalhos para aprovar dinheiro ou ignorar erro.
### Mapa de telas POS
1. Login de operador individual / selecionar filial autorizada, abertura de turno, MFA conforme política.
2. Estado de prontidão e nova venda; catálogo/scan/lista/carrinho; seleção de cliente opcional.
3. Detalhe item: variantes, adicionais, observações, quantidade; autorização de desconto/acréscimo, regra do backend.
4. Revisão + checkout (Pix, débito, crédito conforme capability). Parcelamento/voucher/combinação/dinheiro apenas quando F9 e homologação.
5. Fluxo de Pin Pad: instrução de inserção/aproximação conforme SDK; valor bloqueado; não solicitar PIN em tela própria. Pix: QR dinâmico autorizado, validade real, instrução de aguardar; print/timeout não confirma.
6. Processando → confirmado/recusado/cancelado/indeterminado. Confirmado: comprovante e número; recusado definitivo: nova tentativa autorizada; pendente/desconhecido: não repetir, consultar situação/reconciliação e bloquear sessão. Não esconder erro ou zerar carrinho no timeout.
7. Histórico de vendas, vendas suspensas, detalhe e segunda via; troca/devolução/cancelamento/estorno com vínculo, permissão e estados separados.
8. Fechamento de turno: totais por método, resumo/pendências/divergências, aprovação. Dinheiro, sangria, suprimento e gaveta apenas F9.
9. Falha offline, manutenção e saída administrativa autenticada. Se Pin Pad indisponível, desabilitar método, informar status real, não simular aprovação.

## 6. Layout mestre — One Kiosk (autoatendimento)
### Portrait-first 1080x1920, também 1920x1080
O conteúdo é para consumidor, não o operador. Tema do estabelecimento, faixa de marca e botões de idioma/acessibilidade/início; fluxo simples, uma tarefa por tela. O protótipo no desktop usa canvas vertical 700px para revisão, não a largura física de produção. Em retrato, categorias no topo (rolagem horizontal ou lista acessível); catálogo 2–3 colunas de cards fotográficos de produto, imagens em formato consistente, nome, descrição curta, valor e adicionar em botão de 56px. Banner/destaque somente se há produto ou campanha real; nunca impedir navegação. Rodapé fixo com contagem/total/revisar; garantir que lista não fique escondida sob rodapé. Paisagem: categorias lateral ou topo e carrinho lateral conforme espaço. Testar alcance físico e legibilidade em dispositivo real. Sem números pequenos, sem controles administrativos, sem histórico de outro consumidor.
### Jornada completa Kiosk
| Etapa | Composição e ações |
|---|---|
| 0 Atração | Marca do cliente, mídia autorizada, CTA Começar pedido grande, idioma e acessibilidade; pausa/ignora animação; sem mídia em pagamento |
| 1 Preferência | Quando configurado, consumo no local/retirada; sem login obrigatório |
| 2 Cardápio | Título orientado ao cliente, categorias, busca se útil, destaques/promos, fotos autorizadas, preço validado, disponibilidade; botão adicionar abre detalhe quando há regras |
| 3 Personalização | Produto em destaque fotográfico, preço base, variantes, sabores, adicionais, tirar ingredientes, alergênicos e nutrição cadastrada, observação, quantidade; resumo e total atualizado pelo backend; impedir combinação inválida |
| 4 Carrinho | Itens, modificadores, quantidades, remover e voltar, cupom, subtotal/desconto/total; identificação opcional e modo retirada/local; confirmação |
| 5 Escolher pagamento | Cards grandes Pix, débito, crédito, visíveis somente se capability disponível; total fixado, retorno permitido só antes de tentativa |
| 6 Pix | QR dinâmico verdadeiro do PSP/TEF, valor, prazo e instrução; aguarde confirmação; cancelar conforme fornecedor; jamais aceitar print para aprovar |
| 7 Cartão | "Siga as instruções no Pin Pad", meio e valor; status retornado pelo SDK; não coletar dado de cartão na aplicação |
| 8 Aguarde | Indicador de progresso indeterminado real, bloquear nova tentativa/duplo toque; não usar timer como aprovação |
| 9 Resultado confirmado | Número de pedido em destaque, instrução de retirada, comprovante, QR do pedido, voltar ao início somente após finalizar de forma segura |
| 10 Recusa | Motivo genérico seguro e nova tentativa quando conclusiva; manter carrinho |
| 11 Indeterminado | Texto persistente "Não repita o pagamento", consultar estado/suporte; bloquear início e nova cobrança; reconciliação necessária |
| 12 Cancelado / indisponível | Retornar seguro se estado conclusivo; manutenção/offline com canais de ajuda, nenhuma venda confirmada artificialmente |
Sessão: limpeza de dados do cliente após conclusão, sem timeout durante tentativa financeira, confirmação e transições do backend. Idle antes de pagamento pode mostrar aviso com tempo suficiente e cancelar rascunho com segurança; não usar contagem regressiva agressiva. Não exibir módulos não contratados. Acessibilidade: fonte ampla, alto contraste, instrução textual, focus/keyboard quando compatível, áudio opcional sem expor dados, testes reais e idioma escolhido.

## 7. KDS e painel de chamada
One Kitchen: dashboard grande paisagem de tickets em colunas Recebidos, Em preparo, Prontos; cada card número, idade do pedido, canal, itens e modificadores, estação, prioridade e ação clara permitida. Border/estado e rótulo de atraso; som opcional. Sem dados pessoais desnecessários. Atualização via SSE/WebSocket com reconsulta, dedup, filtros estação/filial e estado offline; não criar ticket de pagamento simulado em produção. Painel de chamada TV: duas zonas "Em preparo" e "Prontos para retirada"; números grandes, atualização e indicação de conexão, sem mostrar valores, dados de pagamento ou nomes pessoais por padrão. Reimpressão/histórico separado e auditado.

## 8. Estados globais, segurança e acessibilidade
- Loading: skeleton na mesma geometria; evitar flicker. Mutação: ação com loading e proteção de duplo toque. Disabled: motivo quando útil. Empty: mensagem/ação útil, sem inventar conteúdo. Error: explicar e retentar somente se seguro. Offline/stale: timestamp e capacidade real, cache validado; não aprovar pagamento desconectado.
- Permission denied: esconder ação de quem não tem permissão, servidor ainda valida. Not found não confirma objeto de outro tenant. Dialog destrutivo: nome/valor/consequência, motivo e aprovação adicional. Toast apenas para feedback transitório; erro financeiro persistente precisa estado próprio.
- MFA/autorizações sensíveis, consentimento e gestão de credenciais: não registrar segredos, máscara e "alterar" em vez de reexibir. Recebedor não editável no checkout. Nenhuma UI de capturar PAN, CVV, PIN, trilha ou dados de chip.
- Navegação por teclado e foco visível; sem trap exceto diálogo modal com fechamento seguro; leitor de tela sem duplicação de rótulos; status aria-live; respeitar reduced motion; testar contraste, zoom, 200% texto, 320px web, resolução terminal e escala do OS. Em Flutter mapear Semantics, FocusNode, Shortcuts/Actions e teste a11y; conteúdo em português claro.
- Para estado incerto, impedir voltar/começar outro pedido ou descartar evidência. Reinício recupera sessões/pendências. Não usar confirmação manual ou retorno falso de provedor. Toda confirmação financeira vem do backend/provedor contratado.

## 9. Plano de implementação e critérios visuais
- F2: tokens JSON + CSS vars e Dart ThemeData/ThemeExtension, UI kit, shell Manager, login/tenant/branch/dispositivo, catálogo e gestão de usuário; Storybook/Widgetbook quando justificado.
- F3: POS/Kiosk completos com simulador separado; atalhos, estados/checkout, acessibilidade, imagens e testes físicos.
- F4: adapter financeiro por plataforma, prompts autorizados, QR verdadeiro, erros e conciliação; nenhuma tela fictícia de pagamento em produção.
- F5: KDS e TV; F6: estoque/financeiro/analytics; F7: fiscal e segurança; F8: Cloud/licenças/suporte/piloto; F9: expansão, com todas telas do DMR previstas.
- Visual QA: render em 1440x900, 1366x768, 1920x1080, 1080x1920, 800x1280 Android e mobile 360x800; zoom 200%, tema cliente de contraste válido, textos longos, números/currency grandes, estados vazios/pendentes/desconhecidos, RTL futuro se exigido. Verificar clipping, overlap, scroll, touch targets, safe area/teclado. Confrontar com design tokens e DMR. Não declarar validado sem evidência real.
- Funções do protótipo: navegação entre 3 ambientes, dashboard e listagens ilustrativas, busca local, detalhe demonstrativo, carrinho POS e Kiosk, personalização de hambúrguer, scan por digitação + Enter, suspensão/recuperação de venda, simulação de pagamento aprovado/recusado/indeterminado. Botões administrativos avançados são prévias de ação, sem escrita real. Não há persistência, conexão a API, permissões reais, Pin Pad, cobrança, Pix QR, emissão fiscal, analytics real ou sistema comercial.
