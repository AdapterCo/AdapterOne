import type { Metadata } from 'next';
import { Brand } from '@/components/Brand';
import { InviteAccept } from '@/components/InviteAccept';

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** STAFF-001: public page. The token travels after "#", so it never reaches server or gateway logs. */
export default function InvitePage() {
  return (
    <main className="auth">
      <div className="panel">
        <Brand subtitle="Convite para o painel" />
        <InviteAccept />
      </div>
    </main>
  );
}
