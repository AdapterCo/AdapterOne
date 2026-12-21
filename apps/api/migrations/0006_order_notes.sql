-- KEND-004 (consumo no local ou retirada) and KSEL-005 (observações por item e por pedido).
-- Free text from the customer: length-limited and free of control characters; part of the order snapshot.
ALTER TABLE orders ADD COLUMN fulfillment text CHECK (fulfillment IN ('DINE_IN', 'TAKEAWAY'));
ALTER TABLE orders ADD COLUMN note text CHECK (char_length(note) BETWEEN 1 AND 200 AND note !~ '[[:cntrl:]]');
ALTER TABLE order_items ADD COLUMN note text CHECK (char_length(note) BETWEEN 1 AND 140 AND note !~ '[[:cntrl:]]');
