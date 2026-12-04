// SPDX-License-Identifier: MPL-2.0
/** Histórico local e efêmero de operações; nunca captura o console ou o protocolo do WhatsApp. */
export type OperationCategory = 'conversion' | 'connection' | 'import' | 'upload' | 'system' | 'send';
export type OperationLevel = 'debug' | 'info' | 'warn' | 'error';
export type OperationDetails = Record<string, string | number | boolean>;
export type OperationLogEntry = { id: number; at: string; category: OperationCategory; level: OperationLevel;
  message: string; details?: OperationDetails };

const MAX_ENTRIES = 1000;
const history: OperationLogEntry[] = [];
let cursor = 0;
const sensitiveField = /authorization|password|passwd|token|secret|credential|creds|private|session|sess[aã]o|qr|auth|cookie|identity|cipher|payload|raw|buffer|chave|key|jid|phone|telefone/i;

/** Sanitização defensiva de mensagens humanas, além da seleção explícita de campos nas chamadas. */
export function safeOperationText(value: string): string {
  if (/["']?(?:creds|auth|credentials?|private[_-]?key|noise[_-]?key|identity[_-]?key|keyPair)["']?\s*[:=]\s*[\[{]/i.test(value))
    return '[dados de autenticação omitidos]';
  return value
    .replace(/-----BEGIN[^\r\n]*PRIVATE KEY-----[\s\S]*?(?:-----END[^\r\n]*PRIVATE KEY-----|$)/gi, '[chave omitida]')
    .replace(/data:[^\s;,]+(?:;[^\s,]*)?,[^\s]+/gi, '[dados omitidos]')
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [omitido]')
    .replace(/<Buffer\s+[^>]*>/gi, '[buffer omitido]')
    .replace(/(["']?(?:authorization|password|passwd|token|secret|credentials?|creds|session|sess[aã]o|qr|api[_-]?key|private[_-]?key|noise[_-]?key|identity[_-]?key|chave)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}{]+)/gi, '$1[omitido]')
    .replace(/[0-9]+(?:[-:][0-9]+)*@(?:s\.whatsapp\.net|g\.us|lid)\b/gi, '[destino omitido]')
    .replace(/\b[A-Za-z0-9_+\/=.-]{48,}\b/g, '[identificador omitido]')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .slice(0, 4000);
}

export function addOperationLog(category: OperationCategory, message: string, details?: OperationDetails,
  level: OperationLevel = 'info'): void {
  const safe: OperationDetails = {};
  if (details) for (const [key, value] of Object.entries(details).slice(0, 40)) {
    if (sensitiveField.test(key) || key.length > 80) continue;
    if (typeof value === 'string') safe[key] = safeOperationText(value).slice(0, 1000);
    else if (typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) safe[key] = value;
  }
  const entry: OperationLogEntry = { id: ++cursor, at: new Date().toISOString(), category, level,
    message: safeOperationText(String(message)), ...(Object.keys(safe).length ? { details: safe } : {}) };
  history.push(entry);
  if (history.length > MAX_ENTRIES) history.splice(0, history.length - MAX_ENTRIES);
}

export function readOperationLogs(after = 0): { entries: OperationLogEntry[]; latestCursor: number } {
  const from = Number.isFinite(after) && after > 0 ? Math.floor(after) : 0;
  return { entries: history.filter(entry => entry.id > from).map(entry => ({ ...entry,
    ...(entry.details ? { details: { ...entry.details } } : {}) })), latestCursor: cursor };
}

/** O cursor continua crescente para não confundir clientes que já estavam consultando o histórico. */
export function clearOperationLogs(): void { history.length = 0; }
