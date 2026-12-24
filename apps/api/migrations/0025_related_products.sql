-- KUI-008 / CAT-009: produtos relacionados, escolhidos pelo estabelecimento, que o totem sugere antes de finalizar.
-- One direction only: product_id suggests related_product_id.
CREATE TABLE product_relations (
  tenant_id uuid NOT NULL,
  product_id uuid NOT NULL,
  related_product_id uuid NOT NULL,
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 3),
  CHECK (related_product_id <> product_id),
  PRIMARY KEY (tenant_id, product_id, related_product_id),
  UNIQUE (tenant_id, product_id, position),
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id),
  FOREIGN KEY (tenant_id, related_product_id) REFERENCES products(tenant_id, id)
);
CREATE INDEX product_relations_related_idx ON product_relations(tenant_id, related_product_id);

ALTER TABLE product_relations ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON product_relations
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON product_relations TO adapter_app;
