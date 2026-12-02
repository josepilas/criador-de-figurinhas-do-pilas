// SPDX-License-Identifier: MPL-2.0 AND MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import type { WAVersion } from '@whiskeysockets/baileys';
import { FALLBACK_WA_VERSION, forgetWhatsAppVersion, newestVersion, whatsAppVersion } from '../src/wa-version.js';

const OLD: WAVersion = [2, 3000, 1043857760];
const NEW: WAVersion = [2, 3000, 1099999999];

test('versão do WhatsApp: escolhe a mais nova', () => {
  assert.deepEqual(newestVersion(OLD, NEW), NEW);
  assert.deepEqual(newestVersion(NEW, OLD), NEW);
  assert.deepEqual(newestVersion([2, 3001, 1], NEW), [2, 3001, 1]);
});

test('versão do WhatsApp: usa a perguntada, e guarda para as reconexões', async () => {
  forgetWhatsAppVersion();
  let asked = 0;
  const fetcher = async () => { asked++; return { version: NEW, isLatest: true }; };
  assert.deepEqual(await whatsAppVersion(fetcher, OLD), { version: NEW, fromWhatsApp: true });
  await whatsAppVersion(fetcher, OLD);
  assert.equal(asked, 1, 'não pergunta de novo a cada reconexão');
  forgetWhatsAppVersion(); // depois de um 405
  await whatsAppVersion(fetcher, OLD);
  assert.equal(asked, 2);
  forgetWhatsAppVersion();
});

test('versão do WhatsApp: sem internet ou resposta estranha, usa a reserva (nunca a velha do Baileys)', async () => {
  for (const fetcher of [
    async () => { throw new Error('sem internet'); },
    async () => ({ version: OLD, isLatest: false, error: { message: 'site mudou' } }),
    async () => ({ version: [2, 3000, 0] as WAVersion, isLatest: true }),
  ]) {
    forgetWhatsAppVersion();
    assert.deepEqual(await whatsAppVersion(fetcher, OLD), { version: FALLBACK_WA_VERSION, fromWhatsApp: false });
  }
  // Resposta mais velha que a reserva: fica a reserva.
  forgetWhatsAppVersion();
  assert.deepEqual((await whatsAppVersion(async () => ({ version: OLD, isLatest: true }), OLD)).version, FALLBACK_WA_VERSION);
  forgetWhatsAppVersion();
});
