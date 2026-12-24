'use client';
import { useActionState, useEffect, useState } from 'react';
import { inviteAction, type InviteState } from '@/app/auth-actions';
import { Submit } from '@/components/ActionForm';

/** Step 1 opens the invite; step 2 sends the person's own password and a code from the new authenticator. */
export function InviteAccept() {
  const [state, action] = useActionState<InviteState, FormData>(inviteAction, { step: 'start' });
  const [token, setToken] = useState<string | null>(null);
  // Controlled, so a wrong code does not erase the password already typed.
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  useEffect(() => setToken(window.location.hash.slice(1)), []);
  useEffect(() => { if (state.step === 'done') window.history.replaceState(null, '', '/convite'); }, [state.step]);

  if (state.step === 'done') {
    return (
      <>
        <div className="msg ok" role="status">Conta criada. Para entrar, use seu e-mail, a senha que você definiu e o <b>próximo</b> código do aplicativo.</div>
        <p style={{ marginTop: 16 }}><a className="button-link" href="/login">Entrar no painel</a></p>
      </>
    );
  }
  const error = state.error && <div className="msg err" role="alert">{state.error}</div>;
  if (token === '') return <p className="note">Abra o link completo que você recebeu. Este endereço está sem o código do convite.</p>;
  if (state.step === 'start') {
    return (
      <form action={action}>
        <p style={{ margin: 0, fontSize: 14 }}>
          Você vai definir uma senha e cadastrar um aplicativo autenticador, como Google Authenticator ou Microsoft Authenticator. Tenha o celular em mãos.
        </p>
        <input type="hidden" name="token" value={token ?? ''} />
        {error}
        <Submit>Começar cadastro</Submit>
      </form>
    );
  }
  return (
    <form action={action}>
      <p style={{ margin: 0, fontSize: 14 }}><b>{state.tenantName}</b> convidou você, {state.name}, como <b>{state.role}</b>.</p>
      <input type="hidden" name="token" value={token ?? ''} />
      <div className="field">
        <label htmlFor="iv-user">E-mail de acesso</label>
        <input id="iv-user" type="email" value={state.email} readOnly autoComplete="username" />
      </div>
      <div className="field">
        <label htmlFor="iv-pw">Crie uma senha</label>
        <input id="iv-pw" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required
          value={password} onChange={e => setPassword(e.target.value)} aria-describedby="iv-hint" />
        <span id="iv-hint" className="muted" style={{ fontSize: 12.5 }}>Pelo menos 12 caracteres, sem o seu e-mail.</span>
      </div>
      <div className="field">
        <label htmlFor="iv-pw2">Repita a senha</label>
        <input id="iv-pw2" name="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required
          value={again} onChange={e => setAgain(e.target.value)} />
      </div>
      <div style={{ textAlign: 'center' }}>
        <p style={{ fontSize: 13.5, textAlign: 'left', margin: '0 0 8px' }}>No aplicativo autenticador, toque em <b>+</b>, <b>Ler código QR</b> e aponte para:</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- data: URL generated on the server, never fetched */}
        <img src={state.qr} width={200} height={200} alt="Código QR para cadastrar o Adapter One no aplicativo autenticador" />
        <div className="muted" style={{ fontSize: 12.5 }}>Sem câmera? Digite esta chave:</div>
        <code style={{ fontSize: 13.5, wordBreak: 'break-all' }}>{state.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
        <p className="muted" style={{ fontSize: 12.5, margin: '6px 0 0' }}>Não fotografe nem envie esta chave: quem a tiver gera os seus códigos.</p>
      </div>
      <div className="field">
        <label htmlFor="iv-code">Código de 6 dígitos do aplicativo</label>
        <input id="iv-code" name="code" className="otp" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required />
      </div>
      {error}
      <Submit>Criar minha conta</Submit>
    </form>
  );
}
