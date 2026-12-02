// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createAnimatedStickerFromFile, MAX_SOUND_BYTES } from '../src/convert.js';
import { ffmpeg, probe, withTempDir } from '../src/ffmpeg.js';
import { inspectWebp } from '../src/webp.js';

for (const [rate, seconds] of [['60', 0.6], ['12', 0.6], ['30000/1001', 0.6], ['24', 4]] as const) {
  test(`fluidez: fonte leve de ${rate} fps / ${seconds} s conserva seus quadros e a melhor qualidade`, async () => {
    await withTempDir(async dir => {
      const source = join(dir, 'movimento.mp4');
      await ffmpeg(['-v','error','-f','lavfi','-i',
        `nullsrc=size=128x128:rate=${rate}:duration=${seconds},geq=lum=30+mod(N*3\\,160):cb=90:cr=170`,
        '-f','lavfi','-i',`sine=frequency=440:duration=${seconds}`,
        '-c:v','libx264','-threads','2','-crf','12','-pix_fmt','yuv420p','-c:a','aac','-shortest',source]);
      const original = await probe(source);
      const result = await createAnimatedStickerFromFile(source, {
        withAudio: true, maxSeconds: seconds, compression: 'balanced', meta: {packName:'Fluidez',publisher:'Pilas'},
      });
      assert.ok(result.audio);
      assert.ok(result.sticker.length <= MAX_SOUND_BYTES);
      assert.ok(Math.abs(result.compression!.fps - original.fps!) < 0.0001,
        `fonte ${original.fps}; resultado ${JSON.stringify(result.compression)}`);
      assert.equal(result.compression!.quality, 100, JSON.stringify(result.compression));
      const image = inspectWebp(result.sticker);
      assert.equal(image.width, 512);
      assert.equal(image.height, 512);
      // A origem muda em todos os quadros. Conferir o arquivo, além do perfil
      // reportado, detecta um encoder que reduza FPS mas informe a taxa nativa.
      const frameCount = Number([...(await ffmpeg(['-v', 'error', '-i', source,
        '-map', '0:v:0', '-an', '-f', 'null', '-', '-progress', 'pipe:1'])).stdout
        .matchAll(/^frame=(\d+)\s*$/gm)].at(-1)?.[1]);
      assert.equal(image.frames, frameCount, `origem ${frameCount}; WebP ${image.frames}`);
      assert.ok(Math.abs(image.durationMs - seconds * 1000) < 100, String(image.durationMs));
      const audio = join(dir, 'audio.ogg');
      await writeFile(audio, result.audio!);
      assert.ok(Math.abs((await probe(audio)).durationSec! * 1000 - image.durationMs) < 120);
    });
  });
}
