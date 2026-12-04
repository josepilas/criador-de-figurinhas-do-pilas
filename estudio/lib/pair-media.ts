// SPDX-License-Identifier: MPL-2.0
/** Importação local de arquivos prontos: nenhum WebP é recodificado nesta camada. */
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ConversionError, probe } from '../../src/ffmpeg.js';
import { importStickerPair, oggOpusDurationMs } from '../../src/import-pair.js';
import { inspectWebp } from '../../src/webp.js';
import { packName, publisher, TMP_DIR } from './env.js';
import { saveSticker, statItem } from './library.js';
import { creationMetadata } from './metadata.js';
import { HttpError } from './util.js';
import { addOperationLog } from './operation-log.js';

export type PairKind = 'webp' | 'audio';
export type PairUploadInfo = { id: string; name: string; kind: PairKind; bytes: number; durationMs: number; width?: number; height?: number };
type PairUpload = PairUploadInfo & { path: string; dir: string; createdAt: number };
const uploads = new Map<string, PairUpload>();
const TTL = 6 * 60 * 60 * 1000;
const MAX_WEBP_UPLOAD = 32 * 1024 * 1024;
const MAX_AUDIO_UPLOAD = 16 * 1024 * 1024;

async function removePairDir(dir: string): Promise<void> {
  const target = resolve(dir), root = resolve(TMP_DIR);
  if (!target.startsWith(root + sep) || !/^pair-[a-f0-9]{16}$/.test(target.slice(root.length + 1)))
    throw new Error('Diretório temporário de importação inválido.');
  await rm(target, { recursive: true, force: true, maxRetries: 3 });
}

/** Recebe os dois arquivos separadamente; o navegador não precisa montar multipart em memória. */
export async function createPairUploadFromRequest(req: IncomingMessage, name: string, kind: PairKind): Promise<PairUploadInfo> {
  if (kind !== 'webp' && kind !== 'audio') throw new HttpError(400, 'Escolha WebP ou OGG para importar.');
  const id = randomBytes(8).toString('hex'), dir = join(TMP_DIR, `pair-${id}`);
  const path = join(dir, kind === 'webp' ? 'entrada.webp' : 'entrada.ogg');
  const maximum = kind === 'webp' ? MAX_WEBP_UPLOAD : MAX_AUDIO_UPLOAD;
  await mkdir(dir, { recursive: true });
  addOperationLog('upload', 'Recebendo arquivo pronto para importação.', { operation: id, kind, name });
  let bytes = 0;
  try {
    const counter = new Transform({ transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > maximum) callback(new HttpError(413, kind === 'webp'
        ? 'O WebP de entrada passa de 32 MB. O arquivo final precisa caber em 1 MB.'
        : 'O áudio de entrada passa de 16 MB.'));
      else callback(null, chunk);
    } });
    await pipeline(req, counter, createWriteStream(path));
    if (!bytes) throw new ConversionError('O arquivo veio vazio.', 'ARQUIVO-VAZIO');
    let properties: Pick<PairUploadInfo, 'durationMs' | 'width' | 'height'>;
    if (kind === 'webp') {
      try {
        const info = inspectWebp(await readFile(path));
        if (!info.width || !info.height) throw new Error('sem dimensões');
        properties = { durationMs: info.durationMs, width: info.width, height: info.height };
      } catch { throw new ConversionError('Esse arquivo não é um WebP válido.', 'WEBP-INVALIDO'); }
    } else {
      const info = await probe(path);
      if (!info.hasAudio || info.hasVideo || !info.formatName?.split(',').includes('ogg'))
        throw new ConversionError('Escolha um áudio OGG válido (Opus ou Vorbis).', 'OGG-INVALIDO');
      if (!info.durationSec || !Number.isFinite(info.durationSec))
        throw new ConversionError('Não consegui determinar a duração desse áudio.', 'AUDIO-DURACAO');
      properties = { durationMs: info.audioCodec === 'opus'
        ? oggOpusDurationMs(await readFile(path)) ?? Math.round(info.durationSec * 1000)
        : Math.round(info.durationSec * 1000) };
    }
    const result: PairUploadInfo = { id, name: name.slice(0, 200), kind, bytes, ...properties };
    uploads.set(id, { ...result, path, dir, createdAt: Date.now() });
    addOperationLog('upload', 'Arquivo analisado sem alterar o original.', { operation: id, kind, bytes,
      durationMs: result.durationMs, width: result.width ?? 0, height: result.height ?? 0 });
    return result;
  } catch (error) {
    addOperationLog('upload', 'Falha na importação do arquivo.', { operation: id, kind,
      error: error instanceof Error ? error.message : String(error) }, 'error');
    await removePairDir(dir).catch(() => {});
    throw error;
  }
}

export function getPairUpload(id: unknown, kind: PairKind): PairUpload {
  if (typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id)) throw new HttpError(400, 'Envie o WebP e o OGG antes de criar.');
  const upload = uploads.get(id);
  if (!upload || upload.kind !== kind || Date.now() - upload.createdAt > TTL)
    throw new HttpError(400, 'Esse arquivo expirou ou não corresponde ao tipo escolhido. Envie de novo.');
  return upload;
}

export type PairCreateOptions = { webpId?: unknown; audioId?: unknown; priority?: unknown; name?: unknown; packName?: unknown; publisher?: unknown; preserveMetadata?: unknown; allowCompression?: unknown };

export async function createStickerFromPair(options: PairCreateOptions) {
  const webp = getPairUpload(options.webpId, 'webp'), audio = getPairUpload(options.audioId, 'audio');
  if (options.priority !== 'sticker' && options.priority !== 'audio')
    throw new HttpError(400, 'Escolha se quer priorizar a figurinha ou o áudio.');
  if (options.preserveMetadata !== undefined && typeof options.preserveMetadata !== 'boolean')
    throw new HttpError(400, 'A opção de manter os metadados precisa ser verdadeira ou falsa.');
  if (options.allowCompression !== undefined && options.allowCompression !== false)
    throw new HttpError(400, 'A importação de WebP preserva a imagem e não autoriza recompressão automática.');
  if (options.name !== undefined && typeof options.name !== 'string') throw new HttpError(400, 'O nome do arquivo precisa ser um texto.');
  const operation = randomBytes(4).toString('hex'), begun = performance.now();
  addOperationLog('import', 'Preparando WebP e OGG sem recomprimir a imagem.', { operation,
    priority: options.priority, webpBytes: webp.bytes, audioBytes: audio.bytes,
    animationMs: webp.durationMs, audioMs: audio.durationMs, preserveMetadata: options.preserveMetadata !== false });
  const result = await importStickerPair(webp.path, audio.path, {
    priority: options.priority,
    ...(options.preserveMetadata === false ? { meta: creationMetadata(options, { packName: packName(), publisher: publisher() }) } : {}),
    allowCompression: false,
  }).catch((error: unknown) => {
    addOperationLog('import', 'Não foi possível combinar os arquivos preservando a imagem.', { operation,
      elapsedMs: Math.round(performance.now() - begun), error: error instanceof Error ? error.message : String(error) }, 'error');
    throw error;
  });
  const name = (typeof options.name === 'string' ? options.name.trim() : '') || webp.name.replace(/\.webp$/i, '') || 'figurinha-importada';
  const id = await saveSticker(name, result.sticker, result.audio);
  const item = await statItem(id);
  if (!item) throw new Error('A figurinha foi gravada, mas não consegui lê-la de volta.');
  addOperationLog('import', 'Par ajustado e salvo na biblioteca.', { operation, id,
    elapsedMs: Math.round(performance.now() - begun), stickerBytes: result.sticker.length,
    audioBytes: result.audio.length, durationMs: result.durationMs, frames: item.frames,
    imagePreserved: result.imagePreserved, bytePreserved: result.bytePreserved,
    audioPreserved: result.audioPreserved, adjustment: result.adjustment, timingAdjusted: result.timingAdjusted });
  if (result.warning) addOperationLog('import', result.warning, { operation }, 'warn');
  return { item, warning: result.warning, imagePreserved: result.imagePreserved,
    bytePreserved: result.bytePreserved, audioPreserved: result.audioPreserved, adjustment: result.adjustment,
    timingAdjusted: result.timingAdjusted };
}

export async function cleanupPairUploads(): Promise<void> {
  for (const [id, upload] of uploads) if (Date.now() - upload.createdAt > TTL) {
    uploads.delete(id);
    await removePairDir(upload.dir).catch(() => {});
  }
}
