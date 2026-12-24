-- STAFF-001/004: equipe do painel. O proprietário convida; a pessoa define a própria senha e o próprio MFA.
-- adapter_app continua sem INSERT em users e memberships: só accept_member_invite cria a conta, e só a partir de um
-- convite aberto, com o e-mail, a empresa e o perfil gravados nele.
ALTER TABLE memberships ADD COLUMN status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED'));

GRANT UPDATE (role, status) ON memberships TO adapter_app;
-- Nenhuma alteração pela API atinge ou cria um proprietário, nem vínculo de outra empresa.
CREATE POLICY membership_update_guard ON memberships AS RESTRICTIVE FOR UPDATE
  USING (tenant_id = app_current_tenant() AND role <> 'OWNER')
  WITH CHECK (tenant_id = app_current_tenant() AND role <> 'OWNER');

ALTER POLICY tenant_visibility ON tenants
  USING (id = app_current_tenant()
         OR EXISTS (SELECT 1 FROM memberships m WHERE m.tenant_id = tenants.id AND m.user_id = app_current_user() AND m.status = 'ACTIVE'));

CREATE TABLE member_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  email text NOT NULL CHECK (email = lower(email) AND char_length(email) <= 254),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  role text NOT NULL CHECK (role IN ('MANAGER','SUPERVISOR')),
  token_hash bytea NOT NULL UNIQUE,
  -- Id que a conta terá; o segredo MFA pendente já é selado para ele.
  user_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  mfa_secret_enc text,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  CHECK (accepted_at IS NULL OR revoked_at IS NULL)
);
CREATE UNIQUE INDEX member_invites_open ON member_invites(tenant_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL;
ALTER TABLE member_invites ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON member_invites USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT ON member_invites TO adapter_app;
GRANT UPDATE (mfa_secret_enc, revoked_at) ON member_invites TO adapter_app;

-- Antes do login não há empresa no contexto: devolve só os ids, a partir do hash de um segredo de 256 bits.
CREATE FUNCTION find_member_invite(p_hash bytea)
RETURNS TABLE (tenant_id uuid, invite_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT i.tenant_id, i.id FROM member_invites i JOIN tenants t ON t.id = i.tenant_id
  WHERE i.token_hash = p_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now() AND t.status = 'ACTIVE'
$$;

CREATE FUNCTION accept_member_invite(p_hash bytea, p_password_hash text, p_mfa_step bigint)
RETURNS TABLE (user_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE i member_invites%ROWTYPE;
BEGIN
  UPDATE member_invites m SET accepted_at = now()
  WHERE m.token_hash = p_hash AND m.accepted_at IS NULL AND m.revoked_at IS NULL AND m.expires_at > now()
    AND m.mfa_secret_enc IS NOT NULL
    AND EXISTS (SELECT 1 FROM tenants t WHERE t.id = m.tenant_id AND t.status = 'ACTIVE')
  RETURNING m.* INTO i;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO users(id, email, name, password_hash, mfa_secret_enc, mfa_last_step, password_changed_at)
    VALUES (i.user_id, i.email, i.name, p_password_hash, i.mfa_secret_enc, p_mfa_step, now());
  INSERT INTO memberships(tenant_id, user_id, role) VALUES (i.tenant_id, i.user_id, i.role);
  INSERT INTO security_events(user_id, event) VALUES (i.user_id, 'ACCOUNT_CREATED_BY_INVITE');
  RETURN QUERY SELECT i.user_id;
END $$;

REVOKE ALL ON FUNCTION find_member_invite(bytea), accept_member_invite(bytea, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_member_invite(bytea), accept_member_invite(bytea, text, bigint) TO adapter_app;
