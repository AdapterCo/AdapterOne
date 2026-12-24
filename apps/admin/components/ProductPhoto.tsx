'use client';
import { useRef, useState, useTransition } from 'react';
import { removeProductImage, setProductImage } from '@/app/(panel)/actions';
import type { ActionResult } from '@/components/ActionForm';

const SIDE = 800;
const MIN_SIDE = 100;
const MAX_BYTES = 200 * 1024;
const MAX_FILE = 25 * 1024 * 1024;

/**
 * Draws the picked picture into a canvas at most 800 px wide or tall and encodes it as JPEG under the API limit. The
 * original never leaves the computer, so camera data (place, device) is not sent. The API checks everything again.
 */
async function prepare(file: File, canvas: HTMLCanvasElement): Promise<Blob | string> {
  if (file.size > MAX_FILE) return 'O arquivo passa de 25 MB. Escolha uma foto menor.';
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { return 'Não foi possível abrir a imagem. Use uma foto JPG, PNG ou WebP.'; }
  const k = Math.min(1, SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  if (Math.min(w, h) < MIN_SIDE) { bmp.close(); return 'A imagem é pequena ou estreita demais (mínimo de 100 pixels no menor lado).'; }
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff'; // transparent PNGs
  g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  for (const q of [0.85, 0.75, 0.6, 0.45, 0.3]) {
    const b = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', q));
    if (b && b.size <= MAX_BYTES) return b;
  }
  return 'A foto ficou grande demais mesmo reduzida. Escolha outra.';
}

export function ProductPhoto({ id, name, sha256 }: { id: string; name: string; sha256: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const reset = () => { setPhoto(null); if (input.current) input.current.value = ''; };

  const pick = () => start(async () => {
    setMsg(null);
    setPhoto(null);
    const f = input.current?.files?.[0];
    if (!f) return;
    const r = await prepare(f, canvas.current!);
    if (typeof r === 'string') { setMsg({ ok: false, message: r }); reset(); } else setPhoto(r);
  });
  const save = () => start(async () => {
    const d = new FormData();
    d.set('id', id);
    d.set('photo', photo!, 'foto.jpg');
    const r = await setProductImage(d);
    setMsg(r);
    if (r.ok) reset();
  });
  const remove = () => {
    if (!window.confirm(`Remover a foto de ${name}?`)) return;
    start(async () => { setMsg(await removeProductImage(id)); });
  };

  const frame = { width: 240, height: 180, objectFit: 'cover', borderRadius: 12, border: '1px solid var(--cream-200, #ddd)' } as const;
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>Foto</h2>
      <p className="muted" style={{ fontSize: 13 }}>
        Aparece no cartão do produto no totem e no caixa. Use JPG, PNG ou WebP; a foto é reduzida neste computador antes do envio e os dados da
        câmera (local, aparelho) não são enviados. O totem corta as bordas para preencher o cartão, então deixe o produto no centro.
      </p>
      <div className="inline" style={{ gap: 20, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- private, already sized image behind the session */}
        {sha256 && !photo && <img src={`/catalog/${id}/image?v=${sha256}`} alt={`Foto de ${name}`} style={frame} />}
        <canvas ref={canvas} role="img" aria-label="Prévia da nova foto" style={{ ...frame, display: photo ? 'block' : 'none' }} />
        <div className="grid" style={{ gap: 10 }}>
          <div className="field"><label htmlFor="ph-file">{sha256 ? 'Trocar foto' : 'Escolher foto'}</label>
            <input id="ph-file" ref={input} type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} disabled={busy} /></div>
          <div className="inline" style={{ gap: 8 }}>
            {photo && <button type="button" onClick={save} disabled={busy}>{busy ? 'Aguarde…' : 'Salvar foto'}</button>}
            {photo && <button type="button" className="secondary" onClick={reset} disabled={busy}>Cancelar</button>}
            {sha256 && !photo && <button type="button" className="danger" onClick={remove} disabled={busy}>Remover foto</button>}
          </div>
          {photo && <p className="muted" style={{ fontSize: 12.5 }}>Prévia ainda não salva ({Math.ceil(photo.size / 1024)} KB).</p>}
        </div>
      </div>
      {msg && <div className={`msg ${msg.ok ? 'ok' : 'err'}`} role={msg.ok ? 'status' : 'alert'}>{msg.message}</div>}
    </div>
  );
}
