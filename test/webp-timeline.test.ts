// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ffmpeg, withTempDir, ConversionError } from '../src/ffmpeg.js';
import { addStickerMetadata, inspectWebp, readStickerMetadata } from '../src/webp.js';
import { fitWebpTimeline, inspectImportWebp } from '../src/webp-timeline.js';

function frameChunks(bytes: Buffer): Buffer[] {
  const frames: Buffer[] = [];
  for (let at = 12; at < bytes.length;) {
    const size = bytes.readUInt32LE(at + 4), end = at + 8 + size + size % 2;
    if (bytes.toString('ascii', at, at + 4) === 'ANMF') frames.push(bytes.subarray(at, end));
    at = end;
  }
  return frames;
}

test('WebP: nenhuma mudança conserva bytes e metadados originais', async () => {
  await withTempDir(async dir => {
    const path = join(dir, 'source.webp');
    await ffmpeg(['-v','error','-f','lavfi','-i','testsrc2=size=512x512:rate=2:duration=2',
      '-an','-c:v','libwebp_anim','-quality','70','-loop','0',path]);
    const original = addStickerMetadata(await readFile(path), { packName: 'Original', publisher: 'Pessoa' });
    const result = fitWebpTimeline(original, inspectWebp(original).durationMs);
    assert.equal(result.bytePreserved, true);
    assert.equal(result.adjustment, 'none');
    assert.deepEqual(result.sticker, original);
    assert.equal(readStickerMetadata(result.sticker)?.['sticker-pack-name'], 'Original');
  });
});

test('WebP: repetir dois segundos até três copia o ciclo e o início sem recomprimir', async () => {
  await withTempDir(async dir => {
    const path = join(dir, 'source.webp'), output = join(dir, 'repeated.webp');
    await ffmpeg(['-v','error','-f','lavfi','-i','testsrc2=size=512x512:rate=2:duration=2',
      '-an','-c:v','libwebp_anim','-quality','70','-loop','0',path]);
    const original = await readFile(path), frames = frameChunks(original);
    const result = fitWebpTimeline(original, 3000);
    assert.equal(inspectImportWebp(result.sticker).durationMs, 3000);
    assert.equal(result.adjustment, 'animation-looped');
    assert.deepEqual(frameChunks(result.sticker), [...frames, ...frames.slice(0, 2)]);
    await writeFile(output, result.sticker);
    const rgb = join(dir, 'frames.rgb');
    await ffmpeg(['-v','error','-i',output,'-vf','fps=2,format=rgb24','-f','rawvideo',rgb]);
    const decoded = await readFile(rgb), frameSize = 512 * 512 * 3;
    assert.equal(decoded.length, frameSize * 6);
    assert.deepEqual(decoded.subarray(0, frameSize * 2), decoded.subarray(frameSize * 4));
  });
});

test('WebP: corte muda apenas o tempo do último quadro e mantém a duração exata', async () => {
  await withTempDir(async dir => {
    const path = join(dir, 'source.webp');
    await ffmpeg(['-v','error','-f','lavfi','-i','testsrc2=size=512x512:rate=2:duration=2',
      '-an','-c:v','libwebp_anim','-quality','70','-loop','0',path]);
    const original = await readFile(path), frames = frameChunks(original);
    const result = fitWebpTimeline(original, 1250), trimmed = frameChunks(result.sticker);
    assert.equal(inspectWebp(result.sticker).durationMs, 1250);
    assert.equal(result.adjustment, 'animation-trimmed');
    assert.deepEqual(trimmed.slice(0, 2), frames.slice(0, 2));
    assert.equal(trimmed[2]!.readUIntLE(20, 3), 250);
    assert.deepEqual(trimmed[2]!.subarray(24), frames[2]!.subarray(24));
  });
});

test('WebP: foto vira animação estável sem alterar os bitstreams e sem perder transparência', async () => {
  await withTempDir(async dir => {
    const path = join(dir, 'source.webp');
    await ffmpeg(['-v','error','-f','lavfi','-i','color=red@0.5:size=512x512,format=rgba',
      '-frames:v','1','-c:v','libwebp','-lossless','1',path]);
    const original = await readFile(path), result = fitWebpTimeline(original, 2000);
    const info = inspectWebp(result.sticker);
    assert.equal(info.animated, true); assert.equal(info.frames, 2); assert.equal(info.durationMs, 2000);
    const frames = frameChunks(result.sticker);
    const picture = frames[0]!.subarray(24);
    assert.ok(original.includes(picture));
    assert.deepEqual(picture, frames[1]!.subarray(24));
    assert.ok(result.sticker[20]! & 0x10);
  });
});

test('WebP: último fragmento menor que 8 ms empresta tempo sem alterar imagens nem duração', async () => {
  await withTempDir(async dir => {
    const path = join(dir, 'source.webp');
    await ffmpeg(['-v','error','-f','lavfi','-i','testsrc2=size=512x512:rate=2:duration=2',
      '-an','-c:v','libwebp_anim','-quality','70','-loop','0',path]);
    const original = await readFile(path), originalFrames = frameChunks(original);
    const result = fitWebpTimeline(original, 1003), frames = frameChunks(result.sticker);
    assert.equal(inspectWebp(result.sticker).durationMs, 1003);
    assert.equal(result.timingAdjusted, true);
    assert.equal(frames[1]!.readUIntLE(20, 3), 495);
    assert.equal(frames[2]!.readUIntLE(20, 3), 8);
    assert.deepEqual(frames[1]!.subarray(24), originalFrames[1]!.subarray(24));
    assert.deepEqual(frames[2]!.subarray(24), originalFrames[2]!.subarray(24));
    assert.equal(originalFrames[1]!.readUIntLE(20, 3), 500);
    const shortFrames = Buffer.from(original);
    for (let at = 12; at < shortFrames.length;) {
      const size = shortFrames.readUInt32LE(at + 4);
      if (shortFrames.toString('ascii', at, at + 4) === 'ANMF') shortFrames.writeUIntLE(8, at + 20, 3);
      at += 8 + size + size % 2;
    }
    assert.throws(() => fitWebpTimeline(shortFrames, 19), (error: unknown) =>
      error instanceof ConversionError && error.code === 'WEBP-TEMPO');
  });
});

test('WebP: extensão insegura e crescimento acima do orçamento geram erros sem recomprimir', async () => {
  await withTempDir(async dir => {
    const path = join(dir, 'source.webp');
    await ffmpeg(['-v','error','-f','lavfi','-i','testsrc2=size=512x512:rate=2:duration=2',
      '-an','-c:v','libwebp_anim','-quality','70','-loop','0',path]);
    const original = await readFile(path);
    assert.throws(() => fitWebpTimeline(original, 3000, original.length), (error: unknown) =>
      error instanceof ConversionError && error.code === 'WEBP-TAMANHO');
    const partial = Buffer.from(original), first = partial.indexOf('ANMF', 12, 'ascii');
    partial.writeUIntLE(255, first + 8 + 6, 3);
    assert.throws(() => fitWebpTimeline(partial, 3000), (error: unknown) =>
      error instanceof ConversionError && error.code === 'WEBP-LOOP');
    assert.throws(() => inspectImportWebp(Buffer.from('RIFF')),
      (error: unknown) => error instanceof ConversionError && error.code === 'WEBP-INVALIDO');
  });
});
