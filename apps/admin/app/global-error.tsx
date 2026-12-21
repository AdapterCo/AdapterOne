'use client';

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="pt-BR">
      <body>
        <main className="auth" style={{ minHeight: '100vh' }}>
          <section className="panel" role="alert">
            <p className="eyebrow">Adapter One</p>
            <h1>O Manager encontrou um erro</h1>
            <p className="muted">Nenhuma operação financeira foi confirmada por esta tela.</p>
            <button type="button" onClick={reset}>Tentar novamente</button>
          </section>
        </main>
      </body>
    </html>
  );
}
