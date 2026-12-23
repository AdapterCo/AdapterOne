-- GUAUTH-001/007: password change (mandatory after an operator-issued password) and MFA rotation.
-- password_must_change: set by the provisioning/emergency CLIs; the API then only allows the session, logout,
--   tenant selection and the password change itself.
-- password_changed_at: NULL while the account still uses the password it was created with.
-- mfa_pending_enc: new TOTP secret sealed with the data key (AAD "mfa-pending:<user id>") until confirmed with a
--   code from it; it replaces mfa_secret_enc only then, so a half-finished rotation never locks the user out.
ALTER TABLE users
  ADD COLUMN password_must_change boolean NOT NULL DEFAULT false,
  ADD COLUMN password_changed_at timestamptz,
  ADD COLUMN mfa_pending_enc text,
  ADD COLUMN mfa_pending_expires_at timestamptz,
  ADD CONSTRAINT users_mfa_pending_ck CHECK ((mfa_pending_enc IS NULL) = (mfa_pending_expires_at IS NULL));
