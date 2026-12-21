# Adapter One — Development Kit 1.0 (fundação executável 0.1.0)

**Ambiente local de demonstração. NÃO implantar em produção.** Novo produto da Adapter Co para venda presencial, PDV assistido e autoatendimento. Não envolve ESP32, firmware, relés nem MQTT. O PPC930 USB é o Pin Pad candidato; PayGo é a primeira integração candidata. Não há cobrança real, cartão, QR Pix real, homologação ou certificação implementada.

## Rodar no Windows (ou Linux/macOS com Node.js 24)
1. Instale Node.js 24 no site oficial, abra PowerShell nesta pasta.
2. Execute `npm test` (não há dependências npm externas) e `npm start`.
3. Abra **http://127.0.0.1:8787**. O console mostrará códigos aleatórios temporários para os terminais KIOSK-A e PDV-A e uma empresa B para teste de isolamento. Use o código correspondente; para comparar os dois, use janelas privadas/perfis separados.
4. Kiosk: escolha produtos, finalize e teste Pix/débito/crédito. PDV: também digite/escaneie o código 78910001 e pressione Enter. Selecione aprovado, recusado ou indeterminado no simulador.
5. Um pedido indeterminado fica bloqueado, inclusive após reinício; isso é intencional. Não há ação de "forçar aprovação". Para reiniciar somente a demonstração, encerre o servidor e remova o diretório data (perde os registros de teste). Nunca use essa estratégia com dados reais.
6. SQLite fica em data/demo.sqlite. Ctrl+C encerra. O servidor escuta exclusivamente loopback. Não publique a porta, não use proxy/túnel e não coloque dados reais.

## Implementado nesta fundação
- Interface web responsiva de referência, identidade original e dois modos com permissões.
- Catálogo de exemplo compartilhado, categorias, busca, scanner HID por Enter, carrinho e cálculo autoritativo no servidor.
- SQLite persistente, reserva/desreserva de estoque, isolamento por empresa e terminal, registros de eventos essenciais.
- Idempotência de pedido/pagamento, pagamento simulado aprovado/recusado/indeterminado, recuperação após restart e bloqueio de repetição.
- Sessões temporárias, cookies HttpOnly/SameSite, CSRF, validação de origem/Host, limites de entrada, CSP, bloqueio de produção.
- 11 testes automatizados de domínio e HTTP.

## Destino
O produto comercial terá **Flutter Windows + Android**, **backend NestJS + PostgreSQL**, **painel Next.js**, armazenamento local SQLite e adaptadores nativos TEF. A implementação atual sem dependências externas é uma fundação executável de referência; não é o runtime Flutter final nem o SaaS de produção. Não instale este servidor no totem junto ao TEF real. O SDK Flutter e navegador local executável não estavam disponíveis no ambiente de construção, por isso a UI não recebeu teste visual/E2E de navegador. O backend/domínio foi testado; veja docs/08-validacao.md.

## Escopo oficial do produto
- **DOCUMENTO-MESTRE.md:** especificação completa, 317 requisitos em 41 grupos, decisões, fases, módulos e critérios de aceite.
- **BACKLOG.json:** mesmos IDs, com status, grupo, módulo, fase e aceite. Pendente de validação comercial não significa inexistência de protótipo.
- **AGENTS.md:** instruções obrigatórias para o Codex.
- **INICIAR-CODEX.md:** prompt e ordem de trabalho.
- A versão anterior do projeto tinha outro nome; este kit adota Adapter One e não elimina nenhuma função do escopo aprovado.

## Documentação
- docs/01-produto-arquitetura.md
- docs/02-pagamentos.md
- docs/03-perifericos.md
- docs/04-dados-api.md
- docs/05-frontend.md
- docs/06-seguranca.md
- docs/07-roadmap.md
- docs/08-validacao.md
- docs/09-aceite-rastreabilidade.md
- docs/10-modulos-expansao.md

## Para o Codex
Abra a pasta no Codex, leia INICIAR-CODEX.md e execute o prompt. Começar F2, preservar testes, rastrear os IDs e manter módulos de expansão no backlog. Não copiar aparência de marcas existentes. Não conectar fornecedor financeiro nem abrir produção sem decisão explícita e evidência de homologação.
