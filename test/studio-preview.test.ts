// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { readdir, rm, stat } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { basename, join, resolve, sep } from 'node:path';
import { ffmpeg, probe, withTempDir } from '../src/ffmpeg.js';
import { TMP_DIR } from '../estudio/lib/env.js';
import { createUploadFromRequest, getUpload, previewFile } from '../estudio/lib/media.js';
import { mimeFor } from '../estudio/lib/util.js';

test('estúdio: prévias rápidas preservam MP4 compatível e convertem formatos incompatíveis', async t => {
  await withTempDir(async dir => {
    const source = join(dir, 'compatível.mp4');
    await ffmpeg([
      '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=12:duration=0.6',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.6',
      '-c:v', 'libx264', '-threads', '1', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', source,
    ]);

    async function upload(file: string, name = basename(file)) {
      const info = await createUploadFromRequest(createReadStream(file) as unknown as IncomingMessage, name);
      const saved = getUpload(info.id);
      t.after(async () => {
        const target = resolve(saved.dir);
        assert.ok(target.startsWith(resolve(TMP_DIR) + sep), 'só apaga o upload temporário criado pelo teste');
        await rm(target, { recursive: true, force: true, maxRetries: 3 });
      });
      return { info, saved };
    }

    await t.test('MP4 H.264/AAC reutiliza o original sem criar uma segunda cópia', async () => {
      const { info, saved } = await upload(source);
      assert.equal(saved.info.videoCodec, 'h264');
      assert.equal(saved.info.audioCodec, 'aac');
      assert.equal(saved.info.pixelFormat, 'yuv420p');
      assert.equal(saved.info.rotation, 0);
      assert.equal(previewFile(info.id), saved.originalPath);
      assert.deepEqual(await readdir(saved.dir), ['entrada.mp4']);
      assert.equal(mimeFor(previewFile(info.id)), 'video/mp4');
      assert.equal(info.previewWidth, 160);
      assert.equal(info.previewHeight, 120);
    });

    await t.test('M4V compatível também reutiliza o original e tem MIME de vídeo', async () => {
      const { info, saved } = await upload(source, 'compatível.m4v');
      assert.equal(previewFile(info.id), saved.originalPath);
      assert.deepEqual(await readdir(saved.dir), ['entrada.m4v']);
      assert.equal(mimeFor(previewFile(info.id)), 'video/mp4');
    });

    await t.test('WebM recebe uma prévia MP4 H.264/AAC para o editor', async () => {
      const webm = join(dir, 'entrada.webm');
      await ffmpeg(['-v', 'error', '-i', source, '-c:v', 'libvpx-vp9', '-threads', '1', '-c:a', 'libopus', webm]);
      const { info, saved } = await upload(webm);
      assert.notEqual(previewFile(info.id), saved.originalPath);
      assert.ok((await stat(previewFile(info.id))).size > 0);
      const preview = await probe(previewFile(info.id));
      assert.equal(preview.videoCodec, 'h264');
      assert.equal(preview.audioCodec, 'aac');
      assert.equal(preview.pixelFormat, 'yuv420p');
      assert.deepEqual((await readdir(saved.dir)).sort(), ['entrada.webm', 'preview.mp4']);
    });

    await t.test('MP4 rotacionado usa a prévia transcodificada com dimensões de exibição corretas', async () => {
      const rotated = join(dir, 'rotacionado.mp4');
      await ffmpeg(['-v', 'error', '-i', source, '-c', 'copy', '-metadata:s:v:0', 'rotate=90', rotated]);
      if ((await probe(rotated)).rotation === 0) {
        // FFmpeg recente escreve a matriz de rotação por esta opção, em vez da tag antiga.
        await ffmpeg(['-v', 'error', '-display_rotation:v:0', '90', '-i', source, '-c', 'copy', rotated]);
      }
      const { info, saved } = await upload(rotated);
      assert.notEqual(saved.info.rotation, 0);
      assert.notEqual(previewFile(info.id), saved.originalPath);
      assert.equal(info.previewWidth, 120);
      assert.equal(info.previewHeight, 160);
      assert.equal(info.width, 120);
      assert.equal(info.height, 160);
    });
  });
});
