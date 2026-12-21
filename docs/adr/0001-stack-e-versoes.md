# ADR 0001 — Stack e versões

**Status:** aceito (2026-12-20) · **Revisar:** a cada trimestre ou CVE relevante

## Contexto
O AGENTS.md exige Flutter (Windows/Android), NestJS, PostgreSQL e Next.js, com versões estáveis e
lockfiles, decididas por compatibilidade real.

## Decisão
| Camada | Versão fixada | Observação |
|---|---|---|
| Node.js | ≥ 24 (dev: 26.1) | ESM em todo o monorepo; imagens Docker usam 24 LTS |
| pnpm | 10.13.1 | `packageManager` + `pnpm-lock.yaml` |
| TypeScript | 6.0.3 | `tsconfig.base.json` estrito |
| NestJS | 12.7.3 + Fastify 5.12 | adaptador Fastify (limite de corpo, desempenho) |
| PostgreSQL | 18 | RLS, `gen_random_uuid()`, índices parciais |
| pg | 8.23 | SQL explícito, sem ORM (controle de transação/locks) |
| zod | 4.6 | contratos únicos → validação na API + OpenAPI gerado |
| Next.js | 16.5 / React 19.3 | App Router, Server Actions, BFF |
| Flutter | 3.41 / Dart 3.11 | Windows desktop + Android |

Sem ORM: as regras financeiras dependem de `SELECT … FOR UPDATE`, índices parciais únicos e
transações curtas explícitas; SQL direto torna isso revisável.

## Consequências
Atualizações de major passam por ADR novo, suíte completa e teste em homologação.
