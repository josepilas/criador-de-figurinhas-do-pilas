// SPDX-License-Identifier: MPL-2.0
/**
 * Upload, prévia para o editor e conversão do trecho recortado.
 *
 * O vídeo original fica em estudio/tmp só enquanto o usuário monta a figurinha; a
 * conversão usa o mesmo núcleo do bot (src/convert.ts), lendo o original do disco
 * para não impor ao editor o limite de 16 MB das mensagens recebidas pelo bot.
 */
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { extname, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createAnimatedStickerFromFile, MAX_SOUND_SECONDS } from '../../src/convert.js';
import { normalizeAdvancedOptions } from '../../src/advanced.js';
import { ConversionError, ffmpeg, probe, ToolError } from '../../src/ffmpeg.js';
import { packName, publisher, TMP_DIR } from './env.js';
import { saveSticker, statItem, type LibraryItem } from './library.js';
import { creationMetadata } from './metadata.js';
import { HttpError, log, slugify } from './util.js';
import { addOperationLog } from './operation-log.js';

export type UploadInfo = {
  id: string;
  name: string;
  durationSec?: number;
  width?: number;
  height?: number;
  hasAudio: boolean;
  bytes: number;
  previewUrl: string;
  previewWidth?: number;
  previewHeight?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  sourceFps?: number;
};

export type Crop = { x: number; y: number; width: number; height: number };

type Upload = {
  id: string;
  dir: string;
  originalPath: string;
  previewPath: string;
  name: string;
  baseName: string;
  bytes: number;
  info: Awaited<ReturnType<typeof probe>>;
  previewInfo: Awaited<ReturnType<typeof probe>>;
  createdAt: number;
};

const uploads = new Map<string, Upload>();
const UPLOAD_TTL_MS = 6 * 60 * 60 * 1000;
const ALLOWED_EXT = new Set(['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.gif', '.webp', '.mpg', '.mpeg', '.3gp']);

function fileExtension(name: string): string {
  const ext = extname(name).toLowerCase();
  return ALLOWED_EXT.has(ext) ? ext : '.mp4';
}

function clipNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function cleanCrop(input: Crop | undefined): Crop | undefined {
  if (!input) return undefined;
  const crop = {
    x: clipNumber(input.x, 0), y: clipNumber(input.y, 0),
    width: clipNumber(input.width, 1), height: clipNumber(input.height, 1),
  };
  if (crop.width <= 0.005 || crop.height <= 0.005) throw new ConversionError('O recorte ficou pequeno demais.', 'RECORTE');
  crop.width = Math.min(1, crop.width); crop.height = Math.min(1, crop.height);
  crop.x = Math.min(Math.max(0, crop.x), 1 - crop.width);
  crop.y = Math.min(Math.max(0, crop.y), 1 - crop.height);
  return crop;
}

async function makePreview(upload: Omit<Upload, 'previewInfo' | 'createdAt'>, kind: 'video' | 'gif'): Promise<Awaited<ReturnType<typeof probe>>> {
  const filters = ["scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos", 'setsar=1'];
  const args = ['-loglevel', 'error', '-i', upload.originalPath,
    '-map', '0:v:0', ...(upload.info.hasAudio ? ['-map', '0:a:0'] : []),
    '-vf', filters.join(','), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p',
    ...(upload.info.hasAudio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']),
    '-sn', '-dn', '-movflags', '+faststart', '-max_muxing_queue_size', '1024', upload.previewPath];
  try {
    await ffmpeg(args, 120_000);
    return await probe(upload.previewPath);
  } catch (error) {
    if (error instanceof ToolError && /não foi encontrado/.test(error.message)) throw error;
    if (error instanceof ToolError && /no space left|not enough space|ENOSPC|disk full/i.test(error.message))
      throw new ConversionError('O disco está sem espaço para preparar o vídeo. Libere espaço e tente de novo.', 'DISCO-CHEIO');
    log(`prévia falhou (${kind}): ${error instanceof Error ? error.message : String(error)}`);
    throw new ConversionError('Não consegui preparar a prévia desse vídeo. Tente um MP4 comum.', 'PREVIA');
  }
}

/** MP4 comum já pode tocar no editor; outros formatos recebem uma prévia compatível. */
function canPreviewOriginal(info: Awaited<ReturnType<typeof probe>>, ext: string): boolean {
  return (ext === '.mp4' || ext === '.m4v')
    && !!info.formatName?.split(',').includes('mp4')
    && info.videoCodec === 'h264' && info.pixelFormat === 'yuv420p'
    && info.rotation === 0
    && (!info.sampleAspectRatio || info.sampleAspectRatio === '1:1' || info.sampleAspectRatio === 'N/A')
    && (!info.hasAudio || info.audioCodec === 'aac' || info.audioCodec === 'mp3');
}

/** Analisa o arquivo salvo e só recodifica a prévia quando o navegador precisar. */
async function finishUpload(id: string, dir: string, originalPath: string, originalName: string, bytes: number, ext: string): Promise<UploadInfo> {
  const baseName = originalName.slice(0, originalName.length - extname(originalName).length).trim() || 'figurinha';
  try {
    const info = await probe(originalPath);
    if (!info.hasVideo) throw new ConversionError('Não encontrei vídeo nesse arquivo.', 'SEM-VIDEO');
    const previewPath = canPreviewOriginal(info, ext) ? originalPath : join(dir, 'preview.mp4');
    const previewInfo = previewPath === originalPath ? info
      : await makePreview({ id, dir, originalPath, previewPath, name: originalName, baseName, bytes, info }, ext === '.gif' ? 'gif' : 'video');
    const upload: Upload = {
      id, dir, originalPath, previewPath, name: originalName, baseName, bytes,
      info, previewInfo, createdAt: Date.now(),
    };
    uploads.set(id, upload);
    return {
      id, name: baseName, durationSec: info.durationSec ?? previewInfo.durationSec,
      width: previewInfo.width ?? info.width, height: previewInfo.height ?? info.height,
      hasAudio: info.hasAudio, bytes, previewUrl: `/api/media/${id}/preview`,
      previewWidth: previewInfo.width, previewHeight: previewInfo.height,
      sourceWidth: Math.abs(info.rotation ?? 0) % 180 === 90 ? info.height : info.width,
      sourceHeight: Math.abs(info.rotation ?? 0) % 180 === 90 ? info.width : info.height,
      sourceFps: info.fps,
    };
  } catch (error) {
    uploads.delete(id);
    await rm(dir, { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
    throw error;
  }
}

/**
 * Recebe o vídeo direto no disco, sem carregar o arquivo inteiro na memória.
 * O tamanho do original não determina se o trecho escolhido cabe como figurinha.
 */
export async function createUploadFromRequest(req: IncomingMessage, originalName: string): Promise<UploadInfo> {
  const id = randomBytes(8).toString('hex');
  const dir = join(TMP_DIR, id);
  const ext = fileExtension(originalName);
  const originalPath = join(dir, `entrada${ext}`);
  await mkdir(dir, { recursive: true });
  addOperationLog('upload', 'Recebendo vídeo no computador.', { operation: id, name: originalName });

  let bytes = 0;
  try {
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;
        callback(null, chunk);
      },
    });
    await pipeline(req, counter, createWriteStream(originalPath));
    if (!bytes) throw new ConversionError('O arquivo veio vazio.', 'ARQUIVO-VAZIO');
    addOperationLog('upload', 'Upload concluído. Analisando o vídeo e preparando a prévia.', { operation: id, bytes });
    const result = await finishUpload(id, dir, originalPath, originalName, bytes, ext);
    addOperationLog('upload', 'Vídeo pronto para editar.', { operation: id, bytes,
      width: result.sourceWidth ?? 0, height: result.sourceHeight ?? 0, fps: result.sourceFps ?? 0,
      seconds: result.durationSec ?? 0, hasAudio: result.hasAudio });
    return result;
  } catch (error) {
    addOperationLog('upload', 'O upload ou a preparação do vídeo falhou.', { operation: id,
      error: error instanceof Error ? error.message : String(error) }, 'error');
    uploads.delete(id);
    await rm(dir, { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
    throw error;
  }
}

export function getUpload(id: string): Upload {
  if (!/^[a-f0-9]{16}$/.test(id)) throw new HttpError(404, 'Vídeo não encontrado. Envie de novo.');
  const upload = uploads.get(id);
  if (!upload) throw new HttpError(404, 'Esse vídeo expirou. Envie de novo.');
  if (Date.now() - upload.createdAt > UPLOAD_TTL_MS) {
    uploads.delete(id);
    throw new HttpError(404, 'Esse vídeo expirou. Envie de novo.');
  }
  return upload;
}

export function previewFile(id: string): string {
  return getUpload(id).previewPath;
}

export type CreateOptions = { start?: unknown; end?: unknown; fit?: unknown; crop?: Crop; name?: unknown; packName?: unknown; publisher?: unknown; advanced?: unknown };

/** Corta, recorta e converte o trecho escolhido no editor. */
export async function createStickerFromUpload(upload: Upload, options: CreateOptions): Promise<{
  item: LibraryItem;
  warning?: string;
  compression: { attempts: number; samples?: number; maxDimension: number; quality: number; fps: number; stickerBytes: number; audioBytes: number; recovery?: boolean; lossless?: boolean; autoAdjusted?: boolean };
}> {
  if (!upload.info.hasAudio) throw new ConversionError('Esse vídeo não tem som. Escolha um vídeo com áudio.', 'SEM-SOM');

  const total = upload.info.durationSec ?? upload.previewInfo.durationSec ?? MAX_SOUND_SECONDS;
  const start = Math.max(0, clipNumber(options.start, 0));
  if (start > Math.max(0, total - 0.2)) throw new ConversionError('O início escolhido passa do fim do vídeo.', 'TRECHO');
  const end = Math.min(total, clipNumber(options.end, Math.min(total, start + MAX_SOUND_SECONDS)));
  const duration = Math.min(MAX_SOUND_SECONDS, end - start);
  if (!(duration >= 0.2)) throw new ConversionError('O trecho é curto demais (mínimo 0,2 s).', 'TRECHO');
  const fit = options.fit === 'inteiro' ? 'inteiro' : 'cortar';
  const crop = fit === 'cortar' ? cleanCrop(options.crop) : undefined;
  const meta = creationMetadata(options, { packName: packName(), publisher: publisher() });
  const requestedName = typeof options.name === 'string' ? options.name.trim() : '';
  const name = requestedName || upload.baseName || 'figurinha';
  const advanced = normalizeAdvancedOptions(options.advanced);
  const operation = randomBytes(4).toString('hex');
  const begun = performance.now();
  addOperationLog('conversion', 'Criando figurinha a partir do vídeo.', { operation, source: upload.name,
    start, seconds: duration, fit, mode: advanced?.mode ?? 'auto', priority: advanced?.priority ?? 'quality',
    options: JSON.stringify(advanced ?? {}), metadata: true });

  const converted = await createAnimatedStickerFromFile(upload.originalPath, {
    withAudio: true, fit, startSeconds: start, maxSeconds: duration, meta,
    framingCrop: crop, compression: 'balanced',
    advanced,
    onStepStart: step => addOperationLog('conversion', `Iniciando: ${step}.`, { operation }, 'debug'),
    onStep: (step, ms) => addOperationLog('conversion', `Tempo da etapa: ${step}.`, { operation, elapsedMs: Math.round(ms) }, 'debug'),
  }).catch((error: unknown) => {
    addOperationLog('conversion', 'A conversão foi interrompida.', { operation,
      elapsedMs: Math.round(performance.now() - begun), error: error instanceof Error ? error.message : String(error) }, 'error');
    throw error;
  });

  if (!converted.audio) {
    if (converted.audioError) log(`áudio falhou: ${converted.audioError.message}`);
    throw new ConversionError(converted.hasAudio
      ? 'Não consegui preparar o som desse trecho. Tente outro trecho.'
      : 'Esse vídeo não tem som. Escolha um vídeo com áudio.', 'AUDIO');
  }
  const id = await saveSticker(name, converted.sticker, converted.audio);
  const item = await statItem(id);
  if (!item) throw new Error('A figurinha foi gravada, mas não consegui lê-la de volta.');
  addOperationLog('conversion', 'Figurinha criada e salva na biblioteca.', { operation, id,
    elapsedMs: Math.round(performance.now() - begun), stickerBytes: converted.sticker.length,
    audioBytes: converted.audio.length, frames: item.frames, durationMs: item.durationMs,
    fps: converted.compression?.fps ?? 0, quality: converted.compression?.quality ?? 0,
    detail: converted.compression?.detail ?? 512, attempts: converted.compression?.attempts ?? 1,
    samples: converted.compression?.samples ?? 0, lossless: converted.compression?.lossless === true,
    autoAdjusted: converted.compression?.autoAdjusted === true });
  return {
    item,
    warning: converted.audioSilent ? 'O trecho escolhido ficou em silêncio; a figurinha foi criada mesmo assim.' : undefined,
    compression: {
      attempts: converted.compression?.attempts ?? 1,
      samples: converted.compression?.samples,
      recovery: converted.compression?.recovery,
      lossless: converted.compression?.lossless,
      autoAdjusted: converted.compression?.autoAdjusted,
      maxDimension: converted.compression?.detail ?? 512,
      quality: converted.compression?.quality ?? 100,
      fps: converted.compression?.fps ?? Math.min(60, upload.info.fps ?? 30),
      stickerBytes: converted.sticker.length,
      audioBytes: converted.audio.length,
    },
  };
}

/** Apaga vídeos antigos de estudio/tmp (e pastas órfãs de uma execução anterior). */
export async function cleanupUploads(): Promise<void> {
  const now = Date.now();
  for (const [id, upload] of uploads) {
    if (now - upload.createdAt <= UPLOAD_TTL_MS) continue;
    uploads.delete(id);
    await rm(upload.dir, { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
  }
  let entries;
  try { entries = await readdir(TMP_DIR, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (!entry.isDirectory() || uploads.has(entry.name)) continue;
    const dir = join(TMP_DIR, entry.name);
    try {
      const info = await stat(dir);
      if (now - info.mtimeMs > UPLOAD_TTL_MS) await rm(dir, { recursive: true, force: true, maxRetries: 2 });
    } catch { /* sumiu no meio */ }
  }
}

export const uploadSlug = (name: string): string => slugify(name);
