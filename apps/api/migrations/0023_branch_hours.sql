-- MORG-002: horário de funcionamento da loja, no fuso dela. Sem linhas = sempre aberta. Mesmo formato da 0008:
-- [start_minute, end_minute) por dia da semana (0 = domingo); período que passa da meia-noite são duas linhas.
CREATE TABLE branch_hours (
  tenant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_minute smallint NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
  end_minute smallint NOT NULL CHECK (end_minute BETWEEN 1 AND 1440),
  CHECK (end_minute > start_minute),
  PRIMARY KEY (tenant_id, branch_id, weekday, start_minute),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)
);

ALTER TABLE branch_hours ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON branch_hours
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, DELETE ON branch_hours TO adapter_app;
