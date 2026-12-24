-- POS-012: consulta das vendas do próprio operador por dia de operação.
CREATE INDEX orders_operator_day_ix ON orders (tenant_id, operator_id, business_date DESC, created_at DESC) WHERE operator_id IS NOT NULL;
