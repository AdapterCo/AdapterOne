'use client';
import { useActionState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

export interface ActionResult { ok: boolean; message: string; secret?: string }
type Action = (prev: ActionResult | null, data: FormData) => Promise<ActionResult>;

/** Form bound to a Server Action; shows the result inline. `secret` is shown once (e.g. enrollment codes). */
export function ActionForm({ action, children, className = 'inline', confirm }: { action: Action; children: ReactNode; className?: string; confirm?: string }) {
  const [state, formAction] = useActionState(action, null);
  return (
    <div>
      <form
        action={formAction}
        className={className}
        onSubmit={e => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}
      >
        {children}
      </form>
      {state && (
        <div className={`msg ${state.ok ? 'ok' : 'err'}`} role={state.ok ? 'status' : 'alert'}>
          {state.message}
          {state.secret && <div style={{ marginTop: 8 }}><span className="secret-box">{state.secret}</span></div>}
        </div>
      )}
    </div>
  );
}

export function Submit({ children, className }: { children: ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" className={className} disabled={pending} aria-disabled={pending} aria-live="polite">{pending ? 'Aguarde…' : children}</button>;
}
