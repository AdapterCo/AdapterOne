# ADR 0006 — Migração de identidade para Adapter One

## Status

Aceita para a evolução local; disponibilidade jurídica da marca permanece não verificada.

## Contexto

O DMR v1.0 define Adapter One como nome oficial e especifica `apps/terminal` para o runtime Flutter. A fundação histórica ainda usava Adapter Totem em títulos, rótulos e caminhos.

## Decisão

- Interfaces e metadados novos usam Adapter One, One Manager, One POS e One Kiosk.
- `apps/terminal` é o caminho canônico do app Flutter.
- O diretório físico do repositório permanece inalterado.
- Artefatos de build e cópias legadas não são tratados como fonte de produto; não são apagados automaticamente enquanto o ambiente os mantém bloqueados.

## Consequências

Referências de runtime, documentação e contratos são atualizadas gradualmente. Identificadores nativos Android/Windows podem exigir uma janela própria de migração e teste em dispositivo; nenhuma homologação é inferida por esta troca de marca.
