'use client';

export default function PanelError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card" role="alert" aria-live="assertive">
      <div className="eyebrow">One Manager</div>
      <h1>Não foi possível carregar esta área</h1>
      <p className="muted">Verifique a conexão e tente novamente. Nenhuma operação financeira foi alterada por esta falha.</p>
      <button type="button" onClick={reset}>Tentar novamente</button>
    </div>
  );
}
