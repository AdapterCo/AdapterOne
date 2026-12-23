-- PRICE-006: "leve X, pague Y" por produto. A cada X unidades do produto no pedido (itens fora de promoção),
-- X - Y unidades saem de graça; as gratuitas são as de menor preço base (sem adicionais). Uma oferta ativa por
-- produto. Não convive com faixas de desconto por quantidade no mesmo produto (o serviço recusa a criação).
-- Ofertas não são apagadas: são desativadas.
CREATE TABLE multibuy_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  product_id uuid NOT NULL,
  buy_quantity integer NOT NULL CHECK (buy_quantity BETWEEN 2 AND 20),
  pay_quantity integer NOT NULL CHECK (pay_quantity >= 1),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT multibuy_offers_pay_lt_buy CHECK (pay_quantity < buy_quantity),
  CONSTRAINT multibuy_offers_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT multibuy_offers_product_fk FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);
CREATE UNIQUE INDEX multibuy_offers_active_ux ON multibuy_offers (tenant_id, product_id) WHERE active;

ALTER TABLE multibuy_offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON multibuy_offers
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE ON multibuy_offers TO adapter_app;

-- Snapshot no item: unidades gratuitas desta linha, desconto correspondente (centavos, sobre subtotal_minor) e a
-- oferta aplicada. O valor líquido da linha é subtotal_minor - quantity_discount_minor - multibuy_discount_minor.
ALTER TABLE order_items ADD COLUMN multibuy_offer_id uuid;
ALTER TABLE order_items ADD COLUMN multibuy_free_units integer NOT NULL DEFAULT 0;
ALTER TABLE order_items ADD COLUMN multibuy_discount_minor integer NOT NULL DEFAULT 0;
ALTER TABLE order_items ADD CONSTRAINT order_items_multibuy_fk
  FOREIGN KEY (tenant_id, multibuy_offer_id) REFERENCES multibuy_offers(tenant_id, id);
ALTER TABLE order_items ADD CONSTRAINT order_items_multibuy_ck CHECK (
  multibuy_discount_minor >= 0 AND multibuy_discount_minor <= subtotal_minor
  AND multibuy_free_units >= 0 AND multibuy_free_units <= quantity
  AND ((multibuy_discount_minor = 0) = (multibuy_offer_id IS NULL))
  AND ((multibuy_discount_minor = 0) = (multibuy_free_units = 0))
  AND (promotion_id IS NULL OR multibuy_discount_minor = 0)
  AND (quantity_discount_minor = 0 OR multibuy_discount_minor = 0));
