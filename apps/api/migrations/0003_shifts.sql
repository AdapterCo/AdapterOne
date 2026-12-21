CREATE TABLE operator_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  branch_id uuid NOT NULL,
  device_id uuid NOT NULL,
  operator_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CONSTRAINT operator_shifts_branch_fk FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id),
  CONSTRAINT operator_shifts_device_fk FOREIGN KEY (tenant_id, device_id) REFERENCES devices(tenant_id, id),
  CONSTRAINT operator_shifts_operator_fk FOREIGN KEY (tenant_id, operator_id) REFERENCES operators(tenant_id, id),
  CONSTRAINT operator_shifts_closed_at_ck CHECK ((status = 'OPEN' AND closed_at IS NULL) OR (status = 'CLOSED' AND closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX operator_shifts_one_open_per_device ON operator_shifts(device_id) WHERE status = 'OPEN';
CREATE INDEX operator_shifts_tenant_idx ON operator_shifts(tenant_id, opened_at DESC);

ALTER TABLE operator_shifts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_visibility ON operator_shifts USING (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE ON operator_shifts TO adapter_app;
