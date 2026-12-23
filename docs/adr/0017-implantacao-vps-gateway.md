# ADR 0017 — Implantação na VPS compartilhada atrás do gateway Nginx existente

**Status:** aceita (2026-12-22). Implantação preparada; execução e validação na VPS pendentes.

## Contexto
A VPS Hetzner (Debian 12, 8 GB) já hospeda PixelVec, Adapter Seller e Vitdoor atrás de um Nginx em contêiner
(`vitdoor-gateway-1`, rede `proxy_network`), com Cloudflare na borda e certificado Origin CA `*.adapterco.com.br`.
O `infra/docker-compose.yml` existente previa Caddy publicando 80/443, o que conflita com o gateway.

## Decisões
1. **Compose próprio para a VPS** (`infra/docker-compose.gateway.yml`, projeto `adapter-one`). O compose com Caddy fica
   como referência de host isolado. Sem portas publicadas; sem novo proxy.
2. **Duas redes.** `adapter-one-internal` (`internal: true`) para banco, migrations, API e painel; `proxy_network`
   (externa) só para API e painel, com aliases exclusivos `adapter-one-api` e `adapter-one-admin`. O banco tem
   alias `adapter-one-db` e não entra na rede compartilhada.
3. **Segredos em arquivos** montados como secrets do Compose, com variáveis `*_FILE` na API e no CLI de migrations.
   Dono = UID que lê no contêiner (999 postgres, 1000 node), modo 0400. Geração única, sem sobrescrita
   (`init-secrets.sh`). Um cofre externo continua recomendado; fica fora do escopo desta etapa.
4. **`TRUST_PROXY` explícito.** Lista de redes (`uniquelocal` por padrão) em vez de booleano; `true` proibido em
   produção. O Nginx envia `CF-Connecting-IP` como `X-Forwarded-For`; o painel repassa o IP do cliente à API.
5. **Liveness e readiness.** `/health/live` (processo) e `/health/ready` (banco acessível e todas as migrations da
   imagem aplicadas; migration `0015` dá ao `adapter_app` leitura de `schema_migrations`). O readiness também é o
   corpo público de `status-one`, sem detalhes internos.
6. **Migrations como serviço de uma execução** (`migrate`), antes da API, com backup automático antes de cada
   implantação. Migrations seguem só aditivas; o rollback é de aplicação (imagens marcadas com o commit), e voltar
   dados é restauração explícita.
7. **kiosk e pdv reservados (404).** Os terminais são o app Flutter nativo (ADR 0001/0005); não existe cliente web.
8. **Pagamentos reais desligados:** `PAYMENT_PROVIDER=none` fixo no compose; o simulador é recusado em produção e
   excluído da imagem.
9. **Endurecimento:** `read_only`, `cap_drop: ALL`, `no-new-privileges`, `init`, `tmpfs` para `/tmp`, limites de
   memória e de processos, logs com rotação (10 MB × 3), PostgreSQL com SCRAM e parâmetros para 8 GB compartilhados.
10. **Primeiro OWNER por CLI** (`provision`, perfil `tools`), fora da API HTTP, com MFA obrigatório e senha exibida uma vez.

## Consequências
- Atualização = `git pull` + `deploy.sh`; validação = `verify.sh` (código de saída = número de falhas).
- Outros contêineres da `proxy_network` estão em faixa privada e seriam confiáveis para `X-Forwarded-For`; mitigação
  documentada: restringir `TRUST_PROXY` ao IP do gateway e à sub-rede interna.
- O limitador de tentativas continua em memória (uma instância da API).
- Nada disso foi executado em Docker até agora; só passa a valer como validado depois do `verify.sh` na VPS.
