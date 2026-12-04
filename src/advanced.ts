// SPDX-License-Identifier: MPL-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConversionError, ffmpeg } from './ffmpeg.js';
import { addStickerMetadata } from './webp.js';
import type { CompressionInfo, FitMode, FramingCrop, StickerOptions } from './convert.js';

export type AdvancedOptions = {
  mode: 'auto' | 'manual' | 'lossless';
  priority?: 'quality' | 'fps';
  inputWidth?: number; inputHeight?: number;
  outputWidth?: number; outputHeight?: number;
  fps?: number; quality?: number; effort?: number;
  audioBitrate?: number; audioChannels?: 1 | 2; audioVolume?: number;
  maxStickerBytes?: number; autoFit?: boolean; minQuality?: number;
};

const numericLimits: Record<string, readonly [number, number, boolean]> = {
  inputWidth: [0, 4096, true], inputHeight: [0, 4096, true],
  outputWidth: [16, 512, true], outputHeight: [16, 512, true],
  fps: [0, 60, false], quality: [0, 100, false], effort: [0, 6, true],
  audioBitrate: [16, 128, true], audioChannels: [1, 2, true], audioVolume: [0, 2, false],
  maxStickerBytes: [100_000, 1_000_000, true], minQuality: [0, 100, false],
};

/** A API valida novamente os controles, sem aceitar coerção de texto ou NaN. */
export function normalizeAdvancedOptions(input: unknown): AdvancedOptions | undefined {
  if (input === undefined) return undefined;
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new ConversionError('As opções avançadas são inválidas.', 'AVANCADO');
  const values = input as Record<string, unknown>;
  const allowed = new Set(['mode', 'priority', 'autoFit', ...Object.keys(numericLimits)]);
  for (const key of Object.keys(values)) if (!allowed.has(key))
    throw new ConversionError(`Opção avançada desconhecida: ${key}.`, 'AVANCADO');
  const mode = values.mode ?? 'auto';
  if (mode !== 'auto' && mode !== 'manual' && mode !== 'lossless')
    throw new ConversionError('Escolha compressão automática, manual ou sem perdas.', 'AVANCADO');
  const priority = values.priority ?? 'quality';
  if (priority !== 'quality' && priority !== 'fps')
    throw new ConversionError('A prioridade de compressão é inválida.', 'AVANCADO');
  const result: AdvancedOptions = { mode, priority };
  for (const [key, [minimum, maximum, integer]] of Object.entries(numericLimits)) {
    const value = values[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum || (integer && !Number.isInteger(value)))
      throw new ConversionError(`Valor inválido para ${key}: use ${minimum} a ${maximum}${integer ? ', em números inteiros' : ''}.`, 'AVANCADO');
    if ((key === 'inputWidth' || key === 'inputHeight') && value !== 0 && value < 16)
      throw new ConversionError('A resolução de entrada deve ser zero (original) ou pelo menos 16 pixels.', 'AVANCADO');
    if (key === 'fps' && value > 0 && value < 1)
      throw new ConversionError('Escolha FPS original (zero) ou de 1 a 60.', 'AVANCADO');
    Object.assign(result, { [key]: value });
  }
  if (values.autoFit !== undefined) {
    if (typeof values.autoFit !== 'boolean') throw new ConversionError('O ajuste automático precisa ser ligado ou desligado.', 'AVANCADO');
    result.autoFit = values.autoFit;
  }
  const effectiveQuality = mode === 'manual' ? result.quality ?? 80 : result.quality;
  if (result.minQuality !== undefined && effectiveQuality !== undefined && effectiveQuality < result.minQuality && mode !== 'lossless')
    throw new ConversionError('A qualidade escolhida é menor que o mínimo permitido.', 'AVANCADO');
  return result;
}

/** Filtros até a área de conteúdo; a tela de 512×512 é acrescentada no fim. */
export function advancedFramingFilter(fit: FitMode, fps: number, advanced?: AdvancedOptions, crop?: FramingCrop): string {
  const filters = [`fps=${Number(fps.toFixed(9))}`];
  const width = advanced?.inputWidth ?? 0, height = advanced?.inputHeight ?? 0;
  // Entrada é uma redução de trabalho, nunca um aumento escondido da origem.
  if (width || height) {
    const w = width ? `'min(iw,${width})'` : '-2';
    const h = height ? `'min(ih,${height})'` : '-2';
    filters.push(`scale=${w}:${h}${width && height ? ':force_original_aspect_ratio=decrease:force_divisible_by=2' : ''}:flags=lanczos`);
  }
  if (crop) filters.push(`crop=iw*${crop.width}:ih*${crop.height}:iw*${crop.x}:ih*${crop.y}`);
  const outWidth = advanced?.outputWidth ?? 512, outHeight = advanced?.outputHeight ?? 512;
  if (fit === 'cortar') filters.push(`scale=${outWidth}:${outHeight}:force_original_aspect_ratio=increase:flags=lanczos`, `crop=${outWidth}:${outHeight}:exact=1`);
  else filters.push(`scale=${outWidth}:${outHeight}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos`);
  filters.push('setsar=1');
  return filters.join(',');
}

export function advancedCanvasFilter(fit: FitMode, advanced?: AdvancedOptions, lossless = false): string {
  const padded = fit === 'inteiro' || (advanced?.outputWidth ?? 512) < 512 || (advanced?.outputHeight ?? 512) < 512;
  const filters: string[] = [];
  if (padded) filters.push('format=rgba', 'pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0');
  filters.push(`format=${lossless ? 'bgra' : padded ? 'yuva420p' : 'yuv420p'}`);
  return filters.join(',');
}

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
