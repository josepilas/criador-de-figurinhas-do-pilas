// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { normalizeAdvancedOptions } from '../src/advanced.js';
import { createAnimatedStickerFromFile } from '../src/convert.js';
import { ConversionError, ffmpeg, withTempDir } from '../src/ffmpeg.js';
import { inspectWebp } from '../src/webp.js';
import { syntheticVideo } from './helpers.js';

test('avançado valida tipos, limites e o mínimo explícito sem coerções', () => {
  assert.equal(normalizeAdvancedOptions(undefined), undefined);
  assert.deepEqual(normalizeAdvancedOptions({ mode: 'auto' }), { mode: 'auto', priority: 'quality' });
  for (const input of [null, [], { mode: 'none' }, { mode: 'manual', fps: '30' },
    { mode: 'manual', quality: NaN }, { mode: 'manual', effort: 7 },
    { mode: 'manual', outputWidth: 513 }, { mode: 'manual', inputWidth: -1 },
    { mode: 'manual', audioChannels: 3 }, { mode: 'manual', audioVolume: Infinity },
    { mode: 'manual', maxStickerBytes: 1_000_001 }, { mode: 'manual', autoFit: 'false' },
    { mode: 'auto', quality: 30, minQuality: 45 }, { mode: 'manual', minQuality: 90, autoFit: true },
    { mode: 'manual', comando: 'x' }])
    assert.throws(() => normalizeAdvancedOptions(input), (error: unknown) => error instanceof ConversionError && error.code === 'AVANCADO');
});

test('avançado manual respeita FPS, qualidade, área da imagem e controles do áudio', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'manual.mp4');
    await writeFile(source, await syntheticVideo(1.2, true, 160));
    const result = await createAnimatedStickerFromFile(source, {
      withAudio: true, maxSeconds: 1.2, advanced: { mode: 'manual', fps: 12, quality: 73, effort: 0,
        inputWidth: 128, inputHeight: 0, outputWidth: 256, outputHeight: 128,
        audioBitrate: 32, audioChannels: 2, audioVolume: 0 },
    });
    assert.equal(result.compression?.fps, 12);
    assert.equal(result.compression?.quality, 73);
    assert.equal(result.compression?.attempts, 1);
    const image = inspectWebp(result.sticker);
    assert.equal(image.width, 512); assert.equal(image.height, 512);
    assert.ok(image.frames >= 12 && image.frames <= 15, `quadros ${image.frames}`);
    assert.ok(Math.abs(image.durationMs - 1200) < 100);
    assert.equal(result.audioSilent, true);
    const opusHeader = result.audio!.indexOf('OpusHead');
    assert.ok(opusHeader >= 0); assert.equal(result.audio![opusHeader + 9], 2);
    const webp = join(dir, 'manual.webp'), decoded = join(dir, 'frame.rgba');
    await writeFile(webp, result.sticker);
    await ffmpeg(['-v', 'error', '-i', webp, '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', decoded]);
    const pixels = await readFile(decoded);
    assert.equal(pixels[3], 0, 'a imagem menor deve ter bordas transparentes');
    assert.equal(pixels[(256 * 512 + 256) * 4 + 3], 255, 'o centro deve conter a imagem');
  });
});

test('avançado sem perdas preserva os pixels RGB decodificados na área escolhida', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'rgb.mkv'), reference = join(dir, 'reference.rgba');
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=6:duration=1',
      '-c:v', 'ffv1', '-pix_fmt', 'bgra', source]);
    const result = await createAnimatedStickerFromFile(source, { maxSeconds: 1,
      advanced: { mode: 'lossless', fps: 6, quality: 0, effort: 0, outputWidth: 64, outputHeight: 64 },
    });
    assert.equal(result.compression?.lossless, true);
    const image = inspectWebp(result.sticker);
    assert.equal(image.width, 512); assert.equal(image.height, 512);
    const webp = join(dir, 'lossless.webp'), decoded = join(dir, 'decoded.rgba');
    await writeFile(webp, result.sticker);
    await ffmpeg(['-v', 'error', '-i', source, '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', reference]);
    await ffmpeg(['-v', 'error', '-i', webp, '-vf', 'crop=64:64:224:224', '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', decoded]);
    assert.deepEqual(await readFile(decoded), await readFile(reference));
  });
});

test('área manual com dimensões ímpares não perde pixels no recorte', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'impar.mp4');
    await writeFile(source, await syntheticVideo(1, true, 160));
    const result = await createAnimatedStickerFromFile(source, { withAudio: true, maxSeconds: 1,
      advanced: { mode: 'manual', quality: 80, fps: 12, outputWidth: 17, outputHeight: 25 },
    });
    const webp = join(dir, 'impar.webp'), decoded = join(dir, 'impar.rgba');
    await writeFile(webp, result.sticker);
    await ffmpeg(['-v', 'error', '-i', webp, '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', decoded]);
    const pixels = await readFile(decoded);
    let minX = 512, minY = 512, maxX = -1, maxY = -1;
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
      if (pixels[(y * 512 + x) * 4 + 3] === 0) continue;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    assert.equal(maxX - minX + 1, 17);
    assert.equal(maxY - minY + 1, 25);
  });
});

test('avançado manual e sem perdas explicam excesso de tamanho sem degradar silenciosamente', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'noise.mkv');
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=512x512:rate=12:duration=0.6,noise=alls=65:allf=t+u',
      '-c:v', 'ffv1', '-threads', '2', source]);
    for (const mode of ['manual', 'lossless'] as const) {
      const steps: string[] = [];
      await assert.rejects(createAnimatedStickerFromFile(source, { maxSeconds: 0.6,
        advanced: { mode, fps: 12, quality: 100, maxStickerBytes: 100_000, autoFit: mode === 'lossless' },
        onStep: step => steps.push(step),
      }), (error: unknown) => error instanceof ConversionError && error.code === 'AVANCADO-TAMANHO' && /100 KB/.test(error.message));
      assert.equal(steps.filter(step => step.startsWith('codificar')).length, 1);
    }
  });
});

test('ajuste automático autorizado respeita os tetos manuais de qualidade e FPS', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'ajustar.mp4');
    await writeFile(source, await syntheticVideo(0.8, true, 160));
    const result = await createAnimatedStickerFromFile(source, { withAudio: true, maxSeconds: 0.8,
      advanced: { mode: 'manual', fps: 24, quality: 80, maxStickerBytes: 100_000, autoFit: true },
    });
    assert.ok(result.sticker.length <= 100_000);
    assert.equal(result.compression?.autoAdjusted, true);
    assert.ok(result.compression!.quality <= 80);
    assert.ok(result.compression!.fps <= 24);
  });
});

test('mínimo explícito não é reduzido quando os metadados tornam o orçamento inviável', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'minimo.mp4');
    await writeFile(source, await syntheticVideo(0.6, true, 160));
    await assert.rejects(createAnimatedStickerFromFile(source, { withAudio: true, maxSeconds: 0.6,
      advanced: { mode: 'auto', minQuality: 65 },
      meta: { packName: 'Mínimo', publisher: 'x'.repeat(999_000) },
    }), (error: unknown) => error instanceof ConversionError && error.code === 'AVANCADO-QUALIDADE' && /65/.test(error.message));
  });
});

test('automático informa o orçamento efetivo escolhido ao recusar um resultado', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'orcamento.mp4');
    await writeFile(source, await syntheticVideo(0.6, true, 160));
    await assert.rejects(createAnimatedStickerFromFile(source, { withAudio: true, maxSeconds: 0.6,
      advanced: { mode: 'auto', maxStickerBytes: 100_000 },
      meta: { packName: 'Teste', publisher: 'x'.repeat(100_000) },
    }), (error: unknown) => error instanceof ConversionError && /100 KB/.test(error.message) && !/1 MB/.test(error.message));
  });
});
