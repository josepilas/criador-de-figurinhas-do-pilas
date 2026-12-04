// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { importStickerPair } from '../src/import-pair.js';
import { ffmpeg, probe, withTempDir, ConversionError } from '../src/ffmpeg.js';
import { addStickerMetadata, inspectWebp, readStickerMetadata } from '../src/webp.js';

async function fixture(dir: string, videoSeconds: number, audioSeconds: number, width = 512): Promise<{ webp: string; audio: string }> {
  const webp = join(dir, 'source.webp'), audio = join(dir, 'source.ogg');
  await ffmpeg(['-v','error','-f','lavfi','-i',`testsrc2=size=${width}x${width}:rate=2:duration=${videoSeconds}`,
    '-an','-c:v','libwebp_anim','-quality','70','-loop','0',webp]);
  await ffmpeg(['-v','error','-f','lavfi','-i',`sine=frequency=440:duration=${audioSeconds}`,
    '-ac','1','-ar','48000','-c:a','libopus','-b:a','64k',audio]);
  return { webp, audio };
}

test('par pronto preserva WebP e OGG byte a byte e respeita metadados existentes', async () => {
  await withTempDir(async dir => {
    const { webp, audio } = await fixture(dir, 2, 2);
    const original = addStickerMetadata(await readFile(webp), {packName:'Meu pacote',publisher:'Meu autor'});
    await writeFile(webp, original);
    const result = await importStickerPair(webp, audio, {priority:'sticker'});
    assert.equal(result.durationMs, 2000);
    assert.equal(result.bytePreserved, true); assert.equal(result.audioPreserved, true);
    assert.equal(result.imagePreserved, true); assert.equal(result.adjustment, 'none');
    assert.deepEqual(result.sticker, original); assert.deepEqual(result.audio, await readFile(audio));
    assert.equal(readStickerMetadata(result.sticker)?.['sticker-pack-publisher'], 'Meu autor');
    const sameMeta = await importStickerPair(webp, audio, {priority:'sticker',meta:{packName:'Meu pacote',publisher:'Meu autor'}});
    assert.deepEqual(sameMeta.sticker, original);
  });
});

test('priorizar figurinha preserva seu arquivo e corta o áudio exatamente ao fim', async () => {
  await withTempDir(async dir => {
    const { webp, audio } = await fixture(dir, 2, 3);
    const original = await readFile(webp), result = await importStickerPair(webp, audio, {priority:'sticker'});
    assert.deepEqual(result.sticker, original); assert.equal(result.bytePreserved, true);
    assert.equal(result.durationMs, 2000); assert.equal(result.adjustment, 'audio-trimmed');
    assert.equal(result.audioPreserved, false);
    const output = join(dir, 'trimmed.ogg'); await writeFile(output, result.audio);
    assert.ok(Math.abs((await probe(output)).durationSec! - 2) < 0.03);
  });
});

test('priorizar áudio preserva o OGG completo e repete o início da animação', async () => {
  await withTempDir(async dir => {
    const { webp, audio } = await fixture(dir, 2, 3);
    const result = await importStickerPair(webp, audio, {priority:'audio'});
    assert.deepEqual(result.audio, await readFile(audio));
    assert.equal(result.audioPreserved, true); assert.equal(result.imagePreserved, true);
    assert.equal(result.adjustment, 'animation-looped');
    assert.equal(result.durationMs, 3000); assert.equal(inspectWebp(result.sticker).durationMs, 3000);
    assert.equal(inspectWebp(result.sticker).frames, 6);
  });
});

test('cortar um WebP maior que o orçamento permite caber sem recomprimir a imagem', async () => {
  await withTempDir(async dir => {
    const { webp, audio } = await fixture(dir, 2, 1);
    const original = await readFile(webp), budget = Math.floor(original.length * 0.75);
    const result = await importStickerPair(webp, audio, {priority:'audio',maxBytes:budget});
    assert.ok(result.sticker.length <= budget);
    assert.equal(result.durationMs, 1000); assert.equal(result.imagePreserved, true);
    assert.equal(result.audioPreserved, true); assert.equal(result.adjustment, 'animation-trimmed');
    assert.deepEqual(await readFile(webp), original);
  });
});

test('priorizar figurinha completa um áudio curto com silêncio sem reduzir o tempo visual', async () => {
  await withTempDir(async dir => {
    const { webp, audio } = await fixture(dir, 2, 1);
    const result = await importStickerPair(webp, audio, {priority:'sticker'});
    assert.deepEqual(result.sticker, await readFile(webp));
    assert.equal(result.adjustment, 'audio-padded');
    const output = join(dir, 'padded.ogg'); await writeFile(output, result.audio);
    assert.ok(Math.abs((await probe(output)).durationSec! - 2) < 0.03);
  });
});

test('importação não redimensiona nem recomprime silenciosamente um WebP incompatível', async () => {
  await withTempDir(async dir => {
    const { webp, audio } = await fixture(dir, 2, 2, 256);
    const original = await readFile(webp);
    await assert.rejects(importStickerPair(webp, audio, {priority:'sticker'}), (error: unknown) =>
      error instanceof ConversionError && error.code === 'WEBP-RESOLUCAO');
    assert.deepEqual(await readFile(webp), original);
  });
});

test('limites e áudio inválido são reportados antes de guardar um par', async () => {
  await withTempDir(async dir => {
    const { webp, audio } = await fixture(dir, 2, 3);
    await assert.rejects(importStickerPair(webp, audio, {priority:'audio',maxSeconds:2}), (error: unknown) =>
      error instanceof ConversionError && error.code === 'PAR-DURACAO');
    await assert.rejects(importStickerPair(webp, audio, {priority:'sticker',maxBytes:100}), (error: unknown) =>
      error instanceof ConversionError && error.code === 'WEBP-TAMANHO');
    await writeFile(audio, 'not an OGG');
    await assert.rejects(importStickerPair(webp, audio, {priority:'sticker'}), (error: unknown) =>
      error instanceof ConversionError && error.code === 'AUDIO-OGG');
  });
});

test('Opus de 30 segundos não é recusado pelo pre-skip nem recodificado', async () => {
  await withTempDir(async dir => {
    const { webp, audio } = await fixture(dir, 2, 30);
    const result = await importStickerPair(webp, audio, {priority:'audio'});
    assert.equal(result.durationMs, 30000); assert.equal(result.audioPreserved, true);
    assert.deepEqual(result.audio, await readFile(audio));
    assert.equal(inspectWebp(result.sticker).durationMs, 30000);
  });
});

test('importação verifica todos os quadros, mesmo quando o RIFF e o primeiro quadro são válidos', async () => {
  await withTempDir(async dir => {
    const { webp, audio } = await fixture(dir, 2, 2);
    const corrupted = Buffer.from(await readFile(webp));
    const frameOffsets: number[] = [];
    for (let at = 12; at < corrupted.length;) {
      const length = corrupted.readUInt32LE(at + 4);
      if (corrupted.toString('ascii', at, at + 4) === 'ANMF') frameOffsets.push(at);
      at += 8 + length + length % 2;
    }
    assert.ok(frameOffsets.length >= 2);
    const last = frameOffsets.at(-1)!, frameEnd = last + 8 + corrupted.readUInt32LE(last + 4);
    let damaged = false;
    for (let at = last + 24; at < frameEnd;) {
      const type = corrupted.toString('ascii', at, at + 4), length = corrupted.readUInt32LE(at + 4);
      if (type === 'VP8 ' || type === 'VP8L') {
        corrupted.fill(0, at + 8, at + 8 + length);
        damaged = true; break;
      }
      at += 8 + length + length % 2;
    }
    assert.ok(damaged);
    // Os comprimentos, tempos e cabeçalhos de contêiner continuam consistentes.
    assert.equal(inspectWebp(corrupted).durationMs, 2000);
    await writeFile(webp, corrupted);
    await assert.rejects(importStickerPair(webp, audio, { priority: 'sticker' }), (error: unknown) =>
      error instanceof ConversionError && error.code === 'WEBP-INVALIDO');
    assert.deepEqual(await readFile(webp), corrupted);
  });
});
