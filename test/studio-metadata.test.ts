// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { creationMetadata } from '../estudio/lib/metadata.js';

const defaults = { packName: 'Criador de Figurinhas do Pilas', publisher: 'Criador de Figurinhas do Pilas' };

test('criador usa nome e autor próprios, permite personalizar e limpar o autor', () => {
  assert.deepEqual(creationMetadata({}, defaults), defaults);
  assert.deepEqual(creationMetadata({ packName: '  Meu pacote  ', publisher: '  José Pilas  ' }, defaults), { packName: 'Meu pacote', publisher: 'José Pilas' });
  assert.deepEqual(creationMetadata({ packName: '', publisher: '' }, defaults), { packName: defaults.packName, publisher: '' });
  assert.throws(() => creationMetadata({ publisher: 'x'.repeat(101) }, defaults), /100 caracteres/);
  assert.throws(() => creationMetadata({ packName: 123 }, defaults), /texto/);
});
