# Adapter One — 0.2.0

Plataforma SaaS multiempresa de **autoatendimento (kiosk) e PDV assistido**. Sem ESP32, MQTT, firmware
ou acionamento de hardware. Pin Pad de referência: Gertec PPC930 USB. TEF candidato: PayGo. Pix via TEF
ou PSP direto.

> **Pagamento real desativado.** Só existe o simulador de desenvolvimento, bloqueado em produção e ausente
> da imagem Docker. A integração PayGo/Pix depende de kit oficial, credenciais e homologação (ADR 0003).

## Estrutura
| Caminho | Conteúdo |
|---|---|
| `apps/api` | NestJS 12 + Fastify + PostgreSQL 18 (RLS). Identidade/MFA, empresas, filiais, dispositivos, catálogo assinado, pedidos, pagamentos, auditoria, jobs |
| `apps/admin` | Painel Next.js 16 (BFF, cookies httpOnly, CSP estrita) |
| `apps/terminal` | Flutter 3.41 — Windows e Android, modos One Kiosk e One POS |
| `packages/contracts` | Schemas zod → validação + `openapi.json` |
| `packages/payment-adapters` | Máquina de estados financeira, portas de provedor, placeholders PayGo/Pix |
| `packages/payment-simulator` | Simulador (somente dev/teste) |
| `infra` | Compose da VPS atrás do gateway Nginx compartilhado, Dockerfiles, scripts de deploy/backup/restauração/validação ([docs/11-implantacao-vps.md](docs/11-implantacao-vps.md); não validado em Docker — sem Docker local) |
| `src`, `public`, `tests` | Fundação 0.1.0 preservada (testes de comportamento de referência; não é servidor de produção) |
| `docs`, `docs/adr` | Especificação, roadmap, validação e decisões |

## Rodar localmente (Windows)
Requisitos: Node ≥ 24, pnpm 10, Flutter 3.41 (para o terminal).

```powershell
pnpm install
pnpm build
pnpm dev:db      # PostgreSQL embarcado em .pgdata; cria segredos em .secrets/ e 2 empresas demo
pnpm dev:api     # outro terminal — API em http://127.0.0.1:3000
pnpm dev:admin   # outro terminal — painel em http://127.0.0.1:3001
```

Credenciais demo (senha + URI TOTP para o app autenticador, códigos de operador e de ativação) ficam em
`.secrets/dev-credentials.txt` — nunca versionar. Códigos de ativação expiram em 30 min; gere outro no
painel em **Dispositivos**.

Terminal:
```powershell
cd apps/terminal
flutter run -d windows --dart-define=ADAPTER_ALLOW_SIMULATION=true
```
Android em rede local: `--dart-define=ADAPTER_API_URL=http://<ip-do-pc>:3000` (HTTP só é aceito no build debug;
o release exige HTTPS). A API escuta em 127.0.0.1 por padrão — para um aparelho na LAN ajuste `HOST` em
`.secrets/api.dev.env` conscientemente.

## Testes
```powershell
pnpm test                       # fundação + pacotes + API (PostgreSQL efêmero, RLS, pagamentos)
cd apps/terminal; flutter analyze; flutter test
```
Resultados reais em `docs/08-validacao.md`.

## Documentação
`docs/01`–`06` (especificação), `docs/07-roadmap.md` (status por fase), `docs/08-validacao.md`,
`docs/adr/` (decisões), `infra/README.md`.
