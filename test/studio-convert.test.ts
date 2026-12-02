// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createAnimatedSticker, createAnimatedStickerFromFile, MAX_INPUT_BYTES, MAX_SOUND_BYTES } from '../src/convert.js';
import { ConversionError, ffmpeg, probe, withTempDir } from '../src/ffmpeg.js';
import { inspectWebp } from '../src/webp.js';
import { syntheticVideo } from './helpers.js';

test('editor aceita arquivo acima de 16 MB sem carregar a origem inteira e preserva o melhor perfil quando cabe', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'grande.mp4');
    const input = await syntheticVideo(1, true, 160);
    await writeFile(source, input);
    const file = await open(source, 'r+');
    try { await file.truncate(MAX_INPUT_BYTES + 1024); } finally { await file.close(); }
    const result = await createAnimatedStickerFromFile(source, {
      withAudio: true, compression: 'balanced', maxSeconds: 1, meta: { packName: 'Editor', publisher: 'Teste' },
    });
    assert.ok(result.sticker.length <= MAX_SOUND_BYTES);
    assert.ok(result.audio);
    assert.deepEqual(result.compression, { attempts: 1, quality: 100, fps: 24, detail: 512 });
    const webp = inspectWebp(result.sticker);
    assert.equal(webp.width, 512);
    assert.equal(webp.height, 512);
    assert.equal(webp.animated, true);
    assert.ok(Math.abs(result.durationMs - 1000) < 100);
    await assert.rejects(createAnimatedSticker(await readFile(source)), (error: unknown) =>
      error instanceof ConversionError && error.code === 'TAMANHO');
  });
});

test('editor usa o recorte e o trecho da origem, mantendo som sincronizado', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'origem.mp4');
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i',
      'testsrc2=size=320x160:rate=24:duration=4,drawbox=x=160:y=0:w=160:h=40:c=blue:t=fill',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', source]);
    const result = await createAnimatedStickerFromFile(source, {
      startSeconds: 1, maxSeconds: 1.5, withAudio: true, compression: 'balanced',
      framingCrop: { x: 0.5, y: 0, width: 0.5, height: 1 },
    });
    assert.equal(result.startSeconds, 1);
    assert.equal(result.clipSeconds, 1.5);
    assert.ok(Math.abs(result.durationMs - 1500) < 150);
    assert.ok(result.audio);
    const audio = join(dir, 'audio.ogg'), sticker = join(dir, 'sticker.webp');
    await writeFile(audio, result.audio!);
    await writeFile(sticker, result.sticker);
    const audioInfo = await probe(audio);
    assert.ok(Math.abs((audioInfo.durationSec ?? 0) * 1000 - result.durationMs) < 150);
    const pixel = join(dir, 'pixel.rgb');
    await ffmpeg(['-v', 'error', '-i', sticker, '-vf', 'format=rgb24,crop=1:1:256:20', '-frames:v', '1', '-f', 'rawvideo', pixel]);
    const rgb = await readFile(pixel);
    assert.ok(rgb[2]! > 180 && rgb[0]! < 70, `recorte deveria mostrar a faixa azul: ${rgb.toString('hex')}`);
  });
});

test('editor mede o EXIF e recusa metadados que não deixam espaço para a animação', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'origem.mp4');
    await writeFile(source, await syntheticVideo(0.6, true, 160));
    const steps: string[] = [];
    await assert.rejects(createAnimatedStickerFromFile(source, {
      withAudio: true, maxSeconds: 0.6, compression: 'balanced',
      meta: { packName: 'Editor', publisher: 'x'.repeat(MAX_SOUND_BYTES - 1000) },
      onStep: step => steps.push(step),
    }), (error: unknown) => error instanceof ConversionError && error.code === 'LIMITE-1MB' && /cores|estrutura/.test(error.message));
    const encoded = steps.filter(step => step.startsWith('codificar'));
    assert.ok(encoded.length <= 3, `codificou o trecho inteiro ${encoded.length} vezes`);
  });
});

test('editor recusa coordenadas de recorte inválidas antes de converter', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'origem.mp4');
    await writeFile(source, await syntheticVideo(0.6));
    await assert.rejects(createAnimatedStickerFromFile(source, {
      framingCrop: { x: 0.8, y: 0, width: 0.5, height: 1 }, compression: 'balanced',
    }), (error: unknown) => error instanceof ConversionError && error.code === 'RECORTE');
  });
});
