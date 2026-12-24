'use client';
import { useActionState, useEffect, useRef, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

export interface ActionResult { ok: boolean; message: string; secret?: string; link?: string }
type Action = (prev: ActionResult | null, data: FormData) => Promise<ActionResult>;

/**
 * Form bound to a Server Action; shows the result inline. `secret` is shown once (e.g. enrollment codes).
 * A <select> that edits a saved value needs key={savedValue}: on reset React would put back the option it was mounted
 * with, and saving again would silently undo the change.
 */
export function ActionForm({ action, children, className = 'inline', confirm }: { action: Action; children: ReactNode; className?: string; confirm?: string }) {
  const form = useRef<HTMLFormElement>(null);
  const refused = useRef(false);
  const [state, formAction] = useActionState(async (prev: ActionResult | null, data: FormData) => {
    refused.current = false;
    const result = await action(prev, data);
    refused.current = !result.ok;
    return result;
  }, null);
  // React resets the form after every action; when it was refused, keep what was typed so it can be corrected.
  // Native listener: React does not deliver its own events while it commits, which is when it resets.
  useEffect(() => {
    const el = form.current;
    const keep = (e: Event) => { if (refused.current) e.preventDefault(); };
    el?.addEventListener('reset', keep);
    return () => el?.removeEventListener('reset', keep);
  }, []);
  return (
    <div>
      <form
        ref={form}
        action={formAction}
        className={className}
        onSubmit={e => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}
      >
        {children}
      </form>
      {state && (
        <div className={`msg ${state.ok ? 'ok' : 'err'}`} role={state.ok ? 'status' : 'alert'}>
          {state.message}
          {state.link && (
            <input readOnly value={state.link} aria-label="Link" onFocus={e => e.currentTarget.select()} style={{ display: 'block', width: '100%', minWidth: 280, marginTop: 8 }} />
          )}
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
