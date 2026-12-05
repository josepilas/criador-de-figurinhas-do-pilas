// SPDX-License-Identifier: MPL-2.0
/** Amostra pública e sintética; carregar não envia nenhuma mensagem. */
export const SOUND_SAMPLE = Object.freeze({
  title: 'Pilas — teste de figurinha sonora',
  webpName: 'pilas-teste.webp', audioName: 'pilas-teste.ogg',
  durationMs: 3000 as const, seconds: 3 as const,
  creator: 'José Pilas', synthetic: true as const,
  webpSha256: '4bf49851cf865deea8b76de578095866308922fdaf4a6d4ecdbcbffb1ea34b0a',
  audioSha256: '4ed75963931451e3bff64290b45b0f00602410a5226ae6b7dc7e5e470ea4ee01',
});

export type SamplePair = {
  webp: Uint8Array; audio: Uint8Array;
  durationMs: 3000; seconds: 3; webpName: string; audioName: string; title: string;
  metadata: { creator: string; synthetic: true; width: 512; height: 512; frames: number; webpBytes: number; audioBytes: number };
};

async function publicFile(name: string, maximum: number, digest: string, signal?: AbortSignal): Promise<Uint8Array> {
  const base = new URL(import.meta.env.BASE_URL, location.href);
  const response = await fetch(new URL(`samples/${name}`, base), { signal, credentials: 'omit', cache: 'no-cache' });
  if (!response.ok) throw new Error(`Não consegui carregar ${name} (HTTP ${response.status}). Atualize a página e tente novamente.`);
  const declared = Number(response.headers.get('content-length'));
  if (declared > maximum) throw new Error(`A amostra ${name} ultrapassa o limite esperado.`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > maximum) throw new Error(`O tamanho da amostra ${name} é inválido.`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = [...hash].map(value => value.toString(16).padStart(2, '0')).join('');
  if (hex !== digest) throw new Error(`A amostra ${name} não corresponde ao arquivo publicado. Atualize a página antes de tentar o envio.`);
  return bytes;
}

function webpFrames(bytes: Uint8Array): number {
  const text = (at: number, length: number) => new TextDecoder().decode(bytes.subarray(at, at + length));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const uint24 = (at: number) => bytes[at] + bytes[at + 1] * 256 + bytes[at + 2] * 65536;
  if (bytes.length < 30 || text(0, 4) !== 'RIFF' || text(8, 4) !== 'WEBP' || view.getUint32(4, true) + 8 !== bytes.length)
    throw new Error('O contêiner da amostra WebP é inválido.');
  let width = 0, height = 0, frames = 0, duration = 0;
  for (let at = 12; at < bytes.length;) {
    if (at + 8 > bytes.length) throw new Error('A amostra WebP está incompleta.');
    const size = view.getUint32(at + 4, true), end = at + 8 + size + size % 2;
    if (end > bytes.length) throw new Error('A amostra WebP está truncada.');
    const type = text(at, 4);
    if (type === 'VP8X' && size >= 10) { width = uint24(at + 12) + 1; height = uint24(at + 15) + 1; }
    if (type === 'ANMF' && size >= 16) {
      const ms = uint24(at + 20); if (ms < 8) throw new Error('A amostra WebP tem um quadro curto demais.');
      frames++; duration += ms;
    }
    at = end;
  }
  if (width !== 512 || height !== 512 || frames < 2 || duration !== SOUND_SAMPLE.durationMs)
    throw new Error('As dimensões ou a duração da amostra WebP são incompatíveis.');
  return frames;
}

function validateOpus(bytes: Uint8Array): void {
  const text = (at: number, length: number) => new TextDecoder().decode(bytes.subarray(at, at + length));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0, preSkip: number | undefined, serial: number | undefined, granule = 0n;
  while (at < bytes.length) {
    if (at + 27 > bytes.length || text(at, 4) !== 'OggS') throw new Error('O contêiner da amostra OGG é inválido.');
    const count = bytes[at + 26], table = at + 27, body = table + count;
    if (body > bytes.length) throw new Error('A amostra OGG está incompleta.');
    const size = bytes.subarray(table, body).reduce((sum, value) => sum + value, 0), end = body + size;
    if (end > bytes.length) throw new Error('A amostra OGG está truncada.');
    const pageSerial = view.getUint32(at + 14, true);
    if (size >= 19 && text(body, 8) === 'OpusHead') {
      if (bytes[body + 9] !== 1 || view.getUint32(body + 12, true) !== 48000) throw new Error('A amostra precisa ser Opus mono de 48 kHz.');
      preSkip = view.getUint16(body + 10, true); serial = pageSerial;
    }
    const position = view.getBigUint64(at + 6, true);
    if (pageSerial === serial && position !== 0xffffffffffffffffn) granule = position;
    at = end;
  }
  if (preSkip === undefined || Number(granule - BigInt(preSkip)) / 48 !== SOUND_SAMPLE.durationMs)
    throw new Error('A duração audível da amostra Opus não corresponde aos três segundos da animação.');
}

export async function loadSamplePair(signal?: AbortSignal): Promise<SamplePair> {
  const transfers = await Promise.allSettled([
    publicFile(SOUND_SAMPLE.webpName, 1_000_000, SOUND_SAMPLE.webpSha256, signal),
    publicFile(SOUND_SAMPLE.audioName, 16 * 1024 * 1024, SOUND_SAMPLE.audioSha256, signal),
  ]);
  for (const transfer of transfers) if (transfer.status === 'rejected') throw transfer.reason;
  const webp = (transfers[0] as PromiseFulfilledResult<Uint8Array>).value;
  const audio = (transfers[1] as PromiseFulfilledResult<Uint8Array>).value;
  const frames = webpFrames(webp); validateOpus(audio);
  return { webp, audio, durationMs: SOUND_SAMPLE.durationMs, seconds: SOUND_SAMPLE.seconds,
    webpName: SOUND_SAMPLE.webpName, audioName: SOUND_SAMPLE.audioName, title: SOUND_SAMPLE.title,
    metadata: { creator: SOUND_SAMPLE.creator, synthetic: true, width: 512, height: 512, frames,
      webpBytes: webp.length, audioBytes: audio.length } };
}
