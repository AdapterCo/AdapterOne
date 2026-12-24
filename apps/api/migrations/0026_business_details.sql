-- MORG-001/003: dados cadastrais da empresa (branch_id nulo) e de cada loja. Declared by the owner, not checked with
-- the tax authority. The same CNPJ may appear in more than one row: a store may use the company's.
CREATE TABLE business_details (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  branch_id uuid,
  legal_name text CHECK (char_length(legal_name) BETWEEN 2 AND 150),
  tax_id text CHECK (tax_id ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  phone text CHECK (phone ~ '^[0-9]{10,11}$'),
  email text CHECK (char_length(email) <= 254),
  postal_code text CHECK (postal_code ~ '^[0-9]{8}$'),
  street text CHECK (char_length(street) BETWEEN 1 AND 120),
  street_number text CHECK (char_length(street_number) BETWEEN 1 AND 20),
  complement text CHECK (char_length(complement) BETWEEN 1 AND 60),
  district text CHECK (char_length(district) BETWEEN 1 AND 80),
  city text CHECK (char_length(city) BETWEEN 1 AND 80),
  state text CHECK (state ~ '^[A-Z]{2}$'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (tenant_id, branch_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)
);

ALTER TABLE business_details ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON business_details
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE ON business_details TO adapter_app;

-- The display name only, and only of the company in context (never its status).
GRANT UPDATE (name) ON tenants TO adapter_app;
CREATE POLICY tenant_update_guard ON tenants AS RESTRICTIVE FOR UPDATE
  USING (id = app_current_tenant()) WITH CHECK (id = app_current_tenant());
