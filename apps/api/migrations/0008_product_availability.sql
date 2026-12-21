-- CAT-011: disponibilidade por canal e por horário (no fuso da loja). Branch availability is the branch price (existing).
-- No window rows = always available. Windows are [start_minute, end_minute) on a local weekday (0 = Sunday);
-- a period that crosses midnight is two windows.
ALTER TABLE products
  ADD COLUMN channels text[] NOT NULL DEFAULT '{KIOSK,PDV}'
    CONSTRAINT products_channels_ck CHECK (channels <@ ARRAY['KIOSK','PDV']::text[] AND cardinality(channels) >= 1);

CREATE TABLE product_availability_windows (
  tenant_id uuid NOT NULL,
  product_id uuid NOT NULL,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_minute smallint NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
  end_minute smallint NOT NULL CHECK (end_minute BETWEEN 1 AND 1440),
  CHECK (end_minute > start_minute),
  PRIMARY KEY (tenant_id, product_id, weekday, start_minute),
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);

ALTER TABLE product_availability_windows ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON product_availability_windows
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON product_availability_windows TO adapter_app;
