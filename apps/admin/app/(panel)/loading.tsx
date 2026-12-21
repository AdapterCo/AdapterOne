export default function PanelLoading() {
  return (
    <div aria-live="polite" aria-busy="true">
      <div className="page-head">
        <div>
          <div className="eyebrow">One Manager</div>
          <h1>Carregando dados…</h1>
          <p>Aguarde enquanto consultamos a operação autorizada.</p>
        </div>
      </div>
      <div className="grid grid-3">
        {[1, 2, 3].map(i => <div className="card" key={i} style={{ minHeight: 112 }}><div className="skeleton" /><div className="skeleton skeleton-short" /></div>)}
      </div>
    </div>
  );
}
