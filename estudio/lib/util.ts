// SPDX-License-Identifier: MPL-2.0
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, extname, resolve, sep } from 'node:path';
import { spawn } from 'node:child_process';
import { PUBLIC_DIR } from './env.js';
import { addOperationLog, safeOperationText, type OperationCategory, type OperationDetails, type OperationLevel } from './operation-log.js';

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function json(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

/** Lê o corpo inteiro com um limite (evita que um upload gigante derrube o servidor). */
export function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolvePromise, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'O arquivo passa do limite de 16 MB.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolvePromise(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function readJson<T>(req: IncomingMessage, limit = 1_000_000): Promise<T> {
  const raw = await readBody(req, limit);
  if (!raw.length) return {} as T;
  try { return JSON.parse(raw.toString('utf8')) as T; }
  catch { throw new HttpError(400, 'Não entendi os dados enviados.'); }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ogg': 'audio/ogg',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
};

export const mimeFor = (file: string): string => MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';

/** Serve um arquivo, com suporte a Range (o vídeo do editor precisa poder avançar). */
export async function serveFile(req: IncomingMessage, res: ServerResponse, file: string, cache = 'no-store'): Promise<void> {
  let info;
  try { info = await stat(file); }
  catch { throw new HttpError(404, 'Arquivo não encontrado.'); }
  if (!info.isFile()) throw new HttpError(404, 'Arquivo não encontrado.');

  const type = mimeFor(file);
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cache };
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      let start = match[1] ? Number(match[1]) : undefined;
      let end = match[2] ? Number(match[2]) : undefined;
      if (start === undefined && end !== undefined) { start = Math.max(0, info.size - end); end = info.size - 1; }
      else { start = start ?? 0; end = Math.min(end ?? info.size - 1, info.size - 1); }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= info.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
        res.end();
        return;
      }
      res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${info.size}`, 'Content-Length': end - start + 1 });
      createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, { ...base, 'Content-Length': info.size });
  createReadStream(file).pipe(res);
}

/** Caminho dentro de PUBLIC_DIR, recusando qualquer tentativa de sair da pasta. */
export function publicFile(pathname: string): string | undefined {
  const clean = pathname === '/' ? '/index.html' : pathname;
  const file = resolve(PUBLIC_DIR, '.' + clean);
  return file.startsWith(PUBLIC_DIR + sep) ? file : undefined;
}

/** Nome de arquivo seguro, sem acentos, para a pasta saida/. */
export function slugify(value: string, fallback = 'figurinha'): string {
  const slug = value
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return slug || fallback;
}

/** Só aceita um nome simples (sem pasta, sem extensão). */
export function safeStickerId(id: string): string {
  if (!id || id.length > 120 || id !== basename(id) || id.startsWith('.') || /[\\/]/.test(id))
    throw new HttpError(400, 'Figurinha inválida.');
  return id;
}

export function formatPhone(jid: string): string {
  const digits = jid.split('@')[0]?.split(':')[0]?.replace(/\D/g, '') ?? '';
  if (digits.length >= 12) return `+${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4)}`;
  return digits ? `+${digits}` : jid;
}

export function openPath(path: string): void {
  const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(command, [path], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

export function openBrowser(url: string): void {
  const command = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

export function log(line: string, category: OperationCategory = 'system', details?: OperationDetails, level: OperationLevel = 'info'): void {
  const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const safe = safeOperationText(line);
  console.log(`[${time}] ${safe}`);
  addOperationLog(category, safe, details, level);
}
