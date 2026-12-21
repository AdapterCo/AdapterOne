'use client';

export default function DevicesError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card" role="alert" aria-live="assertive">
      <div className="eyebrow">Equipamentos</div>
      <h1>Não foi possível carregar os dispositivos</h1>
      <p className="muted">A API pode estar indisponível ou a sessão pode ter expirado. Nenhuma alteração foi executada.</p>
      <button type="button" onClick={reset}>Tentar novamente</button>
    </div>
  );
}
