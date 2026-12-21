# Adapter One — Produto e arquitetura
**Norma de escopo:** DOCUMENTO-MESTRE.md v1.0 e BACKLOG.json. Esta especificação detalha a execução, não substitui ou reduz nenhum ID do documento mestre.
## Escopo
Varejo, restaurantes/lanchonetes e serviços presenciais com seleção de itens. Um tenant possui filiais, usuários, terminais, catálogos, estoque, credenciamento financeiro e permissões. A loja configura um terminal como kiosk (cliente compra sem login pessoal) ou PDV (operador identificado). O recebedor é sempre o estabelecimento credenciado, nunca conta da Adapter Co no MVP. Cobrança SaaS separada. White label e split preparados no desenho, fora do MVP.

### Módulos e fronteiras
- Identity & Tenancy: usuários, filiais, dispositivo e credenciamento, RBAC/ABAC.
- Catalog & Pricing: categorias, variantes, adicionais, SKU, código de barras, fotos, preço e disponibilidade por filial/canal; regras autoritativas.
- Inventory: reservas, expiração segura, baixa, ajustes, movimentações; concorrência e auditoria.
- Sales: sessões, carrinho, descontos (autorização), pedido, número de atendimento, itens com snapshot, cancelamento.
- Payment: orquestrador, adapters, tentativas, confirmação, estorno e reconciliação.
- Fulfillment: fila de preparo (KDS), pedidos pagos, estados RECEIVED/PREPARING/READY/DELIVERED; não permite preparo duplicado.
- Fiscal: adaptador para emissor contratado por estabelecimento; estados independentes, retentativa segura, contingência validada.
- Cash/Shift: abrir/fechar turno, operador, suprimento/sangria somente se dinheiro for adicionado em fase posterior; MVP somente Pix/cartão, sem dinheiro.
- Device: identidade do terminal, kiosk, saúde de Pin Pad e periféricos, gestão de versões, atualização assinada.
- Reporting & Audit: relatórios, pedidos, transações, discrepâncias, suporte limitado.
- Billing: assinatura SaaS e plano do tenant (separados das vendas).
## Stack final (ADR inicial)
Flutter Windows e Android; camada de apresentação, aplicação, domínio e adapters nativos. NestJS monólito modular com REST/OpenAPI; PostgreSQL central, SQLite local (catálogo/sessões/outbox), Next.js painel. Event outbox primeiro; Redis só se houver necessidade de distribuição de jobs; nenhuma dependência MQTT. Docker Compose + Nginx/TLS em VPS isolada. KDS web separado se restaurante ativar preparo. Modo PDV, kiosk e admin são diferentes superfícies de permissão, não bastam elementos ocultos de UI.
## Autoridade e redes
Motor de preço e pedido central autoritativo; cache de catálogo offline assinado/versionado. Toda confirmação financeira vem do mecanismo contratado. Nenhum pedido pago é criado com base no estado visual do terminal. No MVP desconexão impede novos pagamentos, mas permite consulta do catálogo local e recuperação da sessão. Não prometer cartão offline sem autorização/homologação e política definida. Para indisponibilidade do serviço central, não liberar venda incerta, registrar pendência. TEF local comunica com Pin Pad conforme SDK; navegador ou ESP32 jamais leem cartão. Comunicação HTTPS/TLS; credenciais únicas por terminal, rotação e revogação.
## Fluxo
Carrinho → validação de preço/estoque → reserva → pedido/intent persistidos → seleção de meio → tentativa financeira → autorização/confirmar se aplicável → confirmar no sistema → consumir reserva e publicar pedido para KDS/entrega → comprovante → fiscal quando aplicável. Pedido indeterminado bloqueia novas vendas no terminal até resolução; reabrir após estado conclusivo. Pedido pago não vira cancelado só porque um recibo falhou.

## Fronteiras completas e expansão
One Core concentra identidade, tenancy, preço, sessão, pedido, estoque e ledger. One Kiosk e One POS são clientes diferentes do mesmo domínio; One Pay mantém adapter/intent, status e reconciliação; One Kitchen consome evento confiável de pedido confirmado; One Manager administra empresa/filiais, preço/promoção/usuário; One Stock mantém ledger físico, receita/ficha técnica, reserva e compra; One Finance (submódulo Manager) mantém contas, despesas, recebíveis, projeções e conciliação; One Fiscal integra emissor autorizado; One Analytics consulta projeções derivadas; One Connect oferece adapters/webhooks; One Loyalty mantém ledger de pontos e benefícios; One AI acessa apenas ferramentas autorizadas e revisadas; One Cloud administra plano, módulo, entitlement, dispositivos e operação global; One Guard cruza todos os módulos. Conteúdo de expansão em docs/10; F9 não será descartada.
Eventos versionados e idempotentes para pedido criado/confirmado/cancelado, confirmação/estorno, reserva/baixa/liberação, preparo, estoque, cliente/benefício, fiscal, assinatura e configuração. Sem duplicar cobrança/preparo ao reprocessar. API/worker por tenant com outbox/inbox; WebSocket/SSE só notificação e refresh de estado autoritativo, não prova de pagamento. Object storage S3 compatível para mídia e documentos com namespaces/políticas por tenant, URL temporária e validação. Redis apenas quando justificado por cache/jobs; reprocessamento determinístico, não fonte financeira.
Módulos habilitados pelo backend e plano/filial; desligamento de módulo não apaga históricos nem deixa transação pendente sem recuperação. Suportar filiais e franquias sem assumir que franqueador possui acesso transversal ilimitado. Modelo comercial e funcionalidades serão lançados por fase, sempre com dependências documentadas.
