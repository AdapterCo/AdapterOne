# ADR 0003 — Orquestração de pagamentos multiprovedor

**Status:** aceito (2026-12-20) · integração real **bloqueada** (ver abaixo)

## Decisão
- Estado financeiro (tabela `payments`) separado do pedido. Máquina de estados em
  `packages/payment-adapters`: `PENDING → AUTHORIZED | CONFIRMED | DECLINED | UNKNOWN …`, saída de `UNKNOWN`
  apenas por resposta do provedor.
- **Duas transações curtas:** (1) grava `PENDING` com chave de idempotência; (2) aplica o resultado.
  A chamada ao provedor fica fora da transação. Exceção ou timeout ⇒ `UNKNOWN` + incidente.
- **Sem nova cobrança automática:** índice parcial único impede segunda tentativa ativa; `UNKNOWN` bloqueia
  o pedido até consulta ao provedor. Não existe endpoint de "marcar pago".
- `recoverStale` converte `PENDING` órfão (crash entre autorização e commit) em `UNKNOWN`.
- Pagamento tardio confirmado em pedido já fechado é registrado e gera incidente `LATE_PAYMENT_ON_CLOSED_ORDER` para estorno/conciliação.

## Provedores
| Provedor | Estado |
|---|---|
| Simulador | Somente desenvolvimento; `ADAPTER_ENV=production` recusa; ausente da imagem Docker |
| PayGo TEF (Pin Pad Gertec PPC930) | **Placeholder** `PayGoTefPending` — aguardando kit, documentação e homologação |
| Pix PSP direto | **Placeholder** `PixPspPending` — aguardando escolha comercial do PSP |

O PayGo é integrado no **terminal** (DLL Windows / AAR Android), não no servidor: o totem implementará
`TerminalPaymentPort` e reportará o resultado ao servidor, que o tratará como evento a confirmar.
Nenhum comando, DLL ou endpoint foi inventado; o desenho final depende do kit oficial.
