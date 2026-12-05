// SPDX-License-Identifier: MPL-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConversionError, ffmpeg } from './ffmpeg.js';
import { addStickerMetadata } from './webp.js';
import type { CompressionInfo, FitMode, StickerOptions } from './convert.js';

import { advancedCanvasFilter, advancedFramingFilter, type AdvancedOptions } from './advanced-options.js';
export { advancedCanvasFilter, advancedFramingFilter, normalizeAdvancedOptions } from './advanced-options.js';
export type { AdvancedOptions } from './advanced-options.js';

/** Um arquivo completo com as opções escolhidas, sem degradações silenciosas. */
export async function encodeAdvanced(source: string, dir: string, fit: FitMode, sourceFps: number,
  start: number, seconds: number, maxBytes: number, options: StickerOptions,
  advanced: AdvancedOptions): Promise<{ sticker: Buffer; compression: CompressionInfo }> {
  const fps = Math.min(60, advanced.fps || sourceFps || 30);
  const lossless = advanced.mode === 'lossless';
  const quality = lossless ? 100 : advanced.quality ?? 80;
  const output = join(dir, 'avancado.webp');
  const filter = [advancedFramingFilter(fit, fps, advanced, options.framingCrop), advancedCanvasFilter(fit, advanced, lossless)].join(',');
  const step = `codificar avançado (${lossless ? 'sem perdas' : `qualidade ${quality}`}, ${fps} fps)`;
  options.onStepStart?.(step);
  const begun = performance.now();
  try {
    await ffmpeg(['-loglevel', 'error', '-threads', '1', '-filter_threads', '1',
      ...(start > 0 ? ['-ss', start.toFixed(6)] : []), '-t', seconds.toFixed(6), '-i', source,
      '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', filter, '-threads', '1', '-c:v', 'libwebp_anim',
      '-lossless', lossless ? '1' : '0', '-quality', String(quality), '-compression_level', String(advanced.effort ?? 3),
      '-loop', '0', '-map_metadata', '-1', '-f', 'webp', output], 180_000);
  } finally { options.onStep?.(step, performance.now() - begun); }
  const raw = await readFile(output);
  const sticker = options.meta?.packName || options.meta?.publisher ? addStickerMetadata(raw, options.meta) : raw;
  if (sticker.length > maxBytes) {
    throw new ConversionError(`Com estas opções, o WebP ficou com ${Math.ceil(sticker.length / 1000)} KB; o limite escolhido é ${Math.floor(maxBytes / 1000)} KB. ` +
      (lossless ? 'O modo sem perdas não reduz a qualidade. Diminua o trecho, os FPS ou a área da imagem, ou escolha outro modo.'
        : 'Nenhum ajuste foi reduzido automaticamente. Diminua o trecho ou altere as opções; você também pode permitir ajuste automático.'), 'AVANCADO-TAMANHO');
  }
  return { sticker, compression: { attempts: 1, quality, fps,
    detail: Math.max(advanced.outputWidth ?? 512, advanced.outputHeight ?? 512), lossless } };
}
