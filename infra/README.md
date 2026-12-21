# Infra

| Arquivo | Uso |
|---|---|
| `docker-compose.yml` | Implantação de referência em um host (homologação). PostgreSQL 18, migração, API, painel e Caddy (TLS). |
| `api.Dockerfile` | Imagem da API; `pnpm deploy --prod` exclui o simulador de pagamento (devDependency). |
| `admin.Dockerfile` | Imagem do painel Next.js (BFF; o navegador nunca fala direto com a API). |
| `postgres/01-roles.sh` | Cria `adapter_owner` (dono do schema) e `adapter_app` (NOBYPASSRLS) no primeiro boot. |
| `Caddyfile` | Terminação TLS; só 80/443 são publicadas. |

**Status:** não validado localmente — Docker não está instalado na máquina de desenvolvimento.
Desenvolvimento local usa `pnpm dev:db` (PostgreSQL embarcado, ver ADR 0004).

## Segredos (`infra/secrets/`, nunca versionar)

```
pg_superuser_password   pg_owner_password   pg_app_password
adapter_data_key        # 32 bytes aleatórios em base64 (chave AES-GCM do MFA/HMAC dos operadores)
catalog_signing_key.pem # Ed25519 PKCS#8 (assina o catálogo offline)
```

Em produção os segredos devem vir de um cofre (Vault, AWS Secrets Manager, Azure Key Vault) e as chaves
de assinatura devem ter rotação planejada (troca de chave exige reativação dos dispositivos — ADR 0005).

## `.env` (não versionar)

```
DATABASE_MIGRATION_URL=postgres://adapter_owner:<senha>@db:5432/adapter
DATABASE_URL=postgres://adapter_app:<senha>@db:5432/adapter
ADMIN_HOST=painel.exemplo.com.br
API_HOST=api.exemplo.com.br
ACME_EMAIL=ops@exemplo.com.br
```

## Pendências antes de produção
Backup com PITR e teste de restauração, monitoramento/alertas, WAF/rate-limit distribuído (o limitador
atual é em memória, por instância), SBOM e imagens assinadas, DAST e pentest.
