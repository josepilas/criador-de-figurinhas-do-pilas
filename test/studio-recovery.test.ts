// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createAnimatedStickerFromFile, MAX_SOUND_BYTES } from '../src/convert.js';
import { ffmpeg, withTempDir } from '../src/ffmpeg.js';
import { addStickerMetadata, inspectWebp } from '../src/webp.js';

test('compressor recupera um trecho que ultrapassava o antigo piso, preservando cores e duração', async () => {
  await withTempDir(async dir => {
    const source = join(dir, 'grain.mp4'), oldFloor = join(dir, 'old-floor.webp');
    const meta = { packName: 'Teste de recuperação', publisher: 'x'.repeat(900_000) };
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i',
      'nullsrc=size=320x320:rate=24:duration=4,geq=lum=128+55*sin(2*PI*(4*X/W+T/3))+35*sin(2*PI*4*Y/H):cb=128+55*sin(2*PI*X/W):cr=128+55*cos(2*PI*Y/H),noise=c0s=35:c0f=t+u',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-threads', '2',
      '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', source]);

    // O orçamento pequeno exercita o caso difícil em 4 s, sem tornar o teste longo.
    // Confere o antigo limite de 256 px / 6 fps / q30 com um arquivo completo.
    await ffmpeg(['-v', 'error', '-i', source, '-an', '-vf',
      'fps=6,scale=512:512:flags=lanczos,scale=256:256:flags=area,scale=512:512:flags=bicubic,format=yuv420p',
      '-c:v', 'libwebp_anim', '-quality', '30', '-compression_level', '3', '-loop', '0', oldFloor]);
    const oldSize = addStickerMetadata(await readFile(oldFloor), meta).length;
    assert.ok(oldSize > MAX_SOUND_BYTES, `o cenário deve exceder o piso antigo: ${oldSize}`);

    const result = await createAnimatedStickerFromFile(source, {
      withAudio: true, maxSeconds: 4, compression: 'balanced', meta,
    });
    assert.ok(result.sticker.length <= MAX_SOUND_BYTES, `tamanho final: ${result.sticker.length}`);
    assert.equal(result.compression?.recovery, true, JSON.stringify(result.compression));
    assert.equal(result.compression?.visualQuality?.accepted, true, JSON.stringify(result.compression));
    assert.ok(result.audio && result.audio.length > 0);
    const webp = inspectWebp(result.sticker);
    assert.equal(webp.width, 512);
    assert.equal(webp.height, 512);
    assert.ok(Math.abs(webp.durationMs - 4000) < 200, `duração ${webp.durationMs}`);
  });
});
