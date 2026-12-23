-- Deployment readiness (/health/ready): the application role may read which migrations were applied, so a
-- container started against a database whose schema is behind the image reports "not ready" instead of serving.
-- Read-only; the table holds only file names, checksums and timestamps.
GRANT SELECT ON schema_migrations TO adapter_app;
