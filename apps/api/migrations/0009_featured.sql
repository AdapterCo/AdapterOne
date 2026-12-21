-- KUI-007: produto em destaque, marcado pelo estabelecimento. "Mais pedidos" é calculado a partir de pedidos pagos
-- (sem coluna própria); "em promoção" depende de preços promocionais (PRICE-002), ainda não implementados.
ALTER TABLE products ADD COLUMN featured boolean NOT NULL DEFAULT false;
