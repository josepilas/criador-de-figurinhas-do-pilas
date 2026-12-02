// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import type { GroupMetadata } from '@whiskeysockets/baileys';
import { WhatsAppStudio, type SendFile } from '../estudio/lib/whatsapp.js';
import { HttpError } from '../estudio/lib/util.js';

// Todos os números e sockets são fictícios; estes testes não conectam ao WhatsApp.
const SELF = '5511000000000:7@s.whatsapp.net';
const LID = '123000000000000@lid';
const GROUP = '123456789000-123@g.us';
const FILE: SendFile = { id: 'teste', sticker: Buffer.from('teste'), durationMs: 1000 };

function group(overrides: Partial<GroupMetadata> = {}): GroupMetadata {
  return {
    id: GROUP, subject: 'Minhas figurinhas', owner: undefined,
    participants: [{ id: LID, phoneNumber: '5511000000000@s.whatsapp.net' }], ...overrides,
  };
}

function connected(overrides: Record<string, unknown> = {}) {
  const deliveries: string[] = [];
  const socket = {
    user: { id: SELF, lid: LID },
    groupFetchAllParticipating: async () => ({ [GROUP]: group() }),
    groupMetadata: async () => group(),
    sendMessage: async (jid: string) => { deliveries.push(jid); },
    end: () => {},
    ...overrides,
  };
  const studio = new WhatsAppStudio();
  Object.assign(studio, { socket, state: 'connected', generation: 1 });
  return { studio, socket, deliveries };
}

function httpError(status: number) {
  return (error: unknown) => error instanceof HttpError && error.status === status;
}

test('estúdio: lista Você mesmo primeiro, ordena grupos e ignora o contêiner da comunidade', async () => {
  let queries = 0;
  const { studio } = connected({
    groupFetchAllParticipating: async () => {
      queries++;
      return {
        z: group({ id: '111@g.us', subject: 'Zebra' }),
        a: group({ id: '222@g.us', subject: 'Amigos' }),
        community: group({ id: '333@g.us', subject: 'Comunidade', isCommunity: true }),
        other: group({ id: 'status@broadcast', subject: 'Status' }),
      };
    },
  });
  const list = await studio.listRecipients();
  assert.deepEqual(list.map(item => item.name), ['Você mesmo', 'Amigos', 'Zebra']);
  assert.equal(list[0]?.id, 'self');
  await studio.listRecipients();
  assert.equal(queries, 1, 'usa a lista já carregada');
  await studio.listRecipients(true);
  assert.equal(queries, 2, 'o botão atualizar busca os grupos de novo');
});

test('estúdio: falha ao consultar grupos é visível e não bloqueia envio para si mesmo', async () => {
  const { studio, deliveries } = connected({
    groupFetchAllParticipating: async () => { throw new Error('offline fictício'); },
  });
  await assert.rejects(studio.listRecipients(), httpError(503));
  const result = await studio.send([FILE]);
  assert.equal(result.sent, 1);
  assert.equal(result.recipient.id, 'self');
  assert.deepEqual(deliveries, ['5511000000000@s.whatsapp.net']);
});

test('estúdio: consulta atrasada não guarda grupos de uma conexão anterior', async () => {
  let resolve!: (groups: Record<string, GroupMetadata>) => void;
  const { studio } = connected({
    groupFetchAllParticipating: () => new Promise<Record<string, GroupMetadata>>(done => { resolve = done; }),
  });
  const request = studio.listRecipients();
  const rejection = assert.rejects(request, httpError(409));
  studio.disconnect();
  resolve({ [GROUP]: group() });
  await rejection;
  assert.deepEqual(await studio.listRecipients(), []);
  assert.equal((studio as unknown as { recipientCache: unknown }).recipientCache, null);
});

test('estúdio: trava o envio antes de esperar a lista de grupos', async () => {
  let resolve!: (groups: Record<string, GroupMetadata>) => void;
  const { studio, deliveries } = connected({
    groupFetchAllParticipating: () => new Promise<Record<string, GroupMetadata>>(done => { resolve = done; }),
  });
  const first = studio.send([FILE], GROUP);
  await assert.rejects(studio.send([FILE], 'self'), httpError(409));
  resolve({ [GROUP]: group() });
  const result = await first;
  assert.equal(result.sent, 1);
  assert.deepEqual(deliveries, [GROUP]);
});

test('estúdio: destino desconhecido não vira envio para si mesmo', async () => {
  const { studio, deliveries } = connected();
  await assert.rejects(studio.send([FILE], 'outro@g.us'), httpError(400));
  assert.deepEqual(deliveries, []);
  assert.equal((await studio.send([FILE], 'self')).sent, 1, 'libera a trava depois da recusa');
});

test('estúdio: confirma participação e permissão atual antes de enviar ao grupo', async () => {
  for (const metadata of [group({ participants: [] }), group({ announce: true })]) {
    const { studio, deliveries } = connected({ groupMetadata: async () => metadata });
    await assert.rejects(studio.send([FILE], GROUP), httpError(metadata.announce ? 403 : 400));
    assert.deepEqual(deliveries, []);
  }
  const { studio, deliveries } = connected({
    groupMetadata: async () => group({
      announce: true, subject: 'Nome atualizado', participants: [{ id: LID, admin: 'admin' }],
    }),
  });
  const result = await studio.send([FILE], GROUP);
  assert.equal(result.recipient.name, 'Nome atualizado');
  assert.deepEqual(deliveries, [GROUP], 'reconhece o administrador também pelo LID');
});

test('estúdio: troca de conexão durante o lote interrompe os envios restantes', async () => {
  let studio!: WhatsAppStudio;
  const connection = connected({
    sendMessage: async () => { Object.assign(studio, { state: 'offline' }); },
  });
  studio = connection.studio;
  const result = await studio.send([FILE, { ...FILE, id: 'segunda' }]);
  assert.equal(result.sent, 1);
  assert.deepEqual(result.failed.map(item => item.id), ['segunda']);
});
