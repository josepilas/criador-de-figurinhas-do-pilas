// SPDX-License-Identifier: MPL-2.0
import { ConversionError } from './errors.js';
import { inspectWebp, type WebpInfo } from './webp.js';

type Chunk = { type: string; bytes: Buffer; payload: Buffer };
type Frame = { chunk: Chunk; duration: number; x: number; y: number; width: number; height: number; flags: number };

function fail(message: string): never { throw new ConversionError(message, 'WEBP-INVALIDO'); }

/** Valida também os tamanhos mínimos que o leitor leve da biblioteca não precisa conferir. */
function chunks(data: Buffer): Chunk[] {
  if (data.length < 20 || data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WEBP')
    fail('Escolha um arquivo WebP válido.');
  if (data.readUInt32LE(4) + 8 !== data.length) fail('O tamanho declarado no WebP não corresponde ao arquivo.');
  const parsed: Chunk[] = [];
  let offset = 12;
  while (offset < data.length) {
    if (offset + 8 > data.length) fail('O WebP tem um bloco incompleto.');
    const length = data.readUInt32LE(offset + 4), end = offset + 8 + length + (length % 2);
    if (end > data.length) fail('O WebP tem um bloco truncado.');
    const type = data.toString('ascii', offset, offset + 4);
    if ((type === 'VP8X' && length !== 10) || (type === 'ANIM' && length !== 6) ||
      (type === 'ANMF' && length < 24) || (type === 'VP8 ' && length < 10) || (type === 'VP8L' && length < 5))
      fail('O WebP tem um cabeçalho de imagem inválido.');
    parsed.push({ type, bytes: data.subarray(offset, end), payload: data.subarray(offset + 8, offset + 8 + length) });
    offset = end;
  }
  return parsed;
}

function makeChunk(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(type, 0, 'ascii'); header.writeUInt32LE(payload.length, 4);
  return Buffer.concat([header, payload, payload.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

function riff(parts: Buffer[]): Buffer {
  const body = Buffer.concat([Buffer.from('WEBP'), ...parts]);
  const header = Buffer.alloc(8);
  header.write('RIFF'); header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function framesOf(parsed: Chunk[], info: WebpInfo): Frame[] {
  const frames = parsed.filter(item => item.type === 'ANMF').map(item => {
    const p = item.payload;
    const frame = { chunk: item, duration: p.readUIntLE(12, 3), x: p.readUIntLE(0, 3) * 2,
      y: p.readUIntLE(3, 3) * 2, width: p.readUIntLE(6, 3) + 1, height: p.readUIntLE(9, 3) + 1, flags: p[15]! };
    if (frame.x + frame.width > info.width || frame.y + frame.height > info.height || frame.flags & 0xfc)
      fail('Um quadro do WebP está fora da imagem ou tem flags inválidas.');
    if (frame.duration < 8) throw new ConversionError(
      'O WebP tem quadros com menos de 8 ms, abaixo da regra do WhatsApp. Ajuste os FPS no modo avançado.', 'WEBP-TEMPO');
    let at = 16, pictures = 0;
    while (at < p.length) {
      if (at + 8 > p.length) fail('Um quadro do WebP contém um bloco incompleto.');
      const type = p.toString('ascii', at, at + 4), length = p.readUInt32LE(at + 4);
      const end = at + 8 + length + length % 2;
      if (end > p.length) fail('Um quadro do WebP contém uma imagem truncada.');
      if (type === 'VP8 ' || type === 'VP8L') {
        if ((type === 'VP8 ' && length < 10) || (type === 'VP8L' && length < 5)) fail('Imagem de quadro WebP inválida.');
        pictures++;
      }
      at = end;
    }
    if (pictures !== 1) fail('Um quadro do WebP não contém uma única imagem válida.');
    return frame;
  });
  if (!frames.length || parsed.filter(item => item.type === 'ANIM').length !== 1 ||
    parsed.filter(item => item.type === 'VP8X').length !== 1 || parsed[0]?.type !== 'VP8X' ||
    parsed.findIndex(item => item.type === 'ANIM') > parsed.findIndex(item => item.type === 'ANMF'))
    fail('A animação WebP está incompleta.');
  return frames;
}

/** Uma imagem opaca, ou um quadro inteiro sem blend, reinicia o canvas sem depender do ciclo anterior. */
function resetsCanvas(frame: Frame, info: WebpInfo): boolean {
  if (frame.x || frame.y || frame.width !== info.width || frame.height !== info.height) return false;
  if (frame.flags & 0x02) return true;
  const p = frame.chunk.payload;
  let at = 16;
  while (at < p.length) {
    const type = p.toString('ascii', at, at + 4), length = p.readUInt32LE(at + 4);
    if (type === 'ALPH') return false;
    if (type === 'VP8L' && (p.readUInt32LE(at + 9) & 0x10000000)) return false;
    at += 8 + length + length % 2;
  }
  return true;
}

export function inspectImportWebp(data: Buffer): WebpInfo {
  const parsed = chunks(data);
  let info: WebpInfo;
  try { info = inspectWebp(data); } catch { return fail('O arquivo WebP está malformado.'); }
  if (info.width < 1 || info.height < 1) fail('O WebP não informa uma resolução válida.');
  if (info.animated) framesOf(parsed, info);
  else if (parsed.some(item => item.type === 'ANMF' || item.type === 'ANIM')) fail('O WebP tem uma animação sem cabeçalho válido.');
  return info;
}

export type TimelineResult = { sticker: Buffer; bytePreserved: boolean; timingAdjusted: boolean;
  adjustment: 'none' | 'animation-looped' | 'animation-trimmed' | 'static-duration' };

/**
 * Ajusta somente o contêiner e os tempos. Os bitstreams VP8/VP8L/ALPH nunca são
 * decodificados nem recomprimidos. Repetir um WebP só é seguro quando seu primeiro
 * quadro substitui o canvas completo, pois o início de um ciclo limpa o canvas.
 */
export function fitWebpTimeline(data: Buffer, targetMs: number, maxBytes = 1_000_000): TimelineResult {
  if (!Number.isSafeInteger(targetMs) || targetMs < 1 || targetMs > 0xffffff)
    throw new ConversionError('A duração desejada para o WebP é inválida.', 'DURACAO');
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new ConversionError('O limite de tamanho é inválido.', 'TAMANHO');
  const info = inspectImportWebp(data), parsed = chunks(data);
  const withinBudget = (sticker: Buffer): Buffer => {
    if (sticker.length > maxBytes) throw new ConversionError(
      'O WebP ajustado ultrapassa o limite de tamanho. Seus quadros foram preservados; escolha um trecho menor ou use a compressão no modo avançado.', 'WEBP-TAMANHO');
    return sticker;
  };
  if (info.animated && info.durationMs === targetMs) return { sticker: withinBudget(data), bytePreserved: true, timingAdjusted: false, adjustment: 'none' };
  if (!info.animated) {
    if (targetMs < 16) throw new ConversionError('O áudio é curto demais para formar dois quadros de pelo menos 8 ms.', 'WEBP-TEMPO');
    const existingHeader = parsed.find(item => item.type === 'VP8X');
    const header = existingHeader ? Buffer.from(existingHeader.payload) : Buffer.alloc(10);
    header[0] = header[0]! | 0x02;
    if (parsed.some(item => item.type === 'ALPH' || (item.type === 'VP8L' && (item.payload.readUInt32LE(1) & 0x10000000)))) header[0] |= 0x10;
    header.writeUIntLE(info.width - 1, 4, 3); header.writeUIntLE(info.height - 1, 7, 3);
    const picture = parsed.filter(item => ['ALPH', 'VP8 ', 'VP8L'].includes(item.type)).map(item => item.bytes);
    if (!picture.length) fail('O WebP não contém uma imagem.');
    const frame = (duration: number): Buffer => {
      const h = Buffer.alloc(16); h.writeUIntLE(info.width - 1, 6, 3); h.writeUIntLE(info.height - 1, 9, 3);
      h.writeUIntLE(duration, 12, 3); h[15] = 0x02;
      return makeChunk('ANMF', Buffer.concat([h, ...picture]));
    };
    const prefix = parsed.filter(item => item.type === 'ICCP').map(item => item.bytes);
    const suffix = parsed.filter(item => !['VP8X', 'ICCP', 'ALPH', 'VP8 ', 'VP8L'].includes(item.type)).map(item => item.bytes);
    const first = Math.floor(targetMs / 2);
    return { sticker: withinBudget(riff([makeChunk('VP8X', header), ...prefix, makeChunk('ANIM', Buffer.alloc(6)),
      frame(first), frame(targetMs - first), ...suffix])), bytePreserved: false, timingAdjusted: false, adjustment: 'static-duration' };
  }
  const frames = framesOf(parsed, info);
  if (targetMs > info.durationMs && !resetsCanvas(frames[0]!, info)) throw new ConversionError(
    'Este WebP começa com um quadro parcial ou transparente que depende do canvas. Repeti-lo aqui poderia alterar a imagem. Priorize a figurinha ou prepare uma animação com primeiro quadro completo no modo avançado.', 'WEBP-LOOP');
  const expanded: Buffer[] = [];
  let remaining = targetMs, index = 0, frameBytes = 0, timingAdjusted = false;
  const baseBytes = data.length - frames.reduce((sum, frame) => sum + frame.chunk.bytes.length, 0);
  while (remaining > 0) {
    const frame = frames[index++ % frames.length]!;
    let duration = Math.min(frame.duration, remaining);
    const spent = duration;
    if (duration < 8) {
      const previous = expanded.at(-1), borrowed = 8 - duration;
      if (!previous || previous.readUIntLE(20, 3) - borrowed < 8) throw new ConversionError(
        'O corte deixaria um quadro com menos de 8 ms. Priorize a figurinha ou ajuste a duração no modo avançado.', 'WEBP-TEMPO');
      const adjusted = Buffer.from(previous);
      adjusted.writeUIntLE(adjusted.readUIntLE(20, 3) - borrowed, 20, 3);
      expanded[expanded.length - 1] = adjusted;
      duration = 8; timingAdjusted = true;
    }
    const copy = duration === frame.duration ? frame.chunk.bytes : Buffer.from(frame.chunk.bytes);
    if (duration !== frame.duration) copy.writeUIntLE(duration, 8 + 12, 3);
    frameBytes += copy.length;
    if (baseBytes + frameBytes > maxBytes) throw new ConversionError(
      'Repetir os quadros desse WebP ultrapassa o limite de tamanho. Priorize a figurinha ou permita compressão no modo avançado.', 'WEBP-TAMANHO');
    expanded.push(copy); remaining -= spent;
  }
  const parts: Buffer[] = [];
  let inserted = false;
  for (const item of parsed) {
    if (item.type === 'ANMF') { if (!inserted) { parts.push(...expanded); inserted = true; } }
    else parts.push(item.bytes);
  }
  return { sticker: withinBudget(riff(parts)), bytePreserved: false, timingAdjusted,
    adjustment: targetMs > info.durationMs ? 'animation-looped' : 'animation-trimmed' };
}
