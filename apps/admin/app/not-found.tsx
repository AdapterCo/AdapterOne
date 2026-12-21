import Link from 'next/link';
import { Brand } from '@/components/Brand';

export default function NotFound() {
  return (
    <main className="auth" style={{ minHeight: '100vh' }}>
      <section className="panel" role="status">
        <Brand subtitle="One Manager" />
        <div className="eyebrow">Erro 404</div>
        <h1>Página não encontrada</h1>
        <p className="muted">O endereço pode estar incorreto ou esta área não está habilitada para sua sessão.</p>
        <Link href="/" className="button-link">Voltar ao início</Link>
      </section>
    </main>
  );
}
