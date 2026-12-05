// SPDX-License-Identifier: MPL-2.0
/** Decodificação por quadros estáticos, sem reencodar os bitstreams do WebP. */
type Chunk = { type: string; bytes: Uint8Array; payload: Uint8Array };
const encoder = new TextEncoder(), decoder = new TextDecoder();
const u24 = (bytes: Uint8Array, at: number) => bytes[at] + bytes[at + 1] * 256 + bytes[at + 2] * 65536;
const set24 = (bytes: Uint8Array, at: number, value: number) => { bytes[at] = value & 255; bytes[at + 1] = value >> 8 & 255; bytes[at + 2] = value >> 16 & 255; };
function concat(parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0)); let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; } return result;
}
function chunks(bytes: Uint8Array, begin = 12): Chunk[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), result: Chunk[] = [];
  for (let at = begin; at < bytes.length;) {
    if (at + 8 > bytes.length) throw new Error('Bloco WebP incompleto.');
    const length = view.getUint32(at + 4, true), end = at + 8 + length + length % 2;
    if (end > bytes.length) throw new Error('Bloco WebP truncado.');
    result.push({ type: decoder.decode(bytes.subarray(at, at + 4)), bytes: bytes.subarray(at, end), payload: bytes.subarray(at + 8, at + 8 + length) }); at = end;
  }
  return result;
}
function chunk(type: string, payload: Uint8Array): Uint8Array {
  const header = new Uint8Array(8); header.set(encoder.encode(type)); new DataView(header.buffer).setUint32(4, payload.length, true);
  return concat([header, payload, ...(payload.length % 2 ? [new Uint8Array(1)] : [])]);
}
function riff(parts: Uint8Array[]): Uint8Array {
  const body = concat([encoder.encode('WEBP'), ...parts]), head = new Uint8Array(8);
  head.set(encoder.encode('RIFF')); new DataView(head.buffer).setUint32(4, body.length, true); return concat([head, body]);
}
function staticFrame(frame: Chunk, profile?: Chunk): Uint8Array {
  const width = u24(frame.payload, 6) + 1, height = u24(frame.payload, 9) + 1, pictures = chunks(frame.payload, 16);
  const alpha = pictures.some(part => part.type === 'ALPH' || part.type === 'VP8L' &&
    (new DataView(part.payload.buffer, part.payload.byteOffset, part.payload.byteLength).getUint32(1, true) & 0x10000000));
  const header = new Uint8Array(10); header[0] = (alpha ? 0x10 : 0) | (profile ? 0x20 : 0);
  set24(header, 4, width - 1); set24(header, 7, height - 1);
  return riff([chunk('VP8X', header), ...(profile ? [profile.bytes] : []), ...pictures.map(part => part.bytes)]);
}
export type BrowserWebpFrame = { rgba: Uint8Array; width: number; height: number; timestampMs: number; durationMs: number };

/** Emite um quadro por vez. O chamador pode descartar amostras sem reter o vídeo inteiro em RAM. */
export async function* decodeWebpFrames(data: Uint8Array): AsyncGenerator<BrowserWebpFrame> {
  if (decoder.decode(data.subarray(0, 4)) !== 'RIFF' || decoder.decode(data.subarray(8, 12)) !== 'WEBP') throw new Error('WebP inválido.');
  const parsed = chunks(data), header = parsed.find(part => part.type === 'VP8X'), animation = parsed.find(part => part.type === 'ANIM');
  if (!header || !animation) throw new Error('Esperada uma animação WebP estendida.');
  const width = u24(header.payload, 4) + 1, height = u24(header.payload, 7) + 1;
  if (width > 512 || height > 512) throw new Error('Esta prova limita a tela a 512×512.');
  const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D no Worker indisponível.');
  const bg = animation.payload;
  const clear = (x: number, y: number, w: number, h: number) => {
    context.clearRect(x, y, w, h);
    if (bg[3]) { context.fillStyle = `rgba(${bg[2]},${bg[1]},${bg[0]},${bg[3] / 255})`; context.fillRect(x, y, w, h); }
  };
  clear(0, 0, width, height);
  let timestampMs = 0;
  for (const frame of parsed.filter(part => part.type === 'ANMF')) {
    const p = frame.payload, x = u24(p, 0) * 2, y = u24(p, 3) * 2, w = u24(p, 6) + 1, h = u24(p, 9) + 1, durationMs = u24(p, 12);
    if (p.length < 24 || x + w > width || y + h > height || !durationMs) throw new Error('Quadro WebP inválido.');
    const image = await createImageBitmap(new Blob([staticFrame(frame, parsed.find(part => part.type === 'ICCP')) as BlobPart], { type: 'image/webp' }));
    try {
      // No-blend substitui somente o retângulo deste quadro, inclusive seu alfa.
      if (p[15] & 0x02) context.clearRect(x, y, w, h);
      context.drawImage(image, x, y);
    } finally { image.close(); }
    yield { width, height, timestampMs, durationMs, rgba: new Uint8Array(context.getImageData(0, 0, width, height).data.buffer) };
    timestampMs += durationMs;
    if (p[15] & 0x01) clear(x, y, w, h);
  }
}
