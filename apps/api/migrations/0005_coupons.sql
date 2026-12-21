-- Coupons (KEND-002, PRICE-005, PRICE-009, PRICE-010): authoritative server-side discount.
-- Money is integer centavos; percentages are integer basis points (1 bp = 0,01%).
CREATE TABLE coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
  description text NOT NULL DEFAULT '',
  kind text NOT NULL CHECK (kind IN ('PERCENT', 'FIXED')),
  percent_bp integer CHECK (percent_bp BETWEEN 1 AND 10000),
  amount_minor integer CHECK (amount_minor BETWEEN 1 AND 10000000),
  max_discount_minor integer CHECK (max_discount_minor BETWEEN 1 AND 10000000),
  min_subtotal_minor integer NOT NULL DEFAULT 0 CHECK (min_subtotal_minor BETWEEN 0 AND 100000000),
  channels text[] NOT NULL CHECK (cardinality(channels) >= 1 AND channels <@ ARRAY['KIOSK', 'PDV']),
  branch_id uuid,
  starts_at timestamptz,
  ends_at timestamptz,
  max_uses integer CHECK (max_uses >= 1),
  uses_count integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_by_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CONSTRAINT coupons_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT coupons_code_key UNIQUE (tenant_id, code),
  CONSTRAINT coupons_branch_fk FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id),
  CONSTRAINT coupons_kind_value_ck CHECK (
    (kind = 'PERCENT' AND percent_bp IS NOT NULL AND amount_minor IS NULL)
    OR (kind = 'FIXED' AND amount_minor IS NOT NULL AND percent_bp IS NULL AND max_discount_minor IS NULL)),
  CONSTRAINT coupons_window_ck CHECK (starts_at IS NULL OR ends_at IS NULL OR starts_at < ends_at),
  CONSTRAINT coupons_uses_ck CHECK (uses_count >= 0 AND (max_uses IS NULL OR uses_count <= max_uses))
);

-- One row per order that used a coupon. RELEASED returns the use when the order is cancelled or expires.
CREATE TABLE coupon_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  coupon_id uuid NOT NULL,
  order_id uuid NOT NULL,
  discount_minor integer NOT NULL CHECK (discount_minor >= 1),
  status text NOT NULL CHECK (status IN ('ACTIVE', 'RELEASED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  CONSTRAINT coupon_redemptions_order_key UNIQUE (tenant_id, order_id),
  CONSTRAINT coupon_redemptions_coupon_fk FOREIGN KEY (tenant_id, coupon_id) REFERENCES coupons(tenant_id, id),
  CONSTRAINT coupon_redemptions_order_fk FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id),
  CONSTRAINT coupon_redemptions_released_ck CHECK ((status = 'ACTIVE') = (released_at IS NULL))
);
CREATE INDEX coupon_redemptions_coupon_idx ON coupon_redemptions(tenant_id, coupon_id);

-- Order snapshot: subtotal (sum of lines), discount and the code as typed. total = subtotal - discount.
ALTER TABLE orders ADD COLUMN subtotal_minor integer;
UPDATE orders SET subtotal_minor = total_minor;
ALTER TABLE orders ALTER COLUMN subtotal_minor SET NOT NULL;
ALTER TABLE orders ADD COLUMN discount_minor integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN coupon_code text;
ALTER TABLE orders ADD CONSTRAINT orders_discount_ck CHECK (
  discount_minor >= 0 AND discount_minor < subtotal_minor AND total_minor = subtotal_minor - discount_minor
  AND ((discount_minor = 0) = (coupon_code IS NULL)));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coupons', 'coupon_redemptions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant())', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON coupons, coupon_redemptions TO adapter_app;
