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
