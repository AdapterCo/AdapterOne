-- Order search in One Manager: newest first across stores, and the history of one order.
CREATE INDEX orders_recent_ix ON orders (tenant_id, created_at DESC, id DESC);
CREATE INDEX audit_events_entity_ix ON audit_events (tenant_id, entity_id, created_at);
