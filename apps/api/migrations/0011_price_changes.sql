-- PRICE-002: mudança agendada do preço normal de uma variação numa loja. Não é editada: cancelar = cancelled_at.
-- Aplicação: o servidor aplica as mudanças vencidas (effective_at <= now()) antes de precificar um pedido, gerar o
-- catálogo do terminal ou listar produtos no painel, na mesma transação, gravando o preço anterior e o horário.
-- Pedidos já criados nunca mudam: cada item guarda seu próprio preço.
CREATE TABLE price_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  branch_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  amount_minor integer NOT NULL CHECK (amount_minor BETWEEN 1 AND 10000000),
  effective_at timestamptz NOT NULL,
  previous_minor integer CHECK (previous_minor BETWEEN 1 AND 10000000),
  applied_at timestamptz,
  cancelled_at timestamptz,
  created_by_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT price_changes_state_ck CHECK (applied_at IS NULL OR cancelled_at IS NULL),
  CONSTRAINT price_changes_applied_ck CHECK ((applied_at IS NULL) = (previous_minor IS NULL)),
  CONSTRAINT price_changes_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT price_changes_branch_fk FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id),
  CONSTRAINT price_changes_variant_fk FOREIGN KEY (tenant_id, variant_id) REFERENCES variants(tenant_id, id)
);
-- Uma única mudança não cancelada por item, loja e instante.
CREATE UNIQUE INDEX price_changes_slot_ux ON price_changes (tenant_id, branch_id, variant_id, effective_at) WHERE cancelled_at IS NULL;
CREATE INDEX price_changes_due_ix ON price_changes (tenant_id, branch_id, effective_at) WHERE applied_at IS NULL AND cancelled_at IS NULL;

ALTER TABLE price_changes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON price_changes
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE ON price_changes TO adapter_app;
