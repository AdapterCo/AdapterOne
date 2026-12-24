import { ActionForm, Submit } from '@/components/ActionForm';
import { StatusBadge } from '@/components/StatusBadge';
import { api } from '@/lib/api';
import { ROLE, when } from '@/lib/format';
import { inviteMember, revokeInvite, updateMember } from '../actions';

type Member = {
  userId: string; name: string; email: string; role: string; status: 'ACTIVE' | 'DISABLED'; self: boolean; createdAt: string; lastAccessAt: string | null;
};
type Invite = { id: string; name: string; email: string; role: string; expiresAt: string; expired: boolean };

const RoleOptions = () => <><option value="MANAGER">Gerente</option><option value="SUPERVISOR">Supervisor</option></>;

/** STAFF-001/004: panel access. The API allows it to the owner only. */
export default async function TeamPage() {
  const s = await api('GET', '/v1/admin/auth/session');
  if (s.role !== 'OWNER') return <><h1>Equipe do painel</h1><p className="note">Somente o proprietário gerencia a equipe.</p></>;
  const { members, invites } = await api<{ members: Member[]; invites: Invite[] }>('GET', '/v1/admin/members');
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Equipe</div>
          <h1>Equipe do painel</h1>
          <p>Quem entra no One Manager. Operadores de caixa ficam em Operadores e não acessam o painel.</p>
        </div>
      </div>
      <div className="card table-scroll">
        <table>
          <thead><tr><th>Nome</th><th>Perfil</th><th>Acesso</th><th></th></tr></thead>
          <tbody>
            {members.map(m => (
              <tr key={m.userId}>
                <td><b>{m.name}</b>{m.self && ' (você)'}<div className="muted">{m.email}</div></td>
                <td>
                  {m.role === 'OWNER' ? ROLE[m.role] : (
                    <ActionForm action={updateMember}>
                      <input type="hidden" name="id" value={m.userId} />
                      <select key={m.role} name="role" defaultValue={m.role} aria-label={`Perfil de ${m.name}`}><RoleOptions /></select>
                      <Submit className="secondary">Salvar</Submit>
                    </ActionForm>
                  )}
                </td>
                <td><StatusBadge tone={m.status === 'ACTIVE' ? 'ok' : 'bad'} label={m.status === 'ACTIVE' ? 'Ativo' : 'Bloqueado'} />
                  <div className="muted" style={{ fontSize: 12.5 }}>{m.lastAccessAt ? `Último: ${when(m.lastAccessAt)}` : 'Ainda não entrou'}</div></td>
                <td>
                  {m.role !== 'OWNER' && (
                    <ActionForm action={updateMember}
                      confirm={m.status === 'ACTIVE' ? `Bloquear "${m.name}"? A pessoa sai do painel imediatamente.` : undefined}>
                      <input type="hidden" name="id" value={m.userId} />
                      <input type="hidden" name="status" value={m.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'} />
                      <Submit className={m.status === 'ACTIVE' ? 'danger' : 'secondary'}>{m.status === 'ACTIVE' ? 'Bloquear' : 'Desbloquear'}</Submit>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Convidar</h2>
        <p className="muted" style={{ fontSize: 13 }}>
          <b>Gerente</b> administra catálogo, preços, dispositivos, operadores e turnos. <b>Supervisor</b> só consulta, e pode conferir um
          pagamento no provedor. Nenhum dos dois altera a equipe nem cria lojas.
        </p>
        <ActionForm action={inviteMember}>
          <div className="field"><label htmlFor="iv-name">Nome</label><input id="iv-name" name="name" required minLength={2} maxLength={120} /></div>
          <div className="field"><label htmlFor="iv-email">E-mail</label><input id="iv-email" name="email" type="email" required maxLength={200} /></div>
          <div className="field"><label htmlFor="iv-role">Perfil</label><select id="iv-role" name="role"><RoleOptions /></select></div>
          <Submit>Gerar convite</Submit>
        </ActionForm>
      </div>
      {invites.length > 0 && (
        <div className="card table-scroll" style={{ marginTop: 16 }}>
          <h2>Convites em aberto</h2>
          <p className="muted" style={{ fontSize: 13 }}>Perdeu o link? Convide o mesmo e-mail de novo: o link anterior deixa de funcionar.</p>
          <table>
            <thead><tr><th>Nome</th><th>Perfil</th><th>Validade</th><th></th></tr></thead>
            <tbody>
              {invites.map(i => (
                <tr key={i.id}>
                  <td><b>{i.name}</b><div className="muted">{i.email}</div></td>
                  <td>{ROLE[i.role]}</td>
                  <td>{i.expired ? <StatusBadge tone="bad" label="Vencido" /> : `até ${when(i.expiresAt)}`}</td>
                  <td>
                    <ActionForm action={revokeInvite}>
                      <input type="hidden" name="id" value={i.id} />
                      <Submit className="danger">Cancelar convite</Submit>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
