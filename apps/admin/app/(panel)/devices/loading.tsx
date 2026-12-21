export default function DevicesLoading() {
  return (
    <div aria-live="polite" aria-busy="true">
      <div className="page-head">
        <div>
          <div className="eyebrow">Equipamentos</div>
          <h1>Carregando dispositivos…</h1>
          <p>Consultando saúde da API e dos adapters.</p>
        </div>
      </div>
      <div className="grid grid-3">
        {[1, 2, 3].map(i => <div className="card" key={i} style={{ minHeight: 92 }}><div className="skeleton" /></div>)}
      </div>
    </div>
  );
}
