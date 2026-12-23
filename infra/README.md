# Infra

| Arquivo | Uso |
|---|---|
| `docker-compose.gateway.yml` | **VPS de produção** (Hetzner, atrás do gateway Nginx `vitdoor-gateway-1`, rede `proxy_network`). Sem portas no host. Ver [docs/11-implantacao-vps.md](../docs/11-implantacao-vps.md) e ADR 0017. |
| `docker-compose.yml` | Referência de host isolado (homologação) com Caddy publicando 80/443. **Não usar na VPS compartilhada.** |
| `api.Dockerfile` | Imagem da API (Node 24 Alpine, UID 1000); `pnpm deploy --prod` exclui o simulador de pagamento. Também roda `migrate` e `provision`. |
| `admin.Dockerfile` | Painel Next.js em modo standalone (BFF; o navegador nunca fala direto com a API). |
| `postgres/01-roles.sh` | Cria `adapter_owner` (dono do schema) e `adapter_app` (NOBYPASSRLS) no primeiro boot. |
| `.env.example` | Configuração não secreta da VPS; copiar para `infra/.env` (não versionado). |
| `scripts/` | `init-secrets`, `deploy`, `update`, `rollback`, `backup`, `restore`, `verify`, `provision`, `account` (recuperação de conta). |
| `nginx/adapter-one.conf.example` | Referência dos blocos do gateway (não é instalada por script). |
| `Caddyfile` | Só para o compose de referência. |

**Status:** não validado em Docker — não há Docker na máquina de desenvolvimento. As etapas dos Dockerfiles foram
reproduzidas fora do Docker; o `scripts/verify.sh` é a validação a executar na VPS.
Desenvolvimento local continua com `pnpm dev:db` (PostgreSQL embarcado, ADR 0004), sem Docker.

## Segredos (`infra/secrets/`, nunca versionar)

Gerados uma única vez por `scripts/init-secrets.sh` (modo 0400; `pg_*` do UID 999, demais do UID 1000):

```
pg_superuser_password   pg_owner_password   pg_app_password
database_url            # adapter_app (NOBYPASSRLS) @ adapter-one-db
database_migration_url  # adapter_owner @ adapter-one-db
adapter_data_key        # 32 bytes aleatórios em base64 (AES-GCM do MFA / HMAC dos operadores)
catalog_signing_key.pem # Ed25519 PKCS#8 (assina o catálogo offline)
```

Guarde uma cópia criptografada fora do servidor. Um cofre (Vault, Secrets Manager, Key Vault) continua recomendado;
a troca da chave de assinatura exige reativação dos dispositivos (ADR 0005).

## Pendências antes de produção comercial
Ensaio de restauração, backup externo/PITR, monitoramento e alertas, firewall da origem restrito à Cloudflare,
limitador de tentativas distribuído (o atual é em memória, por instância), SBOM e imagens assinadas, DAST e pentest.
