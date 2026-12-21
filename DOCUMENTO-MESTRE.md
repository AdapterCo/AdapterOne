# ADAPTER ONE — Documento mestre de requisitos (DMR)
**Versão documental:** 1.0 | **Data:** 2026-12-20 | **Produto:** Adapter One | **Empresa:** Adapter Co
**Slogan:** Sua operação. Uma única plataforma.
**Escopo:** 317 requisitos rastreáveis em 41 grupos de trabalho. Cada linha é obrigatória como backlog de produto; características agrupadas dentro de uma linha não são opcionais.
**Estado:** especificação de produto comercial e fundação local demonstrativa. Não é software comercial já homologado. Nenhum pagamento real implementado, nenhuma integração fiscal certificada. A versão anterior era denominada Adapter Totem; a marca atual é Adapter One. A disponibilidade jurídica da marca e dos domínios ainda não foi verificada.
## 1. Objetivos e decisões
- Plataforma SaaS multiempresa de automação comercial, PDV e autoatendimento. Não reproduzir telas proprietárias de terceiros; usar identidade visual própria.
- Windows e Android, fluxo assistido e desacompanhado, modularidade, recebimento direto por estabelecimento, Pin Pad + TEF, Pix via TEF e PSP direto. Gertec PPC930 e PayGo candidatos, não homologados. Arquitetura não depende de fornecedor.
- MVP: cartão crédito/débito/aproximação quando homologado e Pix, sem dinheiro, parcelamento ou múltiplos meios até F9. Venda confirmada antes de preparo; entrega, fiscal e financeiro têm estados separados.
- Nada de ESP32, MQTT, relés, GPIO ou firmware. Periféricos comerciais por drivers documentados.
- Módulos comerciais: One Kiosk, One POS, One Pay, One Kitchen, One Manager, One Stock, One Finance (financeiro dentro do Manager), One Fiscal, One Analytics, One Connect, One Loyalty, One Guard, One Cloud, One AI. One Core é domínio compartilhado interno, não produto separado.
- Modelo comercial: equipamento, licença mensal, implantação, módulos, suporte e integrações; White Label, revenda e serviços financeiros autorizados em expansão. A Adapter Co não recebe dinheiro dos clientes para repassar no MVP.
## 2. Arquitetura e invariantes
Flutter Windows/Android (terminal), Next.js (Manager, Cloud, KDS e painel de chamada), NestJS monólito modular REST/OpenAPI, PostgreSQL central, SQLite local, Redis para cache/filas quando justificado, WebSocket/SSE para atualizações não autoritativas, armazenamento S3 compatível, Docker Compose/Nginx TLS em ambiente Hetzner isolado, GitHub privado e Codex. Monorepo: apps/terminal, apps/api, apps/admin, apps/kitchen, apps/display, packages/contracts, packages/payment-adapters, packages/peripheral-adapters, infra, tests, docs. Não pressupor que essa estrutura já exista na demonstração.
Preço e estoque calculados pelo backend; snapshots versionados; UUID/UTC e BRL inteiro; quantidades fracionárias somente com regras/escala validadas. Persistir antes de efeito, ACID dentro de fronteira, outbox/inbox, idempotência, dedup, recuperação. Pagamento incerto bloqueia repetição, inclusive após reinício; não inventar aprovação. Não capturar dados sensíveis de cartão; segredo seguro. Isolamento por empresa/filial/dispositivo, RLS, RBAC/ABAC, MFA e autorização de objeto/ação. Consultar docs/01 a 06 para regras técnicas.
## 3. Requisitos funcionais e não funcionais
Cada ID consta de BACKLOG.json. Status inicial = PENDENTE_VALIDACAO_COMERCIAL: ainda precisa implementação e/ou demonstração de aceite no produto final. A fundação já demonstra algumas regras, mas não torna nenhum requisito comercial integralmente concluído. A fase indicada é a primeira entrega plena prevista; dependências podem exigir interfaces e testes antes. F9 é expansão obrigatória no backlog, não exclusão do escopo. Integrações dependentes de contrato permanecem bloqueadas até validação. Não renumerar/remover IDs sem ADR e aceite do proprietário.
### 3.1 Plataforma, escopo e configuração — One Core / Manager (F2)
- **PLAT-001** — SaaS multiempresa com isolamento de dados, configuração e credenciais por empresa.
- **PLAT-002** — Cadastro, administração e personalização individual de filiais, franquias e redes.
- **PLAT-003** — Habilitação de módulos por empresa, filial e plano, validada no backend.
- **PLAT-004** — Modos operacionais Kiosk (autoatendimento cliente sem login pessoal) e POS (funcionário identificado), com catálogo, pedido, estoque e pagamento unificados.
- **PLAT-005** — Atendimento a fast-food, supermercados, cafeterias, padarias, lojas, sorveterias, açougues, conveniências, distribuidoras, bares, pizzarias, restaurantes, barbearias, estacionamentos e serviços.
- **PLAT-006** — Farmácias e segmentos regulados somente após validação de restrições específicas.
- **PLAT-007** — Identidade visual original Adapter One; temas por cliente, sem copiar marcas concorrentes.
- **PLAT-008** — Aplicações Flutter Windows e Android, com painel Next.js e API NestJS.
- **PLAT-009** — Recebimento financeiro direto no estabelecimento, não custódia Adapter Co; mensalidade SaaS independente das vendas.
- **PLAT-010** — Configuração multiunidade, configurações por canal e regras específicas de segmento.
- **PLAT-011** — Suporte PT-BR, internacionalização futura, valores BRL em centavos inteiros, data UTC e apresentação no fuso da filial.
- **PLAT-012** — Nenhum ESP32, MQTT, GPIO, relé, sensor de máquina ou firmware de acionamento.
**Aceite do grupo:** Dois tenants com filiais e configuração diferente; modo kiosk e PDV compartilham pedido/estoque sem acesso cruzado. Feature gate do servidor; revisar requisitos regulados e identidade.

### 3.2 Kiosk: interface e experiência — One Kiosk (F3)
- **KUI-001** — Tela de boas-vindas e início de atendimento.
- **KUI-002** — Modo de atração com imagens e vídeos durante inatividade.
- **KUI-003** — Personalização visual com marca do estabelecimento e temas personalizados.
- **KUI-004** — Orientação vertical e horizontal, responsividade e touch.
- **KUI-005** — Seleção de idioma e acessibilidade.
- **KUI-006** — Navegação por categorias e busca de produtos.
- **KUI-007** — Produtos em destaque, mais vendidos e em promoção.
- **KUI-008** — Sugestão de produtos adicionais e recomendações de combos.
- **KUI-009** — Modo de acessibilidade, aumento de texto, contraste, foco e instruções visuais.
**Aceite do grupo:** Teste touch/teclado, retrato/paisagem, acessibilidade, tema e idioma; mídia não obstrui checkout; conteúdo real e autorizado.

### 3.3 Kiosk: seleção e personalização — One Kiosk (F3)
- **KSEL-001** — Adicionar e remover itens do carrinho.
- **KSEL-002** — Alterar quantidades.
- **KSEL-003** — Selecionar variações, tamanhos e sabores.
- **KSEL-004** — Adicionar e remover ingredientes autorizados.
- **KSEL-005** — Informar observações por item/pedido.
- **KSEL-006** — Montar combos personalizados com regras de componentes e limites.
- **KSEL-007** — Exibir informações nutricionais cadastradas, sem inferir dados.
- **KSEL-008** — Exibir alergênicos cadastrados e destacar avisos reais.
- **KSEL-009** — Exibir disponibilidade em tempo real e bloquear indisponíveis.
**Aceite do grupo:** Testar regras válidas/inválidas de variantes, adicionais, disponibilidade, preço e informação cadastrada; servidor rejeita combinações inválidas.

### 3.4 Kiosk: conclusão — One Kiosk / Pay (F3)
- **KEND-001** — Revisar carrinho e total calculado pelo servidor.
- **KEND-002** — Aplicar cupons válidos.
- **KEND-003** — Identificar cliente opcionalmente; não obrigar cadastro para compra comum.
- **KEND-004** — Selecionar consumo no local ou retirada.
- **KEND-005** — Selecionar forma de pagamento disponível.
- **KEND-006** — Pagar no Pin Pad ou Pix via integração habilitada e homologada (simulação antes da F4).
- **KEND-007** — Acompanhar status financeiro real, sem sucesso prematuro.
- **KEND-008** — Exibir número de atendimento e QR Code do pedido (não QR de pagamento).
- **KEND-009** — Gerar comprovante digital, imprimir ou oferecer segunda via autorizada.
- **KEND-010** — Encaminhar pedido confirmado à produção/entrega automaticamente.
- **KEND-011** — Reinicializar sessão com segurança após confirmação, entrega de comprovante ou conclusão segura; não abandonar pagamento pendente.
**Aceite do grupo:** E2E carrinho → pedido → tentativa simulada/real homologada → comprovante → reset seguro; timeout, recusa e pendência não geram sucesso.

### 3.5 PDV: operação de venda — One POS (F3)
- **POS-001** — Login individual de operador e seleção autorizada de filial/turno.
- **POS-002** — Abrir e fechar turno.
- **POS-003** — Selecionar produtos/serviços por catálogo, nome, SKU, código interno ou código de barras.
- **POS-004** — Leitura de código de barras com scanner.
- **POS-005** — Carrinho, quantidades, adicionar/remover/cancelar itens.
- **POS-006** — Descontos por produto e pedido, acréscimos autorizados, promoções e cupons.
- **POS-007** — Selecionar cliente opcional.
- **POS-008** — Suspender venda e recuperar venda suspensa, sem suspender pagamento incerto.
- **POS-009** — Cancelar pedidos conforme estado.
- **POS-010** — Devoluções e trocas com vínculo ao pedido original, autorização, estoque, financeiro e fiscal quando aplicáveis.
- **POS-011** — Emitir segunda via autorizada.
- **POS-012** — Consultar vendas anteriores conforme permissão.
- **POS-013** — Atalhos de teclado e interface touch.
**Aceite do grupo:** E2E operador autorizado, scan/busca, desconto aprovado, suspensão, troca e devolução; rejeitar acesso sem permissão e duplicidade.

### 3.6 PDV: turno e caixa — One POS (F3)
- **SHIFT-001** — Registrar abertura, encerramento e operador responsável.
- **SHIFT-002** — Resumo de vendas por turno e totalização por forma de pagamento.
- **SHIFT-003** — Conferência de divergências e histórico de operadores.
- **SHIFT-004** — Supervisor aprova descontos, cancelamentos e estornos conforme políticas.
- **SHIFT-005** — Limites operacionais por funcionário.
**Aceite do grupo:** Abertura/fechamento concorrente, totais por meio, divergência e aprovação; turno com pendência financeira não é forçado a concluído.

### 3.7 Dinheiro físico e caixa ampliado — One POS (F9)
- **CASHA-001** — Receber dinheiro físico, registrar troco e movimentação autorizada.
- **CASHA-002** — Sangria e suprimento com motivo, operador, supervisão e registro.
- **CASHA-003** — Reconciliação de caixa físico e abertura de gaveta autorizada por venda ou operação administrativa.
**Aceite do grupo:** Livro de caixa consistente, troco e gaveta autorizados; reconciliar físico e registrar todas as exceções.

### 3.8 Pagamentos: métodos iniciais — One Pay (F4)
- **PMETH-001** — Cartão de crédito e débito.
- **PMETH-002** — Aproximação NFC como capacidade do cartão e do Pin Pad, não meio financeiro distinto.
- **PMETH-003** — Pix via TEF e Pix direto via API bancária ou PSP (dois adapters conforme contratos).
- **PMETH-004** — Exibir métodos disponíveis por terminal/conta, desabilitar indisponíveis.
**Aceite do grupo:** Matriz de capacidades por dispositivo; somente métodos homologados habilitados, teste com cada método e recuperação.

### 3.9 Pagamentos: métodos ampliados — One Pay (F9)
- **PMEXT-001** — Parcelamento quando autorizado e com valor/condições confirmados.
- **PMEXT-002** — Pagamento combinado e múltiplos meios por pedido.
- **PMEXT-003** — Pagamento parcial, saldo restante, reserva, expiração e compensação sem liberar pedido incompleto.
- **PMEXT-004** — Vouchers conforme suporte e contrato do fornecedor.
**Aceite do grupo:** Cobertura de saldo, combinação, parcelamento e voucher; nunca liquidar pedido parcialmente pago, tratar reversões/compensações.

### 3.10 Pagamentos: transações e conciliação — One Pay (F4)
- **PAY-001** — Criar intenção de pagamento com identificador único, ordem, valor, moeda, filial, terminal e conta.
- **PAY-002** — Associar cada tentativa ao pedido e preservar histórico.
- **PAY-003** — Consultar status financeiro e recuperar transação por referência conforme contrato.
- **PAY-004** — Confirmar pagamento e distinguir autorização/confirmado quando exigido.
- **PAY-005** — Cancelar pagamento conforme estado e protocolo.
- **PAY-006** — Estorno total e estorno parcial quando suportado, com aprovação e motivo.
- **PAY-007** — Desfazimento conforme TEF; distinguir cancelamento, reversão e estorno.
- **PAY-008** — Tratar recusado e indeterminado; bloquear repetição quando incerto.
- **PAY-009** — Recuperar após falha de rede, crash e reinicialização.
- **PAY-010** — Tratar Pix tardio após expiração, valor divergente e duplicado como exceções.
- **PAY-011** — Prevenir cobranças duplicadas, com idempotência e persistência antes do efeito externo.
- **PAY-012** — Registrar referências financeiras autorizadas, códigos sanitizados e comprovação.
- **PAY-013** — Emitir comprovante/segunda via sem dados sensíveis.
- **PAY-014** — Conciliação financeira com dados autorizados do provedor.
- **PAY-015** — Registrar valor bruto, taxas, líquido, data e previsões quando provedor fornecer.
- **PAY-016** — Identificar divergências, fila de incidentes e resolução autorizada.
- **PAY-017** — Gestão de contestações e chargebacks conforme informação do fornecedor.
**Aceite do grupo:** Executar matriz de falhas financeira, double click, crash, timeout, webhook replay/tardio, estorno, divergência e conciliação.

### 3.11 Pagamentos: fornecedores e credenciamento — One Pay / Connect (F4)
- **PROV-001** — PayGo primeira integração candidata; verificar SDK, autorização comercial, homologação e unattended.
- **PROV-002** — Gertec PPC930 USB modelo de referência candidato; validar SKU/firmware e plataforma.
- **PROV-003** — Mapear estabelecimento/credenciamento, empresa, filial, conta, adquirente e terminal.
- **PROV-004** — Seleção de fornecedor por empresa/filial/terminal conforme capacidades e contratos.
- **PROV-005** — Configuração de estabelecimentos comerciais, vinculação de terminais e credenciais protegidas.
- **PROV-006** — Recebimento direto do cliente na conta contratada; validação de recebedor.
- **PROV-007** — Suporte a múltiplos provedores via contrato extensível; sem dependência do Mercado Pago.
**Aceite do grupo:** Credenciamento de duas empresas, conta correta, credencial revogada e evidência de homologação unattended no hardware/SO utilizados.

### 3.12 Pagamentos: provedores adicionais — One Pay / Connect (F9)
- **PROVX-001** — SiTef e Cappta candidatos, além de outros TEFs, bancos e instituições de pagamento conforme contratos.
- **PROVX-002** — Split de pagamentos/comissionamento por parceiro financeiro autorizado, sem custódia pela Adapter Co e somente após aprovação específica.
**Aceite do grupo:** Adapter contract test + certificação/contrato por fornecedor; evidência financeira do split, sem custódia.

### 3.13 Cozinha, produção e expedição — One Kitchen (F5)
- **KDS-001** — Receber automaticamente pedidos confirmados e evitar fila duplicada.
- **KDS-002** — Fila de preparo com número do pedido, hora de recebimento e tempo de espera.
- **KDS-003** — Ordenação por prioridade autorizada.
- **KDS-004** — Exibir produtos, complementos e observações.
- **KDS-005** — Controle de itens preparados e de pedidos completos.
- **KDS-006** — Pedidos atrasados, alertas visuais e sonoros.
- **KDS-007** — Reimpressão de pedidos e histórico de produção.
- **KDS-008** — Estações configuráveis: cozinha, chapa, fritadeira, bebidas, sobremesas, embalagem e expedição.
- **KDS-009** — Encaminhar linhas de pedido por estação e sincronizar conclusão.
- **KDS-010** — Transições recebido, em preparação, pronto para retirada e entregue, com timestamp e histórico.
- **KDS-011** — Painel de chamada: pedidos em preparação, prontos, número, chamada sonora, tema, TV e atualização em tempo real.
**Aceite do grupo:** Pedido pago entra uma vez, roteamento por estação, tempos, reimpressão, reconexão e painel acessível.

### 3.14 Administração: empresas e filiais — One Manager (F2)
- **MORG-001** — Cadastro de empresas, CNPJ, dados comerciais e endereços.
- **MORG-002** — Configurações operacionais e horários de funcionamento.
- **MORG-003** — Cadastro de filiais, múltiplas unidades e franquias.
- **MORG-004** — Configuração individual por unidade, disponibilidade e política operacional.
- **MORG-005** — Gestão de canais, estabelecimentos, terminais e vínculos.
**Aceite do grupo:** CRUD autorizado; validação de vínculo, filial e horário, audit e isolamento.

### 3.15 Cadastro de produtos e serviços — One Manager (F2)
- **CAT-001** — Cadastro de produtos e serviços.
- **CAT-002** — Categorias, subcategorias e marcas.
- **CAT-003** — SKU, código de barras e código interno.
- **CAT-004** — Importação em lote e exportação de produtos, com pré-validação, relatório de erros e auditoria.
- **CAT-005** — Fotos, descrições e unidade de medida.
- **CAT-006** — Custo, preço de venda e margem de lucro.
- **CAT-007** — Variantes de produtos e grade de tamanhos e cores.
- **CAT-008** — Kits, combos, regras de composição e adicionais.
- **CAT-009** — Ficha técnica e produtos relacionados.
- **CAT-010** — Ativação/desativação sem apagar histórico.
- **CAT-011** — Disponibilidade por horário, filial e canal.
**Aceite do grupo:** CRUD + importação com prévia/erros, variantes e fotos autorizadas; inativação preserva snapshot histórico.

### 3.16 Gestão de preços e ofertas — One Manager (F3)
- **PRICE-001** — Tabelas de preço por filial e canal.
- **PRICE-002** — Preços promocionais e agendamento de alterações.
- **PRICE-003** — Descontos por quantidade e progressivos.
- **PRICE-004** — Regras de promoção e histórico de alterações com aprovação de mudança de preço.
- **PRICE-005** — Cupons percentuais ou em valor fixo.
- **PRICE-006** — Compre X e leve Y, combos promocionais.
- **PRICE-007** — Happy hour e promoções por horário.
- **PRICE-008** — Campanhas sazonais.
- **PRICE-009** — Limites de uso, início/fim, elegibilidade e exclusividade para autoatendimento.
- **PRICE-010** — Regras de acumulação, precedência e prevenção de manipulação com cálculo autoritativo.
**Aceite do grupo:** Testar vigência, fuso, precedência, concorrência, arredondamento e elegibilidade de cupom; cliente não altera total.

### 3.17 Estoque básico e avançado — One Stock (F6)
- **INV-001** — Estoque por produto e filial, múltiplos depósitos.
- **INV-002** — Entradas e saídas de mercadorias.
- **INV-003** — Reserva durante venda, baixa automática confirmada e liberação segura das canceladas.
- **INV-004** — Transferência entre filiais/depósitos com origem e destino.
- **INV-005** — Inventário físico, ajustes autorizados e histórico de movimentações.
- **INV-006** — Estoque mínimo/máximo e alertas de ruptura/excesso.
- **INV-007** — Controle de lotes e validade.
- **INV-008** — Registro de perdas, avarias e desperdícios.
- **INV-009** — Custo médio de estoque e trilha de movimentações.
**Aceite do grupo:** Ledger e saldo reconciliam; teste de dupla reserva, transferência, ajuste, validade e expiração segura; sem saldo negativo injustificado.

### 3.18 Insumos e produção — One Stock (F6)
- **INS-001** — Cadastro de matérias-primas.
- **INS-002** — Ficha técnica de produtos e versões.
- **INS-003** — Consumo automático de ingredientes, com conversão de unidades.
- **INS-004** — Cálculo de custo de produção.
- **INS-005** — Controle de rendimento e disponibilidade estimada conforme insumos.
**Aceite do grupo:** Consumo, rendimento, conversão e custo verificáveis; versão de receita preservada nas vendas.

### 3.19 Compras e fornecedores — One Stock / Manager (F9)
- **BUY-001** — Cadastro de fornecedores.
- **BUY-002** — Solicitações e ordens de compra.
- **BUY-003** — Recebimento de mercadorias e conferência.
- **BUY-004** — Importação de documentos de entrada conforme suporte fiscal.
- **BUY-005** — Histórico de compras, sugestões de reposição e comparação de custos.
- **BUY-006** — Relatórios por fornecedor.
**Aceite do grupo:** Ordem de compra → recebimento parcial/total → estoque e histórico; sem recebimento duplicado.

### 3.20 Gestão financeira empresarial — One Finance / Manager (F6)
- **FIN-001** — Fluxo de caixa.
- **FIN-002** — Contas a pagar e receber.
- **FIN-003** — Cadastro de despesas, receitas operacionais e despesas recorrentes.
- **FIN-004** — Calendário financeiro e controle de vencimentos.
- **FIN-005** — Centros de custo e categorias financeiras.
- **FIN-006** — Faturamento bruto/líquido, taxas das adquirentes e estornos.
- **FIN-007** — Controle de recebíveis: previsto versus efetivamente recebido.
- **FIN-008** — Conciliação bancária, cartões e Pix.
- **FIN-009** — Demonstrativo gerencial de resultados.
- **FIN-010** — Margem de contribuição e rentabilidade por produto/filial.
**Aceite do grupo:** Conciliação com origem, previsto ≠ liquidado; relatórios rastreáveis, saldos e permissões.

### 3.21 Fiscal — One Fiscal (F7)
- **FISC-001** — Cadastro fiscal de produtos: NCM, CFOP, CST, CSOSN e CEST quando aplicável.
- **FISC-002** — Configuração tributária por empresa e certificados digitais protegidos.
- **FISC-003** — Integração com emissores fiscais contratados.
- **FISC-004** — Emissão de NFC-e, NF-e e NFS-e conforme atividade, UF, município e habilitação.
- **FISC-005** — Consulta e cancelamento de documentos conforme regras do emissor.
- **FISC-006** — Contingência fiscal quando aplicável e homologada.
- **FISC-007** — Armazenamento seguro de XML, exportação e envio ao consumidor.
- **FISC-008** — Emissão de segunda via e integração contábil.
- **FISC-009** — Alertas de falhas fiscais, retentativa idempotente e atualização de regras.
**Aceite do grupo:** Validar emissor por segmento/UF/município, rejeição, contingência quando suportada, consulta, cancelamento e XML com acesso protegido.

### 3.22 Funcionários e perfis — One Manager / Guard (F2)
- **STAFF-001** — Cadastro de colaboradores, operadores, gerentes, supervisores e administradores.
- **STAFF-002** — Associação a uma ou mais filiais, cargos, horários e turnos.
- **STAFF-003** — Ativar/bloquear usuários e revogar sessões.
- **STAFF-004** — Perfis proprietário, gerente, supervisor, operador, cozinha, estoquista, financeiro, contador e auditor.
- **STAFF-005** — Perfis personalizados com permissões específicas e escopo por empresa/filial/terminal.
**Aceite do grupo:** Matriz de permissões com testes positivos/negativos por perfil e filial; revogação efetiva.

### 3.23 Clientes e fidelização — One Loyalty (F9)
- **LOY-001** — Cadastro opcional de consumidores e histórico de compras.
- **LOY-002** — Identificação por CPF ou telefone apenas quando necessária e autorizada.
- **LOY-003** — Preferências de consumo com finalidade e base de tratamento adequadas.
- **LOY-004** — Programa de pontos, regras de crédito/débito, expiração e extrato.
- **LOY-005** — Cashback promocional, não custódia ou saldo financeiro sem validação específica.
- **LOY-006** — Cupons personalizados e cartão fidelidade digital.
- **LOY-007** — Recompensas, níveis de fidelidade e central de benefícios.
- **LOY-008** — Campanhas de aniversário, segmentação, clientes recorrentes e inativos.
- **LOY-009** — Avaliação de atendimento e pesquisas de satisfação.
- **LOY-010** — Envio de ofertas autorizado, preferências e descadastro.
**Aceite do grupo:** Pontos e benefícios com ledger, prevenção de duplicidade/abuso, privacidade e preferências; sem saldo financeiro implícito.

### 3.24 Analytics e relatórios — One Analytics (F6)
- **ANA-001** — Dashboard: faturamento, pedidos, ticket médio e margem bruta.
- **ANA-002** — Vendas por dia/semana/mês/ano e intervalo de horário.
- **ANA-003** — Vendas por filial, terminal, operador, categoria, produto, forma de pagamento, provedor TEF e canal.
- **ANA-004** — Comparação PDV e autoatendimento.
- **ANA-005** — Produtos mais e menos vendidos e desempenho de promoções.
- **ANA-006** — Horários de maior movimento.
- **ANA-007** — Taxa de abandono de carrinho e taxa de conversão de autoatendimento.
- **ANA-008** — Taxa de aprovação de pagamentos e cancelamentos.
- **ANA-009** — Tempo médio de preparo e atendimento.
- **ANA-010** — Margens de lucro e indicadores de estoque.
- **ANA-011** — Exportação Excel, CSV e PDF com escopo, período e fuso.
- **ANA-012** — Envio programado de relatórios autorizados.
**Aceite do grupo:** Conferir métricas com dados de referência; filtros tenant/filial/fuso, denominadores e exportação autorizada.

### 3.25 Gestão de terminais e dispositivos — One Cloud / Guard / Manager (F2)
- **DEV-001** — Cadastro de equipamentos, identificação única, nome e localização.
- **DEV-002** — Vincular empresa/filial e configurar modo POS ou Kiosk.
- **DEV-003** — Ativação por código temporário, único e revogável.
- **DEV-004** — Registro de versões, online/offline com última comunicação e monitoramento remoto.
- **DEV-005** — Configurar interface e periféricos.
- **DEV-006** — Publicar catálogos, snapshots versionados e configuração entre sessões seguras.
- **DEV-007** — Atualizações remotas assinadas e agendadas sem interromper pagamentos.
- **DEV-008** — Modo manutenção e bloqueio remoto autorizado.
- **DEV-009** — Revogar credenciais e restringir comandos remotos.
- **DEV-010** — Histórico de disponibilidade, diagnóstico de conectividade e armazenamento.
- **DEV-011** — Monitorar falhas e recuperar após reinicialização.
- **DEV-012** — Modo kiosk com acesso restrito ao sistema operacional e saída autenticada.
**Aceite do grupo:** Enrollment único, revogação, publicação versionada, heartbeat e atualização/rollback seguro com venda em andamento.

### 3.26 Periféricos iniciais — One Connect / POS / Kiosk (F3)
- **PERI-001** — Pin Pad Gertec PPC930 via TEF homologado, ativação real somente F4.
- **PERI-002** — Leitor de código de barras via USB HID; validar hardware e sufixo Enter.
- **PERI-003** — Impressora térmica, comprovante, spool idempotente, segunda via e falhas.
- **PERI-004** — Impressoras de cozinha e monitores KDS, quando habilitados (F5).
**Aceite do grupo:** Testar scanner, Pin Pad homologado na F4, impressora e monitor nas plataformas reais; falha de impressão não altera pagamento.

### 3.27 Periféricos adicionais — One Connect (F9)
- **PERX-001** — Balança comercial, quantidade/peso e integração conforme requisitos aplicáveis.
- **PERX-002** — Gaveta de dinheiro vinculada às operações de caixa autorizadas.
- **PERX-003** — Display do cliente e telas secundárias.
- **PERX-004** — Impressora de etiquetas.
- **PERX-005** — Leitor QR Code e leitores NFC para funções permitidas, nunca dados de cartão.
**Aceite do grupo:** Testar modelos e protocolos reais, capacidade declarada e comportamento em falha; não usar leitor genérico para cartões.

### 3.28 Integrações: plataforma — One Connect (F2)
- **API-001** — API REST documentada, OpenAPI e versionamento.
- **API-002** — Webhooks e chaves de integração com escopo e permissões.
- **API-003** — Importação/exportação de dados autorizados.
- **API-004** — Eventos de venda, pagamento, estoque e produção.
- **API-005** — Monitoramento, logs sanitizados, fila de falhas e retentativas controladas.
- **API-006** — Ambiente sandbox/teste separado, documentação para desenvolvedores.
**Aceite do grupo:** OpenAPI validados, object-level auth, webhook assinado, dedup/retry e sandbox isolado.

### 3.29 Integrações externas por adapter — One Connect (F9)
- **EXT-001** — Plataformas de e-commerce e ERPs.
- **EXT-002** — Sistemas contábeis e emissores fiscais.
- **EXT-003** — Bancos e PSPs (primeira integração real F4).
- **EXT-004** — WhatsApp e e-mail.
- **EXT-005** — Plataformas de delivery e sistemas de reservas.
- **EXT-006** — Sincronização de catálogos externos com idempotência, origem e resolução de conflitos.
**Aceite do grupo:** Contract tests e autorização por integração; conflitos e falhas não alteram pagamento/estoque indevidamente.

### 3.30 Marketing e canais digitais — One Manager / Connect (F9)
- **MKT-001** — Gerenciamento de banners, campanhas nos terminais e vídeos em inatividade.
- **MKT-002** — Cardápio digital e acesso por QR Code.
- **MKT-003** — Pedidos pelo celular e pedidos antecipados.
- **MKT-004** — Agendamento de retirada.
- **MKT-005** — Loja virtual simplificada.
- **MKT-006** — Notificações de pedido pronto, inclusive WhatsApp quando autorizado.
- **MKT-007** — Campanhas de recuperação de clientes.
- **MKT-008** — Gerenciamento de cupons e campanhas, desempenho e personalização por filial.
- **MKT-009** — Evolução omnichannel com catálogo/preço/estoque/pedido compartilhados.
**Aceite do grupo:** Campanhas com vigência/consentimento, canais e preço/estoque coerentes; não enviar mensagens sem habilitação.

### 3.31 Inteligência artificial — One AI (F9)
- **AI-001** — Assistente virtual para consumidores.
- **AI-002** — Sugestão de produtos, complementos e combos.
- **AI-003** — Assistente de gestão para empresários.
- **AI-004** — Consulta autorizada de relatórios em linguagem natural.
- **AI-005** — Identificação de tendências e previsão de demanda.
- **AI-006** — Sugestão de reposição e identificação de desperdícios.
- **AI-007** — Identificação de anomalias financeiras para revisão humana.
- **AI-008** — Sugestão de campanhas promocionais.
- **AI-009** — Geração de rascunhos de descrição de produto com revisão.
- **AI-010** — Resumos automáticos de desempenho.
- **AI-011** — Atendimento automatizado pelo WhatsApp com consentimento e limites.
- **AI-012** — Alertas inteligentes de problemas operacionais.
- **AI-013** — Sem capacidade de aprovar pagamentos, alterar preços, realizar estornos ou movimentar finanças autonomamente; controle humano e escopo autorizado.
**Aceite do grupo:** Avaliar qualidade, privacidade, não vazamento e prompt injection; permissões e revisão humana; nenhuma ação financeira autônoma.

### 3.32 Segurança de identidade e acesso — One Guard (F2)
- **GUAUTH-001** — MFA administrativo e operações sensíveis; autenticação madura.
- **GUAUTH-002** — RBAC por função e ABAC contextual.
- **GUAUTH-003** — Isolamento multiempresa obrigatório, RLS e autorização por objeto/ação.
- **GUAUTH-004** — Permissões por filial e terminal.
- **GUAUTH-005** — Sessões revogáveis, expiração e tokens de curta duração.
- **GUAUTH-006** — Bloqueio de tentativas suspeitas e rate limiting.
- **GUAUTH-007** — Rotação de credenciais.
- **GUAUTH-008** — Acesso técnico temporário autorizado e auditado.
- **GUAUTH-009** — Revogação de dispositivos.
**Aceite do grupo:** Teste negativo de autorização, MFA, revogação, brute force, RLS/pool e tenants hostis.

### 3.33 Proteção financeira — One Guard / Pay (F4)
- **GUFIN-001** — Valores calculados no backend e snapshots autoritativos.
- **GUFIN-002** — Idempotência de pedidos e pagamentos.
- **GUFIN-003** — Proteção contra replay e validação de webhooks.
- **GUFIN-004** — Validação de conta recebedora, terminal e estabelecimento.
- **GUFIN-005** — Bloquear adulteração de preço e estados financeiros inválidos.
- **GUFIN-006** — Aprovação adicional para estornos, histórico e auditoria financeira.
- **GUFIN-007** — Reconciliação de transações e detecção de operações suspeitas.
- **GUFIN-008** — Proibir aprovação manual de pagamento sem confirmação.
**Aceite do grupo:** Teste de adulteração/replay, binding, confirmação e recuperação; nenhuma aprovação manual.

### 3.34 Proteção de dados — One Guard (F2)
- **GUDATA-001** — TLS validado e criptografia de dados sensíveis em repouso conforme ameaça.
- **GUDATA-002** — Armazenamento seguro de credenciais, gestão de certificados, hash de senhas via solução madura.
- **GUDATA-003** — Política de retenção, minimização e anonimização conforme finalidade.
- **GUDATA-004** — Controle de exportação e mascaramento de dados sensíveis.
- **GUDATA-005** — Isolamento de banco e backups protegidos.
- **GUDATA-006** — Acesso restrito a logs.
- **GUDATA-007** — Não capturar PAN completo, CVV, PIN, trilha ou dados de chip; respostas sanitizadas.
**Aceite do grupo:** Inspeção de logs/segredos/backups, segregação de chaves e teste de exportação/retensão conforme política.

### 3.35 Auditoria e engenharia segura — One Guard (F2)
- **GUAUD-001** — Logs de acesso e operações, histórico com usuário/dispositivo/data e correlação.
- **GUAUD-002** — Auditoria financeira, de estoque e administrativa.
- **GUAUD-003** — SAST, DAST, SCA, detecção de segredos e SBOM.
- **GUAUD-004** — Testes de segurança, revisão independente e gestão de vulnerabilidades.
- **GUAUD-005** — Pentest independente antes de produção.
- **GUAUD-006** — Plano de resposta a incidentes, detecção, contenção, recuperação e responsáveis.
**Aceite do grupo:** Gates CI e auditoria verificáveis; tratar vulnerabilidades críticas/altas e pentest antes do piloto comercial.

### 3.36 Administração global SaaS — One Cloud (F8)
- **SAAS-001** — Cadastro e gestão de clientes empresariais.
- **SAAS-002** — Gestão de planos, assinaturas e licenças.
- **SAAS-003** — Controles de terminais, filiais e usuários licenciados.
- **SAAS-004** — Ativação de módulos e limites por plano, backend autoritativo.
- **SAAS-005** — Período de avaliação e cupons comerciais.
- **SAAS-006** — Cobrança de mensalidades independente das vendas dos clientes.
- **SAAS-007** — Controle de inadimplência, suspensão controlada e reativação de assinaturas sem interromper tentativa financeira.
- **SAAS-008** — Financeiro da Adapter Co e histórico de contratação.
**Aceite do grupo:** Entitlements no backend, ciclo de assinatura, cobrança separada e suspensão segura sem perder histórico.

### 3.37 Operação e suporte SaaS — One Cloud (F8)
- **SUP-001** — Monitoramento global de serviços e terminais, alertas de indisponibilidade.
- **SUP-002** — Central de chamados, atendimento e histórico de incidentes.
- **SUP-003** — Acompanhamento de versões e atualizações.
- **SUP-004** — Acesso técnico temporário, autorizado e auditado.
- **SUP-005** — Gestão de parceiros, revendedores e comissionamento de revendedores.
**Aceite do grupo:** JIT de suporte com autorização e trilha, chamada/incidente/alerta, revendedor restrito a carteira autorizada.

### 3.38 Infraestrutura e continuidade — One Cloud / Guard (F2)
- **INF-001** — Backups automáticos criptografados, testes de restauração e recuperação de desastres.
- **INF-002** — Monitoramento CPU/memória, banco de dados, filas e APIs.
- **INF-003** — Alertas operacionais.
- **INF-004** — Ambientes desenvolvimento/homologação/produção isolados, rede privada e firewall.
- **INF-005** — CI/CD com aprovação, artefatos assinados, rollout gradual e rollback testado.
- **INF-006** — Armazenamento de imagens S3 compatível com acesso segregado e uploads validados.
**Aceite do grupo:** Teste de restore, rollout/rollback, isolamento, alarmes, capacidade e limites; RPO/RTO aprovados antes do piloto.

### 3.39 Funcionamento offline e recuperação — One Core / Guard (F3)
- **OFF-001** — Catálogo local e consulta de preços armazenados com versão e validade.
- **OFF-002** — Carrinho e comunicação com periféricos locais disponíveis.
- **OFF-003** — Recuperação parcial de pedidos pendentes, preservando referências e histórico.
- **OFF-004** — Pix indisponível sem conectividade necessária; cartão bloqueado no MVP sem confirmação.
- **OFF-005** — Sincronização após reconexão, ACK persistido, dedup/outbox e resolução de conflito.
- **OFF-006** — Relatórios consolidados dependentes da conectividade/dados confirmados.
- **OFF-007** — Nunca liberar pedido pago a partir de timeout ou perda de comunicação.
**Aceite do grupo:** E2E perda de rede/reboot/crash, cache versionado, ACK após commit e recuperação de pendências, nenhuma venda incerta liberada.

### 3.40 Planos comerciais e modalidades — One Cloud (F8)
- **PLAN-001** — Planos propostos Essential, Professional e Enterprise com entitlements versionados; composição não congelada.
- **PLAN-002** — Venda de equipamento físico, licença mensal, módulos adicionais, implantação e suporte.
- **PLAN-003** — Integrações personalizadas, parceiros e revendedores.
- **PLAN-004** — White Label, oferta financeira autorizada e franquias avançadas condicionadas a fase de expansão.
**Aceite do grupo:** Fluxos de implantação/contrato/licença demonstráveis e composição de planos parametrizável, aprovação comercial.

### 3.41 Expansão comercial empresarial — One Cloud / Manager (F9)
- **WL-001** — White Label com identidade por empresa/parceiro e isolamento.
- **WL-002** — Gestão avançada de franquias, grupo econômico, padronização e políticas por unidade.
- **WL-003** — Entitlements Enterprise para APIs, IA e suporte personalizado, conforme contrato.
**Aceite do grupo:** Teste multi-marca, multi-unidade, domínios autorizados e políticas de franquia; nenhuma fuga de tenant/segredo.

## 4. Planos sugeridos (validar comercialmente antes de publicar)
| Recurso | Essential | Professional | Enterprise |
|---|---|---|---|
| PDV e autoatendimento | Sim | Sim | Sim |
| Pix e cartão homologados | Sim | Sim | Sim |
| Catálogo, estoque básico e relatórios básicos | Sim | Sim | Sim |
| KDS, gestão financeira, fidelização e promoções avançadas | — | Sim | Sim |
| Múltiplas filiais | — | Sim | Sim |
| API de integração, gestão de franquias, IA, White Label, suporte personalizado | — | — | Sim |
Não amarrar módulo à UI; entitlements versionados no backend. Bloqueio por inadimplência não pode interromper pagamento incerto/estorno, nem eliminar histórico, evidência ou acesso exigido. Plano é hipótese comercial.
## 5. Roadmap e rastreabilidade
| Fase | Entrega | IDs/grupos | Requisitos |
|---|---|---|---:|
| F1 | Fundação local (protótipo já entregue) | Protótipo de referência (ver docs/08) | 0 |
| F2 | Fundação definitiva, identidade, catálogo, dados, APIs e segurança inicial | PLAT, MORG, CAT, STAFF, DEV, API, GUAUTH, GUDATA, GUAUD, INF | 79 |
| F3 | POS/Kiosk, operação, preços e integração simulada | KUI, KSEL, KEND, POS, SHIFT, PRICE, PERI, OFF | 68 |
| F4 | Pagamentos reais homologados e conciliação | PMETH, PAY, PROV, GUFIN | 36 |
| F5 | Kitchen, produção e chamada | KDS | 11 |
| F6 | Gestão, estoque ampliado, financeiro e analytics | INV, INS, FIN, ANA | 36 |
| F7 | Fiscal, segurança e validação pré-piloto | FISC | 9 |
| F8 | SaaS, implantação e lançamento controlado | SAAS, SUP, PLAN | 17 |
| F9 | Expansão comercial e módulos avançados | CASHA, PMEXT, PROVX, BUY, LOY, PERX, EXT, MKT, AI, WL | 61 |
F1 demonstrativa, preservada; F2–F9 não concluídas. F4 pode depender de fornecedor; seguir com simulador e módulos independentes até a barreira, sem declarar integração real. F7 inclui gates transversais e F8 piloto/aceite comercial. F9 é backlog incremental integral, dividir em releases por prioridade aprovada.
## 6. Critérios transversais de entrega
- Cada história vincula IDs; PR/commit e testes citam IDs. Só mudar status após código, teste e evidência de aceite na plataforma/segmento aplicável. Para itens externos, registrar bloqueio e pré-requisitos sem remover ID.
- Regressão dos 11 testes de fundação; testes unitários, contrato, integração Postgres/SQLite, UI/E2E, dispositivos físicos Windows e Android, concorrência, falha e segurança. Ver docs/08 e 09.
- Revisão de escopo por grupo e fase; entregável executável, migrations, lockfiles, documentação, ADRs, relatório de testes, limitações e próximos passos.
- Antes de produção: contratação e homologação TEF/Pin Pad/PSP (unattended quando aplicável); fiscal por segmento/local; avaliação PCI/LGPD e responsabilidades com especialistas; pentest/backup/restore; aceite formal. Não afirmar conformidade automaticamente. Simuladores proibidos em artefatos de produção.
## 7. Decisões e pendências comerciais
- Confirmado: nome Adapter One, Windows/Android, PDV e kiosk, SaaS, pagamento multiprovedor com Pix nas duas modalidades, nenhum ESP32.
- A confirmar: disponibilidade da marca/domínio; modelo exato de Pin Pad e revisão; fornecedor TEF, PSP, tarifas, credenciamento e distribuição; fiscal por segmento/UF/município; valores de planos, funções de expansão, custos e políticas de estorno/retensão; RPO/RTO e requisitos de operação piloto. Em dúvidas com efeito financeiro ou regulatório, pedir autorização antes de implementar em produção.
## 8. Documentos de implementação
AGENTS.md é obrigatório para o Codex. README.md explica como executar a fundação e iniciar F2. docs/01–08 detalham arquitetura, pagamento, periféricos, dados, frontend, segurança, roadmap e validação; docs/09-aceite-rastreabilidade.md detalha testes e governança; docs/10-modulos-expansao.md detalha integrações, IA, fidelização, finanças, fiscal, SaaS e evolução. BACKLOG.json é a lista estruturada dos mesmos IDs. Nenhum documento local pode reduzir requisitos do DMR silenciosamente.
