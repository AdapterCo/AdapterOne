# Adapter One — progresso, melhorias e correções

> Documento de handoff entre agentes. Atualizar ao final de cada etapa relevante.
> Última atualização: 2026-12-24

## Como usar este arquivo

Antes de implementar:

1. Ler `AGENTS.md`, `DOCUMENTO-MESTRE.md`, `BACKLOG.json`, `ATUALIZACAO-ADAPTER-ONE.md`, `INICIAR-CODEX.md` e `docs/01`–`docs/10`.
2. Ler esta seção de estado e conferir o backlog antes de escolher uma tarefa.
3. Identificar IDs DMR, fase do roadmap e critérios de aceite envolvidos.
4. Não marcar requisito como concluído apenas por existir tela, endpoint, migration, mock ou teste unitário.
5. Ao terminar, registrar arquivos, testes, evidências, limitações, decisões e próximos passos neste documento.

## Estado geral

- Produto oficial: **Adapter One**.
- Repositório físico: `F:\adapter-totem-v2` (não renomear a pasta física).
- Natureza atual: fundação local demonstrativa; ainda não é produto comercial homologado.
- Pagamentos reais: não implementados nem homologados.
- PayGo e Gertec PPC930: candidatos, dependentes de documentação, contrato, SDK, unattended e homologação.
- Fiscal, PCI, LGPD e compliance: não declarar conformidade sem evidência externa e avaliação especializada.
- Git: `main` publicado em `https://github.com/AdapterCo/AdapterOne.git` (push só por pedido explícito).
- Implantação: VPS Hetzner atrás do gateway Nginx compartilhado preparada em `infra/docker-compose.gateway.yml` e `docs/11-implantacao-vps.md`; **executada pelo proprietário (cadastro e login feitos); o resultado do `verify.sh` não foi enviado e o ensaio de restauração está pendente**.
- Diretório legado: `apps/totem` ainda existe por causa de arquivos de build bloqueados; `apps/terminal` é o caminho canônico definido para o Flutter.

## Trabalho concluído nesta etapa

### Auditoria inicial

- Inventariados documentos, apps, packages, migrations e testes existentes.
- Lidos os documentos normativos e o protótipo frontend em `docs/prototipo-frontend`.
- Confirmada a existência de 317 requisitos em 41 grupos no DMR/backlog.
- Confirmada a ausência de `BACKLOG-ADAPTER-ONE-REFERENCIA.json`.
- Executada a suíte existente antes das alterações: aprovada.

### Identidade Adapter One

- Atualizado o nome do pacote raiz para `adapter-one`.
- Atualizados títulos e referências principais do README, servidor local e HTML demonstrativo.
- Atualizado o metadata do Next.js para `One Manager · Adapter One`.
- Atualizados rótulos administrativos de dispositivo para `One POS` e `One Kiosk`.
- Atualizados contrato OpenAPI e URI de MFA para Adapter One.
- Atualizado comentário/schema inicial da API.
- Flutter canônico em `apps/terminal` recebeu nome `adapter_one_terminal`, título Adapter One e README correspondente.
- Criado ADR `docs/adr/0006-migracao-identidade-adapter-one.md`.
- Criado `packages/design-tokens.json` com tokens semânticos do Design System e alinhada a base CSS do One Manager, mantendo aliases temporários para evitar regressões visuais.
- Tema e marca do Flutter em `apps/terminal` alinhados aos mesmos tokens, com aliases temporários para migração incremental dos widgets.
- Rótulos de operação atualizados para One POS e One Kiosk no Manager e no terminal.
- Removidas referências legadas em scripts de desenvolvimento, fixtures de teste e label Android; identificadores nativos Android/Windows permanecem pendentes de migração controlada.
- Criado `packages/peripheral-adapters` com contratos seguros para Pin Pad, impressora e scanner; adapters permanecem `NOT_CONFIGURED` até documentação/SDK/homologação oficial.
- API passou a expor no endpoint `/health` capacidades e health sanitizados dos três periféricos pendentes, sem ativar drivers ou protocolos.
- Adicionado teste de aceite que impede adapters não homologados de anunciar funções ou estado `READY`.
- Configuração autoritativa do dispositivo agora inclui o estado dos periféricos pendentes; o terminal exibe aviso explícito sem tentar inicializar hardware.
- One Manager `/devices` agora exibe health da API e cards de Pin Pad, impressora e scanner, distinguindo `Pronto` de `Não configurado`.
- One Manager `/devices` ganhou estados de loading com skeleton e erro recuperável, sem executar ações quando a API falha.
- Criado `StatusBadge` reutilizável no Manager; estados de incidentes e periféricos agora usam marcador textual além da cor.
- O helper compartilhado `Badge` foi conectado ao `StatusBadge`; pedidos, pagamentos e dispositivos agora seguem o mesmo padrão acessível.
- O shell inteiro do One Manager ganhou fallback global de loading e erro recuperável para todas as rotas do painel.
- Shell do Manager ganhou link de salto para conteúdo principal e foco de teclado no destino.
- Heartbeat do terminal ampliado com scanner e conectividade; API e Manager persistem/exibem os campos sanitizados.
- Contratos agora têm teste explícito de heartbeat estrito, rejeitando tenant injetado, estados desconhecidos e contagem inválida de eventos.
- Cabeçalho do terminal exibe ONLINE/OFFLINE e o checkout bloqueia explicitamente quando a sessão está offline.
- Heartbeat agora alterna o estado local para offline em falha e recupera ONLINE após resposta bem-sucedida, atualizando a UI e o bloqueio de checkout.
- One Manager ganhou páginas globais de 404 e erro fatal com retorno seguro, sem mensagens genéricas ou confirmação financeira implícita.
- Criado teste de aceite do endpoint de health, verificando a lista de periféricos pendentes e ausência de payload bruto de drivers.
- `StatusBadge` agora usa `role=status` e o health da API usa `aria-live=polite` para comunicar mudanças sem depender da cor.
- Marca do One Manager atualizada para a assinatura `a.` em tile verde-lima e nome Adapter One, conforme `docs/05-frontend.md`.
- Marca Flutter do terminal também usa a assinatura `a.` e os tokens oficiais, mantendo Manager, POS e Kiosk consistentes.
- Catálogo e controles do carrinho no terminal receberam Semantics com preço, disponibilidade e ação anunciados para acessibilidade.
- O teste Flutter cobre o parsing da configuração autoritativa de periféricos, preservando status pendente recebido da API.
- CSS global do Manager agora aplica foco visível, alvos mínimos de 44px, touch seguro e `prefers-reduced-motion`.
- Banners offline e mensagens de erro/estado financeiro no terminal usam regiões vivas para anunciar alterações críticas a leitores de tela.
- `ActionForm`/`Submit` do Manager anunciam submissão, desabilitam duplo envio e expõem `aria-disabled` durante ações de login/MFA e operações administrativas.
- Terminal ganhou controle de aumento/redução de texto, aplicando escala acessível sem alterar autoridade de preço, pedido ou pagamento.
- Implementada busca real de produtos no POS/Kiosk por nome, descrição, SKU e código de barras, filtrada sobre o catálogo assinado em memória.
- Estado vazio da busca agora informa o termo pesquisado e oferece limpeza imediata do filtro.
- Regra de busca foi extraída para `searchCatalog`, compartilhável e coberta por teste de domínio.
- Implementada base real de turnos POS no backend: migration, abertura idempotente por dispositivo, consulta e fechamento vinculados a operador/filial/dispositivo.
- One POS agora consulta o turno após login e oferece abrir/fechar turno explicitamente no cabeçalho, sem abertura automática.
- Formalizada a decisão de offline seguro em `docs/adr/0007-offline-e-pagamento-seguro.md`.

### Validação executada

- Fundação Node: **11/11 aprovados**.
- Contracts: **4/4 aprovados**.
- Payment adapters: **5/5 aprovados**.
- Payment simulator: **3/3 aprovados**.
- API: **31/31 aprovados**.
- Build do Next.js/One Manager: **aprovado**.
- OpenAPI regenerado: **30 paths e 34 schemas**.

## Correções e riscos conhecidos

1. `apps/totem` e `apps/terminal` coexistem temporariamente. Não apagar recursivamente sem confirmar os arquivos bloqueados e o impacto nos artefatos Flutter.
2. A cópia de build Flutter contém referências históricas `adapter_totem`; artefatos gerados não são fonte de produto e devem ser regenerados quando a migração nativa for executada.
3. Ainda existem referências legadas em documentação, scripts de desenvolvimento, testes, identificadores Android/Windows e textos internos. Fazer migração controlada, preservando compatibilidade e executando Flutter analyze/test.
4. O backlog permanece com status documental inicial; nenhuma exigência comercial deve ser marcada `CONCLUIDO` sem aceite da plataforma prevista.
5. O push Git foi bloqueado porque `.adapter-one-update-backups/` não estava no `.gitignore`. Agora está ignorado.
6. **Migrations aplicadas são imutáveis.** Nunca editar `apps/api/migrations/000N_*.sql` já aplicada (nem comentários/renomeações): o runner recusa iniciar com checksum diferente. Mudanças vão em nova migration, e o hash dela entra em `apps/api/test/migrations.test.ts`.
7. Ficaram dois clusters PostgreSQL de teste órfãos (pastas temporárias `adapter-pg-*`, criados às 19:55 e 19:59) de execuções anteriores; podem ser encerrados manualmente.

## Próxima sequência recomendada

Status e evidência por requisito: `BACKLOG.json`. Visão geral e divergências: `docs/12-auditoria-conformidade.md`.

1. **Fechar a F2:** itens parciais do Manager (demais listas com filtro e paginação, auditoria legível),
   perfis e acesso por loja, versão de configuração dos terminais.
2. **Fechar a F3:** conferência de turno (SHIFT-003 a 005), desconto manual autorizado, tema e mídia do Kiosk, impressão.
3. **F5, One Kitchen:** consome os eventos de pedido pago (outbox). Não depende de terceiros.
4. **F4** continua bloqueada até haver contrato, documentação e homologação do provedor.

## Regras para o próximo agente

- Não usar floats para dinheiro; BRL é inteiro em centavos.
- Não confiar em tenant, preço, status, papel ou conta enviados pelo cliente.
- Persistir antes do efeito externo; estado incerto bloqueia nova cobrança.
- Não armazenar PAN, PIN, CVV, trilha ou APDU.
- Não introduzir ESP32, MQTT, GPIO, relés, sensores ou firmware.
- Não alterar produção, VPS, domínio, credenciais ou banco externo.
- Usar simuladores apenas em desenvolvimento/testes e nunca alegar homologação.
- Executar testes após cada alteração relevante e registrar o resultado aqui.

## Registro de etapas

| Data | Agente | Etapa | IDs/fase | Arquivos/artefatos | Testes/evidência | Status |
|---|---|---|---|---|---|---|
| 2026-12-20 | Codex | Auditoria e identidade Adapter One | F2; PLAT-007, PLAT-008 | README, package, servidor, Manager, contratos, Flutter, ADR-0006 | `pnpm test`; `pnpm contracts:generate`; `pnpm --filter @adapter/admin build` | Implementado localmente; aceite comercial pendente |
| 2026-12-20 | Codex | Tokens do Design System no One Manager | F2; PLAT-007, PLAT-008 | `packages/design-tokens.json`, `apps/admin/app/globals.css` | `pnpm --filter @adapter/admin build` aprovado | Implementado localmente; aceite visual pendente |
| 2026-12-20 | Codex | Tokens no terminal Flutter | F2; PLAT-007, PLAT-008 | `apps/terminal/lib/src/theme.dart`, widgets e teste | `flutter analyze` sem issues; `flutter test` 9/9 aprovados | Implementado localmente; aceite visual pendente |
| 2026-12-20 | Codex | Nomenclatura operacional nas telas | F2/F3; PLAT-004, PLAT-007 | Manager devices, terminal widgets/operator | Validação textual; Flutter test será repetido no fechamento da etapa | Implementado localmente |
| 2026-12-20 | Codex | Varredura de referências legadas | F2; PLAT-007, PLAT-008 | scripts, testes e Android label | `flutter analyze`; `flutter test` 9/9 | Parcial: identificadores nativos aguardam migração controlada |
| 2026-12-20 | Codex | Validação integrada após nomenclatura | F2/F3; PLAT-004, PLAT-007, PLAT-008 | monorepo | Fundação 11/11, contracts 4/4, payment adapters 5/5, simulator 3/3, API 31/31; Flutter 9/9 | Aprovado localmente |
| 2026-12-20 | Codex | Fundação de adapters de periféricos | F2; DEV/PERIF | `packages/peripheral-adapters` | Build e testes 3/3 aprovados; package permanece sem SDK/protocolo inventado | Implementado localmente; integração externa bloqueada |
| 2026-12-20 | Codex | Health de periféricos na API | F2; DEV/PERIF, SEC | API `/health` e dependência workspace | API build aprovado; testes 31/31 aprovados | Implementado localmente; integração externa bloqueada |
| 2026-12-20 | Codex | Gate de hardware não homologado | F2; DEV/PERIF, SEC | teste de aceite dos adapters | Package peripheral-adapters: 4/4 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Estado de periféricos no terminal | F2/F3; DEV/PERIF, OFF | API device config, `AppState`, `SaleScreen` | API build aprovado; `flutter analyze` sem issues; `flutter test` 9/9 | Implementado localmente; hardware permanece não configurado |
| 2026-12-20 | Codex | Observabilidade de periféricos no Manager | F2; DEV/PERIF, SEC | `apps/admin/app/(panel)/devices/page.tsx` | `pnpm --filter @adapter/admin build` aprovado | Implementado localmente; aceite visual pendente |
| 2026-12-20 | Codex | Estados de loading e erro em dispositivos | F2; PLAT/SEC | `loading.tsx`, `error.tsx`, CSS | Build Manager aprovado; suíte monorepo aprovada: fundação 11/11, contracts 4/4, payment 5/5, peripherals 4/4, simulator 3/3, API 31/31 | Implementado localmente |
| 2026-12-20 | Codex | Badge de status acessível | F2; SEC/PLAT | `components/StatusBadge.tsx`, incidents/devices | `pnpm --filter @adapter/admin build` aprovado | Implementado localmente; aceite visual pendente |
| 2026-12-20 | Codex | Padronização global de status | F2; SEC/PLAT | `lib/format.tsx`, orders/payments/devices | `pnpm --filter @adapter/admin build` aprovado | Implementado localmente |
| 2026-12-20 | Codex | Fallback global do One Manager | F2; PLAT/SEC | `app/(panel)/loading.tsx`, `error.tsx`, CSS | `pnpm --filter @adapter/admin build` aprovado | Implementado localmente |
| 2026-12-20 | Codex | Skip navigation do Manager | F2; SEC/PLAT | `app/(panel)/layout.tsx`, CSS | `pnpm --filter @adapter/admin build` aprovado | Implementado localmente |
| 2026-12-20 | Codex | Heartbeat completo do terminal | F2/F3; DEV, OFF, SEC | contracts, API, Flutter, Manager | Contracts regenerated; API build, Manager build, Flutter analyze and Flutter tests 9/9 approved | Implementado localmente |
| 2026-12-20 | Codex | Regressão após heartbeat | F2/F3 | monorepo | Fundação 11/11, contracts 4/4, payment 5/5, peripherals 4/4, simulator 3/3, API 31/31 | Aprovado |
| 2026-12-20 | Codex | Teste de contrato do heartbeat | F2/F3; DEV, SEC | `packages/contracts/test/contracts.test.ts` | Contracts 5/5 aprovados; OpenAPI regenerado; `pnpm build` aprovado | Implementado localmente |
| 2026-12-20 | Codex | Bloqueio seguro de checkout offline | F3; OFF, KEND-007, PAY-008 | `sale_screen.dart`, `checkout.dart` | `flutter analyze` sem issues; `flutter test` 9/9 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Recuperação de conectividade | F3; OFF, DEV | `AppState._heartbeat` | `flutter analyze` sem issues; `flutter test` 9/9 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Erros globais do Manager | F2; PLAT/SEC | `not-found.tsx`, `global-error.tsx`, CSS | `pnpm --filter @adapter/admin build` aprovado | Implementado localmente |
| 2026-12-20 | Codex | Teste de health seguro | F2; DEV/PERIF/SEC | `apps/api/test/health.test.ts` | API tests **32/32 aprovados** | Implementado localmente |
| 2026-12-20 | Codex | Anúncio acessível de status | F2; SEC/PLAT | `StatusBadge`, devices health | `pnpm --filter @adapter/admin build` aprovado | Implementado localmente |
| 2026-12-20 | Codex | Assinatura visual Adapter One | F2; PLAT-007 | `components/Brand.tsx` | `pnpm --filter @adapter/admin build` aprovado | Implementado localmente; aceite visual pendente |
| 2026-12-20 | Codex | Assinatura visual no Flutter | F2/F3; PLAT-007 | `apps/terminal/lib/src/ui/widgets.dart` | `flutter analyze` sem issues; `flutter test` 9/9 aprovados | Implementado localmente; aceite visual pendente |
| 2026-12-20 | Codex | Semântica acessível no catálogo/carrinho | F3; KUI-005, KUI-009, KSEL-001/002 | `sale_screen.dart` | `flutter analyze` sem issues; `flutter test` 9/9 aprovados após correção | Implementado localmente |
| 2026-12-20 | Codex | Teste de configuração de periféricos no terminal | F2/F3; DEV/PERIF | `apps/terminal/test/core_test.dart` | `flutter analyze` sem issues; `flutter test` 10/10 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Acessibilidade global do Manager | F2; SEC/PLAT | `apps/admin/app/globals.css` | `pnpm --filter @adapter/admin build` aprovado | Implementado localmente |
| 2026-12-20 | Codex | Alertas acessíveis no terminal | F3; KUI-005, KEND-007, PAY-008 | `sale_screen.dart`, `widgets.dart` | `flutter analyze` sem issues; `flutter test` 10/10 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Submissão segura em formulários Manager | F2; SEC/PLAT | `components/ActionForm.tsx` | `pnpm --filter @adapter/admin build` aprovado | Implementado localmente |
| 2026-12-20 | Codex | Modo de texto ampliado no terminal | F3; KUI-005, KUI-009 | `sale_screen.dart` | `flutter analyze` sem issues; `flutter test` 10/10 aprovados | Implementado localmente; aceite visual pendente |
| 2026-12-20 | Codex | Busca de produtos POS/Kiosk | F3; KUI-006, POS-003 | `sale_screen.dart` | `flutter analyze` sem issues; `flutter test` 10/10 aprovados | Implementado localmente; aceite visual pendente |
| 2026-12-20 | Codex | Estado vazio da busca | F3; KUI-006 | `sale_screen.dart` | `flutter analyze` sem issues; `flutter test` 10/10 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Domínio de busca de catálogo | F3; KUI-006, POS-003 | `core/catalog.dart`, `core_test.dart` | `flutter analyze` sem issues; `flutter test` 11/11 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Ciclo de turno One POS | F3; POS-001/002, SHIFT-001 | migration 0003, ShiftService, endpoints device/shift | API build aprovado; suíte API 32/32 aprovada com migration aplicada | Implementado backend; UI/E2E de turno pendentes |
| 2026-12-20 | Codex | Controles de turno no terminal | F3; POS-002, SHIFT-001 | `AppState`, `SaleScreen` | `flutter analyze` sem issues; `flutter test` 11/11 aprovados | Implementado localmente; E2E físico pendente |
| 2026-12-20 | Codex | E2E do ciclo de turno | F3; POS-001/002, SHIFT-001 | `apps/api/test/orders.test.ts`, `apps/api/migrations/0003_shifts.sql` | API build aprovado; suíte API 33/33 aprovada, incluindo abertura idempotente, consulta, fechamento e bloqueio de kiosk | Implementado localmente; E2E físico pendente |
| 2026-12-20 | Codex | Venda PDV exige turno aberto | F3; POS-001/002, SHIFT-001 | `orders.service.ts`, `sale_screen.dart`, contratos e testes E2E | API 33/33 e Flutter 11/11 aprovados; backend e UI bloqueiam checkout sem turno | Implementado localmente |
| 2026-12-20 | Codex | Pagamento PDV exige turno aberto | F3; POS-001/002, PAY-001 | `payments.service.ts`, `orders.test.ts` | API 33/33 aprovados; pagamento após fechamento é recusado com `SHIFT_REQUIRED` | Implementado localmente |
| 2026-12-20 | Codex | Fechamento seguro do turno | F3; SHIFT-001, PAY-008 | `shift.service.ts`, `orders.test.ts` | Encerramento recusa pagamentos `PAYMENT_PENDING`/`PAYMENT_UNKNOWN`; teste dedicado incluído; API 34/34 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Sessão do PDV após fechamento externo | F3; POS-002, PAY-008 | `app_state.dart`, `checkout.dart` | Checkout trata `SHIFT_REQUIRED`, encerra a tela sem verificar/polling indevido; `flutter analyze` sem issues; Flutter 11/11 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Controles de turno resilientes | F3; POS-002, SEC | `sale_screen.dart` | Botões de abrir/fechar têm estado busy e mensagens de erro; `flutter analyze` sem issues; Flutter 11/11 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Sincronização de turno no heartbeat | F3; POS-002, DEV | `app_state.dart` | Heartbeat consulta o turno atual, detecta fechamento externo e expira sessão inválida; `flutter analyze` sem issues; Flutter 11/11 aprovados após correção de sintaxe | Implementado localmente |
| 2026-12-20 | Codex | OpenAPI do ciclo de turno | F2/F3; API, SHIFT-001 | `packages/contracts/scripts/generate.ts`, OpenAPI e JSON Schema gerados | 34 paths e 35 schemas gerados; contratos 5/5 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Testes de contrato do turno | F2/F3; SHIFT-001, PAY-008 | `packages/contracts/test/contracts.test.ts` | Schema `Shift` e erro `SHIFT_REQUIRED` cobertos; contratos 6/6 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Auditoria administrativa de turnos | F2/F3; SHIFT-001, SEC | `admin.controller.ts`, `shift.service.ts`, OpenAPI, `orders.test.ts` | `GET /v1/admin/shifts` com RBAC e filtro opcional por filial; API 34/34 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Tela de auditoria de turnos no Manager | F2/F3; SHIFT-001, PLAT | `apps/admin/app/(panel)/shifts/page.tsx`, `components/Nav.tsx` | Interface consome endpoint real, mostra estados e vazio; build do Manager será validado nesta etapa | Implementado localmente |
| 2026-12-20 | Codex | Filtro de turnos por filial | F2/F3; SHIFT-001, PLAT | `apps/admin/app/(panel)/shifts/page.tsx` | Filtro GET usa `branchId` da API; build do Manager será revalidado nesta etapa | Implementado localmente |
| 2026-12-20 | Codex | Aceite do filtro de turnos | F2/F3; SHIFT-001, SEC | `apps/api/test/orders.test.ts` | Cobertura de filtro por filial e rejeição de identificador inválido (404); API 34/34 será revalidada nesta etapa | Implementado localmente |
| 2026-12-20 | Codex | Estado local após fechamento de turno | F3; POS-002, SHIFT-001 | `app_state.dart` | Turnos `CLOSED` não permanecem ativos no terminal; checkout volta a ser bloqueado imediatamente | Implementado localmente |
| 2026-12-20 | Codex | Não herdar turno entre operadores | F3; SHIFT-001, SEC | `shift.service.ts`, `orders.test.ts` | Novo operador não pode reutilizar silenciosamente turno aberto de outro operador no mesmo PDV; API 35/35 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Troca segura de operador com turno aberto | F3; SHIFT-001, SEC | `devices.service.ts`, `orders.test.ts` | Nova sessão é recusada antes de revogar a sessão atual quando há turno de outro operador | Implementado localmente |
| 2026-12-20 | Codex | Logout seguro com turno aberto | F3; SHIFT-001, SEC | `devices.service.ts`, `app_state.dart` | Logout é recusado até o turno ser encerrado; terminal mantém sessão e informa o motivo | Implementado localmente |
| 2026-12-20 | Codex | Validação de logout com turno aberto | F3; SHIFT-001, SEC | `orders.test.ts` | Logout recusado com `409 CONFLICT`; API 35/35, Flutter analyze sem issues e Flutter 11/11 aprovados | Implementado localmente |
| 2026-12-20 | Codex | Preservação da sessão durante conflito | F3; SHIFT-001, SEC | `orders.test.ts` | Após troca recusada, operador original fecha o turno com sucesso; API será revalidada nesta etapa | Implementado localmente |
| 2026-12-20 | Codex | ADR de offline seguro | F3; OFF, KEND, PAY | `docs/adr/0007-offline-e-pagamento-seguro.md` | Revisão documental; testes físicos pendentes | Decisão aceita localmente |
| 2026-12-20 | Claude | Revisão do trabalho do Codex | F2/F3 | monorepo | Fundação 11/11, contracts 6/6, payment 5/5, peripherals 4/4, simulator 3/3, API 38/38, Flutter 10/10 (corrige registro anterior de 11/11) | Aprovado localmente |
| 2026-12-20 | Claude | Corrida fechamento de turno × pagamento | F3; SHIFT-001, PAY-008 | `shift.service.ts`, `orders.service.ts`, `payments.service.ts`, `orders.test.ts` | `FOR SHARE`/`FOR UPDATE` no turno; teste concorrente incluído; API 38/38 | Corrigido localmente |
| 2026-12-20 | Claude | Migration aplicada não pode ser editada | F2; DATA, INFRA | `0001_init.sql` restaurada, `test/migrations.test.ts`, `.gitattributes` | Dev DB voltou a iniciar e aplicou `0003_shifts.sql`; teste de hash congelado | Corrigido localmente |
| 2026-12-20 | Claude | Layout do terminal em celular | F3; KUI-005, KUI-009 | `sale_screen.dart` (cabeçalho em Wrap), `checkout.dart` (seletor) | Overflow de 84 px e 22 px eliminados; conferido no moto g 20 | Corrigido localmente |
| 2026-12-20 | Claude | E2E manual em Android físico | F2/F3; KSEL, PAY-008 | APK debug `apps/terminal` | Venda Pix simulada aprovada; pagamento incerto bloqueado até consulta ao provedor e liberado sem nova cobrança | Validado em dispositivo (simulação) |
| 2026-12-20 | Claude | Resumo de vendas por turno | F3; SHIFT-002 | `0004_shift_orders.sql` (pedido do PDV vinculado ao turno por FK composta), `shift.service.ts`, `GET /v1/admin/shifts/:id/summary`, tela `/shifts/[id]` | Só pagamentos CONFIRMED entram no recebido; incertos contados à parte; venda de totem fora do turno; teste cross-tenant 404; API 41/41 | Implementado localmente |
| 2026-12-20 | Claude | Bloquear/desbloquear operador e revogar sessões | F2; STAFF-003 | `devices.service.ts`, rotas `/v1/admin/operators` (GET, disable, enable), tela `/operators` | Bloqueio revoga sessões na hora (token do operador passa a 401) e impede novo login; código de acesso nunca retorna; auditoria OPERATOR_DISABLED/ENABLED | Implementado localmente |
| 2026-12-20 | Claude | Encerramento de turno pela administração | F3; SHIFT-001, STAFF-003 | `POST /v1/admin/shifts/:id/close`, ação na tela do turno | Recusado com PAYMENT_BLOCKED se houver pagamento incerto no PDV; registra `closed_by_user_id` e SHIFT_CLOSED_BY_ADMIN; validado no One Manager (bloqueio, fechamento, desbloqueio) | Implementado localmente |
| 2026-12-20 | Claude | Cupons com cálculo no servidor | F3; KEND-002, PRICE-005, PRICE-009 (parcial), PRICE-010 (parcial) | `0005_coupons.sql`, `coupons.service.ts`, `orders.service.ts`, rotas `/v1/admin/coupons`, tela `/coupons`, ADR 0008 | Percentual (pontos-base, arredonda para baixo, teto) ou fixo; canal, loja, validade, pedido mínimo e limite de usos; snapshot no pedido; API 47/47 (6 novos, incluindo 3 totens concorrentes disputando 1 uso) | Implementado localmente |
| 2026-12-20 | Claude | Cupom no terminal | F3; KEND-002, KEND-001 | `cart.dart`, `sale_screen.dart`, `checkout.dart`, `widgets.dart` | Cupom validado por cotação do servidor; recusa na criação do pedido remove o cupom e volta ao carrinho; Flutter 11/11; E2E no moto g 20 | Validado em dispositivo (simulação) |
| 2026-12-20 | Claude | Defeito no diálogo de cupom (Android) | F3; KEND-002 | `sale_screen.dart` | Confirmar com Enter derrubava a tela (`_dependents.isEmpty`): controlador descartado durante a animação de saída. Diálogo passou a ser widget próprio; aviso de cupom removido virou SnackBar visível na tela estreita | Corrigido e reconferido no aparelho |
| 2026-12-20 | Claude | Comer aqui / para levar e observações | F3; KEND-004, KSEL-005 | `0006_order_notes.sql`, `orders.service.ts`, contracts, `order-notes.test.ts` | Observação por item (até 140) e por pedido (até 200), sem caracteres de controle, vazia = ausente; mesmo produto com observações diferentes vira linhas separadas, estoque conferido por produto; tudo no snapshot do pedido e na idempotência; API 51/51 (4 novos) | Implementado localmente |
| 2026-12-20 | Claude | Observações e tipo de consumo no terminal e no One Manager | F3; KEND-004, KSEL-005 | `cart.dart`, `order_dialogs.dart`, `sale_screen.dart`, `checkout.dart`, `orders/page.tsx` | Observação por linha no carrinho; escolha "Comer aqui"/"Para levar" com observação ao finalizar; lista de pedidos mostra os três; Flutter 12/12; E2E no moto g 20 (pedido nº 10) | Validado em dispositivo (simulação) |
| 2026-12-21 | Claude | Alergênicos e informação nutricional declarados | F3; KSEL-007, KSEL-008 | `0007_product_info.sql`, `catalog.service.ts`, contracts, `product-info.test.ts`, ADR 0009 | Lista fechada "contém"/"pode conter" sem sobreposição; nutrientes inteiros por porção (g em decigramas), ausente ≠ zero; no catálogo assinado; API 55/55 (4 novos, incluindo isolamento entre empresas) | Implementado localmente |
| 2026-12-21 | Claude | Informação ao consumidor no One Manager e no terminal | F3; KSEL-007, KSEL-008 | `catalog/[id]/page.tsx`, `actions.ts`, `format.tsx`, `product_info.dart`, `product_info_dialog.dart`, `sale_screen.dart` | Página do produto para declarar; selo "Alergênicos" no cartão e detalhe com tabela; Flutter 13/13; E2E no moto g 20 | Validado em dispositivo (simulação) |
| 2026-12-21 | Claude | Disponibilidade por canal e horário | F3; CAT-011 | `0008_product_availability.sql`, `catalog.service.ts`, `orders.service.ts`, contracts, `product-availability.test.ts`, ADR 0010 | Canal (totem/caixa) filtra o catálogo do dispositivo; janelas semanais no fuso da loja verificadas pelo servidor na cotação e no pedido (`PRODUCT_UNAVAILABLE`), inclusive com catálogo antigo; API 58/58 (3 novos) | Implementado localmente |
| 2026-12-21 | Claude | Disponibilidade no One Manager e no terminal | F3; CAT-011 | `catalog/[id]/page.tsx`, `actions.ts`, `format.tsx`, `availability.dart`, `catalog.dart`, `sale_screen.dart` | Canais e um período por dia no painel; terminal mostra "Hoje: 11:00–15:00" e "Fora do horário" e bloqueia toque e leitura de código; Flutter 14/14; E2E no moto g 20 | Validado em dispositivo (simulação) |
| 2026-12-21 | Claude | Destaques e mais pedidos | F3; KUI-007 (parcial: promoções dependem de PRICE-002) | `0009_featured.sql`, `catalog.service.ts`, contracts, `product-featured.test.ts`, `catalog.dart`, `sale_screen.dart`, `catalog/page.tsx`, `actions.ts`, ADR 0011 | Destaque marcado no One Manager; mais pedidos calculado no servidor (pedidos pagos da loja, 30 dias, mín. 3 unidades, até 6, só IDs no catálogo); filtros "★ Destaques" e "Mais pedidos" no terminal; API 60/60 (2 novos), Flutter 15/15; E2E no moto g 20 | Validado em dispositivo (simulação) |
| 2026-12-21 | Claude | Preços promocionais por período | F3; PRICE-002 (parcial: falta agendar mudança permanente), KUI-007 (promoções) | `0010_price_promotions.sql`, `catalog.service.ts`, `orders.service.ts`, `admin.controller.ts`, contracts, `price-promotions.test.ts`, `catalog.dart`, `cart.dart`, `sale_screen.dart`, `promotions/page.tsx`, `orders/page.tsx`, ADR 0012 | Promoção por loja e item com início e fim; servidor cobra o menor entre normal e promoção em vigor; snapshot do preço normal e da promoção no item; criação concorrente serializada; totem com preço riscado e filtro "Promoções"; API 63/63 (3 novos), Flutter 16/16; E2E no moto g 20 | Validado em dispositivo (simulação) |
| 2026-12-21 | Claude | Mudanças de preço agendadas | F3; PRICE-002 (com a ADR 0012, promoções e agendamento) | `0011_price_changes.sql`, `price-changes.ts`, `catalog.service.ts`, `orders.service.ts`, `admin.controller.ts`, `audit.service.ts`, contracts, `price-changes.test.ts`, `checkout.dart`, `price-changes/page.tsx`, ADR 0013 | Novo preço normal com data e hora; servidor aplica as mudanças vencidas antes de cotar, vender ou gerar catálogo, uma vez só, com preço anterior e auditoria "Sistema"; totem avisa quando o servidor recalcula o total; API 66/66 (3 novos), Flutter 16/16; E2E no moto g 20 | Validado em dispositivo (simulação) |
| 2026-12-21 | Claude | Adicionais e retirada de ingredientes | F3; KSEL-004 | `0012_modifiers.sql`, `orders.service.ts`, `catalog.service.ts`, `admin.controller.ts`, contracts, `modifiers.test.ts`, `catalog.dart`, `cart.dart`, `order_dialogs.dart`, `sale_screen.dart`, `catalog/[id]/page.tsx`, `orders/page.tsx`, ADR 0014 | Grupos por produto com mínimo/máximo e opções com acréscimo; servidor valida e precifica, snapshot no item; mesma escolha junta, escolha diferente separa; totem com janela de escolha; API 69/69 (3 novos), Flutter 17/17; E2E no moto g 20 | Validado em dispositivo (simulação) |
| 2026-12-21 | Claude | Desconto por quantidade e progressivo; carrinho aberto não se atualizava | F3; PRICE-003 (parte do PRICE-010) | `0013_quantity_discounts.sql`, `orders.service.ts`, `catalog.service.ts`, `admin.controller.ts`, contracts, `quantity-discounts.test.ts`, `catalog.dart`, `cart.dart`, `money.dart`, `sale_screen.dart`, `catalog/[id]/page.tsx`, `orders/page.tsx`, ADR 0015 | Faixas progressivas por produto; servidor soma unidades, aplica a maior faixa, promoção tem precedência, cupom depois, snapshot no item; totem mostra a faixa e estima; corrigido o painel do carrinho que não redesenhava ao tocar em +/−; API 72/72 (3 novos), Flutter 18/18; E2E no moto g 20 | Validado em dispositivo (simulação) |
| 2026-12-22 | Claude | Implantação na VPS atrás do gateway Nginx compartilhado | F2; INF-001, INF-002, INF-005, GUDATA-001, GUDATA-005 (parciais) | `infra/docker-compose.gateway.yml`, Dockerfiles, `infra/.env.example`, `infra/scripts/*`, `infra/nginx/adapter-one.conf.example`, `.dockerignore`, `config.ts`, `health.controller.ts`, `0015_readiness_grant.sql`, `provision-cli.ts`, `admin/lib/api.ts`, `next.config.ts`, docs/11, ADR 0017 | API 78/78 em Node 24 e 26; pacote de produção e painel standalone executados fora do Docker; etapas dos Dockerfiles reproduzidas em cópia limpa; shellcheck sem avisos | Preparado; **não validado em Docker nem na VPS** |
| 2026-12-22 | Claude | Happy hour: promoções por dia da semana e horário | F3; PRICE-007 | `0014_promotion_hours.sql`, `orders.service.ts`, `catalog.service.ts`, `audit.service.ts`, contracts, `price-promotions.test.ts`, `catalog.dart`, `sale_screen.dart`, `promotions/page.tsx`, `actions.ts`, ADR 0016 | Janelas semanais no fuso da loja dentro do período; servidor só aplica dentro da janela; painel marca "Fora do horário"; totem anuncia o happy hour do dia e aplica o preço na janela; API 73/73 (1 novo), Flutter 19/19; E2E no moto g 20 | Validado em dispositivo (simulação) |
| 2026-12-22 | Claude | "Leve X, pague Y" por produto | F3; PRICE-006 (parcial: combos pendentes) | `0016_multibuy_offers.sql`, `orders.service.ts`, `catalog.service.ts`, `admin.controller.ts`, `audit.service.ts`, contracts, `multibuy-offers.test.ts`, `catalog.dart`, `cart.dart`, `sale_screen.dart`, `catalog/[id]/page.tsx`, `orders/page.tsx`, `actions.ts`, ADR 0018 | Uma oferta por produto, exclusiva com faixas; servidor dá grátis as unidades de menor preço base, adicionais cobrados, promoção fora da conta, cupom depois, snapshot no item; totem mostra o selo e estima; API 81/81 (3 novos), Flutter 20/20; E2E no painel; venda no aparelho pendente (celular bloqueado) | Implementado; validação em dispositivo pendente |
| 2026-12-23 | Claude | Troca de senha, troca do autenticador e recuperação de conta | F2; GUAUTH-007 (parte de GUAUTH-001/005) | `0017_account_security.sql`, `admin-auth.service.ts`, `admin-auth.controller.ts`, `guards.ts`, `principal.ts`, `account-cli.ts`, `provision-cli.ts`, `infra/scripts/account.sh`, contracts, `account-security.test.ts`, `auth-actions.ts`, `password/page.tsx`, `account/page.tsx`, `PasswordForm.tsx`, `MfaRotation.tsx`, ADR 0019 | Senha emitida pelo operador obriga a troca; troca de senha e do autenticador em duas etapas com QR; outras sessões encerradas; recuperação só por CLI no servidor; API 85/85 (4 novos); E2E no painel | Implementado; `account.sh` na VPS pendente |
| 2026-12-23 | Claude | Combos personalizáveis | F3; KSEL-006, CAT-008, PRICE-006 (combos; completa o item) | `0018_combos.sql`, `catalog.service.ts`, `orders.service.ts`, `audit.service.ts`, contracts, `combos.test.ts`, `catalog.dart`, `order_dialogs.dart`, `sale_screen.dart`, `catalog/page.tsx`, `catalog/[id]/page.tsx`, `actions.ts`, ADR 0020 | Combo com preço próprio e escolhas ligadas a itens do cardápio; estoque reservado e baixado nos itens escolhidos; combo esgotado sem item num grupo obrigatório; API 88/88 (3 novos), Flutter 21/21; E2E no painel e venda local pela API | Implementado; validação no aparelho pendente |
| 2026-12-23 | Claude | Importação e exportação do catálogo por CSV | F3; CAT-004 (e a parte de catálogo do API-003) | `catalog-csv.ts`, `catalog-import.service.ts`, `admin.controller.ts`, `app.module.ts`, `audit.service.ts`, contracts, `catalog-import.test.ts`, `import-actions.ts`, `CatalogImport.tsx`, `catalog/import/page.tsx`, `catalog/export/route.ts`, ADR 0021 | SKU como chave, célula vazia mantém, conferência antes de gravar, tudo ou nada, problemas por linha; estoque inicial só em item novo; API 93/93 (5 novos); E2E no painel | Implementado; Excel real e VPS pendentes |
| 2026-12-23 | Claude | Foto do produto; busca do cliente anterior ficava no totem | F2; CAT-005 (parcial: falta unidade de medida) | `0019_product_images.sql`, `jpeg.ts`, `product-images.service.ts`, `admin.controller.ts`, `devices.controller.ts`, `app.factory.ts`, `catalog.service.ts`, contracts, `product-images.test.ts`, `product_images.dart`, `app_state.dart`, `sale_screen.dart`, `ProductPhoto.tsx`, `lib/api.ts`, ADR 0022 | JPEG reduzido no painel e limpo no servidor, hash no catálogo assinado, conferido no terminal; API 97/97 (4 novos), terminal 22/22; E2E no painel e no moto g 20, incluindo combo e "Leve 3, pague 2" | Implementado; câmera real, VPS e Windows pendentes |
| 2026-12-23 | Claude | Suspender e recuperar venda no caixa; build Windows voltou a compilar nesta máquina | F3; POS-008 | `0020_suspended_sales.sql`, `suspended-sales.service.ts`, `orders.controller.ts`, contracts, `suspended-sales.test.ts`, `suspended_dialogs.dart`, `cart.dart`, `sale_screen.dart`, `suspended_dialogs_test.dart`, ADR 0023 | Carrinho guardado sem preço nem reserva, recuperado por um só caixa, recusado com pedido aberto ou pagamento incerto; API 100/100 (3 novos), terminal 24/24 (2 novos); E2E no app Windows com Pix simulado | Implementado; dois caixas físicos, Android PDV e VPS pendentes |
| 2026-12-23 | Claude | Minhas vendas e atalhos de teclado no caixa | F3; POS-012, POS-013 | `0021_operator_sales_index.sql`, `orders.service.ts`, `orders.controller.ts`, contracts, `operator-sales.test.ts`, `sales_history.dart`, `sale_screen.dart`, `pos_shortcuts_test.dart`, ADR 0024 | Operador consulta só as próprias vendas da loja, por dia (30 dias) ou número; atalhos só acionam botões habilitados e nunca aprovam pagamento; API 103/103 (3 novos), terminal 28/28 (4 novos); E2E no app Windows | Validado no app Windows (simulação) |
| 2026-12-23 | Claude | Modo manutenção do equipamento | F2; DEV-008 | `0022_device_maintenance.sql`, `devices.service.ts`, `admin.controller.ts`, `orders.service.ts`, `suspended-sales.service.ts`, `shift.service.ts`, contracts, `device-maintenance.test.ts`, `devices/page.tsx`, `actions.ts`, `app_state.dart`, `sale_screen.dart`, `checkout.dart`, `maintenance_test.dart`, ADR 0025 | Gerente bloqueia vendas novas à distância; pedido existente é pago e concluído; painel avisa de pedido em andamento; API 107/107 (4 novos), terminal 32/32 (4 novos); E2E no painel e no app Windows como totem | Validado no app Windows (simulação) |
| 2026-12-23 | Claude | Horário de funcionamento da loja | F2; MORG-002 (horários) | `0023_branch_hours.sql`, `opening-hours.ts`, `catalog.service.ts`, `devices.service.ts`, `admin.controller.ts`, contracts, `branch-hours.test.ts`, `branches/page.tsx`, `hours.ts`, `ActionForm.tsx`, `store_state.dart`, `sale_screen.dart`, `store_hours_test.dart`, ADR 0026 | Fora do horário o totem não inicia vendas; 10 minutos para finalizar; caixa não limitado; corrigidos formulários do painel que perdiam dados; API 110/110 (3 novos), terminal 37/37 (5 novos), painel 2/2; E2E no painel e no app Windows como totem | Validado no app Windows (simulação) |
| 2026-12-24 | Claude | Edição de produtos, categorias e variações | F3; CAT-001, CAT-003, CAT-007 (sem grade automática), CAT-010, CAT-002 (só categorias) | `catalog.service.ts`, `admin.controller.ts`, contracts, `catalog-edit.test.ts`, `catalog/page.tsx`, `catalog/[id]/page.tsx`, `actions.ts`, ADR 0027 | Painel corrige dados do produto, categorias e variações sem apagar histórico; API 115/115 (5 novos); E2E no painel | Validado no painel local |
| 2026-12-24 | Claude | Equipe do painel por convite | F2; STAFF-001, STAFF-004 (só proprietário, gerente e supervisor) | `0024_member_invites.sql`, `team.service.ts`, `guards.ts`, contracts, `team.test.ts`, `team/page.tsx`, `convite/page.tsx`, `InviteAccept.tsx`, ADR 0028 | Proprietário convida, muda perfil e bloqueia; a pessoa define senha e MFA; API 119/119 (4 novos); E2E no painel | Validado no painel local |
| 2026-12-24 | Claude | Sugestões de produtos no totem | F3; KUI-008, CAT-009 (só produtos relacionados) | `0025_related_products.sql`, `catalog.service.ts`, contracts, `related.test.ts`, `catalog/[id]/page.tsx`, `order_dialogs.dart`, `sale_screen.dart`, `suggestions_test.dart`, ADR 0029 | Totem sugere até quatro itens escolhidos no painel, uma vez por pedido; reinício por inatividade corrigido; API 121/121 (2 novos); terminal 43/43 (6 novos) | Validado no painel local e no moto g 20 |
| 2026-12-24 | Claude | Dados cadastrais da empresa e das lojas | F2; MORG-001, MORG-003 (só cadastro das lojas) | `0026_business_details.sql`, `company.service.ts`, contracts, `company.test.ts`, `branches/page.tsx`, `BusinessFields.tsx`, ADR 0030 | Proprietário edita nomes, CNPJ, contato e endereço; API 126/126 (5 novos); contracts 7/7 (1 novo) | Validado no painel local e no moto g 20 |
| 2026-12-24 | Claude | Correções da auditoria de conformidade | F2/F4; PAY-016 (parcial), ANA-001 (parcial), PLAT-011 (parcial), KEND-011, PLAT-007, INF-005 (parcial) | `0027_incident_resolution.sql`, `payments.service.ts`, `orders.service.ts`, `incidents.test.ts`, `incidents/page.tsx`, `page.tsx`, `sale_screen.dart`, `theme.dart`, `globals.css`, runner Windows, `ci.yml`, `BACKLOG.json`, ADR 0031 | API 129/129; terminal 44/44; painel 2/2; E2E no painel local e app Windows aberto sem perder a ativação | Implementado localmente; CI no GitHub e VPS não conferidos |
| 2026-12-24 | Claude | One Manager: menu em grupos, barra superior e seletor de loja | F2; MORG-005 (parcial) | `branch-filter.test.ts`, `admin.controller.ts`, serviços de listagem, `Shell.tsx`, `Nav.tsx`, `lib/nav.mjs`, `lib/branch.ts`, `lib/session.ts`, `globals.css`, ADR 0032 | API 133/133; painel 4/4; pacotes 19/19; fundação 11/11; conferido no navegador em 1024 e 375 px | Implementado localmente; VPS não conferida |
| 2026-12-24 | Claude | One Manager: busca, páginas e detalhe de pedidos | F2; PLAT-011 (parcial), GUAUD-001 (parcial), PAY-002 | `0028_order_search_indexes.sql`, `orders.service.ts`, `admin-orders.test.ts`, `orders/page.tsx`, `orders/[id]/page.tsx`, `lib/order-filter.mjs`, ADR 0033 | API 136/136; painel 6/6; pacotes 19/19; fundação 11/11; conferido no navegador em 1024 e 375 px | Implementado localmente; VPS não conferida |

## Decisões pendentes / bloqueios externos

- Disponibilidade jurídica da marca e domínios: não verificada.
- Contratação, SDK, documentação e homologação PayGo/Gertec PPC930: bloqueado por dependência externa.
- Emissor fiscal e regras por segmento/UF: bloqueado por decisão e validação especializada.
- Publicação no GitHub: feita em https://github.com/AdapterCo/AdapterOne (branch `main`), por pedido explícito a cada push.
