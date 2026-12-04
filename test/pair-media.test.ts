// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { ffmpeg, withTempDir } from '../src/ffmpeg.js';
import { TMP_DIR } from '../estudio/lib/env.js';
import { createPairUploadFromRequest, createStickerFromPair, getPairUpload, type PairKind } from '../estudio/lib/pair-media.js';

test('importação: uploads preservam bytes, identificam duração e não misturam os dois arquivos', async t => {
  await withTempDir(async dir => {
    const webp = join(dir, 'ready.webp'), ogg = join(dir, 'ready.ogg');
    await ffmpeg(['-v','error','-f','lavfi','-i','testsrc2=size=512x512:rate=4:duration=0.5',
      '-an','-c:v','libwebp_anim','-quality','80','-loop','0',webp]);
    await ffmpeg(['-v','error','-f','lavfi','-i','sine=duration=0.8',
      '-ac','1','-ar','48000','-c:a','libopus','-f','ogg',ogg]);
    const upload = async (path: string, kind: PairKind) => {
      const info = await createPairUploadFromRequest(createReadStream(path) as unknown as IncomingMessage, `meu arquivo.${kind === 'webp' ? 'webp' : 'ogg'}`, kind);
      const saved = getPairUpload(info.id, kind);
      t.after(async () => {
        assert.ok(resolve(saved.dir).startsWith(resolve(TMP_DIR) + sep));
        assert.match(saved.dir.split(/[\\/]/).at(-1)!, /^pair-[a-f0-9]{16}$/);
        await rm(saved.dir, { recursive: true, force: true, maxRetries: 3 });
      });
      assert.deepEqual(await readFile(saved.path), await readFile(path));
      return info;
    };
    const image = await upload(webp, 'webp'), sound = await upload(ogg, 'audio');
    assert.equal(image.width, 512);
    assert.equal(image.height, 512);
    assert.equal(image.durationMs, 500);
    assert.ok(sound.durationMs >= 800 && sound.durationMs < 850);
    assert.throws(() => getPairUpload(sound.id, 'webp'), /tipo escolhido/);
    assert.throws(() => getPairUpload('../outside', 'audio'), /Envie/);
    await assert.rejects(createStickerFromPair({ webpId: image.id, audioId: sound.id, priority: 'invalid' }), /priorizar/);
    await assert.rejects(createStickerFromPair({ webpId: image.id, audioId: sound.id, priority: 'audio', preserveMetadata: 'false' }), /verdadeira ou falsa/);
    await assert.rejects(createStickerFromPair({ webpId: image.id, audioId: sound.id, priority: 'audio', allowCompression: true }), /não autoriza recompressão/);
  });
});

test('importação: extensão WebP não faz conteúdo arbitrário passar por imagem válida', async () => {
  const request = Readable.from([Buffer.from('isso não é um WebP')]) as unknown as IncomingMessage;
  await assert.rejects(createPairUploadFromRequest(request, 'parece.webp', 'webp'), /WebP válido/);
});
