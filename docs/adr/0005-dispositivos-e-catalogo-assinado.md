# ADR 0005 — Dispositivos e catálogo assinado

**Status:** aceito (2026-12-20)

## Decisão
- Ativação por código de uso único (12 caracteres, expira em 30 min) gerado no painel. O dispositivo
  recebe `deviceId` + segredo, guardados no secure storage do SO (DPAPI no Windows, Keystore no Android).
- Token de acesso curto renovado com o segredo; revogação no painel invalida token e segredo.
- O catálogo é assinado com **Ed25519** no servidor; o dispositivo fixa a chave pública na ativação e
  verifica toda carga (online e do cache). Assinatura diferente ⇒ dispositivo vai para estado revogado.
- Preço exibido é informativo: o servidor recalcula e grava snapshot do preço no pedido.

## Consequências
Rotação da chave de assinatura exige reativação dos dispositivos (pendente: suportar duas chaves
publicadas durante a transição).
