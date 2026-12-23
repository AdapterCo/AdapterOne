-- KSEL-006 / CAT-008 (e a parte "combos" do PRICE-006): combos personalizáveis.
-- Um combo é um produto kind = 'COMBO' com preço próprio por loja. Seus grupos de escolha (os mesmos de KSEL-004)
-- podem ter opções que apontam para um item do cardápio (component_variant_id): "Escolha o lanche", "Escolha a bebida".
-- O acréscimo da opção (price_minor) continua valendo ("batata grande +R$ 3,00").
-- Estoque: o combo não tem estoque próprio; cada unidade reserva/baixa uma unidade de cada componente escolhido.
ALTER TABLE products ADD COLUMN kind text NOT NULL DEFAULT 'STANDARD' CHECK (kind IN ('STANDARD', 'COMBO'));

ALTER TABLE modifiers ADD COLUMN component_variant_id uuid;
ALTER TABLE modifiers ADD CONSTRAINT modifiers_component_fk
  FOREIGN KEY (tenant_id, component_variant_id) REFERENCES variants(tenant_id, id);

-- Item do pedido: false para o combo (o estoque está nos componentes). Pedidos antigos continuam true.
ALTER TABLE order_items ADD COLUMN stock_tracked boolean NOT NULL DEFAULT true;

-- Componentes reservados por linha do pedido (snapshot da quantidade por variação componente).
CREATE TABLE order_item_components (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  order_id uuid NOT NULL,
  line_no integer NOT NULL,
  variant_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 2000),
  PRIMARY KEY (tenant_id, order_id, line_no, variant_id),
  CONSTRAINT order_item_components_item_fk FOREIGN KEY (tenant_id, order_id, line_no) REFERENCES order_items(tenant_id, order_id, line_no),
  CONSTRAINT order_item_components_variant_fk FOREIGN KEY (tenant_id, variant_id) REFERENCES variants(tenant_id, id)
);
ALTER TABLE order_item_components ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON order_item_components
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT ON order_item_components TO adapter_app;
