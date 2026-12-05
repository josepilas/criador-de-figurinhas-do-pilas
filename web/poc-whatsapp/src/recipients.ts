// SPDX-License-Identifier: MPL-2.0
/** A origem do evento não define o tipo de conversa: o domínio do JID define. */
export type RecipientSource = 'groups' | 'chats';
export type Recipient = { id: string; name: string; kind: 'group' | 'contact' };
export type SelfRecipient = { id: 'self'; name: 'Você mesmo'; kind: 'self' };
export type RecipientPartitions = { self: SelfRecipient; groups: Recipient[]; contacts: Recipient[] };
type StoredRecipient = Recipient & { nameRank: number };

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
const compare = (left: Recipient, right: Recipient): number =>
  collator.compare(left.name, right.name) || collator.compare(left.id, right.id);

/** Aceita apenas conversas pessoais e grupos; remove a parte de aparelho. */
export function normalizeRecipientId(input: unknown): string | undefined {
  if (typeof input !== 'string' || input.length > 160) return;
  const match = /^(\d+(?:-\d+)?)(?::\d+)?@(g\.us|s\.whatsapp\.net|lid)$/i.exec(input.trim());
  if (!match) return;
  const [, user, rawDomain] = match;
  const domain = rawDomain!.toLowerCase();
  if (domain !== 'g.us' && user!.includes('-')) return;
  return `${user}@${domain}`;
}

function meaningfulName(value: unknown, id: string): string | undefined {
  if (typeof value !== 'string') return;
  const name = value.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!name || name === id || normalizeRecipientId(name) === id) return;
  return name;
}

function candidate(input: unknown, source: RecipientSource): StoredRecipient | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return;
  const record = input as Record<string, unknown>;
  const id = normalizeRecipientId(record.id);
  if (!id) return;
  const kind = id.endsWith('@g.us') ? 'group' : 'contact';
  const name = meaningfulName(record.name, id);
  const subject = kind === 'group' ? meaningfulName(record.subject, id) : undefined;
  // O assunto informado pela consulta de grupos tem precedência. Eventos de
  // chat continuam podendo fornecer nomes para grupos ainda não consultados.
  if (kind === 'group' && subject) return { id, kind, name: subject, nameRank: source === 'groups' ? 4 : 2 };
  if (name) return { id, kind, name, nameRank: source === 'groups' && kind === 'group' ? 3 : source === 'chats' ? 2 : 1 };
  return { id, kind, name: id, nameRank: 0 };
}

/** Coleção incremental que não confunde contatos com grupos nem perde nomes. */
export class RecipientCollection {
  private readonly records = new Map<string, StoredRecipient>();

  /** Retorna o número de entradas válidas, inclusive atualizações repetidas. */
  merge(input: unknown, source: RecipientSource): number {
    if (source !== 'groups' && source !== 'chats') throw new TypeError('Origem de destinatários inválida.');
    if (!Array.isArray(input)) return 0;
    let accepted = 0;
    for (const value of input) {
      const next = candidate(value, source);
      if (!next) continue;
      accepted++;
      const current = this.records.get(next.id);
      // Fallbacks nunca substituem um nome útil; renomeações da mesma fonte
      // atualizam o texto. Cada domínio permanece distinto: PN e LID não são
      // adivinhados como a mesma pessoa sem um mapeamento real do WhatsApp.
      if (!current || next.nameRank >= current.nameRank) this.records.set(next.id, next);
    }
    return accepted;
  }

  has(id: unknown): boolean {
    if (id === 'self') return true;
    const normalized = normalizeRecipientId(id);
    return normalized !== undefined && this.records.has(normalized);
  }

  clear(): void { this.records.clear(); }

  partitions(): RecipientPartitions {
    const groups: Recipient[] = [], contacts: Recipient[] = [];
    for (const { id, name, kind } of this.records.values()) {
      (kind === 'group' ? groups : contacts).push({ id, name, kind });
    }
    return { self: { id: 'self', name: 'Você mesmo', kind: 'self' }, groups: groups.sort(compare), contacts: contacts.sort(compare) };
  }
}
