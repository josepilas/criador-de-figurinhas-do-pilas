// SPDX-License-Identifier: MPL-2.0
/**
 * Conexão com o WhatsApp do Criador de Figurinhas.
 *
 * Usa uma sessão própria deste projeto (estudio/sessao). O QR aparece no
 * painel; as figurinhas vão para "Você mesmo" por padrão ou para o grupo escolhido.
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import makeWASocket, { DisconnectReason, jidNormalizedUser, useMultiFileAuthState, type WASocket } from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { installSoundStickerEncoder, sendSoundSticker } from '../../src/sound-sticker.js';
import { forgetWhatsAppVersion, whatsAppVersion } from '../../src/wa-version.js';
import { AUTH_DIR, CONFIG_FILE } from './env.js';
import { formatPhone, HttpError, log } from './util.js';
import { addOperationLog } from './operation-log.js';

const CLIENT_TOO_OLD = 405;
const RECONNECT_BASE_MS = 1500;

type Config = { autoConnect: boolean };

export type ConnectionStatus = {
  state: 'offline' | 'connecting' | 'connected';
  qr: string | null;
  me: { id: string; name?: string; phone: string } | null;
  error: string | null;
  autoConnect: boolean;
  hasSession: boolean;
};

export type SendFile = { id: string; sticker: Buffer; audio?: Buffer; durationMs: number };
export type Recipient = { id: string; name: string; kind: 'self' | 'group' };
export type SendResult = {
  sent: number;
  failed: { id: string; error: string }[];
  recipient: { id: string; name: string };
};

const RECIPIENT_CACHE_MS = 30_000;
const RECIPIENT_TIMEOUT_MS = 15_000;

async function recipientQuery<T>(query: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      query,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('tempo esgotado')), RECIPIENT_TIMEOUT_MS);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

function readConfig(): Config {
  try {
    const data = JSON.parse(readFileSync(CONFIG_FILE, 'utf8')) as Partial<Config>;
    return { autoConnect: data.autoConnect !== false };
  } catch { return { autoConnect: true }; }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export class WhatsAppStudio {
  private socket?: WASocket;
  private state: ConnectionStatus['state'] = 'offline';
  private qr: string | null = null;
  private me: ConnectionStatus['me'] = null;
  private error: string | null = null;
  private autoConnect = readConfig().autoConnect;
  private generation = 0;
  private reconnectTimer?: NodeJS.Timeout;
  private manualStop = true;
  private attempts = 0;
  private tooOld = 0;
  private sending = false;
  private recipientCache: { at: number; items: Recipient[] } | null = null;
  private recipientRequest: Promise<Recipient[]> | null = null;

  status(): ConnectionStatus {
    return {
      state: this.state, qr: this.qr, me: this.me, error: this.error,
      autoConnect: this.autoConnect, hasSession: existsSync(join(AUTH_DIR, 'creds.json')),
    };
  }

  /** Chamado quando o servidor sobe: conecta sozinho se a opção estiver ligada. */
  startIfAuto(): void {
    if (this.autoConnect) this.connect();
  }

  connect(): void {
    if (this.state === 'connected' || this.state === 'connecting') {
      addOperationLog('connection', 'Conexão já está ativa ou em preparação.', { state: this.state }, 'debug');
      return;
    }
    this.manualStop = false;
    this.error = null;
    this.qr = null;
    this.attempts = 0;
    this.state = 'connecting';
    log('Iniciando conexão com o WhatsApp.', 'connection');
    void this.open();
  }

  private async open(): Promise<void> {
    const gen = ++this.generation;
    addOperationLog('connection', 'Preparando conexão.', { generation: gen, attempt: this.attempts + 1 }, 'debug');
    this.recipientCache = null;
    this.recipientRequest = null;
    try {
      await mkdir(AUTH_DIR, { recursive: true });
      const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
      const { version } = await whatsAppVersion();
      if (gen !== this.generation || this.manualStop) return;
      addOperationLog('connection', 'Versão do WhatsApp definida.', { version: version.join('.') });

      installSoundStickerEncoder();
      const socket = makeWASocket({
        version, auth: state, logger: pino({ level: 'silent' }),
        markOnlineOnConnect: false, syncFullHistory: false,
      });
      this.socket = socket;

      const invalidateRecipients = () => {
        if (gen === this.generation) this.recipientCache = null;
      };
      socket.ev.on('groups.upsert', invalidateRecipients);
      socket.ev.on('groups.update', invalidateRecipients);
      socket.ev.on('group-participants.update', invalidateRecipients);

      socket.ev.on('creds.update', () => {
        if (gen === this.generation) void saveCreds().catch(error => log(`não salvei a sessão: ${error.message}`, 'connection', undefined, 'error'));
      });

      socket.ev.on('connection.update', update => {
        if (gen !== this.generation) return;
        const { connection, lastDisconnect, qr } = update;
        if (qr) {
          addOperationLog('connection', 'QR de conexão gerado. Escaneie o código mostrado no painel.');
          void QRCode.toDataURL(qr, {
            width: 460, margin: 2, errorCorrectionLevel: 'M',
            color: { dark: '#0d1b12', light: '#ffffff' },
          }).then(url => {
            if (gen === this.generation && this.state !== 'connected') { this.qr = url; this.state = 'connecting'; }
          }).catch(error => log(`não consegui desenhar o QR: ${error.message}`, 'connection', undefined, 'error'));
        }
        if (connection === 'open') {
          this.attempts = 0;
          this.tooOld = 0;
          this.recipientCache = null;
          this.state = 'connected';
          this.qr = null;
          this.error = null;
          this.me = socket.user ? { id: socket.user.id, name: socket.user.name ?? undefined, phone: formatPhone(socket.user.id) } : null;
          log('WhatsApp conectado.', 'connection');
        }
        if (connection === 'close') {
          const code = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
          addOperationLog('connection', 'A conexão com o WhatsApp foi fechada.',
            { code: code ?? 0, manual: this.manualStop }, this.manualStop ? 'info' : 'warn');
          this.socket = undefined;
          this.recipientCache = null;
          this.recipientRequest = null;
          if (this.manualStop) { this.state = 'offline'; this.qr = null; this.me = null; return; }
          void this.handleClose(code);
        }
      });
    } catch (error) {
      if (gen !== this.generation) return;
      this.socket = undefined;
      this.state = 'offline';
      this.qr = null;
      this.me = null;
      this.error = 'Não consegui abrir a conexão com o WhatsApp. Confira a internet e tente de novo.';
      log(`falha ao conectar: ${error instanceof Error ? error.message : String(error)}`, 'connection', undefined, 'error');
    }
  }

  private async handleClose(code: number | undefined): Promise<void> {
    this.qr = null;
    this.me = null;
    if (code === DisconnectReason.loggedOut) {
      this.manualStop = true;
      this.state = 'offline';
      this.error = 'O celular desconectou o Criador de Figurinhas. Conecte de novo e escaneie o QR.';
      await rm(AUTH_DIR, { recursive: true, force: true }).catch(() => {});
      log('sessão encerrada pelo celular.', 'connection', { code }, 'warn');
      return;
    }
    if (code === DisconnectReason.connectionReplaced) {
      this.manualStop = true;
      this.state = 'offline';
      this.error = 'Outra conexão usou esta sessão. Desconecte o outro programa e tente de novo.';
      addOperationLog('connection', 'A sessão foi usada por outra conexão.', { code }, 'warn');
      return;
    }
    if (code === DisconnectReason.forbidden) {
      this.manualStop = true;
      this.state = 'offline';
      this.error = 'O WhatsApp recusou a conexão (403). O número pode ter sido bloqueado.';
      addOperationLog('connection', 'O WhatsApp recusou a conexão.', { code }, 'error');
      return;
    }
    if (code === CLIENT_TOO_OLD) {
      this.tooOld++;
      if (this.tooOld >= 3) {
        this.manualStop = true;
        this.state = 'offline';
        this.error = 'O WhatsApp recusou a versão do programa (405). Confira a internet e abra o Criador de Figurinhas de novo.';
        addOperationLog('connection', 'A versão do programa foi recusada repetidamente.', { code, attempts: this.tooOld }, 'error');
        return;
      }
      forgetWhatsAppVersion();
      addOperationLog('connection', 'A versão foi recusada; procurando uma versão atualizada.', { code }, 'warn');
    } else {
      this.tooOld = 0;
    }

    this.attempts++;
    this.state = 'connecting';
    const delay = code === DisconnectReason.restartRequired
      ? 500
      : Math.min(60_000, RECONNECT_BASE_MS * 2 ** Math.min(this.attempts, 5));
    addOperationLog('connection', 'Reconexão programada.', { attempt: this.attempts, delayMs: delay, code: code ?? 0 });
    this.reconnectTimer = setTimeout(() => {
      if (!this.manualStop) void this.open();
    }, delay);
  }

  /** Fecha a conexão, mas guarda a sessão (na próxima vez conecta sem QR). */
  disconnect(): void {
    this.manualStop = true;
    this.generation++;
    this.recipientCache = null;
    this.recipientRequest = null;
    clearTimeout(this.reconnectTimer);
    this.state = 'offline';
    this.qr = null;
    this.me = null;
    this.error = null;
    const socket = this.socket;
    this.socket = undefined;
    try { socket?.end(undefined); } catch { /* já estava fechado */ }
    log('WhatsApp desconectado (sessão guardada).', 'connection');
  }

  /** Sai da conta de verdade: remove a sessão local e desvincula o aparelho. */
  async logout(): Promise<void> {
    this.manualStop = true;
    this.generation++;
    this.recipientCache = null;
    this.recipientRequest = null;
    clearTimeout(this.reconnectTimer);
    const socket = this.socket;
    this.socket = undefined;
    if (socket) {
      try { await Promise.race([socket.logout(), sleep(5000)]); }
      catch { try { socket.end(undefined); } catch { /* já fechou */ } }
    }
    await rm(AUTH_DIR, { recursive: true, force: true }).catch(() => {});
    this.state = 'offline';
    this.qr = null;
    this.me = null;
    this.error = null;
    log('sessão do WhatsApp apagada.', 'connection');
  }

  async setAutoConnect(value: boolean): Promise<void> {
    this.autoConnect = value;
    await writeFile(CONFIG_FILE, JSON.stringify({ autoConnect: value }, null, 2) + '\n');
    addOperationLog('connection', value ? 'Conexão automática ativada.' : 'Conexão automática desativada.', { enabled: value });
  }

  /** "Você mesmo" e os grupos em que a conta está. A lista fica em cache por 30 s. */
  async listRecipients(force = false): Promise<Recipient[]> {
    const socket = this.socket;
    const gen = this.generation;
    if (this.state !== 'connected' || !socket?.user?.id) return [];
    const now = Date.now();
    if (!force && this.recipientCache && now - this.recipientCache.at < RECIPIENT_CACHE_MS) {
      addOperationLog('connection', 'Destinos carregados do cache.', { count: this.recipientCache.items.length, ageMs: now - this.recipientCache.at }, 'debug');
      return this.recipientCache.items;
    }
    if (this.recipientRequest) return this.recipientRequest;
    const request = this.fetchRecipients(socket, gen);
    this.recipientRequest = request;
    try {
      return await request;
    } finally {
      if (this.recipientRequest === request) this.recipientRequest = null;
    }
  }

  private requireConnection(socket: WASocket, gen: number): void {
    if (this.state !== 'connected' || this.socket !== socket || this.generation !== gen) {
      throw new HttpError(409, 'A conexão mudou. Conecte o WhatsApp e atualize os destinos.');
    }
  }

  private async fetchRecipients(socket: WASocket, gen: number): Promise<Recipient[]> {
    try {
      addOperationLog('connection', 'Consultando os grupos disponíveis.');
      const participating = await recipientQuery(socket.groupFetchAllParticipating());
      this.requireConnection(socket, gen);
      const groups: Recipient[] = Object.values(participating)
        .filter(group => group.id?.endsWith('@g.us') && !group.isCommunity)
        .map(group => ({
          id: group.id,
          name: (group.subject || '').trim() || 'Grupo sem nome',
          kind: 'group' as const,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
      const items: Recipient[] = [{ id: 'self', name: 'Você mesmo', kind: 'self' }, ...groups];
      this.recipientCache = { at: Date.now(), items };
      addOperationLog('connection', 'Lista de destinos atualizada.', { groups: groups.length, total: items.length });
      return items;
    } catch (error) {
      this.requireConnection(socket, gen);
      log(`não consegui listar os grupos: ${error instanceof Error ? error.message : String(error)}`, 'connection', undefined, 'error');
      throw new HttpError(503, 'Não consegui carregar os grupos. Você pode enviar para si mesmo ou atualizar os destinos.');
    }
  }

  /** Envia as figurinhas para "Você mesmo" ou para um grupo em que a conta está. */
  async send(files: SendFile[], recipientId = 'self'): Promise<SendResult> {
    if (this.sending) throw new HttpError(409, 'Calma! Já estou enviando as anteriores.');
    const socket = this.socket;
    const gen = this.generation;
    if (this.state !== 'connected' || !socket?.user?.id) throw new HttpError(409, 'Conecte o WhatsApp antes de enviar.');

    this.sending = true;
    addOperationLog('send', 'Preparando lote de figurinhas.', { total: files.length, recipientKind: recipientId === 'self' ? 'self' : 'group' });
    const failed: SendResult['failed'] = [];
    let sent = 0;
    try {
      let recipient: Recipient | undefined;
      if (recipientId === 'self') {
        recipient = { id: 'self', name: 'Você mesmo', kind: 'self' };
      } else {
        recipient = (await this.listRecipients()).find(item => item.id === recipientId);
      }
      if (!recipient) throw new HttpError(400, 'Esse destino não está mais disponível. Atualize a lista de grupos.');
      this.requireConnection(socket, gen);

      if (recipient.kind === 'group') {
        addOperationLog('send', 'Conferindo participação e permissão de envio no grupo.', undefined, 'debug');
        let group;
        try { group = await recipientQuery(socket.groupMetadata(recipient.id)); }
        catch {
          this.requireConnection(socket, gen);
          throw new HttpError(400, 'Não consegui acessar esse destino. Atualize a lista de grupos e tente de novo.');
        }
        this.requireConnection(socket, gen);
        const ownIds = new Set([socket.user.id, socket.user.lid, socket.user.phoneNumber]
          .filter((id): id is string => !!id).map(jidNormalizedUser));
        const member = group.participants.find(person =>
          [person.id, person.lid, person.phoneNumber].some(id => id && ownIds.has(jidNormalizedUser(id))));
        if (!member || group.isCommunity) {
          this.recipientCache = null;
          throw new HttpError(400, 'Você não participa mais desse destino. Atualize a lista de grupos.');
        }
        if (group.announce && !member.admin && !member.isAdmin && !member.isSuperAdmin) {
          throw new HttpError(403, 'Só administradores podem enviar nesse destino. Escolha outro grupo.');
        }
        recipient = { ...recipient, name: group.subject?.trim() || recipient.name };
      }

      const jid = recipient.kind === 'self' ? jidNormalizedUser(socket.user.id) : recipient.id;
      for (let i = 0; i < files.length; i++) {
        const file = files[i]!;
        if (this.state !== 'connected' || this.socket !== socket || this.generation !== gen) {
          addOperationLog('send', 'O lote foi interrompido porque a conexão mudou.', { pending: files.length - i, sent }, 'warn');
          failed.push(...files.slice(i).map(pending => ({
            id: pending.id, error: 'A conexão mudou durante o envio. Conecte novamente e tente esta figurinha.',
          })));
          break;
        }
        try {
          addOperationLog('send', 'Enviando figurinha.', { file: file.id, index: i + 1, total: files.length,
            stickerBytes: file.sticker.length, audioBytes: file.audio?.length ?? 0, durationMs: file.durationMs });
          installSoundStickerEncoder();
          if (file.audio) {
            await sendSoundSticker(socket, jid, {
              sticker: file.sticker, audio: file.audio,
              durationMs: file.durationMs > 0 ? file.durationMs : 1000,
            });
          } else {
            await socket.sendMessage(jid, { sticker: file.sticker });
          }
          sent++;
          addOperationLog('send', 'Figurinha enviada.', { file: file.id, index: i + 1, total: files.length, sent });
        } catch (error) {
          log(`falha ao enviar ${file.id}: ${error instanceof Error ? error.message : String(error)}`, 'send', { file: file.id, index: i + 1 }, 'error');
          failed.push({ id: file.id, error: 'Não consegui enviar esta figurinha.' });
        }
        if (i < files.length - 1) await sleep(700);
      }
      return { sent, failed, recipient: { id: recipient.id, name: recipient.name } };
    } finally {
      this.sending = false;
      addOperationLog('send', 'Lote de envio encerrado.', { total: files.length, sent, failed: failed.length });
    }
  }

  shutdown(): void {
    this.manualStop = true;
    this.generation++;
    this.recipientCache = null;
    this.recipientRequest = null;
    clearTimeout(this.reconnectTimer);
    try { this.socket?.end(undefined); } catch { /* já fechou */ }
    this.socket = undefined;
    addOperationLog('connection', 'Conexão encerrada com o aplicativo.', undefined, 'debug');
  }
}
