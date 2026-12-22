-- KSEL-004: adicionais e retirada de ingredientes por produto. Um grupo ("Adicionais", "Retirar", "Ponto da carne")
-- tem mínimo e máximo de escolhas; cada opção tem um acréscimo em centavos (0 para retirar). O servidor valida e
-- precifica; o item do pedido guarda o que foi escolhido, com nome e preço do momento.
CREATE TABLE modifier_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  product_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40 AND name !~ '[[:cntrl:]]'),
  min_select integer NOT NULL DEFAULT 0 CHECK (min_select BETWEEN 0 AND 10),
  max_select integer NOT NULL CHECK (max_select BETWEEN 1 AND 10),
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT modifier_groups_range_ck CHECK (min_select <= max_select),
  CONSTRAINT modifier_groups_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT modifier_groups_product_fk FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);
CREATE UNIQUE INDEX modifier_groups_name_ux ON modifier_groups (tenant_id, product_id, lower(name));

CREATE TABLE modifiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  group_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40 AND name !~ '[[:cntrl:]]'),
  price_minor integer NOT NULL DEFAULT 0 CHECK (price_minor BETWEEN 0 AND 100000),
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT modifiers_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT modifiers_group_fk FOREIGN KEY (tenant_id, group_id) REFERENCES modifier_groups(tenant_id, id)
);
CREATE UNIQUE INDEX modifiers_name_ux ON modifiers (tenant_id, group_id, lower(name));

ALTER TABLE modifier_groups ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON modifier_groups
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
ALTER TABLE modifiers ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON modifiers
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE ON modifier_groups, modifiers TO adapter_app;

-- Snapshot no item: opções escolhidas [{id, group, name, priceMinor}] e a soma por unidade, já incluída em
-- unit_price_minor (e em regular_unit_price_minor quando há promoção).
ALTER TABLE order_items ADD COLUMN modifiers jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(modifiers) = 'array' AND jsonb_array_length(modifiers) <= 20);
ALTER TABLE order_items ADD COLUMN modifiers_minor integer NOT NULL DEFAULT 0
  CHECK (modifiers_minor >= 0 AND modifiers_minor < unit_price_minor);
