# ADR 0019 — Troca de senha, troca do autenticador e recuperação de conta

## Status

Aceita para F2 (GUAUTH-007, parte de GUAUTH-001/005). Sujeita ao aceite comercial.

## Contexto

A primeira conta real na VPS foi criada pelo `provision.sh`, que mostra a senha inicial e o segredo do MFA no terminal
de quem implanta. Não havia como o dono trocar a senha nem o autenticador, e um segredo exposto (print, mensagem) só
podia ser corrigido no banco. O painel não deve ter recuperação por e-mail: seria o elo mais fraco de uma conta com
acesso financeiro.

## Decisão

1. **Senha emitida pelo operador é provisória.** `provision-cli` e `account-cli --reset-password` marcam
   `users.password_must_change`. Enquanto marcada, o `AdminGuard` só libera sessão, seleção de empresa, logout e a troca
   de senha (decorator `@AllowPendingPasswordChange`); o resto responde 403 `PASSWORD_CHANGE_REQUIRED`. O painel leva
   direto para `/password`.
2. **Troca de senha** (`POST /v1/admin/auth/password`): exige a senha atual; nova com 12 a 128 caracteres, diferente
   da atual e sem a parte local do e-mail. Senha atual errada responde 403 (não 401, para não derrubar a sessão).
   Grava `password_changed_at`, zera bloqueios e **encerra as outras sessões** da conta.
3. **Troca do autenticador em duas etapas.** `POST /v1/admin/auth/mfa/rotation` exige senha atual e um código do
   autenticador atual (com proteção de replay) e devolve um segredo novo, guardado selado em `mfa_pending_enc`
   (AAD `mfa-pending:<id>`) por 10 minutos. Só `POST .../rotation/confirm` com um código do **novo** segredo o promove
   a `mfa_secret_enc` e encerra as outras sessões. Uma troca abandonada não muda nada.
4. **Limites.** 5 tentativas por usuário a cada 15 minutos nessas rotas (limitador em memória, como o login), e cada
   falha vira `security_events` (`PASSWORD_CHANGE_FAILED`, `MFA_ROTATION_FAILED`); sucessos também
   (`PASSWORD_CHANGED`, `MFA_ROTATION_STARTED`, `MFA_ROTATED`).
5. **Recuperação só no servidor.** `account-cli` (via `infra/scripts/account.sh`, conexão de dono do schema) gera nova
   senha temporária e/ou novo MFA, encerra todas as sessões e registra `*_RESET_BY_OPERATOR`. Não há rota HTTP.
6. **Painel.** "Minha conta" com troca de senha e troca do autenticador; o QR é gerado no servidor (`qrcode`, data URL
   permitida pela CSP) e a chave aparece também em grupos de 4 para digitação. Nada disso é guardado no navegador.

## Consequências

- Perder senha e celular exige alguém com acesso root à VPS; isso é intencional e precisa de procedimento de
  confirmação de identidade (fora do sistema).
- Não há histórico de senhas nem verificação contra senhas vazadas; podem entrar depois sem mudar o fluxo.
- O limitador segue em memória (vale para uma instância da API), como já registrado na ADR 0003.
