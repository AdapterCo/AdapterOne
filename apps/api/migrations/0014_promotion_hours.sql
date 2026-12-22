-- PRICE-007: happy hour. A promotion may be limited to weekly windows in the branch's local time, inside its
-- [starts_at, ends_at) period. No window rows = the whole period (PRICE-002 behaviour, unchanged).
-- Windows are [start_minute, end_minute) on a local weekday (0 = Sunday); crossing midnight = two windows.
-- Rows are written once with the promotion (promotions are never edited), so no UPDATE/DELETE grant.
CREATE TABLE price_promotion_windows (
  tenant_id uuid NOT NULL,
  promotion_id uuid NOT NULL,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_minute smallint NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
  end_minute smallint NOT NULL CHECK (end_minute BETWEEN 1 AND 1440),
  CHECK (end_minute > start_minute),
  PRIMARY KEY (tenant_id, promotion_id, weekday, start_minute),
  FOREIGN KEY (tenant_id, promotion_id) REFERENCES price_promotions(tenant_id, id)
);

ALTER TABLE price_promotion_windows ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON price_promotion_windows
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT ON price_promotion_windows TO adapter_app;
