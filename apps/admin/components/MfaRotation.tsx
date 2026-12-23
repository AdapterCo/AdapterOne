'use client';
import { useActionState } from 'react';
import { mfaRotationAction, type MfaRotationState } from '@/app/auth-actions';
import { Submit } from '@/components/ActionForm';

/**
 * GUAUTH-007: replaces the authenticator. Step 1 proves the current factor; step 2 confirms a code from the new one.
 * The new key and its QR live only in this component's state and disappear when the page is left.
 */
export function MfaRotation() {
  const [state, action] = useActionState<MfaRotationState, FormData>(mfaRotationAction, { step: 'start' });
  if (state.step === 'done') {
    return (
      <div className="msg ok" role="status">
        Aplicativo autenticador trocado. Use somente o novo cadastro daqui em diante e apague o antigo do aplicativo.
        As outras sessões desta conta foram encerradas.
      </div>
    );
  }
  const error = state.error && <div className="msg err" role="alert">{state.error}</div>;
  if (state.step === 'confirm') {
    const until = new Date(state.expiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
    return (
      <form action={action}>
        <ol style={{ paddingLeft: 18, margin: '0 0 12px', fontSize: 13.5, lineHeight: 1.6 }}>
          <li>No aplicativo autenticador, toque em <b>+</b> e em <b>Ler código QR</b>, e aponte a câmera para o código abaixo.</li>
          <li>Sem câmera? Escolha <b>Inserir chave de configuração</b>, digite a chave abaixo e deixe <b>Baseada no horário</b>.</li>
          <li>Digite o código de 6 dígitos que aparecer no <b>novo</b> cadastro até as {until}.</li>
        </ol>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- data: URL generated on the server, never fetched */}
          <img src={state.qr} width={220} height={220} alt="Código QR para cadastrar o Adapter One no aplicativo autenticador" />
          <div>
            <div className="muted" style={{ fontSize: 12.5 }}>Chave para digitar</div>
            <code style={{ fontSize: 15, letterSpacing: '.06em', wordBreak: 'break-all' }}>{state.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 8, maxWidth: 320 }}>
              Não fotografe nem envie esta chave para ninguém: quem tiver a chave gera os seus códigos.
            </p>
          </div>
        </div>
        <div className="field" style={{ maxWidth: 240 }}>
          <label htmlFor="mfa-new">Código do novo cadastro</label>
          <input id="mfa-new" name="code" className="otp" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required />
        </div>
        {error}
        <Submit>Confirmar novo autenticador</Submit>
      </form>
    );
  }
  return (
    <form action={action}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="field" style={{ margin: 0, width: 240 }}>
          <label htmlFor="mfa-pw">Senha atual</label>
          <input id="mfa-pw" name="currentPassword" type="password" autoComplete="current-password" required />
        </div>
        <div className="field" style={{ margin: 0, width: 200 }}>
          <label htmlFor="mfa-code">Código do autenticador atual</label>
          <input id="mfa-code" name="code" className="otp" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required />
        </div>
        <Submit>Gerar novo cadastro</Submit>
      </div>
      {error}
    </form>
  );
}
