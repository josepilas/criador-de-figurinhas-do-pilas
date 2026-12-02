// SPDX-License-Identifier: MPL-2.0
/**
 * Biblioteca de figurinhas: lê a pasta `saida/` deste projeto.
 * Cada figurinha é um par `.webp` + `.ogg`; WebP sem áudio também aparece.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { ffmpeg } from '../../src/ffmpeg.js';
import { inspectWebp, readStickerMetadata } from '../../src/webp.js';
import { SAIDA_DIR, THUMBS_DIR } from './env.js';
import { HttpError, safeStickerId, slugify } from './util.js';

export type LibraryItem = {
  id: string;
  title: string;
  webpUrl: string;
  oggUrl?: string;
  thumbUrl: string;
  bytes: number;
  durationMs: number;
  frames: number;
  animated: boolean;
  hasAudio: boolean;
  createdAt: string;
  modifiedMs: number;
  packName?: string;
  publisher?: string;
};

const itemCache = new Map<string, { key: string; item: LibraryItem }>();

function titleFor(id: string): string {
  const text = id.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : id;
}

async function ensureAudioName(id: string): Promise<string | undefined> {
  const names = await readdir(SAIDA_DIR);
  const wanted = `${id}.ogg`.toLowerCase();
  return names.find(name => name.toLowerCase() === wanted);
}

async function itemFor(id: string, webpName = `${id}.webp`, oggName?: string): Promise<LibraryItem | undefined> {
  const webpPath = join(SAIDA_DIR, webpName);
  let info;
  try { info = await stat(webpPath); } catch { return undefined; }
  if (!info.isFile()) return undefined;
  const key = `${info.mtimeMs}|${oggName ?? ''}`;
  const cached = itemCache.get(id);
  if (cached?.key === key) return cached.item;

  let data: Buffer;
  try { data = await readFile(webpPath); } catch { return undefined; }
  let webp;
  try { webp = inspectWebp(data); } catch { return undefined; }
  let meta: Record<string, unknown> | undefined;
  try { meta = readStickerMetadata(data); } catch { /* sem EXIF */ }

  const version = Math.round(info.mtimeMs);
  const item: LibraryItem = {
    id,
    title: titleFor(id),
    webpUrl: `/api/stickers/${encodeURIComponent(webpName)}?v=${version}`,
    oggUrl: oggName ? `/api/stickers/${encodeURIComponent(oggName)}?v=${version}` : undefined,
    thumbUrl: `/api/thumbs/${encodeURIComponent(id)}.png?v=${version}`,
    bytes: data.length,
    durationMs: webp.durationMs,
    frames: webp.frames,
    animated: webp.animated,
    hasAudio: !!oggName,
    createdAt: info.mtime.toISOString(),
    modifiedMs: info.mtimeMs,
    packName: typeof meta?.['sticker-pack-name'] === 'string' ? meta['sticker-pack-name'] : undefined,
    publisher: typeof meta?.['sticker-pack-publisher'] === 'string' ? meta['sticker-pack-publisher'] : undefined,
  };
  itemCache.set(id, { key, item });
  return item;
}

/** Lista as figurinhas da pasta, das mais novas para as mais antigas. */
export async function scanLibrary(): Promise<LibraryItem[]> {
  await mkdir(SAIDA_DIR, { recursive: true });
  let entries;
  try { entries = await readdir(SAIDA_DIR, { withFileTypes: true }); } catch { return []; }
  const files = entries.filter(entry => entry.isFile()).map(entry => entry.name);
  const lower = new Map(files.map(name => [name.toLowerCase(), name]));
  const items: LibraryItem[] = [];
  for (const name of files) {
    if (!name.toLowerCase().endsWith('.webp') || name.startsWith('.')) continue;
    const id = basename(name, name.slice(-5));
    const oggName = lower.get(`${id}.ogg`.toLowerCase());
    const item = await itemFor(id, name, oggName);
    if (item) items.push(item);
  }
  return items.sort((a, b) => b.modifiedMs - a.modifiedMs);
}

export async function statItem(id: string): Promise<LibraryItem | undefined> {
  safeStickerId(id);
  const audio = await ensureAudioName(id);
  return itemFor(id, `${id}.webp`, audio);
}

/** Caminhos da figurinha e do áudio (undefined quando não existe). */
export async function stickerFiles(id: string): Promise<{ webp: string; ogg?: string }> {
  safeStickerId(id);
  const webp = join(SAIDA_DIR, `${id}.webp`);
  if (!existsSync(webp)) throw new HttpError(404, 'Essa figurinha não existe mais.');
  const audio = await ensureAudioName(id);
  return { webp, ogg: audio ? join(SAIDA_DIR, audio) : undefined };
}

/** Grava a figurinha nova, sem sobrescrever outra de mesmo nome. */
export async function saveSticker(name: string, sticker: Buffer, audio?: Buffer): Promise<string> {
  await mkdir(SAIDA_DIR, { recursive: true });
  const base = slugify(name);
  let id = base;
  for (let n = 2; existsSync(join(SAIDA_DIR, `${id}.webp`)) || (audio && existsSync(join(SAIDA_DIR, `${id}.ogg`))); n++)
    id = `${base}-${n}`;
  await writeFile(join(SAIDA_DIR, `${id}.webp`), sticker);
  if (audio) await writeFile(join(SAIDA_DIR, `${id}.ogg`), audio);
  return id;
}

export async function deleteSticker(id: string): Promise<boolean> {
  safeStickerId(id);
  let removed = false;
  const paths = [join(SAIDA_DIR, `${id}.webp`), join(SAIDA_DIR, `${id}.ogg`), join(THUMBS_DIR, `${id}.png`)];
  for (const path of paths) {
    try { await unlink(path); removed = true; } catch { /* já não existia */ }
  }
  itemCache.delete(id);
  return removed;
}

// Miniaturas: geradas uma vez pelo FFmpeg e guardadas na pasta thumbs/.
let thumbSlots = 0;
const thumbQueue: (() => void)[] = [];
async function withThumbSlot<T>(work: () => Promise<T>): Promise<T> {
  if (thumbSlots >= 2) await new Promise<void>(resolve => thumbQueue.push(resolve));
  thumbSlots++;
  try { return await work(); }
  finally {
    thumbSlots--;
    thumbQueue.shift()?.();
  }
}

/** Miniatura estática (primeiro quadro) de uma figurinha. */
export async function ensureThumb(id: string): Promise<string | undefined> {
  safeStickerId(id);
  const source = join(SAIDA_DIR, `${id}.webp`);
  const target = join(THUMBS_DIR, `${id}.png`);
  let sourceInfo;
  try { sourceInfo = await stat(source); } catch { return undefined; }
  try {
    const cached = await stat(target);
    if (cached.mtimeMs >= sourceInfo.mtimeMs) return target;
  } catch { /* ainda não existe */ }
  return withThumbSlot(async () => {
    await mkdir(THUMBS_DIR, { recursive: true });
    try {
      await ffmpeg(['-loglevel', 'error', '-i', source, '-frames:v', '1',
        '-vf', 'scale=240:240:force_original_aspect_ratio=decrease:flags=lanczos,pad=240:240:(ow-iw)/2:(oh-ih)/2:color=black@0',
        '-c:v', 'png', '-f', 'image2', target], 30_000);
      return target;
    } catch { return undefined; }
  });
}
