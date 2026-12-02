// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ffmpeg, withTempDir } from '../src/ffmpeg.js';
import { measureVisualQuality } from '../src/visual-quality.js';

test('qualidade visual aceita cores e estrutura preservadas e detecta perda forte de cor', async () => {
  await withTempDir(async dir => {
    const reference = join(dir, 'reference.mkv'), good = join(dir, 'good.webp'), gray = join(dir, 'gray.webp'), blurred = join(dir, 'blurred.webp');
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=512x512:rate=6:duration=1',
      '-an', '-c:v', 'libx264', '-threads', '2', '-preset', 'ultrafast', '-crf', '0', reference]);
    await ffmpeg(['-v', 'error', '-i', reference, '-an', '-c:v', 'libwebp_anim', '-quality', '75', '-loop', '0', good]);
    await ffmpeg(['-v', 'error', '-i', reference, '-vf', 'hue=s=0', '-an', '-c:v', 'libwebp_anim', '-quality', '75', '-loop', '0', gray]);
    await ffmpeg(['-v', 'error', '-i', reference, '-vf', 'scale=8:8,scale=512:512:flags=bilinear',
      '-an', '-c:v', 'libwebp_anim', '-quality', '30', '-loop', '0', blurred]);
    const preserved = await measureVisualQuality(reference, good, 6);
    assert.equal(preserved.accepted, true, JSON.stringify(preserved));
    assert.ok(preserved.saturationRetention > 0.9, JSON.stringify(preserved));
    const desaturated = await measureVisualQuality(reference, gray, 6);
    assert.equal(desaturated.accepted, false, JSON.stringify(desaturated));
    assert.ok(desaturated.saturationRetention < 0.2, JSON.stringify(desaturated));
    const destroyed = await measureVisualQuality(reference, blurred, 6);
    assert.equal(destroyed.accepted, false, JSON.stringify(destroyed));
    assert.ok(destroyed.structure < 0.72, JSON.stringify(destroyed));
  });
});

test('qualidade visual preserva vídeos originalmente sem cores', async () => {
  await withTempDir(async dir => {
    const reference = join(dir, 'monochrome.mkv'), candidate = join(dir, 'monochrome.webp');
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=512x512:rate=6:duration=0.6',
      '-vf', 'hue=s=0', '-an', '-c:v', 'libx264', '-threads', '2', '-preset', 'ultrafast', '-crf', '0', reference]);
    await ffmpeg(['-v', 'error', '-i', reference, '-an', '-c:v', 'libwebp_anim', '-quality', '60', '-loop', '0', candidate]);
    const result = await measureVisualQuality(reference, candidate, 6);
    assert.equal(result.accepted, true, JSON.stringify(result));
    assert.equal(result.saturationRetention, 1);
  });
});

test('qualidade visual compara só o conteúdo de uma figurinha com bordas', async () => {
  await withTempDir(async dir => {
    const reference = join(dir, 'vertical.mkv'), candidate = join(dir, 'padded.webp');
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=288x512:rate=6:duration=1',
      '-an', '-c:v', 'libx264', '-threads', '2', '-preset', 'ultrafast', '-crf', '0', reference]);
    await ffmpeg(['-v', 'error', '-i', reference,
      '-vf', 'format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0,format=yuva420p',
      '-an', '-c:v', 'libwebp_anim', '-quality', '75', '-loop', '0', candidate]);
    const result = await measureVisualQuality(reference, candidate, 6);
    assert.equal(result.accepted, true, JSON.stringify(result));
    assert.ok(result.structure > 0.9, JSON.stringify(result));
  });
});
