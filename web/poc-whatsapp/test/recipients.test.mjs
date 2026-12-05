// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { RecipientCollection, normalizeRecipientId } from '../src/recipients.ts';

test('destinos usam o domínio do JID, inclusive quando o evento veio de outra fonte', () => {
  const list = new RecipientCollection();
  list.merge([{ id: '5511999@s.whatsapp.net', name: 'Ana' }, { id: '123456@lid', name: 'Bruno' }, { id: '120363099@g.us', name: 'Grupo vindo dos chats' }], 'chats');
  list.merge([{ id: '5511888@s.whatsapp.net', name: 'Contato entre dados de grupos' }, { id: '5511-987654@g.us', subject: 'Grupo antigo' }], 'groups');
  const result = list.partitions();
  assert.deepEqual(result.self, { id: 'self', name: 'Você mesmo', kind: 'self' });
  assert.equal(result.groups.length, 2); assert.equal(result.contacts.length, 3);
  assert.ok(result.groups.every(item => item.kind === 'group' && item.id.endsWith('@g.us')));
  assert.ok(result.contacts.every(item => item.kind === 'contact' && !item.id.endsWith('@g.us')));
});

test('aparelhos e eventos repetidos não duplicam destinos', () => {
  const list = new RecipientCollection();
  list.merge([{ id: '5511999:2@s.whatsapp.net', name: 'Ana' }, { id: '123456:0@lid', name: 'Bruno' }], 'chats');
  list.merge([{ id: '5511999@s.whatsapp.net' }, { id: '123456:7@lid' }, { id: '5511999:5@s.whatsapp.net' }], 'chats');
  assert.deepEqual(list.partitions().contacts.map(item => [item.id, item.name]), [['5511999@s.whatsapp.net', 'Ana'], ['123456@lid', 'Bruno']]);
  assert.equal(list.has('5511999:9@s.whatsapp.net'), true);
  assert.equal(normalizeRecipientId(' 123456:2@LID '), '123456@lid');
});

test('assunto de grupo não é degradado pelo fallback de um chat', () => {
  const list = new RecipientCollection(), id = '120363099@g.us';
  list.merge([{ id, subject: 'Família Pilas' }], 'groups');
  list.merge([{ id, name: id }, { id, name: 'Nome antigo do chat' }, { id, name: '' }], 'chats');
  assert.equal(list.partitions().groups[0].name, 'Família Pilas');
  list.merge([{ id, subject: 'Família Pilas atualizada' }], 'groups');
  assert.equal(list.partitions().groups[0].name, 'Família Pilas atualizada');
});

test('grupos normalizados pelo Worker como name preservam o nome oficial e melhoram fallbacks', () => {
  const list = new RecipientCollection(), id = '120363099@g.us';
  list.merge([{ id, name: id }], 'chats');
  list.merge([{ id, name: 'Amigos' }], 'chats');
  list.merge([{ id, name: 'Amigos do Pilas' }], 'groups');
  list.merge([{ id, name: 'Amigos antigo' }], 'chats');
  assert.equal(list.partitions().groups[0].name, 'Amigos do Pilas');
});

test('broadcast, status, newsletters e dados malformados não viram destinos', () => {
  const list = new RecipientCollection();
  const values = [null, [], 'chat', 12, {id:12}, {id:'status@broadcast'}, {id:'123@broadcast'}, {id:'123@newsletter'}, {id:'abc@g.us'}, {id:'5511-22@s.whatsapp.net'}, {id:'5511@s.whatsapp.net?token=x'}, {id:'5511@s.whatsapp.net',name:{bad:true}}];
  assert.equal(list.merge(values, 'chats'), 1);
  assert.deepEqual(list.partitions().contacts, [{id:'5511@s.whatsapp.net',name:'5511@s.whatsapp.net',kind:'contact'}]);
  assert.equal(list.merge({id:'123@lid'}, 'chats'), 0);
  assert.equal(list.has('status@broadcast'), false);
  assert.throws(() => list.merge([], 'other'), /Origem/);
});

test('ordenação é pt-BR e nomes equivalentes têm desempate estável', () => {
  const list = new RecipientCollection();
  list.merge([{id:'1@lid',name:'Zélia'}, {id:'2@lid',name:'Álvaro'}, {id:'3@lid',name:'Bruna'}, {id:'4@g.us',name:'Grupo 10'}, {id:'5@g.us',name:'Grupo 2'}], 'chats');
  assert.deepEqual(list.partitions().contacts.map(item=>item.name), ['Álvaro','Bruna','Zélia']);
  assert.deepEqual(list.partitions().groups.map(item=>item.name), ['Grupo 2','Grupo 10']);
});

test('partições não expõem o estado mutável e PN/LID não são unidos sem mapeamento real', () => {
  const list = new RecipientCollection();
  list.merge([{id:'123@lid',name:'Uma conta'}, {id:'123@s.whatsapp.net',name:'Outra conta'}], 'chats');
  const result = list.partitions(); result.contacts[0].name='Alterado'; result.groups.push({id:'999@g.us',name:'falso',kind:'group'}); result.self.name='Alterado';
  assert.equal(list.partitions().contacts.length,2);
  assert.equal(list.partitions().groups.length,0);
  assert.ok(list.partitions().contacts.every(item=>item.name!=='Alterado'));
  assert.equal(list.partitions().self.name,'Você mesmo');
  list.clear(); assert.equal(list.partitions().contacts.length,0); assert.equal(list.has('self'),true);
});
