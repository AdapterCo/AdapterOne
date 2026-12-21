# Adapter One — protótipo visual e design system
Abra index.html no Chrome/Edge (extraia todos os arquivos juntos; não precisa instalar dependências ou subir servidor). Use as três abas superiores para alternar Painel administrativo, PDV e Autoatendimento. É um protótipo estático interativo com dados fictícios, sem armazenamento ou rede; nenhuma cobrança real. Recarregar reinicia os dados demonstrativos.
- Manager: navegação e listagens, busca local e detalhes; filtros/ações de exemplo claramente demonstrativos, não executam operações reais.
- POS: adicionar produto, buscar, digitar 78910001 e Enter, alterar quantidade, suspender/recuperar; F2 buscar e F9 checkout.
- Kiosk: catálogo por categoria, personalização, revisão, local/retirada, checkout e resultado simulado. No pagamento de teste, escolha aprovado/recusado/indeterminado; desconhecido bloqueia repetição. Para reiniciar exclusivamente esta prévia após simular uma incerteza, recarregue a página.
- Adapter-One-Frontend.md: especificação detalhada para Codex (pode substituir docs/05-frontend.md do Development Kit, preservando documento mestre/backlog).
- assets/menu-products.png: fotografia ilustrativa gerada para design, não é catálogo real; substitua por imagens autorizadas do cliente.
O protótipo usa dados em memória e não contempla autenticação, backend, Pin Pad, PSP, emissão fiscal nem conformidade. Não publicar como PDV comercial. Ação avançada e mudança de filtro administrativo são referências sem efeito real. A validação de sintaxe e arquivos é automatizada, renderização no navegador e QA touch devem ser realizadas no ambiente com navegador funcional/Flutter antes de implementação aprovada.

## Validação executada
`node --check app.js` e `node tests/preview-smoke.mjs`: passaram. O smoke test usa um DOM stub e verifica estado/navegação, carrinho, suspensão/recuperação, confirmação/recusa e isolamento de estado desconhecido entre POS e Kiosk; não substitui browser, E2E, touch, acessibilidade nem validação visual. Não foi possível renderizar Chromium neste ambiente porque o binário não está instalado; abrir a prévia no Chrome/Edge real e executar o checklist da especificação antes do aceite.
