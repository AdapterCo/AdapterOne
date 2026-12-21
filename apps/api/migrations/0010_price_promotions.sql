-- PRICE-002 / KUI-007: preço promocional por loja e variação, com início e fim. Nunca aumenta o preço: o servidor
-- cobra o menor entre o preço da loja e a promoção vigente. Promoções não são editadas: encerrar = cancelled_at.
-- Sobreposição (mesma loja e variação) é recusada pelo serviço sob lock da linha de preço da loja.
CREATE TABLE price_promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  branch_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  amount_minor integer NOT NULL CHECK (amount_minor BETWEEN 1 AND 10000000),
  label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 40 AND label !~ '[[:cntrl:]]'),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  cancelled_at timestamptz,
  created_by_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT price_promotions_period_ck CHECK (ends_at > starts_at AND ends_at - starts_at <= interval '366 days'),
  CONSTRAINT price_promotions_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT price_promotions_branch_fk FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id),
  CONSTRAINT price_promotions_variant_fk FOREIGN KEY (tenant_id, variant_id) REFERENCES variants(tenant_id, id)
);
CREATE INDEX price_promotions_lookup_ix ON price_promotions (tenant_id, branch_id, variant_id, ends_at) WHERE cancelled_at IS NULL;

ALTER TABLE price_promotions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON price_promotions
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE ON price_promotions TO adapter_app;

-- Snapshot no item: preço normal no momento da venda e qual promoção foi aplicada (null = sem promoção).
ALTER TABLE order_items ADD COLUMN regular_unit_price_minor integer CHECK (regular_unit_price_minor BETWEEN 1 AND 10000000);
ALTER TABLE order_items ADD COLUMN promotion_id uuid;
ALTER TABLE order_items ADD CONSTRAINT order_items_promotion_fk
  FOREIGN KEY (tenant_id, promotion_id) REFERENCES price_promotions(tenant_id, id);
ALTER TABLE order_items ADD CONSTRAINT order_items_promotion_ck
  CHECK ((promotion_id IS NULL) = (regular_unit_price_minor IS NULL) AND (regular_unit_price_minor IS NULL OR regular_unit_price_minor > unit_price_minor));
