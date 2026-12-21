-- SHIFT-002: every POS sale belongs to the shift it was rung up in, so shift totals never depend on
-- time windows. Kiosk orders keep shift_id NULL. Composite key keeps the link inside the tenant.
ALTER TABLE operator_shifts ADD CONSTRAINT operator_shifts_tenant_id_key UNIQUE (tenant_id, id);

ALTER TABLE orders ADD COLUMN shift_id uuid;
ALTER TABLE orders ADD CONSTRAINT orders_shift_fk
  FOREIGN KEY (tenant_id, shift_id) REFERENCES operator_shifts(tenant_id, id);
ALTER TABLE orders ADD CONSTRAINT orders_shift_only_pdv_ck CHECK (shift_id IS NULL OR channel = 'PDV');
CREATE INDEX orders_shift_idx ON orders(tenant_id, shift_id) WHERE shift_id IS NOT NULL;

-- STAFF-003: shifts closed by an administrator (e.g. after blocking the operator) record who closed them.
ALTER TABLE operator_shifts ADD COLUMN closed_by_user_id uuid;
