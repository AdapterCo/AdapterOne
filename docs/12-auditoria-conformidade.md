# Adapter One — auditoria de conformidade (2026-12-24)

**Situação em 2026-12-24, depois das correções listadas em "Defeitos encontrados".** Antes delas: 61 implementados, 77 parciais,
5 a corrigir, 142 a desenvolver e 32 dependentes de terceiros.

Compara o sistema no commit `1e47382` com o prompt de evolução do proprietário, o AGENTS.md, o DOCUMENTO-MESTRE.md e docs/01–11.
O BACKLOG.json traz o mesmo status por requisito, com as evidências.

**Base:** leitura do código e da documentação e testes repetidos no mesmo dia: API 129/129, terminal 44/44 (`flutter analyze` sem
problemas), painel 2/2, fundação 11/11, contracts 7/7, payment-adapters 5/5, peripheral-adapters 4/4, simulador 3/3.
**Não verificado:** VPS, resultado do CI no GitHub, leitores, impressoras, Pin Pad e totem físico.

## Resumo dos 317 requisitos

"Implementado" quer dizer pronto e testado localmente, com simulador quando envolve pagamento. Não é aceite comercial (docs/09).

| Fase | Implementado | Parcial | A desenvolver | Depende de terceiros | Total |
|---|---:|---:|---:|---:|---:|
| F2 | 20 | 43 | 13 | 3 | 79 |
| F3 | 33 | 22 | 11 | 2 | 68 |
| F4 | 8 | 9 | 9 | 10 | 36 |
| F5 | 0 | 0 | 11 | 0 | 11 |
| F6 | 1 | 5 | 29 | 1 | 36 |
| F7 | 0 | 0 | 2 | 7 | 9 |
| F8 | 0 | 1 | 16 | 0 | 17 |
| F9 | 0 | 1 | 51 | 9 | 61 |
| **Total** | **62** | **81** | **142** | **32** | **317** |

## Prompt do proprietário, seção por seção

| Seção | Conforme | Fora |
|---|---|---|
| 1. Análise | Documentos presentes e 317 IDs intactos; `BACKLOG-ADAPTER-ONE-REFERENCIA.json` não existe, então não há o que reconciliar | — |
| 2. Marca | Painel, textos do app, contratos e documentação usam Adapter One | Nome interno do produto no Windows (dá nome à pasta da ativação) e identificador do app Android: exigem migração |
| 3. Frontend | Cores oficiais no painel e no app; One Manager, One POS e One Kiosk com telas reais; carregamento, erro e vazio | One Cloud, One Kitchen e painel de chamada não existem; ver divergências do design system abaixo |
| 4. Requisitos | Nenhum ID removido ou renumerado | Corrigido: o BACKLOG.json agora tem status e evidência por requisito |
| 5. Segurança e pagamentos | Ver "Regras de segurança" | Conta recebedora e estorno |
| 6. Execução | Código, testes, ADRs e documentação por entrega; sem mexer em produção | Itens da F3 foram entregues com a F2 ainda aberta; não houve relatório de fechamento de fase |

## Regras de segurança (AGENTS.md)

| Regra | Situação |
|---|---|
| Dinheiro em centavos inteiros; total calculado no servidor | Conforme |
| Isolamento entre empresas no banco (RLS, FK composta, testes cruzados) | Conforme |
| Idempotência; pagamento incerto bloqueia nova cobrança | Conforme, com simulador |
| Sem aprovação manual de pagamento | Conforme |
| Simulador proibido em produção | Conforme |
| Nenhum dado sensível de cartão | Conforme |
| Sem integração financeira inventada | Conforme |
| Sem ESP32, MQTT, GPIO ou firmware | Conforme |
| Offline não vende | Conforme |
| Migrations imutáveis, auditoria sem alteração | Conforme |
| Estorno como entidade própria | Fora: não existe |
| Credenciamento por empresa, loja, terminal e conta | Fora: não existe |
| SQLite local | Fora: o app usa arquivo assinado e armazenamento seguro, sem ADR que registre a troca |
| Fotos em armazenamento S3 | Fora, com decisão registrada na ADR 0022 |
| Atualização por WebSocket/SSE | Fora: o app e o painel consultam o servidor |
| SAST, DAST, SBOM, pentest, ensaio de restauração | Fora |

## Defeitos encontrados

| Defeito | Situação |
|---|---|
| O teste do app no CI usava `apps/totem`, pasta fora do repositório | Corrigido; falta conferir a execução no GitHub |
| Receita do dia somava só os últimos 200 pedidos e virava o dia às 21:00 de Brasília | Corrigido |
| Incidentes nunca eram encerrados | Corrigido (ADR 0031) |
| Eventos de pedido (outbox) são gravados, mas nada os consome | Aberto: o primeiro consumidor será o One Kitchen (F5) |
| No totem, 90 s só digitando apagavam o carrinho | Corrigido |
| A versão de publicação do Android é assinada com a chave de depuração | Aberto: depende de uma chave guardada pelo proprietário |
| Texto cinza e contorno de foco com contraste baixo | Corrigido no painel e no app; o restante da WCAG não foi testado |
| O PROGRESSO dizia que a implantação não tinha sido feita | Corrigido |

## Divergências do design system (docs/05-frontend.md)

- **Manager:** menu em grupos, barra superior, seletor de loja e gaveta no celular entregues em 2026-12-24 (ADR 0032). Faltam busca e
  alertas na barra superior.
- **Visão geral:** sem período, gráfico de vendas, divisão por meio de pagamento e alerta de estoque baixo.
- **Listas:** Pedidos tem filtros, páginas e detalhe desde 2026-12-24 (ADR 0033); as outras listas continuam sem busca e sem paginação.
- **Confirmações:** usam a janela padrão do navegador, sem mostrar valor e consequência em diálogo próprio.
- **Kiosk:** mostra selos técnicos ("ONLINE", "PERIFÉRICOS PENDENTES") ao consumidor; não usa o fundo próprio do Kiosk; sem tema da loja,
  mídia ou idioma.
- **Componentes:** sem catálogo de componentes (Storybook/Widgetbook) e nomes de cor antigos ainda em uso.
- **Verificação visual:** não feita nas resoluções exigidas, com zoom de 200% nem em 320 px.

## Requisitos, um a um

### PLAT — Plataforma, escopo e configuração (F2)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| PLAT-001 | SaaS multiempresa com isolamento de dados, configuração e credenciais por empresa. | Parcial | Dados isolados por empresa; ainda não há conta/credencial de pagamento por empresa |
| PLAT-002 | Cadastro, administração e personalização individual de filiais, franquias e redes. | Parcial | Lojas existem; franquias e redes não |
| PLAT-003 | Habilitação de módulos por empresa, filial e plano, validada no backend. | A desenvolver | Sem módulos ou planos no servidor |
| PLAT-004 | Modos operacionais Kiosk (autoatendimento cliente sem login pessoal) e POS (funcionário identificado), com catálogo, pedido, estoque e pagamento unificados. | Implementado | Totem e caixa compartilham catálogo, pedido e estoque |
| PLAT-005 | Atendimento a fast-food, supermercados, cafeterias, padarias, lojas, sorveterias, açougues, conveniências, distribuidoras, bares, pizzarias, restaurantes, barbearias, estacionamentos e serviços. | Parcial | Atende alimentação e varejo simples; sem serviços, peso ou agenda |
| PLAT-006 | Farmácias e segmentos regulados somente após validação de restrições específicas. | Depende de terceiros | Exige validação do segmento |
| PLAT-007 | Identidade visual original Adapter One; temas por cliente, sem copiar marcas concorrentes. | Parcial | Identidade própria aplicada; sem tema por cliente |
| PLAT-008 | Aplicações Flutter Windows e Android, com painel Next.js e API NestJS. | Implementado | Windows e Android em versão de teste, painel e API |
| PLAT-009 | Recebimento financeiro direto no estabelecimento, não custódia Adapter Co; mensalidade SaaS independente das vendas. | Depende de terceiros | Depende do credenciamento com o provedor |
| PLAT-010 | Configuração multiunidade, configurações por canal e regras específicas de segmento. | Parcial | Horário, preço e canal por loja; sem regras por segmento |
| PLAT-011 | Suporte PT-BR, internacionalização futura, valores BRL em centavos inteiros, data UTC e apresentação no fuso da filial. | Parcial | O dia segue o fuso da loja; no painel, só Pedidos mostra o horário no fuso dela, o resto usa o de Brasília |
| PLAT-012 | Nenhum ESP32, MQTT, GPIO, relé, sensor de máquina ou firmware de acionamento. | Implementado | Nenhum uso no código |

### KUI — Kiosk: interface e experiência (F3)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| KUI-001 | Tela de boas-vindas e início de atendimento. | Implementado | Tela inicial |
| KUI-002 | Modo de atração com imagens e vídeos durante inatividade. | Parcial | Tela inicial sem imagens nem vídeos |
| KUI-003 | Personalização visual com marca do estabelecimento e temas personalizados. | A desenvolver | Só o nome da empresa muda |
| KUI-004 | Orientação vertical e horizontal, responsividade e touch. | Parcial | Layout se adapta; não testado em 1080x1920 nem em totem físico |
| KUI-005 | Seleção de idioma e acessibilidade. | Parcial | Aumento de texto; sem outros idiomas |
| KUI-006 | Navegação por categorias e busca de produtos. | Implementado |  |
| KUI-007 | Produtos em destaque, mais vendidos e em promoção. | Implementado |  |
| KUI-008 | Sugestão de produtos adicionais e recomendações de combos. | Implementado |  |
| KUI-009 | Modo de acessibilidade, aumento de texto, contraste, foco e instruções visuais. | Parcial | Texto maior e leitor de tela; sem alto contraste |

### KSEL — Kiosk: seleção e personalização (F3)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| KSEL-001 | Adicionar e remover itens do carrinho. | Implementado |  |
| KSEL-002 | Alterar quantidades. | Implementado |  |
| KSEL-003 | Selecionar variações, tamanhos e sabores. | Implementado | Cada variação é um cartão; não conferido em aparelho |
| KSEL-004 | Adicionar e remover ingredientes autorizados. | Implementado |  |
| KSEL-005 | Informar observações por item/pedido. | Implementado |  |
| KSEL-006 | Montar combos personalizados com regras de componentes e limites. | Implementado |  |
| KSEL-007 | Exibir informações nutricionais cadastradas, sem inferir dados. | Implementado |  |
| KSEL-008 | Exibir alergênicos cadastrados e destacar avisos reais. | Implementado |  |
| KSEL-009 | Exibir disponibilidade em tempo real e bloquear indisponíveis. | Parcial | Servidor bloqueia na hora; a tela pode levar até 5 min |

### KEND — Kiosk: conclusão (F3)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| KEND-001 | Revisar carrinho e total calculado pelo servidor. | Implementado |  |
| KEND-002 | Aplicar cupons válidos. | Implementado |  |
| KEND-003 | Identificar cliente opcionalmente; não obrigar cadastro para compra comum. | A desenvolver |  |
| KEND-004 | Selecionar consumo no local ou retirada. | Implementado |  |
| KEND-005 | Selecionar forma de pagamento disponível. | Implementado | Lista vem do servidor |
| KEND-006 | Pagar no Pin Pad ou Pix via integração habilitada e homologada (simulação antes da F4). | Depende de terceiros | Só simulador |
| KEND-007 | Acompanhar status financeiro real, sem sucesso prematuro. | Implementado |  |
| KEND-008 | Exibir número de atendimento e QR Code do pedido (não QR de pagamento). | Parcial | Mostra o número; sem QR do pedido |
| KEND-009 | Gerar comprovante digital, imprimir ou oferecer segunda via autorizada. | A desenvolver |  |
| KEND-010 | Encaminhar pedido confirmado à produção/entrega automaticamente. | Parcial | Evento de pedido pago é gravado, mas nada o consome |
| KEND-011 | Reinicializar sessão com segurança após confirmação, entrega de comprovante ou conclusão segura; não abandonar pagamento pendente. | Implementado |  |

### POS — PDV: operação de venda (F3)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| POS-001 | Login individual de operador e seleção autorizada de filial/turno. | Parcial | Login individual; a loja é fixa pelo equipamento |
| POS-002 | Abrir e fechar turno. | Implementado |  |
| POS-003 | Selecionar produtos/serviços por catálogo, nome, SKU, código interno ou código de barras. | Implementado |  |
| POS-004 | Leitura de código de barras com scanner. | Parcial | Funciona por teclado; sem teste com leitor físico |
| POS-005 | Carrinho, quantidades, adicionar/remover/cancelar itens. | Implementado |  |
| POS-006 | Descontos por produto e pedido, acréscimos autorizados, promoções e cupons. | Parcial | Promoções e cupons; sem desconto ou acréscimo manual autorizado |
| POS-007 | Selecionar cliente opcional. | A desenvolver |  |
| POS-008 | Suspender venda e recuperar venda suspensa, sem suspender pagamento incerto. | Implementado |  |
| POS-009 | Cancelar pedidos conforme estado. | Parcial | Cancela só antes do pagamento |
| POS-010 | Devoluções e trocas com vínculo ao pedido original, autorização, estoque, financeiro e fiscal quando aplicáveis. | A desenvolver |  |
| POS-011 | Emitir segunda via autorizada. | A desenvolver |  |
| POS-012 | Consultar vendas anteriores conforme permissão. | Implementado | Só as próprias vendas |
| POS-013 | Atalhos de teclado e interface touch. | Implementado |  |

### SHIFT — PDV: turno e caixa (F3)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| SHIFT-001 | Registrar abertura, encerramento e operador responsável. | Implementado |  |
| SHIFT-002 | Resumo de vendas por turno e totalização por forma de pagamento. | Implementado |  |
| SHIFT-003 | Conferência de divergências e histórico de operadores. | Parcial | Lista de turnos; sem conferência de divergências |
| SHIFT-004 | Supervisor aprova descontos, cancelamentos e estornos conforme políticas. | A desenvolver |  |
| SHIFT-005 | Limites operacionais por funcionário. | A desenvolver |  |

### CASHA — Dinheiro físico e caixa ampliado (F9)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| CASHA-001 | Receber dinheiro físico, registrar troco e movimentação autorizada. | A desenvolver |  |
| CASHA-002 | Sangria e suprimento com motivo, operador, supervisão e registro. | A desenvolver |  |
| CASHA-003 | Reconciliação de caixa físico e abertura de gaveta autorizada por venda ou operação administrativa. | A desenvolver |  |

### PMETH — Pagamentos: métodos iniciais (F4)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| PMETH-001 | Cartão de crédito e débito. | Depende de terceiros | Só simulador |
| PMETH-002 | Aproximação NFC como capacidade do cartão e do Pin Pad, não meio financeiro distinto. | Depende de terceiros |  |
| PMETH-003 | Pix via TEF e Pix direto via API bancária ou PSP (dois adapters conforme contratos). | Depende de terceiros |  |
| PMETH-004 | Exibir métodos disponíveis por terminal/conta, desabilitar indisponíveis. | Parcial | Métodos por ambiente, não por terminal ou conta |

### PMEXT — Pagamentos: métodos ampliados (F9)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| PMEXT-001 | Parcelamento quando autorizado e com valor/condições confirmados. | Depende de terceiros |  |
| PMEXT-002 | Pagamento combinado e múltiplos meios por pedido. | A desenvolver |  |
| PMEXT-003 | Pagamento parcial, saldo restante, reserva, expiração e compensação sem liberar pedido incompleto. | A desenvolver |  |
| PMEXT-004 | Vouchers conforme suporte e contrato do fornecedor. | Depende de terceiros |  |

### PAY — Pagamentos: transações e conciliação (F4)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| PAY-001 | Criar intenção de pagamento com identificador único, ordem, valor, moeda, filial, terminal e conta. | Parcial | Falta a conta recebedora |
| PAY-002 | Associar cada tentativa ao pedido e preservar histórico. | Implementado |  |
| PAY-003 | Consultar status financeiro e recuperar transação por referência conforme contrato. | Parcial | Só com simulador |
| PAY-004 | Confirmar pagamento e distinguir autorização/confirmado quando exigido. | Parcial | Estados prontos; só com simulador |
| PAY-005 | Cancelar pagamento conforme estado e protocolo. | A desenvolver |  |
| PAY-006 | Estorno total e estorno parcial quando suportado, com aprovação e motivo. | A desenvolver |  |
| PAY-007 | Desfazimento conforme TEF; distinguir cancelamento, reversão e estorno. | A desenvolver | Estados previstos, sem operação |
| PAY-008 | Tratar recusado e indeterminado; bloquear repetição quando incerto. | Implementado |  |
| PAY-009 | Recuperar após falha de rede, crash e reinicialização. | Implementado |  |
| PAY-010 | Tratar Pix tardio após expiração, valor divergente e duplicado como exceções. | Parcial | Pagamento tardio vira incidente; valor divergente não é tratado |
| PAY-011 | Prevenir cobranças duplicadas, com idempotência e persistência antes do efeito externo. | Implementado |  |
| PAY-012 | Registrar referências financeiras autorizadas, códigos sanitizados e comprovação. | Parcial | Referências guardadas; sem comprovante real |
| PAY-013 | Emitir comprovante/segunda via sem dados sensíveis. | A desenvolver |  |
| PAY-014 | Conciliação financeira com dados autorizados do provedor. | Depende de terceiros |  |
| PAY-015 | Registrar valor bruto, taxas, líquido, data e previsões quando provedor fornecer. | Depende de terceiros |  |
| PAY-016 | Identificar divergências, fila de incidentes e resolução autorizada. | Parcial | Incidentes se encerram pela resposta do provedor ou com anotação; valor divergente não é detectado |
| PAY-017 | Gestão de contestações e chargebacks conforme informação do fornecedor. | Depende de terceiros |  |

### PROV — Pagamentos: fornecedores e credenciamento (F4)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| PROV-001 | PayGo primeira integração candidata; verificar SDK, autorização comercial, homologação e unattended. | Depende de terceiros | Falta kit, contrato e homologação |
| PROV-002 | Gertec PPC930 USB modelo de referência candidato; validar SKU/firmware e plataforma. | Depende de terceiros | Falta equipamento e homologação |
| PROV-003 | Mapear estabelecimento/credenciamento, empresa, filial, conta, adquirente e terminal. | A desenvolver |  |
| PROV-004 | Seleção de fornecedor por empresa/filial/terminal conforme capacidades e contratos. | A desenvolver | Um provedor por ambiente |
| PROV-005 | Configuração de estabelecimentos comerciais, vinculação de terminais e credenciais protegidas. | A desenvolver |  |
| PROV-006 | Recebimento direto do cliente na conta contratada; validação de recebedor. | Depende de terceiros |  |
| PROV-007 | Suporte a múltiplos provedores via contrato extensível; sem dependência do Mercado Pago. | Parcial | Contrato extensível pronto; nenhum provedor real |

### PROVX — Pagamentos: provedores adicionais (F9)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| PROVX-001 | SiTef e Cappta candidatos, além de outros TEFs, bancos e instituições de pagamento conforme contratos. | Depende de terceiros |  |
| PROVX-002 | Split de pagamentos/comissionamento por parceiro financeiro autorizado, sem custódia pela Adapter Co e somente após aprovação específica. | Depende de terceiros |  |

### KDS — Cozinha, produção e expedição (F5)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| KDS-001 | Receber automaticamente pedidos confirmados e evitar fila duplicada. | A desenvolver |  |
| KDS-002 | Fila de preparo com número do pedido, hora de recebimento e tempo de espera. | A desenvolver |  |
| KDS-003 | Ordenação por prioridade autorizada. | A desenvolver |  |
| KDS-004 | Exibir produtos, complementos e observações. | A desenvolver |  |
| KDS-005 | Controle de itens preparados e de pedidos completos. | A desenvolver |  |
| KDS-006 | Pedidos atrasados, alertas visuais e sonoros. | A desenvolver |  |
| KDS-007 | Reimpressão de pedidos e histórico de produção. | A desenvolver |  |
| KDS-008 | Estações configuráveis: cozinha, chapa, fritadeira, bebidas, sobremesas, embalagem e expedição. | A desenvolver |  |
| KDS-009 | Encaminhar linhas de pedido por estação e sincronizar conclusão. | A desenvolver |  |
| KDS-010 | Transições recebido, em preparação, pronto para retirada e entregue, com timestamp e histórico. | A desenvolver |  |
| KDS-011 | Painel de chamada: pedidos em preparação, prontos, número, chamada sonora, tema, TV e atualização em tempo real. | A desenvolver |  |

### MORG — Administração: empresas e filiais (F2)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| MORG-001 | Cadastro de empresas, CNPJ, dados comerciais e endereços. | Implementado |  |
| MORG-002 | Configurações operacionais e horários de funcionamento. | Parcial | Horários; sem feriados |
| MORG-003 | Cadastro de filiais, múltiplas unidades e franquias. | Parcial | Várias lojas; sem franquias nem desativação |
| MORG-004 | Configuração individual por unidade, disponibilidade e política operacional. | Parcial | Horário, preço e estoque por loja; sem política operacional |
| MORG-005 | Gestão de canais, estabelecimentos, terminais e vínculos. | Parcial | Lojas e terminais; sem estabelecimentos de pagamento |

### CAT — Cadastro de produtos e serviços (F2)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| CAT-001 | Cadastro de produtos e serviços. | Parcial | Produtos e combos; sem o tipo serviço |
| CAT-002 | Categorias, subcategorias e marcas. | Parcial | Só categorias |
| CAT-003 | SKU, código de barras e código interno. | Parcial | SKU e código de barras; sem código interno separado |
| CAT-004 | Importação em lote e exportação de produtos, com pré-validação, relatório de erros e auditoria. | Implementado | CSV |
| CAT-005 | Fotos, descrições e unidade de medida. | Parcial | Falta unidade de medida |
| CAT-006 | Custo, preço de venda e margem de lucro. | Parcial | Só preço de venda |
| CAT-007 | Variantes de produtos e grade de tamanhos e cores. | Parcial | Variações; sem grade de tamanho e cor |
| CAT-008 | Kits, combos, regras de composição e adicionais. | Implementado |  |
| CAT-009 | Ficha técnica e produtos relacionados. | Parcial | Produtos relacionados; sem ficha técnica |
| CAT-010 | Ativação/desativação sem apagar histórico. | Implementado |  |
| CAT-011 | Disponibilidade por horário, filial e canal. | Implementado |  |

### PRICE — Gestão de preços e ofertas (F3)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| PRICE-001 | Tabelas de preço por filial e canal. | Parcial | Preço por loja; não por canal |
| PRICE-002 | Preços promocionais e agendamento de alterações. | Implementado |  |
| PRICE-003 | Descontos por quantidade e progressivos. | Implementado |  |
| PRICE-004 | Regras de promoção e histórico de alterações com aprovação de mudança de preço. | Parcial | Regras prontas; sem aprovação de mudança |
| PRICE-005 | Cupons percentuais ou em valor fixo. | Implementado |  |
| PRICE-006 | Compre X e leve Y, combos promocionais. | Implementado |  |
| PRICE-007 | Happy hour e promoções por horário. | Implementado |  |
| PRICE-008 | Campanhas sazonais. | Parcial | Dá para usar promoções com data; sem campanha |
| PRICE-009 | Limites de uso, início/fim, elegibilidade e exclusividade para autoatendimento. | Parcial | Falta limite por cliente |
| PRICE-010 | Regras de acumulação, precedência e prevenção de manipulação com cálculo autoritativo. | Parcial | Ordem fixa no código |

### INV — Estoque básico e avançado (F6)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| INV-001 | Estoque por produto e filial, múltiplos depósitos. | Parcial | Por loja; sem depósitos |
| INV-002 | Entradas e saídas de mercadorias. | Parcial | Só ajuste com motivo |
| INV-003 | Reserva durante venda, baixa automática confirmada e liberação segura das canceladas. | Implementado |  |
| INV-004 | Transferência entre filiais/depósitos com origem e destino. | A desenvolver |  |
| INV-005 | Inventário físico, ajustes autorizados e histórico de movimentações. | Parcial | Movimentos gravados, sem tela nem inventário |
| INV-006 | Estoque mínimo/máximo e alertas de ruptura/excesso. | A desenvolver |  |
| INV-007 | Controle de lotes e validade. | A desenvolver |  |
| INV-008 | Registro de perdas, avarias e desperdícios. | A desenvolver |  |
| INV-009 | Custo médio de estoque e trilha de movimentações. | Parcial | Trilha gravada; sem custo médio |

### INS — Insumos e produção (F6)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| INS-001 | Cadastro de matérias-primas. | A desenvolver |  |
| INS-002 | Ficha técnica de produtos e versões. | A desenvolver |  |
| INS-003 | Consumo automático de ingredientes, com conversão de unidades. | A desenvolver |  |
| INS-004 | Cálculo de custo de produção. | A desenvolver |  |
| INS-005 | Controle de rendimento e disponibilidade estimada conforme insumos. | A desenvolver |  |

### BUY — Compras e fornecedores (F9)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| BUY-001 | Cadastro de fornecedores. | A desenvolver |  |
| BUY-002 | Solicitações e ordens de compra. | A desenvolver |  |
| BUY-003 | Recebimento de mercadorias e conferência. | A desenvolver |  |
| BUY-004 | Importação de documentos de entrada conforme suporte fiscal. | A desenvolver |  |
| BUY-005 | Histórico de compras, sugestões de reposição e comparação de custos. | A desenvolver |  |
| BUY-006 | Relatórios por fornecedor. | A desenvolver |  |

### FIN — Gestão financeira empresarial (F6)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| FIN-001 | Fluxo de caixa. | A desenvolver |  |
| FIN-002 | Contas a pagar e receber. | A desenvolver |  |
| FIN-003 | Cadastro de despesas, receitas operacionais e despesas recorrentes. | A desenvolver |  |
| FIN-004 | Calendário financeiro e controle de vencimentos. | A desenvolver |  |
| FIN-005 | Centros de custo e categorias financeiras. | A desenvolver |  |
| FIN-006 | Faturamento bruto/líquido, taxas das adquirentes e estornos. | A desenvolver |  |
| FIN-007 | Controle de recebíveis: previsto versus efetivamente recebido. | A desenvolver |  |
| FIN-008 | Conciliação bancária, cartões e Pix. | Depende de terceiros |  |
| FIN-009 | Demonstrativo gerencial de resultados. | A desenvolver |  |
| FIN-010 | Margem de contribuição e rentabilidade por produto/filial. | A desenvolver |  |

### FISC — Fiscal (F7)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| FISC-001 | Cadastro fiscal de produtos: NCM, CFOP, CST, CSOSN e CEST quando aplicável. | A desenvolver |  |
| FISC-002 | Configuração tributária por empresa e certificados digitais protegidos. | A desenvolver |  |
| FISC-003 | Integração com emissores fiscais contratados. | Depende de terceiros |  |
| FISC-004 | Emissão de NFC-e, NF-e e NFS-e conforme atividade, UF, município e habilitação. | Depende de terceiros |  |
| FISC-005 | Consulta e cancelamento de documentos conforme regras do emissor. | Depende de terceiros |  |
| FISC-006 | Contingência fiscal quando aplicável e homologada. | Depende de terceiros |  |
| FISC-007 | Armazenamento seguro de XML, exportação e envio ao consumidor. | Depende de terceiros |  |
| FISC-008 | Emissão de segunda via e integração contábil. | Depende de terceiros |  |
| FISC-009 | Alertas de falhas fiscais, retentativa idempotente e atualização de regras. | Depende de terceiros |  |

### STAFF — Funcionários e perfis (F2)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| STAFF-001 | Cadastro de colaboradores, operadores, gerentes, supervisores e administradores. | Implementado |  |
| STAFF-002 | Associação a uma ou mais filiais, cargos, horários e turnos. | Parcial | Operador por loja; sem cargo, horário ou acesso por loja no painel |
| STAFF-003 | Ativar/bloquear usuários e revogar sessões. | Implementado |  |
| STAFF-004 | Perfis proprietário, gerente, supervisor, operador, cozinha, estoquista, financeiro, contador e auditor. | Parcial | Proprietário, gerente, supervisor e operador |
| STAFF-005 | Perfis personalizados com permissões específicas e escopo por empresa/filial/terminal. | A desenvolver |  |

### LOY — Clientes e fidelização (F9)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| LOY-001 | Cadastro opcional de consumidores e histórico de compras. | A desenvolver |  |
| LOY-002 | Identificação por CPF ou telefone apenas quando necessária e autorizada. | A desenvolver |  |
| LOY-003 | Preferências de consumo com finalidade e base de tratamento adequadas. | A desenvolver |  |
| LOY-004 | Programa de pontos, regras de crédito/débito, expiração e extrato. | A desenvolver |  |
| LOY-005 | Cashback promocional, não custódia ou saldo financeiro sem validação específica. | A desenvolver |  |
| LOY-006 | Cupons personalizados e cartão fidelidade digital. | A desenvolver |  |
| LOY-007 | Recompensas, níveis de fidelidade e central de benefícios. | A desenvolver |  |
| LOY-008 | Campanhas de aniversário, segmentação, clientes recorrentes e inativos. | A desenvolver |  |
| LOY-009 | Avaliação de atendimento e pesquisas de satisfação. | A desenvolver |  |
| LOY-010 | Envio de ofertas autorizado, preferências e descadastro. | A desenvolver |  |

### ANA — Analytics e relatórios (F6)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| ANA-001 | Dashboard: faturamento, pedidos, ticket médio e margem bruta. | Parcial | Faturamento, pedidos e ticket médio do dia; sem margem |
| ANA-002 | Vendas por dia/semana/mês/ano e intervalo de horário. | A desenvolver |  |
| ANA-003 | Vendas por filial, terminal, operador, categoria, produto, forma de pagamento, provedor TEF e canal. | A desenvolver |  |
| ANA-004 | Comparação PDV e autoatendimento. | A desenvolver |  |
| ANA-005 | Produtos mais e menos vendidos e desempenho de promoções. | A desenvolver |  |
| ANA-006 | Horários de maior movimento. | A desenvolver |  |
| ANA-007 | Taxa de abandono de carrinho e taxa de conversão de autoatendimento. | A desenvolver |  |
| ANA-008 | Taxa de aprovação de pagamentos e cancelamentos. | A desenvolver |  |
| ANA-009 | Tempo médio de preparo e atendimento. | A desenvolver |  |
| ANA-010 | Margens de lucro e indicadores de estoque. | A desenvolver |  |
| ANA-011 | Exportação Excel, CSV e PDF com escopo, período e fuso. | A desenvolver |  |
| ANA-012 | Envio programado de relatórios autorizados. | A desenvolver |  |

### DEV — Gestão de terminais e dispositivos (F2)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| DEV-001 | Cadastro de equipamentos, identificação única, nome e localização. | Parcial | Sem localização |
| DEV-002 | Vincular empresa/filial e configurar modo POS ou Kiosk. | Implementado |  |
| DEV-003 | Ativação por código temporário, único e revogável. | Parcial | Código único de 30 min; não dá para cancelar antes |
| DEV-004 | Registro de versões, online/offline com última comunicação e monitoramento remoto. | Implementado |  |
| DEV-005 | Configurar interface e periféricos. | A desenvolver |  |
| DEV-006 | Publicar catálogos, snapshots versionados e configuração entre sessões seguras. | Parcial | Catálogo versionado e assinado; configuração sem versão |
| DEV-007 | Atualizações remotas assinadas e agendadas sem interromper pagamentos. | A desenvolver |  |
| DEV-008 | Modo manutenção e bloqueio remoto autorizado. | Implementado |  |
| DEV-009 | Revogar credenciais e restringir comandos remotos. | Implementado |  |
| DEV-010 | Histórico de disponibilidade, diagnóstico de conectividade e armazenamento. | A desenvolver |  |
| DEV-011 | Monitorar falhas e recuperar após reinicialização. | Parcial | Recupera pedido aberto ao reiniciar; não monitora falhas |
| DEV-012 | Modo kiosk com acesso restrito ao sistema operacional e saída autenticada. | A desenvolver | O sistema operacional do totem não é bloqueado |

### PERI — Periféricos iniciais (F3)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| PERI-001 | Pin Pad Gertec PPC930 via TEF homologado, ativação real somente F4. | Depende de terceiros |  |
| PERI-002 | Leitor de código de barras via USB HID; validar hardware e sufixo Enter. | Parcial | Sem teste com leitor físico |
| PERI-003 | Impressora térmica, comprovante, spool idempotente, segunda via e falhas. | A desenvolver |  |
| PERI-004 | Impressoras de cozinha e monitores KDS, quando habilitados (F5). | A desenvolver |  |

### PERX — Periféricos adicionais (F9)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| PERX-001 | Balança comercial, quantidade/peso e integração conforme requisitos aplicáveis. | A desenvolver |  |
| PERX-002 | Gaveta de dinheiro vinculada às operações de caixa autorizadas. | A desenvolver |  |
| PERX-003 | Display do cliente e telas secundárias. | A desenvolver |  |
| PERX-004 | Impressora de etiquetas. | A desenvolver |  |
| PERX-005 | Leitor QR Code e leitores NFC para funções permitidas, nunca dados de cartão. | A desenvolver |  |

### API — Integrações: plataforma (F2)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| API-001 | API REST documentada, OpenAPI e versionamento. | Implementado |  |
| API-002 | Webhooks e chaves de integração com escopo e permissões. | A desenvolver |  |
| API-003 | Importação/exportação de dados autorizados. | Parcial | Só catálogo em CSV |
| API-004 | Eventos de venda, pagamento, estoque e produção. | Parcial | Eventos de pedido gravados, sem entrega |
| API-005 | Monitoramento, logs sanitizados, fila de falhas e retentativas controladas. | Parcial | Logs reduzidos; sem fila de falhas |
| API-006 | Ambiente sandbox/teste separado, documentação para desenvolvedores. | A desenvolver |  |

### EXT — Integrações externas por adapter (F9)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| EXT-001 | Plataformas de e-commerce e ERPs. | Depende de terceiros |  |
| EXT-002 | Sistemas contábeis e emissores fiscais. | Depende de terceiros |  |
| EXT-003 | Bancos e PSPs (primeira integração real F4). | Depende de terceiros |  |
| EXT-004 | WhatsApp e e-mail. | Depende de terceiros |  |
| EXT-005 | Plataformas de delivery e sistemas de reservas. | Depende de terceiros |  |
| EXT-006 | Sincronização de catálogos externos com idempotência, origem e resolução de conflitos. | A desenvolver |  |

### MKT — Marketing e canais digitais (F9)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| MKT-001 | Gerenciamento de banners, campanhas nos terminais e vídeos em inatividade. | A desenvolver |  |
| MKT-002 | Cardápio digital e acesso por QR Code. | A desenvolver |  |
| MKT-003 | Pedidos pelo celular e pedidos antecipados. | A desenvolver |  |
| MKT-004 | Agendamento de retirada. | A desenvolver |  |
| MKT-005 | Loja virtual simplificada. | A desenvolver |  |
| MKT-006 | Notificações de pedido pronto, inclusive WhatsApp quando autorizado. | A desenvolver |  |
| MKT-007 | Campanhas de recuperação de clientes. | A desenvolver |  |
| MKT-008 | Gerenciamento de cupons e campanhas, desempenho e personalização por filial. | Parcial | Cupons; sem campanhas nem desempenho |
| MKT-009 | Evolução omnichannel com catálogo/preço/estoque/pedido compartilhados. | A desenvolver |  |

### AI — Inteligência artificial (F9)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| AI-001 | Assistente virtual para consumidores. | A desenvolver |  |
| AI-002 | Sugestão de produtos, complementos e combos. | A desenvolver |  |
| AI-003 | Assistente de gestão para empresários. | A desenvolver |  |
| AI-004 | Consulta autorizada de relatórios em linguagem natural. | A desenvolver |  |
| AI-005 | Identificação de tendências e previsão de demanda. | A desenvolver |  |
| AI-006 | Sugestão de reposição e identificação de desperdícios. | A desenvolver |  |
| AI-007 | Identificação de anomalias financeiras para revisão humana. | A desenvolver |  |
| AI-008 | Sugestão de campanhas promocionais. | A desenvolver |  |
| AI-009 | Geração de rascunhos de descrição de produto com revisão. | A desenvolver |  |
| AI-010 | Resumos automáticos de desempenho. | A desenvolver |  |
| AI-011 | Atendimento automatizado pelo WhatsApp com consentimento e limites. | A desenvolver |  |
| AI-012 | Alertas inteligentes de problemas operacionais. | A desenvolver |  |
| AI-013 | Sem capacidade de aprovar pagamentos, alterar preços, realizar estornos ou movimentar finanças autonomamente; controle humano e escopo autorizado. | A desenvolver | Regra a aplicar quando houver IA |

### GUAUTH — Segurança de identidade e acesso (F2)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| GUAUTH-001 | MFA administrativo e operações sensíveis; autenticação madura. | Parcial | MFA no login; sem nova confirmação em operações sensíveis |
| GUAUTH-002 | RBAC por função e ABAC contextual. | Parcial | Perfis; sem regras por contexto |
| GUAUTH-003 | Isolamento multiempresa obrigatório, RLS e autorização por objeto/ação. | Implementado |  |
| GUAUTH-004 | Permissões por filial e terminal. | Parcial | Terminal e operador por loja; painel vê todas |
| GUAUTH-005 | Sessões revogáveis, expiração e tokens de curta duração. | Implementado |  |
| GUAUTH-006 | Bloqueio de tentativas suspeitas e rate limiting. | Parcial | Bloqueio de conta gravado no banco; limite de tentativas só em memória |
| GUAUTH-007 | Rotação de credenciais. | Parcial | Senha e autenticador; chaves e credenciais de terminal não |
| GUAUTH-008 | Acesso técnico temporário autorizado e auditado. | A desenvolver |  |
| GUAUTH-009 | Revogação de dispositivos. | Implementado |  |

### GUFIN — Proteção financeira (F4)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| GUFIN-001 | Valores calculados no backend e snapshots autoritativos. | Implementado |  |
| GUFIN-002 | Idempotência de pedidos e pagamentos. | Implementado |  |
| GUFIN-003 | Proteção contra replay e validação de webhooks. | Depende de terceiros | Sem webhook até haver provedor |
| GUFIN-004 | Validação de conta recebedora, terminal e estabelecimento. | A desenvolver |  |
| GUFIN-005 | Bloquear adulteração de preço e estados financeiros inválidos. | Implementado |  |
| GUFIN-006 | Aprovação adicional para estornos, histórico e auditoria financeira. | A desenvolver |  |
| GUFIN-007 | Reconciliação de transações e detecção de operações suspeitas. | Parcial | Consulta pagamentos presos; sem detecção de suspeitas |
| GUFIN-008 | Proibir aprovação manual de pagamento sem confirmação. | Implementado |  |

### GUDATA — Proteção de dados (F2)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| GUDATA-001 | TLS validado e criptografia de dados sensíveis em repouso conforme ameaça. | Parcial | Segredos cifrados; TLS da VPS não conferido por mim |
| GUDATA-002 | Armazenamento seguro de credenciais, gestão de certificados, hash de senhas via solução madura. | Parcial | Senhas e segredos protegidos; sem gestão de certificados |
| GUDATA-003 | Política de retenção, minimização e anonimização conforme finalidade. | A desenvolver | Nada é apagado ou anonimizado por prazo |
| GUDATA-004 | Controle de exportação e mascaramento de dados sensíveis. | Parcial | Exportação do catálogo por perfil |
| GUDATA-005 | Isolamento de banco e backups protegidos. | Parcial | Banco em rede privada; backup sem criptografia |
| GUDATA-006 | Acesso restrito a logs. | Parcial | Auditoria por perfil; tentativas de login não aparecem |
| GUDATA-007 | Não capturar PAN completo, CVV, PIN, trilha ou dados de chip; respostas sanitizadas. | Implementado |  |

### GUAUD — Auditoria e engenharia segura (F2)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| GUAUD-001 | Logs de acesso e operações, histórico com usuário/dispositivo/data e correlação. | Parcial | Pedido mostra o histórico com nomes; a tela Auditoria ainda mostra códigos |
| GUAUD-002 | Auditoria financeira, de estoque e administrativa. | Implementado |  |
| GUAUD-003 | SAST, DAST, SCA, detecção de segredos e SBOM. | Parcial | Dependências e segredos no CI; sem SAST, DAST ou SBOM |
| GUAUD-004 | Testes de segurança, revisão independente e gestão de vulnerabilidades. | Parcial | Testes próprios; sem revisão independente |
| GUAUD-005 | Pentest independente antes de produção. | Depende de terceiros |  |
| GUAUD-006 | Plano de resposta a incidentes, detecção, contenção, recuperação e responsáveis. | A desenvolver |  |

### SAAS — Administração global SaaS (F8)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| SAAS-001 | Cadastro e gestão de clientes empresariais. | Parcial | Só por comando no servidor |
| SAAS-002 | Gestão de planos, assinaturas e licenças. | A desenvolver |  |
| SAAS-003 | Controles de terminais, filiais e usuários licenciados. | A desenvolver |  |
| SAAS-004 | Ativação de módulos e limites por plano, backend autoritativo. | A desenvolver |  |
| SAAS-005 | Período de avaliação e cupons comerciais. | A desenvolver |  |
| SAAS-006 | Cobrança de mensalidades independente das vendas dos clientes. | A desenvolver |  |
| SAAS-007 | Controle de inadimplência, suspensão controlada e reativação de assinaturas sem interromper tentativa financeira. | A desenvolver |  |
| SAAS-008 | Financeiro da Adapter Co e histórico de contratação. | A desenvolver |  |

### SUP — Operação e suporte SaaS (F8)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| SUP-001 | Monitoramento global de serviços e terminais, alertas de indisponibilidade. | A desenvolver |  |
| SUP-002 | Central de chamados, atendimento e histórico de incidentes. | A desenvolver |  |
| SUP-003 | Acompanhamento de versões e atualizações. | A desenvolver |  |
| SUP-004 | Acesso técnico temporário, autorizado e auditado. | A desenvolver |  |
| SUP-005 | Gestão de parceiros, revendedores e comissionamento de revendedores. | A desenvolver |  |

### INF — Infraestrutura e continuidade (F2)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| INF-001 | Backups automáticos criptografados, testes de restauração e recuperação de desastres. | Parcial | Script de backup; sem criptografia nem ensaio de restauração |
| INF-002 | Monitoramento CPU/memória, banco de dados, filas e APIs. | Parcial | Só verificação de saúde |
| INF-003 | Alertas operacionais. | A desenvolver |  |
| INF-004 | Ambientes desenvolvimento/homologação/produção isolados, rede privada e firewall. | Parcial | VPS isolada em contêineres; sem homologação separada |
| INF-005 | CI/CD com aprovação, artefatos assinados, rollout gradual e rollback testado. | Parcial | CI com testes; sem artefatos assinados nem aprovação, e resultado no GitHub não conferido |
| INF-006 | Armazenamento de imagens S3 compatível com acesso segregado e uploads validados. | A desenvolver | Fotos ficam no banco (ADR 0022) |

### OFF — Funcionamento offline e recuperação (F3)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| OFF-001 | Catálogo local e consulta de preços armazenados com versão e validade. | Parcial | Catálogo guardado e assinado, sem prazo de validade |
| OFF-002 | Carrinho e comunicação com periféricos locais disponíveis. | Parcial | Carrinho; sem periféricos |
| OFF-003 | Recuperação parcial de pedidos pendentes, preservando referências e histórico. | Parcial | Pedido aberto volta do servidor; sem registro local |
| OFF-004 | Pix indisponível sem conectividade necessária; cartão bloqueado no MVP sem confirmação. | Implementado |  |
| OFF-005 | Sincronização após reconexão, ACK persistido, dedup/outbox e resolução de conflito. | Parcial | Confirmação de recebimento; sem fila local |
| OFF-006 | Relatórios consolidados dependentes da conectividade/dados confirmados. | A desenvolver |  |
| OFF-007 | Nunca liberar pedido pago a partir de timeout ou perda de comunicação. | Implementado |  |

### PLAN — Planos comerciais e modalidades (F8)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| PLAN-001 | Planos propostos Essential, Professional e Enterprise com entitlements versionados; composição não congelada. | A desenvolver |  |
| PLAN-002 | Venda de equipamento físico, licença mensal, módulos adicionais, implantação e suporte. | A desenvolver |  |
| PLAN-003 | Integrações personalizadas, parceiros e revendedores. | A desenvolver |  |
| PLAN-004 | White Label, oferta financeira autorizada e franquias avançadas condicionadas a fase de expansão. | A desenvolver |  |

### WL — Expansão comercial empresarial (F9)

| ID | Requisito | Situação | Observação |
|---|---|---|---|
| WL-001 | White Label com identidade por empresa/parceiro e isolamento. | A desenvolver |  |
| WL-002 | Gestão avançada de franquias, grupo econômico, padronização e políticas por unidade. | A desenvolver |  |
| WL-003 | Entitlements Enterprise para APIs, IA e suporte personalizado, conforme contrato. | A desenvolver |  |
