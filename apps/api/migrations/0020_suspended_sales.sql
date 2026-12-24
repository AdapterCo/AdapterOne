-- POS-008: venda suspensa no caixa. Guarda só o carrinho (itens, opções, observações, cupom digitado): não é pedido, não
-- reserva estoque nem cupom e não tem preço. Ao recuperar, o servidor recalcula tudo como em qualquer venda nova.
-- Um pedido já criado, com pagamento em andamento ou incerto, nunca passa por aqui.
CREATE TABLE suspended_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  branch_id uuid NOT NULL,
  device_id uuid NOT NULL,
  operator_id uuid NOT NULL,
  label text CHECK (char_length(label) BETWEEN 1 AND 40 AND label !~ '[[:cntrl:]]'),
  sale jsonb NOT NULL CHECK (jsonb_typeof(sale) = 'object'),
  summary text NOT NULL,
  units integer NOT NULL CHECK (units > 0),
  idempotency_key text NOT NULL,
  request_fingerprint bytea NOT NULL,
  status text NOT NULL DEFAULT 'SUSPENDED' CHECK (status IN ('SUSPENDED', 'RESUMED', 'DISCARDED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  closed_by_device_id uuid,
  closed_by_operator_id uuid,
  close_key text,
  CONSTRAINT suspended_sales_key UNIQUE (tenant_id, device_id, idempotency_key),
  CONSTRAINT suspended_sales_branch_fk FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id),
  CONSTRAINT suspended_sales_device_fk FOREIGN KEY (tenant_id, device_id) REFERENCES devices(tenant_id, id),
  CONSTRAINT suspended_sales_operator_fk FOREIGN KEY (tenant_id, operator_id) REFERENCES operators(tenant_id, id),
  CONSTRAINT suspended_sales_closed_device_fk FOREIGN KEY (tenant_id, closed_by_device_id) REFERENCES devices(tenant_id, id),
  CONSTRAINT suspended_sales_closed_operator_fk FOREIGN KEY (tenant_id, closed_by_operator_id) REFERENCES operators(tenant_id, id),
  CONSTRAINT suspended_sales_closed_ck CHECK ((status = 'SUSPENDED') = (closed_at IS NULL)
    AND (closed_at IS NULL) = (closed_by_device_id IS NULL) AND (closed_at IS NULL) = (closed_by_operator_id IS NULL)
    AND (closed_at IS NULL) = (close_key IS NULL))
);
CREATE INDEX suspended_sales_open_ix ON suspended_sales (tenant_id, branch_id, created_at) WHERE status = 'SUSPENDED';
ALTER TABLE suspended_sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON suspended_sales
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE ON suspended_sales TO adapter_app;
