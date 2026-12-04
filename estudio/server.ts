// SPDX-License-Identifier: MPL-2.0
/**
 * Servidor local do Criador de Figurinhas do Pilas.
 *
 * Só escuta em 127.0.0.1. A interface fica em estudio/public, a biblioteca em saida/
 * (a mesma pasta do bot) e a sessão do WhatsApp em estudio/sessao.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { basename, join } from 'node:path';
import { URL } from 'node:url';
import { checkTools, ConversionError, ToolError } from '../src/ffmpeg.js';
import { packName, publisher, PUBLIC_DIR, ROOT, SAIDA_DIR, TMP_DIR } from './lib/env.js';
import { deleteSticker, ensureThumb, scanLibrary, stickerFiles, statItem } from './lib/library.js';
import { cleanupUploads, createStickerFromUpload, createUploadFromRequest, getUpload, previewFile, type CreateOptions } from './lib/media.js';
import { cleanupPairUploads, createPairUploadFromRequest, createStickerFromPair, type PairCreateOptions } from './lib/pair-media.js';
import { HttpError, json, log, openBrowser, openPath, publicFile, readJson, safeStickerId, serveFile } from './lib/util.js';
import { WhatsAppStudio } from './lib/whatsapp.js';
import { addOperationLog, clearOperationLogs, readOperationLogs } from './lib/operation-log.js';

// O libsignal (usado pelo Baileys) imprime chaves da sessão no console ao fechar.
// Não deixamos esse conteúdo aparecer na janela do programa.
const consoleInfo = console.info;
console.info = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && args[0].startsWith('Closing session:')) return;
  consoleInfo(...args);
};

const whatsapp = new WhatsAppStudio();
const appVersion = (JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
let tools = { checked: false, problems: [] as string[] };
void checkTools().then(problems => {
  tools = { checked: true, problems };
  addOperationLog('system', 'Verificação das ferramentas concluída.', { problems: problems.join(' ') || 'nenhum' }, problems.length ? 'warn' : 'info');
  if (problems.length) log(`atenção: ${problems.join(' ')}`);
});

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let url: URL;
  try { url = new URL(req.url ?? '/', 'http://127.0.0.1'); }
  catch { throw new HttpError(400, 'Endereço inválido.'); }
  let path: string;
  try { path = decodeURIComponent(url.pathname); }
  catch { throw new HttpError(400, 'Endereço inválido.'); }

  if (path.startsWith('/api/')) { await api(req, res, url, path); return; }

  const file = publicFile(path);
  if (!file || !existsSync(file)) throw new HttpError(404, 'Página não encontrada.');
  const cache = /\.(html|js|css)$/.test(file) ? 'no-cache' : 'public, max-age=3600';
  await serveFile(req, res, file, cache);
}

async function api(req: IncomingMessage, res: ServerResponse, url: URL, path: string): Promise<void> {
  const method = req.method ?? 'GET';

  if (path === '/api/status' && method === 'GET') {
    json(res, 200, { ...whatsapp.status(), version: appVersion, libraryDir: SAIDA_DIR, tools, stickerDefaults: { packName: packName(), publisher: publisher() } });
    return;
  }

  if (path === '/api/library' && method === 'GET') {
    json(res, 200, { items: await scanLibrary() });
    return;
  }

  if (path === '/api/logs' && method === 'GET') {
    const after = Number(url.searchParams.get('after') || 0);
    if (!Number.isSafeInteger(after) || after < 0) throw new HttpError(400, 'Cursor do log inválido.');
    json(res, 200, readOperationLogs(after));
    return;
  }
  if (path === '/api/logs' && method === 'DELETE') {
    clearOperationLogs();
    json(res, 200, readOperationLogs());
    return;
  }

  if (path === '/api/connect' && method === 'POST') {
    whatsapp.connect();
    json(res, 200, whatsapp.status());
    return;
  }

  if (path === '/api/disconnect' && method === 'POST') {
    whatsapp.disconnect();
    json(res, 200, whatsapp.status());
    return;
  }

  if (path === '/api/logout' && method === 'POST') {
    await whatsapp.logout();
    json(res, 200, whatsapp.status());
    return;
  }

  if (path === '/api/settings' && method === 'POST') {
    const body = await readJson<{ autoConnect?: unknown }>(req);
    await whatsapp.setAutoConnect(body.autoConnect === true);
    json(res, 200, whatsapp.status());
    return;
  }

  if (path === '/api/open-folder' && method === 'POST') {
    openPath(SAIDA_DIR);
    json(res, 200, { ok: true });
    return;
  }

  if (path === '/api/recipients' && method === 'GET') {
    const force = url.searchParams.get('refresh') === '1';
    const items = await whatsapp.listRecipients(force);
    json(res, 200, { items, connected: whatsapp.status().state === 'connected' });
    return;
  }

  if (path === '/api/upload' && method === 'POST') {
    const name = url.searchParams.get('name')?.slice(0, 200) || 'video.mp4';
    const upload = await createUploadFromRequest(req, name);
    json(res, 201, upload);
    return;
  }

  if (path === '/api/create' && method === 'POST') {
    const body = await readJson<CreateOptions & { mediaId?: unknown }>(req);
    if (typeof body.mediaId !== 'string' || !body.mediaId) throw new HttpError(400, 'Envie o vídeo antes de criar a figurinha.');
    const result = await createStickerFromUpload(getUpload(body.mediaId), body);
    json(res, 201, result);
    return;
  }

  if (path === '/api/pair/upload' && method === 'POST') {
    const kind = url.searchParams.get('kind');
    if (kind !== 'webp' && kind !== 'audio') throw new HttpError(400, 'Escolha WebP ou OGG para importar.');
    const header = req.headers['x-file-name'];
    let name = kind === 'webp' ? 'figurinha.webp' : 'audio.ogg';
    if (typeof header === 'string') {
      try { name = decodeURIComponent(header).slice(0, 200); }
      catch { throw new HttpError(400, 'O nome do arquivo é inválido.'); }
    }
    json(res, 201, await createPairUploadFromRequest(req, name, kind));
    return;
  }

  if (path === '/api/pair/create' && method === 'POST') {
    json(res, 201, await createStickerFromPair(await readJson<PairCreateOptions>(req)));
    return;
  }

  if (path === '/api/send' && method === 'POST') {
    const body = await readJson<{ ids?: unknown; recipientId?: unknown }>(req);
    if (!Array.isArray(body.ids)) throw new HttpError(400, 'Escolha pelo menos uma figurinha.');
    if (body.recipientId !== undefined && (typeof body.recipientId !== 'string' || !body.recipientId))
      throw new HttpError(400, 'Escolha um destino válido.');
    const ids = [...new Set(body.ids.filter((id): id is string => typeof id === 'string'))].slice(0, 60);
    if (!ids.length) throw new HttpError(400, 'Escolha pelo menos uma figurinha.');
    const recipientId = typeof body.recipientId === 'string' && body.recipientId ? body.recipientId : 'self';
    const files = [];
    for (const id of ids) {
      const item = await statItem(id);
      if (!item) throw new HttpError(404, `A figurinha "${id}" não existe mais.`);
      const paths = await stickerFiles(id);
      files.push({
        id, sticker: await readFile(paths.webp),
        audio: paths.ogg ? await readFile(paths.ogg) : undefined,
        durationMs: item.durationMs,
      });
    }
    json(res, 200, await whatsapp.send(files, recipientId));
    return;
  }

  if (path.startsWith('/api/media/') && path.endsWith('/preview') && method === 'GET') {
    const id = path.slice('/api/media/'.length, -'/preview'.length);
    await serveFile(req, res, previewFile(id), 'private, max-age=3600');
    return;
  }

  if (path.startsWith('/api/thumbs/') && method === 'GET') {
    const name = path.slice('/api/thumbs/'.length);
    if (!name.endsWith('.png')) throw new HttpError(404, 'Miniatura não encontrada.');
    const id = name.slice(0, -4);
    safeStickerId(id);
    const thumb = await ensureThumb(id);
    const file = thumb ?? join(SAIDA_DIR, `${id}.webp`);
    if (!existsSync(file)) throw new HttpError(404, 'Miniatura não encontrada.');
    await serveFile(req, res, file, 'private, max-age=31536000, immutable');
    return;
  }

  const single = /^\/api\/stickers\/([^/]+)$/.exec(path);
  if (single && method === 'DELETE') {
    const removed = await deleteSticker(single[1]!);
    if (!removed) throw new HttpError(404, 'Essa figurinha não existe mais.');
    json(res, 200, { ok: true });
    return;
  }

  if (path.startsWith('/api/stickers/') && method === 'GET') {
    const name = path.slice('/api/stickers/'.length);
    if (name !== basename(name) || (!name.endsWith('.webp') && !name.endsWith('.ogg')))
      throw new HttpError(404, 'Figurinha não encontrada.');
    safeStickerId(name.replace(/\.(webp|ogg)$/i, ''));
    const file = join(SAIDA_DIR, name);
    if (!existsSync(file)) throw new HttpError(404, 'Figurinha não encontrada.');
    await serveFile(req, res, file, 'private, max-age=31536000, immutable');
    return;
  }

  throw new HttpError(404, 'Rota não encontrada.');
}

function fail(res: ServerResponse, error: unknown): void {
  addOperationLog('system', 'Uma operação não pôde ser concluída.', {
    error: error instanceof Error ? error.message : String(error),
    code: error && typeof error === 'object' && 'code' in error ? String(error.code) : 'HTTP',
  }, 'error');
  if (res.headersSent) { res.end(); return; }
  if (error instanceof HttpError) { json(res, error.status, { error: error.message }); return; }
  if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOSPC') {
    json(res, 507, { error: 'O disco está sem espaço. Libere espaço e tente de novo.', code: 'DISCO-CHEIO' });
    return;
  }
  if (error instanceof ConversionError) {
    json(res, error.code === 'DISCO-CHEIO' ? 507 : 400, { error: error.message, code: error.code });
    return;
  }
  if (error instanceof ToolError) {
    log(`ferramenta falhou: ${error.message}`);
    json(res, 500, { error: 'O FFmpeg não conseguiu processar esse vídeo. Tente outro arquivo.' });
    return;
  }
  log(`erro inesperado: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  json(res, 500, { error: 'Algo deu errado aqui. Tente de novo.' });
}

const server = createServer((req, res) => {
  handle(req, res).catch(error => fail(res, error));
});

function listen(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => { server.off('listening', onListening); reject(error); };
    const onListening = () => { server.off('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

await mkdir(TMP_DIR, { recursive: true });
await mkdir(PUBLIC_DIR, { recursive: true });
await cleanupUploads().catch(() => {});

const basePort = Math.max(1, Number(process.env.ESTUDIO_PORT || 4320) || 4320);
let port = basePort;
let listening = false;
for (let attempt = 0; attempt < 20; attempt++, port++) {
  try { await listen(port); listening = true; break; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    log(`a porta ${port} está ocupada; tentando a ${port + 1}...`);
  }
}
if (!listening) throw new Error('Não encontrei uma porta livre para o Criador de Figurinhas.');

const url = `http://127.0.0.1:${port}`;
log('Criador de Figurinhas do Pilas');
log(`Aberto em ${url}`);
log('Para fechar: Ctrl+C nesta janela.');
if (!process.env.ESTUDIO_NO_OPEN && !process.argv.includes('--no-open')) openBrowser(url);
if (!process.argv.includes('--no-connect')) whatsapp.startIfAuto();

const cleanupTimer = setInterval(() => { void cleanupUploads(); void cleanupPairUploads(); }, 30 * 60 * 1000);
cleanupTimer.unref();

let closing = false;
function shutdown(): void {
  if (closing) return;
  closing = true;
  clearInterval(cleanupTimer);
  whatsapp.shutdown();
  server.close();
  log('Criador de Figurinhas fechado.');
  setTimeout(() => process.exit(0), 250).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', error => { log(`erro inesperado: ${error.message}`); });
process.on('unhandledRejection', reason => { log(`promessa rejeitada: ${reason instanceof Error ? reason.message : String(reason)}`); });
