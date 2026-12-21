# ADR 0002 — Identidade, MFA e isolamento multiempresa

**Status:** aceito (2026-12-20)

## Decisão
- **Tenant nunca vem do cliente.** Ele é derivado da sessão (admin, após `select-tenant`) ou da credencial
  do dispositivo. Campos `tenantId` em corpos são rejeitados pelos schemas estritos.
- **RLS em todas as tabelas de tenant**, com `app.tenant_id` definido via `set_config(..., true)` dentro de
  cada transação. A API conecta como `adapter_app` (NOSUPERUSER, NOBYPASSRLS) e **recusa iniciar** com
  papel superusuário/BYPASSRLS. Migrações rodam como `adapter_owner`.
- **Chaves compostas** `(tenant_id, id)` nas FKs, impedindo referência cruzada mesmo com bug de aplicação.
- **Tokens opacos** (256 bits) guardados como SHA-256; senhas com scrypt; bloqueio progressivo.
- **MFA TOTP obrigatório** para administradores; segredo cifrado com AES-256-GCM (AAD por usuário);
  anti-replay por passo; desafio expira após 5 tentativas.
- **Operadores de PDV**: código numérico guardado como HMAC; bloqueio por dispositivo.
- **Auditoria append-only** (trigger bloqueia UPDATE/DELETE).

## Pendente
Acesso de suporte just-in-time (concessão temporária auditada), SSO corporativo, rate-limit distribuído
(o atual é em memória por instância), rotação da chave de dados com re-cifragem.
