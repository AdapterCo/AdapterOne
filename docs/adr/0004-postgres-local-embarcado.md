# ADR 0004 — PostgreSQL embarcado para desenvolvimento e testes

**Status:** aceito (2026-12-20)

## Contexto
A máquina de desenvolvimento não tem PostgreSQL nem Docker instalados, e o AGENTS.md proíbe mexer na
infraestrutura instalada sem autorização.

## Decisão
Usar `embedded-postgres` (binários oficiais do PostgreSQL 18 empacotados no npm) apenas em
devDependencies: `pnpm dev:db` (cluster persistente em `.pgdata`, porta 54329) e o runner de testes
(cluster efêmero por execução). Os testes usam os mesmos papéis e RLS da produção.

## Consequências
Produção/homologação usam PostgreSQL gerenciado ou o `infra/docker-compose.yml`. O pacote é beta para
a série 18; se apresentar problema, trocar por Docker/serviço local sem mudar o código da API.
