const MARK: Record<string, string> = { ok: '✓', warn: '!', bad: '×', info: 'i' };

/** Status is never communicated by color alone: marker and accessible label are always present. */
export function StatusBadge({ label, tone = '' }: { label: string; tone?: string }) {
  return <span className={`badge ${tone}`} role="status" aria-label={label}><span aria-hidden="true" style={{ marginRight: 4 }}>{MARK[tone] ?? '·'}</span>{label}</span>;
}
