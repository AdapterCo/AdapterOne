# ADR 0022 — Foto do produto

## Status

Aceita para F2 (CAT-005, parte de fotos). Sujeita ao aceite comercial.

## Contexto

O DMR pede fotos no cadastro e no totem. Uma foto tirada no celular pesa megabytes, pode levar GPS e dados do aparelho, e
é um arquivo de terceiros que será aberto em terminais. O AGENTS.md prevê armazenamento compatível com S3, que hoje não
existe na VPS (8 GB, compartilhada).

## Decisão

1. **Uma foto por produto, em JPEG, no PostgreSQL** (`product_images`, RLS e FK composta). Entra no backup e na restauração
   que já existem, sem serviço nem credencial novos. Limites: 200 KB, de 100 a 1200 px por lado. Pior caso por empresa
   (2.000 produtos): cerca de 400 MB. O acesso está isolado em `ProductImagesService`; migrar para S3 é a evolução prevista
   se o volume ou o tempo de backup incomodar.
2. **O painel reduz antes de enviar** (canvas, até 800 px, JPEG, orientação aplicada). O original não sai do computador.
3. **O servidor não confia no painel.** Confere a estrutura do JPEG e o regrava só com os segmentos necessários para exibir:
   EXIF/GPS, comentários e bytes após o fim são descartados. Não decodifica os pixels, para não trazer uma biblioteca nativa
   de imagem à API. Quem usar a API diretamente deve enviar a foto já na orientação certa.
4. **O corpo `image/jpeg` tem limite próprio** (264 KB). Os demais corpos continuam em 64 KB. No gateway, o domínio da API
   continua em 64 KB: o painel fala com a API pela rede interna.
5. **O catálogo assinado leva só o SHA-256 e as dimensões.** O terminal baixa por hash, confere os bytes antes de mostrar
   (também os que já estavam em disco) e apaga as fotos que saíram do catálogo.
6. **Foto nunca bloqueia venda.** Baixa em segundo plano depois do catálogo; sem foto ou com falha, aparece a inicial do
   produto. Se nenhum produto da lista tem foto, o cartão continua compacto.
7. **Acesso:** proprietário e gerente alteram; supervisor vê. Auditoria: `PRODUCT_IMAGE_SET` e `PRODUCT_IMAGE_REMOVED`, com o
   hash. A foto substituída não é guardada.

## Consequências

- Sem foto por variação, galeria, vídeo ou unidade de medida (restante do CAT-005).
- A planilha (ADR 0021) não leva fotos.
- Direito de uso da imagem é responsabilidade do estabelecimento.
