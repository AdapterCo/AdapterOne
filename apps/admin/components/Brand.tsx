/** Adapter One signature: the typographic "a." mark from the design system. */
export function Mark({ size = 34 }: { size?: number }) {
  return (
    <span aria-hidden="true" style={{ display: 'inline-grid', placeItems: 'center', width: size, height: size, borderRadius: 10, background: 'var(--brand-accent)', color: 'var(--brand-deep)', fontSize: size * 0.62, fontWeight: 800, letterSpacing: '-0.08em', lineHeight: 1 }}>a.</span>
  );
}

export function Brand({ subtitle = 'Painel' }: { subtitle?: string }) {
  return (
    <div className="brand">
      <Mark />
      <div>
        <strong>Adapter One</strong>
        <small>{subtitle}</small>
      </div>
    </div>
  );
}
