-- Row-level security, least-privilege grants and narrow SECURITY DEFINER lookups.
-- The application connects as adapter_app (NOBYPASSRLS, not table owner), so every policy applies.
-- Tenant context is set per transaction with set_config('app.tenant_id', ..., true).

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'branches','devices','device_enrollment_codes','device_credentials','device_tokens','operators',
    'operator_sessions','categories','products','variants','branch_prices','stock_positions',
    'stock_movements','catalog_versions','service_counters','orders','order_items','payments',
    'payment_events','incidents','outbox','audit_events'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant())', t);
  END LOOP;
END $$;

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY membership_visibility ON memberships
  USING (tenant_id = app_current_tenant() OR user_id = app_current_user())
  WITH CHECK (tenant_id = app_current_tenant());

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_visibility ON tenants
  USING (id = app_current_tenant()
         OR EXISTS (SELECT 1 FROM memberships m WHERE m.tenant_id = tenants.id AND m.user_id = app_current_user()));

-- ---------- grants ----------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO adapter_app;

GRANT SELECT ON tenants TO adapter_app;
GRANT SELECT, UPDATE ON users TO adapter_app;
GRANT SELECT ON memberships TO adapter_app;
GRANT SELECT, INSERT, UPDATE ON admin_sessions TO adapter_app;
GRANT INSERT ON security_events TO adapter_app;

GRANT SELECT, INSERT, UPDATE ON
  branches, devices, device_enrollment_codes, device_credentials, device_tokens, operators, operator_sessions,
  categories, products, variants, branch_prices, stock_positions, catalog_versions, service_counters,
  orders, payments, incidents, outbox
TO adapter_app;
-- Snapshot and ledger tables: insert/read only (no UPDATE/DELETE grant; triggers also forbid it).
GRANT SELECT, INSERT ON order_items, stock_movements, payment_events, audit_events TO adapter_app;

-- ---------- SECURITY DEFINER lookups (pre-tenant authentication) ----------
-- Each returns the minimum needed and takes only a SHA-256 hash of a 256-bit secret.

CREATE FUNCTION auth_device_token(p_hash bytea)
RETURNS TABLE (tenant_id uuid, device_id uuid, branch_id uuid, mode text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT d.tenant_id, d.id, d.branch_id, d.mode
  FROM device_tokens t
  JOIN devices d ON d.tenant_id = t.tenant_id AND d.id = t.device_id
  JOIN tenants te ON te.id = d.tenant_id
  WHERE t.token_hash = p_hash AND t.revoked_at IS NULL AND t.expires_at > now()
    AND d.status = 'ACTIVE' AND te.status = 'ACTIVE'
$$;

CREATE FUNCTION auth_device_credential(p_device uuid, p_hash bytea)
RETURNS TABLE (tenant_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.tenant_id
  FROM device_credentials c
  JOIN devices d ON d.tenant_id = c.tenant_id AND d.id = c.device_id
  JOIN tenants te ON te.id = d.tenant_id
  WHERE c.device_id = p_device AND c.secret_hash = p_hash AND c.revoked_at IS NULL
    AND d.status = 'ACTIVE' AND te.status = 'ACTIVE'
$$;

CREATE FUNCTION consume_enrollment_code(p_hash bytea)
RETURNS TABLE (tenant_id uuid, code_id uuid, branch_id uuid, name text, mode text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE device_enrollment_codes c SET used_at = now()
  WHERE c.code_hash = p_hash AND c.used_at IS NULL AND c.expires_at > now()
    AND EXISTS (SELECT 1 FROM tenants te WHERE te.id = c.tenant_id AND te.status = 'ACTIVE')
  RETURNING c.tenant_id, c.id, c.branch_id, c.name, c.mode
$$;

-- Platform-wide stuck payment discovery for the recovery job: ids only, no payload.
CREATE FUNCTION stale_payments(p_older_than interval, p_limit integer)
RETURNS TABLE (tenant_id uuid, payment_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.tenant_id, p.id FROM payments p
  WHERE p.status IN ('CREATED','PENDING') AND p.updated_at < now() - p_older_than
  ORDER BY p.updated_at LIMIT LEAST(p_limit, 500)
$$;

CREATE FUNCTION stale_orders(p_older_than interval, p_limit integer)
RETURNS TABLE (tenant_id uuid, order_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT o.tenant_id, o.id FROM orders o
  WHERE o.status = 'AWAITING_PAYMENT' AND o.updated_at < now() - p_older_than
  ORDER BY o.updated_at LIMIT LEAST(p_limit, 500)
$$;

REVOKE ALL ON FUNCTION auth_device_token(bytea), auth_device_credential(uuid, bytea), consume_enrollment_code(bytea),
  stale_payments(interval, integer), stale_orders(interval, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_device_token(bytea), auth_device_credential(uuid, bytea), consume_enrollment_code(bytea),
  stale_payments(interval, integer), stale_orders(interval, integer) TO adapter_app;
GRANT EXECUTE ON FUNCTION app_current_tenant(), app_current_user() TO adapter_app;
