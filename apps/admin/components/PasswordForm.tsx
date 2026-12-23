import { changePasswordAction } from '@/app/auth-actions';
import { ActionForm, Submit } from '@/components/ActionForm';

/** GUAUTH-007: own password change; `forced` = first access with an operator-issued password. */
export function PasswordForm({ forced = false }: { forced?: boolean }) {
  return (
    <ActionForm action={changePasswordAction} className="">
      {forced && <input type="hidden" name="forced" value="1" />}
      <div className="field">
        <label htmlFor="pw-current">{forced ? 'Senha inicial' : 'Senha atual'}</label>
        <input id="pw-current" name="currentPassword" type="password" autoComplete="current-password" required autoFocus={forced} />
      </div>
      <div className="field">
        <label htmlFor="pw-new">Nova senha</label>
        <input id="pw-new" name="newPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required
          aria-describedby="pw-hint" />
      </div>
      <div className="field">
        <label htmlFor="pw-confirm">Repita a nova senha</label>
        <input id="pw-confirm" name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
      </div>
      <p id="pw-hint" className="muted" style={{ fontSize: 12.5, margin: '0 0 12px' }}>
        Pelo menos 12 caracteres, diferente da atual e sem o seu e-mail. Uma frase longa é mais fácil de lembrar e mais segura.
        As outras sessões desta conta serão encerradas.
      </p>
      <Submit>{forced ? 'Trocar senha e entrar' : 'Trocar senha'}</Submit>
    </ActionForm>
  );
}
