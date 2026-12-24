-- PAY-016: how an incident ends. PAYMENT_UNKNOWN ends by itself when the provider gives a conclusive answer
-- (resolved_by null); the others are closed by an owner or manager, with a note. Closing never changes a payment.
ALTER TABLE incidents
  ADD COLUMN resolved_at timestamptz,
  ADD COLUMN resolved_by uuid REFERENCES users(id),
  ADD COLUMN resolution_note text CHECK (char_length(resolution_note) BETWEEN 5 AND 300);

-- Payments that already got a conclusive answer left their incident open.
UPDATE incidents i SET status = 'RESOLVED', resolved_at = now()
  FROM payments p
  WHERE p.tenant_id = i.tenant_id AND p.id = i.payment_id AND i.kind = 'PAYMENT_UNKNOWN' AND i.status = 'OPEN'
    AND p.status IN ('CONFIRMED', 'DECLINED', 'CANCELLED', 'REVERSED');

ALTER TABLE incidents
  ADD CONSTRAINT incidents_resolution CHECK ((status = 'RESOLVED') = (resolved_at IS NOT NULL)),
  ADD CONSTRAINT incidents_manual_note CHECK ((resolved_by IS NULL) = (resolution_note IS NULL));
CREATE INDEX incidents_open ON incidents(tenant_id, payment_id) WHERE status = 'OPEN';
