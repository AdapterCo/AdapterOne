-- PRICE-003: desconto por quantidade e progressivo. Cada produto pode ter faixas ("a partir de 3 unidades: 10%");
-- vale a maior faixa atingida pela soma das unidades do produto no pedido. O desconto incide sobre o preço base
-- (sem adicionais) dos itens que não estão em promoção. Faixas não são apagadas: são desativadas.
CREATE TABLE quantity_discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  product_id uuid NOT NULL,
  min_quantity integer NOT NULL CHECK (min_quantity BETWEEN 2 AND 99),
  percent_bp integer NOT NULL CHECK (percent_bp BETWEEN 1 AND 9000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT quantity_discounts_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT quantity_discounts_product_fk FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);
CREATE UNIQUE INDEX quantity_discounts_tier_ux ON quantity_discounts (tenant_id, product_id, min_quantity) WHERE active;

ALTER TABLE quantity_discounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON quantity_discounts
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE ON quantity_discounts TO adapter_app;

-- Snapshot no item: desconto da linha (centavos, sobre subtotal_minor) e o percentual aplicado.
-- O valor líquido da linha é subtotal_minor - quantity_discount_minor.
ALTER TABLE order_items ADD COLUMN quantity_discount_minor integer NOT NULL DEFAULT 0;
ALTER TABLE order_items ADD COLUMN quantity_discount_bp integer;
ALTER TABLE order_items ADD CONSTRAINT order_items_quantity_discount_ck CHECK (
  quantity_discount_minor >= 0 AND quantity_discount_minor < subtotal_minor
  AND ((quantity_discount_minor = 0) = (quantity_discount_bp IS NULL))
  AND (quantity_discount_bp IS NULL OR quantity_discount_bp BETWEEN 1 AND 9000)
  AND (promotion_id IS NULL OR quantity_discount_minor = 0));
