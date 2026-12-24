-- DEV-008: modo manutenção. Bloqueia vendas novas no equipamento; pedido já criado segue até o fim.
ALTER TABLE devices
  ADD COLUMN maintenance_since timestamptz,
  ADD COLUMN maintenance_reason text CHECK (char_length(maintenance_reason) BETWEEN 3 AND 120),
  ADD CONSTRAINT devices_maintenance_ck CHECK (maintenance_reason IS NULL OR maintenance_since IS NOT NULL);
