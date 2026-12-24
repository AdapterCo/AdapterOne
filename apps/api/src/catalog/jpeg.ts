/** Segments needed to decode an image. Everything else (EXIF/GPS, comments, ICC, thumbnails) is dropped. */
const KEEP = new Set([
  0xc0, 0xc1, 0xc2, // SOF: baseline, extended, progressive
  0xc4, 0xdb, 0xdd, // DHT, DQT, DRI
  0xe0, 0xee, //       APP0 (JFIF) and APP14 (Adobe): define the colour transform
]);
const SOF_REFUSED = new Set([0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const MAX_SCANS = 100;

export interface CleanJpeg { data: Buffer; width: number; height: number }

/**
 * CAT-005: structural check of an uploaded JPEG, rebuilding it with only the segments needed to show it. Anything
 * after the end marker is discarded (no polyglot files). Returns null for whatever is not a complete, ordinary
 * 8-bit grey or colour JPEG. It does not decode pixels: terminals still treat a decode failure as "no photo".
 */
export function cleanJpeg(b: Buffer): CleanJpeg | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const out: Buffer[] = [b.subarray(0, 2)];
  let i = 2;
  let size: { width: number; height: number } | null = null;
  let scans = 0;
  for (;;) {
    if (b[i] !== 0xff) return null;
    while (b[i + 1] === 0xff) i++; // fill bytes
    const m = b[i + 1];
    if (m === undefined) return null;
    if (m === 0xd9) {
      if (!size || !scans) return null;
      out.push(Buffer.from([0xff, 0xd9]));
      return { data: Buffer.concat(out), ...size };
    }
    if (i + 4 > b.length) return null;
    const len = b.readUInt16BE(i + 2);
    const end = i + 2 + len;
    if (len < 2 || end > b.length || SOF_REFUSED.has(m)) return null;
    if (m === 0xda) {
      if (!size || ++scans > MAX_SCANS) return null;
      // Entropy-coded data runs until a marker that is neither a stuffed 0xFF00 nor a restart (D0–D7).
      let j = end;
      while (j + 1 < b.length && !(b[j] === 0xff && b[j + 1] !== 0 && b[j + 1] !== 0xff && !(b[j + 1]! >= 0xd0 && b[j + 1]! <= 0xd7))) j++;
      if (j + 1 >= b.length || j === end) return null;
      out.push(b.subarray(i, j));
      i = j;
      continue;
    }
    if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      if (size || len < 11) return null;
      const components = b[i + 9]!;
      if (b[i + 4] !== 8 || (components !== 1 && components !== 3) || len !== 8 + 3 * components) return null;
      size = { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    }
    if (KEEP.has(m)) out.push(b.subarray(i, end));
    i = end;
  }
}
