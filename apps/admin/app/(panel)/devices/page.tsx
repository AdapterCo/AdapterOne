import { ActionForm, Submit } from '@/components/ActionForm';
import { api } from '@/lib/api';
import { branchScope } from '@/lib/branch';
import { when } from '@/lib/format';
import { createEnrollmentCode, createOperator, revokeDevice, setDeviceMaintenance } from '../actions';
import { StatusBadge } from '@/components/StatusBadge';

export default async function DevicesPage() {
  const { branches, branchId, query } = await branchScope();
  const [devices, health] = await Promise.all([
    api<any[]>('GET', `/v1/admin/devices${query}`),
    api<any>('GET', '/health'),
  ]);
  const branchName = new Map(branches.map(b => [b.id, b.name]));
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Equipamentos</div>
          <h1>Dispositivos e operadores</h1>
          <p>One Kiosk (autoatendimento) e One POS (caixa assistido). A ativação usa código de uso único.</p>
        </div>
      </div>
      <div className="card">
        <div className="page-head" style={{ marginBottom: 14 }}>
          <div>
            <div className="eyebrow">Saúde da plataforma</div>
            <h2>Adapters e conectividade</h2>
          </div>
          <div aria-live="polite"><StatusBadge tone={health?.status === 'ok' ? 'ok' : 'bad'} label={health?.status === 'ok' ? 'API operacional' : 'API indisponível'} /></div>
        </div>
        <div className="grid grid-3" style={{ marginBottom: 20 }}>
          {(health?.peripherals ?? []).map((p: any) => (
            <div className="card" key={p.kind} style={{ padding: 14 }}>
              <b>{p.kind === 'PIN_PAD' ? 'Pin Pad' : p.kind === 'PRINTER' ? 'Impressora' : 'Scanner'}</b>
              <div><StatusBadge tone={p.health?.status === 'READY' ? 'ok' : 'warn'} label={p.health?.status === 'READY' ? 'Pronto' : 'Não configurado'} /></div>
              <div className="muted" style={{ fontSize: 12, marginTop: 5 }}>{p.health?.detail ?? 'Sem informação'}</div>
            </div>
          ))}
        </div>
        <div className="table-scroll">
        <table>
          <thead><tr><th>Nome</th><th>Modo</th><th>Loja</th><th>Plataforma</th><th>Último contato</th><th>Saúde</th><th></th></tr></thead>
          <tbody>
            {devices.map(d => {
              const online = d.lastSeenAt && Date.now() - Date.parse(d.lastSeenAt) < 5 * 60_000;
              return (
                <tr key={d.id}>
                  <td><b>{d.name}</b><div className="muted" style={{ fontSize: 12 }}>v{d.appVersion ?? '—'}</div></td>
                  <td><span className="badge info">{d.mode === 'PDV' ? 'One POS' : 'One Kiosk'}</span></td>
                  <td>{branchName.get(d.branchId) ?? '—'}</td>
                  <td>{d.platform === 'ANDROID' ? 'Android' : 'Windows'}</td>
                  <td>{d.status === 'REVOKED' ? <StatusBadge tone="bad" label="Revogado" /> : <><StatusBadge tone={online ? 'ok' : 'warn'} label={online ? 'Online' : 'Offline'} /> <span className="muted">{when(d.lastSeenAt)}</span></>}
                    {d.status !== 'REVOKED' && d.maintenanceSince && <div style={{ marginTop: 4 }}><StatusBadge tone="warn" label="Em manutenção" /> <span className="muted">desde {when(d.maintenanceSince)}{d.maintenanceReason ? ` · ${d.maintenanceReason}` : ''}</span></div>}
                    {d.openOrder && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Pedido em andamento</div>}</td>
                  <td className="muted" style={{ fontSize: 12.5 }}>
                    {d.health ? <>Pin pad: {d.health.pinpad ?? '—'} · Impressora: {d.health.printer ?? '—'} · Scanner: {d.health.scanner ?? '—'} · Rede: {d.health.connectivity ?? '—'}{d.health.pendingLocalEvents ? ` · ${d.health.pendingLocalEvents} pendentes` : ''}</> : '—'}
                  </td>
                  <td>
                    {d.status !== 'REVOKED' && (
                      <ActionForm className="stack" action={setDeviceMaintenance} confirm={d.maintenanceSince ? undefined : `Colocar "${d.name}" em manutenção? Ele para de aceitar vendas novas.`}>
                        <input type="hidden" name="id" value={d.id} />
                        <input type="hidden" name="on" value={d.maintenanceSince ? '0' : '1'} />
                        {!d.maintenanceSince && <input name="reason" minLength={3} maxLength={120} placeholder="Motivo (opcional)" aria-label={`Motivo da manutenção de ${d.name}`} />}
                        <Submit>{d.maintenanceSince ? 'Encerrar manutenção' : 'Manutenção'}</Submit>
                      </ActionForm>
                    )}
                    {d.status !== 'REVOKED' && (
                      <ActionForm action={revokeDevice} confirm={`Revogar "${d.name}"? O dispositivo precisará de nova ativação.`}>
                        <input type="hidden" name="id" value={d.id} />
                        <Submit className="danger">Revogar</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              );
            })}
            {devices.length === 0 && <tr><td colSpan={7} className="empty">Nenhum dispositivo ativado.</td></tr>}
          </tbody>
        </table>
        </div>
      </div>
      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <div className="card">
          <h2>Ativar novo dispositivo</h2>
          <ActionForm action={createEnrollmentCode} className="">
            <div className="grid" style={{ gap: 10 }}>
              <div className="field"><label htmlFor="ec-name">Nome</label><input id="ec-name" name="name" required minLength={2} maxLength={60} placeholder="Terminal entrada" /></div>
              <div className="field"><label htmlFor="ec-mode">Modo</label>
                <select id="ec-mode" name="mode"><option value="KIOSK">One Kiosk (autoatendimento)</option><option value="PDV">One POS (caixa assistido)</option></select></div>
              <div className="field"><label htmlFor="ec-branch">Loja</label>
                <select key={branchId} id="ec-branch" name="branchId" defaultValue={branchId || undefined} required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
              <Submit>Gerar código de ativação</Submit>
            </div>
          </ActionForm>
        </div>
        <div className="card">
          <h2>Novo operador de PDV</h2>
          <ActionForm action={createOperator} className="">
            <div className="grid" style={{ gap: 10 }}>
              <div className="field"><label htmlFor="op-name">Nome</label><input id="op-name" name="name" required minLength={2} maxLength={80} /></div>
              <div className="field"><label htmlFor="op-branch">Loja</label>
                <select key={branchId} id="op-branch" name="branchId" defaultValue={branchId}><option value="">Todas as lojas</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
              <div className="field"><label htmlFor="op-code">Código de acesso (6–12 dígitos)</label>
                <input id="op-code" name="accessCode" type="password" inputMode="numeric" pattern="\d{6,12}" required autoComplete="new-password" /></div>
              <Submit>Criar operador</Submit>
            </div>
          </ActionForm>
          <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>O código é guardado apenas como HMAC; cinco erros seguidos bloqueiam o PDV por 10 minutos.</p>
        </div>
      </div>
    </>
  );
}
