# 11 — Implantação na VPS (Hetzner, Debian 12, gateway Nginx compartilhado)

**Status:** preparado e revisado, **não executado**. Docker não existe na máquina de desenvolvimento e não há acesso
à VPS a partir dela: nenhuma imagem foi construída com `docker build` e nenhum contêiner subiu. As etapas dos dois
Dockerfiles foram reproduzidas fora do Docker numa cópia limpa do repositório (seção 9). A implantação só deve ser
considerada validada depois que `infra/scripts/verify.sh` terminar sem falhas **na VPS**.

Decisões em [ADR 0017](adr/0017-implantacao-vps-gateway.md).

## 1. Topologia

```
Internet ─ Cloudflare (proxy, Full strict) ─ 443 ─ vitdoor-gateway-1 (Nginx existente, /opt/vitdoor/gateway/)
                                                      │  proxy_network (externa, compartilhada)
                     ┌────────────────────────────────┼───────────────────────────┐
             adapter-one-api:3000                adapter-one-admin:3001
                     │  adapter-one-internal (internal: true, sem rota externa)      │
                     └──────── adapter-one-db:5432 (PostgreSQL 18) ──────── admin ─┘
```

| Domínio | Destino | Conteúdo |
|---|---|---|
| `one.adapterco.com.br` | `adapter-one-admin:3001` | One Manager (Next.js BFF) |
| `api-one.adapterco.com.br` | `adapter-one-api:3000` | API usada pelos terminais (kiosk e PDV) |
| `status-one.adapterco.com.br` | `adapter-one-api:3000/health/ready` (só `/`) | Estado público: `{"status":"ready","version":…}` ou 503 |
| `kiosk.adapterco.com.br` | — | **404 reservado.** O autoatendimento é o app Flutter nativo; não existe cliente web |
| `pdv.adapterco.com.br` | — | **404 reservado.** O PDV é o mesmo app Flutter (modo caixa); não existe cliente web |

Por que kiosk e pdv respondem 404: na arquitetura implementada (ADR 0001/0005) os terminais são aplicativos
Windows/Android que falam com `api-one`. Encaminhar esses nomes para a API ou para o painel exporia rotas por um
domínio que não é delas. Quando houver um cliente web, cria-se um serviço próprio e o bloco do Nginx muda.

Regras atendidas: nenhuma porta publicada no host; nenhum proxy novo (Nginx, Caddy, Traefik) na VPS; PostgreSQL só na
rede privada; aliases exclusivos `adapter-one-*` na `proxy_network`; configurações das outras aplicações intocadas.
O `infra/docker-compose.yml` (Caddy, portas 80/443) continua no repositório como referência de host isolado e
**não deve ser usado nesta VPS**.

## 2. Arquivos

| Arquivo | Função |
|---|---|
| `infra/docker-compose.gateway.yml` | Stack da VPS: `db`, `migrate` (uma vez por implantação), `api`, `admin`, `provision` (sob demanda) |
| `infra/api.Dockerfile`, `infra/admin.Dockerfile` | Imagens Node 24 Alpine, usuário `node` (UID 1000), sem simulador de pagamento |
| `infra/.env.example` | Domínios, gateway, `TRUST_PROXY`, limites de memória, backups. **Sem segredos** |
| `infra/scripts/init-secrets.sh` | Gera os segredos uma única vez; recusa rodar se qualquer um já existir |
| `infra/scripts/deploy.sh` | Pré-verificações → build → backup → migrations → serviços → `verify.sh` |
| `infra/scripts/update.sh` | `git pull --ff-only` + `deploy.sh` |
| `infra/scripts/rollback.sh` | Volta API e painel para a imagem anterior (o banco não volta) |
| `infra/scripts/backup.sh`, `restore.sh` | `pg_dump -Fc` com SHA-256 e retenção; restauração com confirmação e backup de segurança |
| `infra/scripts/verify.sh` | Validação automática (seção 6) |
| `infra/scripts/provision.sh` | Cria a primeira empresa e o OWNER com MFA (troca da senha inicial obrigatória) |
| `infra/scripts/account.sh` | Recuperação de emergência: nova senha temporária e/ou novo MFA de uma conta do painel |
| `infra/nginx/adapter-one.conf.example` | Referência dos blocos do gateway (não é instalada por script) |

## 3. Segredos

`infra/scripts/init-secrets.sh` (como root) cria em `infra/secrets/` (diretório 0700, fora do Git e do contexto
Docker):

| Arquivo | Dono (UID) | Lido por |
|---|---|---|
| `pg_superuser_password`, `pg_owner_password`, `pg_app_password` | 999 (`postgres`) | entrypoint e `01-roles.sh` |
| `database_url` (`adapter_app`, NOBYPASSRLS) | 1000 (`node`) | API |
| `database_migration_url` (`adapter_owner`) | 1000 | `migrate`, `provision` |
| `adapter_data_key` (32 bytes base64) | 1000 | API, `provision` |
| `catalog_signing_key.pem` (Ed25519) | 1000 | API |

Todos em modo 0400. O Compose (sem Swarm) monta os arquivos como estão, com dono e modo do host; por isso o dono é o
UID do processo no contêiner e ninguém mais lê. A API não recebe os segredos do PostgreSQL. O script não sobrescreve
nada: se algum arquivo existir, para sem alterar o diretório (os segredos precisam bater com o volume já inicializado).

**Logo depois de gerar, guarde uma cópia criptografada fora da VPS.** Sem `adapter_data_key` nenhum segredo de MFA pode
ser lido (todos os usuários teriam de ser recriados); trocar `catalog_signing_key.pem` obriga a reativar os terminais.

## 4. Primeira implantação (na VPS, como root)

Os blocos do Nginx já estão configurados. Antes, confira em modo somente leitura que eles batem com
`infra/nginx/adapter-one.conf.example` (destinos, `Host`, `X-Forwarded-For` a partir de `CF-Connecting-IP`,
`client_max_body_size`, kiosk/pdv em 404, status-one só em `/`).

```bash
cd /root/AdapterOne
git pull --ff-only origin main
docker network inspect proxy_network >/dev/null && echo "proxy_network ok"
docker exec vitdoor-gateway-1 nginx -T 2>/dev/null | grep -nE "adapter-one|one\.adapterco|api-one|status-one|kiosk\.|pdv\."
bash infra/scripts/init-secrets.sh            # uma única vez; cria infra/secrets/ e infra/.env
# Cópia criptografada dos segredos para fora do servidor (exemplo):
tar -C /root/AdapterOne/infra -czf - secrets | gpg -c -o /root/adapter-one-secrets-$(date +%F).tar.gz.gpg
#   ...transfira o .gpg para um local seguro e apague-o da VPS.
nano infra/.env                               # revise; os valores padrão servem para esta VPS
bash infra/scripts/deploy.sh                  # build, migrations, subida e verify.sh
bash infra/scripts/provision.sh --tenant "Nome da empresa" --email dono@empresa.com.br --name "Nome do responsável"
```

Gerentes e supervisores não são criados aqui: o proprietário convida cada um em **Equipe**, no painel (ADR 0028).

O `provision.sh` mostra **uma única vez** a senha inicial, a URI `otpauth://` e a chave do MFA (só as letras e números,
para digitar no aplicativo). Cadastre na hora: no Google Authenticator, **+ → Inserir chave de configuração** e cole só
a chave; ou gere um QR no terminal com `qrencode -t ansiutf8 '<URI>'`. Nunca envie print ou texto com a senha, a URI ou
a chave. No primeiro acesso a `https://one.adapterco.com.br` o painel exige trocar a senha inicial antes de qualquer
outra tela. Em **Minha conta** dá para trocar a senha e o aplicativo autenticador (com QR) a qualquer momento.

### Senha ou celular perdidos (recuperação de emergência)

Não existe recuperação por e-mail nem pelo painel: é feita no servidor, como root, e fica em `security_events`.

```bash
cd /root/AdapterOne
bash infra/scripts/account.sh --email dono@empresa.com.br --reset-password     # nova senha temporária
bash infra/scripts/account.sh --email dono@empresa.com.br --reset-mfa          # novo cadastro do autenticador
bash infra/scripts/account.sh --email dono@empresa.com.br --reset-password --reset-mfa
```

Cada reset encerra todas as sessões da conta e mostra o novo valor **uma única vez**. Depois de `--reset-password` a
troca da senha é obrigatória no próximo acesso. Confirme a identidade de quem pediu antes de rodar.

Backups diários (exemplo, 03:15 UTC), com cópia para fora da VPS feita pelo seu processo de backup:

```bash
( crontab -l 2>/dev/null; echo '15 3 * * * cd /root/AdapterOne && bash infra/scripts/backup.sh --label daily >> /var/log/adapter-one-backup.log 2>&1' ) | crontab -
```

## 5. Atualizações (depois de cada `git pull`)

```bash
cd /root/AdapterOne
git pull --ff-only origin main        # ou: bash infra/scripts/update.sh (faz o pull e o deploy)
bash infra/scripts/deploy.sh
```

`deploy.sh` recusa árvore com alterações locais, constrói `adapter-one-api:<commit>` e `adapter-one-admin:<commit>`,
faz backup `pre-<commit>` se o banco já existir, aplica as migrations (se falharem, API e painel antigos continuam no
ar), espera `db`, `api` e `admin` ficarem `healthy`, registra a versão em `.deploy/` e roda `verify.sh`. Mantém as
imagens das 3 últimas implantações para rollback e remove só imagens `adapter-one-*` mais antigas.

**Rollback:** `bash infra/scripts/rollback.sh` (versão anterior) ou `bash infra/scripts/rollback.sh <tag>` (tags em
`.deploy/history`). As migrations são só aditivas, então o código anterior roda no esquema novo; o banco não volta.
Para voltar os **dados**: `bash infra/scripts/restore.sh backups/adapter-one-<data>-pre-<tag>.dump`.

**Restauração:** confere o SHA-256, faz backup `pre-restore`, para API e painel, recria o banco (dono
`adapter_owner`, `CONNECT` só para `adapter_app`), restaura e sobe de novo. Pede que se digite `RESTAURAR`.
Faça um ensaio de restauração antes de abrir para clientes.

## 6. Validação automática (`verify.sh`)

Somente leitura; o código de saída é o número de falhas. `--internal-only` pula os testes pelos domínios.

- `db`, `api`, `admin` `healthy`; `migrate` terminou com 0; API e painel na tag registrada.
- Nenhuma porta publicada; PostgreSQL fora da `proxy_network`; `adapter-one-internal` é interna; cada alias
  `adapter-one-api` e `adapter-one-admin` aparece uma única vez na `proxy_network`.
- Segredos com modo 0400 e UIDs 999/1000; a API roda como UID 1000 e lê os seus; o postgres lê os dele; a API não
  vê as senhas do banco; sistema de arquivos da API somente leitura.
- `/health`: provedor `NONE` e simulação desligada; `/health/ready` 200; a imagem recusa
  `PAYMENT_PROVIDER=simulator` em produção e não contém o pacote do simulador.
- Pela `proxy_network`, como o gateway vê: API e painel respondem; a porta 5432 do banco é inalcançável.
- `nginx -t` no gateway (apenas teste de configuração, sem reload).
- Domínios: `api-one/health/ready` 200 com HSTS; rota administrativa sem token → 401; `one/login` 200 com CSP;
  `status-one/` com `"status":"ready"`; kiosk e pdv → 404.
- Recursos: `docker stats`, memória disponível ≥ 1 GB, disco livre ≥ `MIN_FREE_DISK_GB`, tamanho do volume e dos backups.

## 7. Proxy, rede e cabeçalhos

- **IP real do cliente:** o Nginx envia `X-Forwarded-For` = `CF-Connecting-IP` (ou `$remote_addr`), substituindo o
  que vier do cliente. A API só confia nesse cabeçalho vindo de redes privadas Docker (`TRUST_PROXY=uniquelocal`):
  o gateway, pela `proxy_network`, e o painel, pela rede interna. O painel repassa à API o IP que recebeu, então os
  limites de tentativas de login e de ativação valem por cliente, não por contêiner. `TRUST_PROXY=true` é recusado
  em produção.
- **Limitação:** qualquer contêiner na `proxy_network` (as outras aplicações) também está em faixa privada e poderia
  falar direto com a API forjando o cabeçalho. Para fechar isso, troque `uniquelocal` pelo IP do gateway e pela
  sub-rede de `adapter-one-internal` (`docker network inspect`) no `infra/.env`.
- **Origem:** restrinja a porta 443 da VPS às faixas da Cloudflare (firewall do provedor) ou use Authenticated
  Origin Pulls; sem isso, quem achar o IP da VPS pode enviar `CF-Connecting-IP` falso. Firewall e Cloudflare não
  foram alterados; é decisão do responsável pela VPS.
- **TLS:** certificado Origin CA `*.adapterco.com.br` (`seller.pem`/`seller.key`) no gateway; Cloudflare em
  **Full (strict)**. A API envia HSTS em produção.
- **CORS:** vazio. Os terminais são nativos e o painel é BFF (o navegador só fala com `one.adapterco.com.br`).
- **Cookies:** `__Host-adapter_session` e `__Host-adapter_mfa`, `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`.
  O Nginx precisa repassar `Host` (as Server Actions do Next comparam `Origin` com o host).
- **Corpo:** a API limita a 64 KB; o Nginx usa 64k na API e 1m no painel.

## 8. Recursos da VPS compartilhada (8 GB)

| Serviço | Limite | Observação |
|---|---|---|
| `db` | 768 MB | `shared_buffers` 256 MB, `max_connections` 60, `shm_size` 128 MB |
| `api` | 384 MB | heap V8 256 MB |
| `admin` | 384 MB | heap V8 256 MB |
| `migrate` / `provision` | 256 MB | só durante a execução |
| **Total em regime** | **≈ 1,5 GB** no pior caso | uso real a medir com `verify.sh` |

Durante o `docker build` do painel (Next.js) o pico pode passar de 1 GB por alguns minutos; implante fora do horário
de pico das outras aplicações. Disco estimado: imagem PostgreSQL 18 (~450 MB), duas imagens Node (~200 MB cada, 3
versões mantidas), cache de build (1–2 GB) e dados/backups (crescem com o uso; retenção padrão 14 dias). `deploy.sh`
exige `MIN_FREE_DISK_GB` livres. **Não rode `docker system prune` nem `docker builder prune` sem filtro**: afetam as
imagens e o cache das outras aplicações.

## 9. O que foi validado fora da VPS

- API em Node 24.24 e Node 26 contra PostgreSQL 18 embarcado: 78/78 testes (inclui readiness, `TRUST_PROXY`,
  `*_FILE` e o CLI de cadastro).
- Pacote de produção (`pnpm deploy --prod`) executado com `ADAPTER_ENV=production`: provedor `none`, liveness 200,
  readiness 503 antes da migration e 200 depois, HSTS presente, simulador recusado (saída 1) e ausente do pacote.
- Etapas dos Dockerfiles reproduzidas numa cópia limpa (`install --frozen-lockfile` com workspace parcial, build,
  bundle): API 39 MB sem simulador; painel standalone 21 MB servindo `/login` com CSP.
- Scripts: `bash -n` e `shellcheck` sem avisos; compose analisado (sem portas; redes, segredos e variáveis do
  `.env.example` coerentes).

**Não validado:** `docker build`/`docker compose` reais, montagem de segredos e permissões nos contêineres, volume do
PostgreSQL 18, gateway e domínios, backup/restauração reais, consumo real de memória. Tudo isso é coberto pelo
`verify.sh` e pelo ensaio de restauração na VPS.

## 10. Terminais e pagamentos

Gere os aplicativos apontando para a API pública:

```powershell
flutter build windows --release --dart-define=ADAPTER_API_URL=https://api-one.adapterco.com.br
```
```powershell
flutter build apk --release --dart-define=ADAPTER_API_URL=https://api-one.adapterco.com.br
```

O executável do Windows agora se chama `adapter_one.exe` (antes, `adapter_totem.exe`); refaça os atalhos. A ativação do terminal é mantida.
Numa pasta que já tinha um build antigo, rode `flutter clean` antes, ou o build falha procurando o nome anterior.

Em produção a API roda com `PAYMENT_PROVIDER=none`: o provedor informado aos terminais não tem nenhum meio de
pagamento, e o simulador é recusado e nem existe na imagem. Isso continua até a homologação PayGo/PPC930 ou do PSP
Pix e autorização por escrito.
