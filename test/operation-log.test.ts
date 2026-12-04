// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { addOperationLog, clearOperationLogs, readOperationLogs, safeOperationText } from '../estudio/lib/operation-log.js';

test('histórico de operações limita memória, conserva categorias e permite ler pelo cursor', () => {
  clearOperationLogs();
  const before = readOperationLogs().latestCursor;
  for (let i = 0; i < 1005; i++) addOperationLog('conversion', `Amostra ${i}`, { fps: 24, index: i }, 'debug');
  const result = readOperationLogs();
  assert.equal(result.entries.length, 1000);
  assert.equal(result.entries[0]!.id, before + 6);
  assert.equal(result.latestCursor, before + 1005);
  assert.equal(result.entries[0]!.category, 'conversion');
  assert.equal(result.entries[0]!.level, 'debug');
  assert.equal(readOperationLogs(before + 1003).entries.length, 2);
});

test('limpar o histórico não reutiliza IDs e o leitor não pode alterar os registros', () => {
  clearOperationLogs();
  addOperationLog('import', 'Quadros preservados.', { frames: 12 });
  const original = readOperationLogs(), last = original.latestCursor;
  original.entries[0]!.message = 'modificado'; original.entries[0]!.details!.frames = 0;
  assert.equal(readOperationLogs().entries[0]!.message, 'Quadros preservados.');
  assert.equal(readOperationLogs().entries[0]!.details!.frames, 12);
  clearOperationLogs();
  assert.equal(readOperationLogs().latestCursor, last);
  assert.equal(readOperationLogs().entries.length, 0);
  addOperationLog('system', 'Nova operação.');
  assert.equal(readOperationLogs(last).entries[0]!.id, last + 1);
});

test('histórico omite credenciais, QR, tokens e conteúdo bruto sem esconder métricas', () => {
  clearOperationLogs();
  const secret = 'sensitive-secret-value';
  addOperationLog('connection', `Falha token=${secret}; Authorization: Bearer ${secret}; conta 5511999999999@s.whatsapp.net`, {
    token: secret, qr: secret, qrData: secret, auth: secret, session: secret, privateKey: secret, apiKey: secret,
    rawPayload: secret, phone: '5511999999999', attempts: 2, elapsedMs: 342, state: 'connecting',
    text: `password="${secret}"`,
  }, 'warn');
  const result = readOperationLogs(), serialized = JSON.stringify(result);
  assert.ok(!serialized.includes(secret), serialized);
  assert.ok(!serialized.includes('5511999999999'), serialized);
  assert.deepEqual(result.entries[0]!.details, { attempts: 2, elapsedMs: 342, state: 'connecting', text: 'password=[omitido]' });
  assert.equal(safeOperationText('QR gerado; sessão guardada; 512×512, 24 fps.'), 'QR gerado; sessão guardada; 512×512, 24 fps.');
  assert.ok(!safeOperationText('data:image/png;base64,ABC123').includes('ABC123'));
  assert.ok(!safeOperationText('-----BEGIN PRIVATE KEY-----\nABC123\n-----END PRIVATE KEY-----').includes('ABC123'));
  assert.equal(safeOperationText('{"creds":{"privateKey":{"data":[1,2,3]}}}'), '[dados de autenticação omitidos]');
  assert.ok(!safeOperationText('privateKey=short-secret').includes('short-secret'));
});

test('histórico descarta valores inválidos, limita textos e mantém datas ISO', () => {
  clearOperationLogs();
  addOperationLog('upload', 'x'.repeat(8000), { bytes: 123, invalid: Number.NaN, text: 'a'.repeat(2000), enabled: true });
  const entry = readOperationLogs().entries[0]!;
  assert.equal(entry.message.length <= 4000, true);
  assert.equal(Number.isFinite(Date.parse(entry.at)), true);
  assert.equal(entry.details!.bytes, 123);
  assert.equal('invalid' in entry.details!, false);
  assert.equal(entry.details!.enabled, true);
});
