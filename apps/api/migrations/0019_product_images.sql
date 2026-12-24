-- CAT-005: uma foto por produto. O servidor guarda só JPEG já conferido e sem metadados (EXIF/GPS); o hash vai no
-- catálogo assinado e o terminal confere o arquivo recebido contra ele. Trocar a foto substitui a linha: não há
-- histórico de imagem (a auditoria registra a troca e o hash).
CREATE TABLE product_images (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  product_id uuid NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  width integer NOT NULL CHECK (width BETWEEN 100 AND 1200),
  height integer NOT NULL CHECK (height BETWEEN 100 AND 1200),
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 100 AND 204800),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, product_id),
  CONSTRAINT product_images_product_fk FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);
-- JPEG já é comprimido: não gastar CPU tentando comprimir de novo.
ALTER TABLE product_images ALTER COLUMN data SET STORAGE EXTERNAL;
CREATE INDEX product_images_sha_ix ON product_images (tenant_id, sha256);
ALTER TABLE product_images ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON product_images
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON product_images TO adapter_app;
