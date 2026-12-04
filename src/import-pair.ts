// SPDX-License-Identifier: MPL-2.0
import { open, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConversionError, ffmpeg, runFull, ToolError, withTempDir } from './ffmpeg.js';
import { addStickerMetadata, readStickerMetadata, type StickerMetadata } from './webp.js';
import { fitWebpTimeline, inspectImportWebp, type TimelineResult } from './webp-timeline.js';

export type ImportPairOptions = {
  priority: 'sticker' | 'audio';
  meta?: StickerMetadata;
  maxBytes?: number;
  maxSeconds?: number;
  maxAudioBytes?: number;
  /** Este caminho preserva o WebP. Uma recompressão explícita é feita pelo modo avançado, nunca silenciosamente aqui. */
  allowCompression?: boolean;
};

export type ImportPairResult = {
  sticker: Buffer;
  audio: Buffer;
  durationMs: number;
  imagePreserved: true;
  timingAdjusted: boolean;
  bytePreserved: boolean;
  audioPreserved: boolean;
  adjustment: TimelineResult['adjustment'] | 'audio-trimmed' | 'audio-padded' | 'audio-converted';
  warning?: string;
};

type AudioInfo = { codec: string; sampleRate: number; channels: number; durationMs: number; bytes: number };

/** A duração audível do Opus exclui o pre-skip; ffprobe inclui esses 6,5 ms em muitos arquivos. */
export function oggOpusDurationMs(data: Buffer): number | undefined {
  let offset = 0, preSkip: number | undefined, serial: number | undefined, lastGranule: bigint | undefined;
  while (offset < data.length) {
    if (offset + 27 > data.length || data.toString('ascii', offset, offset + 4) !== 'OggS') return;
    const segments = data[offset + 26]!, table = offset + 27;
    if (table + segments > data.length) return;
    const payloadBytes = data.subarray(table, table + segments).reduce((sum, value) => sum + value, 0);
    const body = table + segments, end = body + payloadBytes;
    if (end > data.length) return;
    const pageSerial = data.readUInt32LE(offset + 14);
    if (end >= body + 19 && data.toString('ascii', body, body + 8) === 'OpusHead') {
      if (serial !== undefined) throw new ConversionError(
        'Este OGG tem trechos encadeados. Exporte uma única faixa OGG/Opus para preservar a duração completa com segurança.', 'AUDIO-OGG');
      serial = pageSerial; preSkip = data.readUInt16LE(body + 10);
    }
    const granule = data.readBigUInt64LE(offset + 6);
    if (pageSerial === serial && granule !== 0xffffffffffffffffn) lastGranule = granule;
    offset = end;
  }
  if (preSkip === undefined || lastGranule === undefined || lastGranule <= BigInt(preSkip)) return;
  return Math.round(Number(lastGranule - BigInt(preSkip)) * 1000 / 48000);
}

async function audioInfo(path: string, maxAudioBytes: number): Promise<{ info: AudioInfo; original?: Buffer }> {
  const details = await stat(path);
  if (!details.isFile() || !details.size) throw new ConversionError('Escolha um arquivo OGG com áudio.', 'AUDIO');
  const file = await open(path, 'r');
  try {
    const magic = Buffer.alloc(4); await file.read(magic, 0, 4, 0);
    if (magic.toString('ascii') !== 'OggS') throw new ConversionError('O áudio precisa ser um arquivo OGG válido.', 'AUDIO-OGG');
  } finally { await file.close(); }
  const { stdout } = await runFull(process.env.FFPROBE_PATH || 'ffprobe', ['-v', 'error', '-show_entries',
    'format=duration,start_time:stream=codec_type,codec_name,sample_rate,channels', '-of', 'json', path]);
  const parsed = JSON.parse(stdout) as { streams?: { codec_type: string; codec_name: string; sample_rate?: string; channels?: number }[];
    format?: { duration?: string; start_time?: string } };
  const track = parsed.streams?.find(stream => stream.codec_type === 'audio');
  if (!track || parsed.streams?.filter(stream => stream.codec_type === 'audio').length !== 1 ||
    parsed.streams?.some(stream => stream.codec_type === 'video'))
    throw new ConversionError('Não encontrei uma faixa de áudio OGG válida nesse arquivo.', 'AUDIO');
  const original = details.size <= maxAudioBytes ? await readFile(path) : undefined;
  const durationMs = (track.codec_name === 'opus' && original ? oggOpusDurationMs(original) : undefined) ??
    Math.round((Number(parsed.format?.duration) - Number(parsed.format?.start_time || 0)) * 1000);
  if (!Number.isFinite(durationMs) || durationMs < 1) throw new ConversionError('Não consegui determinar a duração do áudio.', 'AUDIO-DURACAO');
  return { info: { codec: track.codec_name, sampleRate: Number(track.sample_rate), channels: track.channels ?? 0, durationMs, bytes: details.size }, original };
}

function metadataIsSame(sticker: Buffer, meta: StickerMetadata): boolean {
  try {
    const existing = readStickerMetadata(sticker);
    return existing?.['sticker-pack-name'] === meta.packName && existing?.['sticker-pack-publisher'] === (meta.publisher ?? '') &&
      JSON.stringify(existing?.emojis) === JSON.stringify(meta.emojis ?? ['']);
  } catch { return false; }
}

/** Conferir o arquivo final não recodifica nem modifica seus quadros. */
async function verifyDecodedFrames(sticker: Buffer): Promise<void> {
  await withTempDir(async dir => {
    const path = join(dir, 'verificar.webp');
    await writeFile(path, sticker);
    try {
      await ffmpeg(['-loglevel', 'error', '-xerror', '-err_detect', 'explode', '-i', path,
        '-map', '0:v:0', '-an', '-sn', '-dn', '-f', 'null', '-'], 60_000);
    } catch (error) {
      // Ferramenta ausente ou sem tempo para terminar não torna a imagem inválida.
      if (error instanceof ToolError && /não foi encontrado|passou do tempo limite/.test(error.message)) throw error;
      throw new ConversionError(
        'O WebP contém um quadro que não pôde ser decodificado. O original foi mantido intacto; escolha um WebP válido.',
        'WEBP-INVALIDO');
    }
  });
}

/** Importa o par sem recodificar os quadros; a decodificação serve apenas para validar o arquivo. */
export async function importStickerPair(webpPath: string, audioPath: string, options: ImportPairOptions): Promise<ImportPairResult> {
  if (!['sticker', 'audio'].includes(options.priority)) throw new ConversionError('Escolha qual duração deve ser priorizada.', 'PRIORIDADE');
  const maxBytes = options.maxBytes ?? 1_000_000, maxSeconds = options.maxSeconds ?? 30;
  const maxAudioBytes = options.maxAudioBytes ?? 16 * 1024 * 1024;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || !Number.isFinite(maxSeconds) || maxSeconds <= 0 ||
    !Number.isSafeInteger(maxAudioBytes) || maxAudioBytes < 1) throw new ConversionError('Limites de importação inválidos.', 'LIMITE');
  const file = await stat(webpPath);
  if (!file.isFile() || !file.size) throw new ConversionError('Escolha uma figurinha WebP válida.', 'WEBP-INVALIDO');
  if (file.size > 32 * 1024 * 1024) throw new ConversionError(
    'O WebP de entrada ultrapassa 32 MB. Prepare um arquivo menor no modo avançado.', 'WEBP-TAMANHO');
  const originalSticker = await readFile(webpPath), webp = inspectImportWebp(originalSticker);
  if (webp.width !== 512 || webp.height !== 512) throw new ConversionError(
    `O WebP tem ${webp.width}×${webp.height}. Para manter os quadros intactos no WhatsApp, ele precisa ter 512×512. Ajuste a resolução no modo avançado.`, 'WEBP-RESOLUCAO');
  const { info, original: originalAudio } = await audioInfo(audioPath, maxAudioBytes);
  const durationMs = options.priority === 'audio' || !webp.animated ? info.durationMs : webp.durationMs;
  if (durationMs < 8 || durationMs > maxSeconds * 1000) throw new ConversionError(
    `A duração escolhida precisa ficar entre 0,008 e ${maxSeconds} segundos. ${options.priority === 'audio' ? 'O áudio inteiro excede esse limite; escolha outro áudio ou priorize a figurinha.' : 'Prepare um WebP mais curto no modo avançado.'}`, 'PAR-DURACAO');
  // Trocar metadados ou cortar uma animação pode fazer um original grande caber
  // sem qualquer recompressão. O limite pertence ao resultado, não à entrada.
  const marked = options.meta && !metadataIsSame(originalSticker, options.meta)
    ? addStickerMetadata(originalSticker, options.meta) : originalSticker;
  const timeline = fitWebpTimeline(marked, durationMs, maxBytes);
  if (marked !== originalSticker) timeline.bytePreserved = false;
  if (timeline.sticker.length > maxBytes) throw new ConversionError('O WebP com nome e autor ultrapassa o limite. Reduza os textos ou ajuste a compressão no modo avançado.', 'WEBP-TAMANHO');
  await verifyDecodedFrames(timeline.sticker);
  const sameDuration = Math.abs(info.durationMs - durationMs) <= 1;
  const compatible = info.codec === 'opus' && info.sampleRate === 48000 && info.channels === 1;
  const timingWarning = timeline.timingAdjusted
    ? 'Os dois últimos quadros tiveram seus tempos redistribuídos em até 7 ms para respeitar o mínimo de 8 ms, sem alterar as imagens nem a duração total.' : undefined;
  if (sameDuration && compatible && originalAudio) return {
    sticker: timeline.sticker, audio: originalAudio, durationMs, imagePreserved: true,
    bytePreserved: timeline.bytePreserved, audioPreserved: true, adjustment: timeline.adjustment,
    timingAdjusted: timeline.timingAdjusted, ...(timingWarning ? { warning: timingWarning } : {}),
  };
  if (sameDuration && compatible && info.bytes > maxAudioBytes) throw new ConversionError(
    'O OGG ultrapassa o limite de áudio. Escolha um arquivo menor ou prepare a compressão do áudio no modo avançado.', 'AUDIO-TAMANHO');
  return withTempDir(async dir => {
    const output = join(dir, 'audio.ogg');
    await ffmpeg(['-loglevel', 'error', '-i', audioPath, '-map', '0:a:0', '-vn', '-sn', '-dn',
      '-af', `apad,atrim=duration=${(durationMs / 1000).toFixed(6)},asetpts=PTS-STARTPTS`,
      '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k', '-vbr', 'on', '-application', 'audio', output], 120_000);
    const audio = await readFile(output);
    if (audio.length > maxAudioBytes) throw new ConversionError('O áudio preparado ultrapassa o limite de tamanho.', 'AUDIO-TAMANHO');
    const adjustment = timeline.adjustment !== 'none' ? timeline.adjustment :
      info.durationMs > durationMs ? 'audio-trimmed' : info.durationMs < durationMs ? 'audio-padded' : 'audio-converted';
    return { sticker: timeline.sticker, audio, durationMs, imagePreserved: true, bytePreserved: timeline.bytePreserved,
      audioPreserved: false, adjustment, timingAdjusted: timeline.timingAdjusted,
      warning: [info.durationMs > durationMs ? 'O áudio foi cortado no fim da animação, sem alterar o volume.' :
        info.durationMs < durationMs ? 'O áudio foi mantido e completado com silêncio até o fim da animação.' :
          'O áudio foi preparado em OGG/Opus compatível; os quadros do WebP foram preservados.', timingWarning].filter(Boolean).join(' ') };
  });
}
