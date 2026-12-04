// SPDX-License-Identifier: MPL-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { animatedWebpSupported, ConversionError, ffmpeg, ToolError } from './ffmpeg.js';
import { addStickerMetadata, inspectWebp } from './webp.js';
import { measureVisualQuality, type VisualQuality } from './visual-quality.js';
import type { CompressionInfo, FitMode, StickerOptions } from './convert.js';
import { advancedCanvasFilter, advancedFramingFilter } from './advanced.js';

const SIZE = 512;
const MAX_QUALITY = 100;
// WebP ainda preserva cores e contornos em qualidade 0 em algumas fontes. A
// comparação visual decide o limite real; um piso arbitrário descartaria FPS.
const MIN_QUALITY = 0;
const DETAILS = [512, 384, 320, 256, 224, 192, 160, 128] as const;

type Profile = { fps: number; detail: number; quality: number };
type Sample = { bytes: number; path: string };
type Choice = Profile & { predicted: number; slope: number; visual: VisualQuality; score: number };
type Result = { sticker?: Buffer; compression?: CompressionInfo };

async function mapTwo<T, R>(values: readonly T[], work: (value: T) => Promise<R>): Promise<R[]> {
  let cursor = 0, stopping = false;
  const results = new Array<R>(values.length);
  const workers = await Promise.allSettled([0, 1].map(async () => {
    while (!stopping) {
      const index = cursor++;
      if (index >= values.length) return;
      try { results[index] = await work(values[index]!); }
      catch (error) { stopping = true; throw error; }
    }
  }));
  const failed = workers.find(worker => worker.status === 'rejected');
  if (failed?.status === 'rejected') throw failed.reason;
  return results;
}

const imageScore = (visual: VisualQuality): number => visual.structure * 0.70 + visual.color * 0.30;

const seek = (start: number): string[] => start > 0 ? ['-ss', start.toFixed(6)] : [];
const rate = (fps: number): string => String(Number(fps.toFixed(9)));

function framing(fit: FitMode, fps: number, options: StickerOptions): string {
  return advancedFramingFilter(fit, fps, options.advanced, options.framingCrop);
}

function detailFilter(fit: FitMode, profile: Profile, options: StickerOptions, prefix = ''): string {
  const filters = [prefix, `fps=${rate(profile.fps)}`].filter(Boolean);
  if (profile.detail < SIZE) filters.push(
    `scale=${profile.detail}:${profile.detail}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=area`,
    `scale=${options.advanced?.outputWidth ?? 512}:${options.advanced?.outputHeight ?? 512}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic`,
  );
  filters.push(advancedCanvasFilter(fit, options.advanced));
  return filters.join(',');
}

/**
 * Procura primeiro a maior taxa de quadros que cabe com imagem aprovada. As
 * amostras escolhem resolução/quantização; só arquivos completos confirmam o
 * limite. Nenhum vídeo longo intermediário é gravado.
 */
export async function encodeFramePriority(source: string, dir: string, fit: FitMode, sourceFps: number,
  start: number, seconds: number, maxBytes: number, options: StickerOptions): Promise<Result> {
  const nativeFps = Math.min(60, options.advanced?.fps || 60, Number.isFinite(sourceFps) && sourceFps > 0 ? sourceFps : 30);
  const maxQuality = options.advanced?.quality ?? MAX_QUALITY;
  const strictMinimum = options.advanced?.minQuality ?? MIN_QUALITY;
  const priority = options.advanced?.priority ?? 'quality';
  const fpsLevels = [nativeFps, ...[60, 48, 30, 24, 20, 15, 12, 10, 8, 6, 5, 4]
    .filter(fps => fps < nativeFps - 0.000001)];
  let attempts = 0, samples = 0, metadataBytes = 0;
  const withMetadata = (raw: Buffer): Buffer => {
    const result = options.meta?.packName || options.meta?.publisher ? addStickerMetadata(raw, options.meta) : raw;
    metadataBytes = result.length - raw.length;
    return result;
  };
  const target = (): number => maxBytes - Math.max(256, (maxBytes - metadataBytes) * 0.01);
  const timed = async <T>(step: string, work: () => Promise<T>): Promise<T> => {
    options.onStepStart?.(step);
    const begun = performance.now();
    try { return await work(); }
    catch (error) {
      if (error instanceof ToolError && /no space left|not enough space|ENOSPC|disk full|esp[açc]o.*disco/i.test(error.message))
        throw new ConversionError('O disco está sem espaço para criar a figurinha. Libere espaço e tente de novo.', 'DISCO-CHEIO');
      throw error;
    } finally { options.onStep?.(step, performance.now() - begun); }
  };
  const encode = async (input: string, output: string, profile: Profile, full: boolean): Promise<Buffer> => {
    const filter = detailFilter(fit, profile, options, full ? framing(fit, profile.fps, options) : '');
    await ffmpeg(['-loglevel', 'error', '-threads', '1', '-filter_threads', '1', ...(full ? [...seek(start), '-t', seconds.toFixed(6)] : []),
      '-i', input, '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', filter,
      '-threads', '1', '-c:v', 'libwebp_anim', '-lossless', '0', '-quality', String(profile.quality),
      '-compression_level', String(options.advanced?.effort ?? 3), '-loop', '0', '-f', 'webp', output], 120_000);
    return readFile(output);
  };
  let topFull: Buffer | undefined;
  const fullCandidate = async (profile: Profile): Promise<Buffer> => {
    const isTop = profile.fps === nativeFps && profile.detail === SIZE && profile.quality === maxQuality;
    if (isTop && topFull) return topFull;
    attempts++;
    const complete = await timed(`codificar (${rate(profile.fps)} fps, qualidade ${profile.quality}, ${profile.detail} px)`, async () =>
      withMetadata(await encode(source, join(dir, 'fluidez-final.webp'), profile, true)));
    if (isTop) topFull = complete;
    return complete;
  };
  const result = (sticker: Buffer, profile: Profile, visual?: VisualQuality): Result => ({
    sticker, compression: {
      attempts, quality: profile.quality, fps: profile.fps, detail: profile.detail,
      ...(samples ? { samples } : {}), ...(visual ? { visualQuality: visual } : {}),
      ...(profile.detail < 256 || profile.quality < 30 || profile.fps < 8 ? { recovery: true } : {}),
    },
  });

  // Um clipe curto que já cabe conserva os quadros nativos e a melhor qualidade.
  if (seconds <= 3) {
    const top = { fps: nativeFps, detail: SIZE, quality: maxQuality };
    const sticker = await fullCandidate(top);
    if (sticker.length <= maxBytes) return result(sticker, top);
    if (metadataBytes > maxBytes - 2_000) return {};
  }

  const sampleFile = join(dir, 'fluidez-amostra.mkv');
  const win = Math.min(0.4, seconds / 3);
  const offsets = [0, (seconds - win) / 2, seconds - win];
  const inputs = offsets.flatMap(offset => [...seek(start + offset), '-t', win.toFixed(6), '-i', source]);
  const branches = offsets.map((_, i) => `[${i}:v:0]setpts=PTS-STARTPTS,${framing(fit, nativeFps, options)}[s${i}]`);
  await timed('preparar amostras de fluidez', () => ffmpeg(['-loglevel', 'error', ...inputs, '-filter_complex',
    `${branches.join(';')};[s0][s1][s2]concat=n=3:v=1:a=0[v]`, '-map', '[v]', '-an', '-sn', '-dn',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '0', '-pix_fmt', 'yuv444p', sampleFile], 60_000));

  const cache = new Map<string, Sample>();
  const sample = async (profile: Profile): Promise<Sample> => {
    const key = `${rate(profile.fps)}-${profile.detail}-${profile.quality}`;
    const previous = cache.get(key);
    if (previous) return previous;
    samples++;
    return timed(`amostrar (${rate(profile.fps)} fps, qualidade ${profile.quality}, ${profile.detail} px)`, async () => {
      const path = join(dir, `fluidez-${key}.webp`);
      const raw = await encode(sampleFile, path, profile, false);
      const marked = withMetadata(raw);
      const duration = inspectWebp(raw).durationMs / 1000 || win * 3;
      const value = { bytes: raw.length * seconds / duration + marked.length - raw.length, path };
      cache.set(key, value);
      return value;
    });
  };
  let readerReady = false;
  const measurements = new Map<string, { visual: VisualQuality; fine: VisualQuality }>();
  const measure = async (profile: Profile): Promise<{ visual: VisualQuality; fine: VisualQuality }> => {
    const key = `${rate(profile.fps)}-${profile.detail}-${profile.quality}`;
    const previous = measurements.get(key);
    if (previous) return previous;
    if (!readerReady) {
      if (!await animatedWebpSupported()) throw new ConversionError(
        'Atualize o FFmpeg para conferir as cores e usar a compressão avançada deste trecho.', 'FFMPEG-ANTIGO');
      readerReady = true;
    }
    const encoded = await sample(profile);
    const measured = await timed('conferir cores e detalhes', async () => {
      const coarse = await measureVisualQuality(sampleFile, encoded.path, profile.fps);
      const fine = coarse.accepted ? await measureVisualQuality(sampleFile, encoded.path, profile.fps, 256) : coarse;
      const visual = {
        structure: Math.min(coarse.structure, fine.structure),
        color: Math.min(coarse.color, fine.color),
        saturationRetention: Math.min(coarse.saturationRetention, fine.saturationRetention),
        accepted: coarse.accepted && fine.accepted,
      };
      return { visual, fine };
    });
    measurements.set(key, measured);
    return measured;
  };

  // Uma animação longa simples também pode caber intacta. Evitar explorar as
  // oito resoluções quando a melhor já passa na confirmação completa.
  const top = { fps: nativeFps, detail: SIZE, quality: maxQuality };
  if ((await sample(top)).bytes <= maxBytes * 1.15) {
    const complete = await fullCandidate(top);
    if (complete.length <= maxBytes) return result(complete, top);
  }
  if (metadataBytes > maxBytes - 2_000) return {};

  // Por padrão, explorar primeiro imagem q45+ e pelo menos 256 px antes de
  // sacrificar detalhes para manter FPS. O modo fluidez abre toda a faixa já
  // no primeiro passo. Um mínimo escolhido pelo usuário nunca é ultrapassado.
  const preferred = Math.max(strictMinimum, Math.min(45, maxQuality));
  const phases = priority === 'quality'
    ? [{ minimum: preferred, details: DETAILS.filter(detail => detail >= 256) },
      { minimum: strictMinimum, details: [...DETAILS] }]
    : [{ minimum: strictMinimum, details: [...DETAILS] }];
  for (const [phaseIndex, phase] of phases.entries()) {
  for (const fps of fpsLevels) {
    const floorQuality = phase.minimum;
    const planned = await mapTwo(phase.details, async (detail): Promise<Choice | undefined> => {
      const lowProfile = { fps, detail, quality: floorQuality };
      const low = await sample(lowProfile);
      const estimateCeiling = priority === 'quality' && phaseIndex === 0
        ? maxBytes + Math.max(0, maxBytes - metadataBytes) * 0.03 : maxBytes * 1.15;
      if (metadataBytes > maxBytes - 2_000 || low.bytes > estimateCeiling) return;
      let profile = lowProfile;
      let fitSample = low;
      let slope = 0.005;
      // Resolver a qualidade que cabe ANTES de comparar imagens. q0→q1 tem
      // uma curva própria; q25/q100 só são úteis quando q1 já cabe.
      const firstProfile = { fps, detail, quality: Math.min(maxQuality, floorQuality + 1) };
      const first = await sample(firstProfile);
      if (first.bytes <= target()) {
        profile = firstProfile; fitSample = first;
        let upper: { profile: Profile; sample: Sample } | undefined;
        for (const quality of [Math.min(maxQuality, Math.round(firstProfile.quality + (maxQuality - firstProfile.quality) / 3)), maxQuality]) {
          if (quality <= profile.quality) continue;
          const candidate = { fps, detail, quality };
          const encoded = await sample(candidate);
          if (encoded.bytes > target()) { upper = { profile: candidate, sample: encoded }; break; }
          slope = Math.max(0.005, Math.log(Math.max(1, encoded.bytes - metadataBytes) /
            Math.max(1, fitSample.bytes - metadataBytes)) / (quality - profile.quality));
          profile = candidate; fitSample = encoded;
        }
        // Duas interpolações locais limitam o trabalho e nunca deixam uma
        // qualidade acima do orçamento dominar a ordenação dos candidatos.
        for (let refine = 0; upper && refine < 2 && profile.quality + 1 < upper.profile.quality; refine++) {
          slope = Math.max(0.005, Math.log(Math.max(1, upper.sample.bytes - metadataBytes) /
            Math.max(1, fitSample.bytes - metadataBytes)) / (upper.profile.quality - profile.quality));
          const quality = Math.min(upper.profile.quality - 1, Math.max(profile.quality + 1,
            Math.floor(profile.quality + Math.log(Math.max(1, target() - metadataBytes) /
              Math.max(1, fitSample.bytes - metadataBytes)) / slope)));
          const candidate = { fps, detail, quality };
          const encoded = await sample(candidate);
          if (encoded.bytes > target()) upper = { profile: candidate, sample: encoded };
          else { profile = candidate; fitSample = encoded; }
        }
        if (upper) slope = Math.max(0.005, Math.log(Math.max(1, upper.sample.bytes - metadataBytes) /
          Math.max(1, fitSample.bytes - metadataBytes)) / (upper.profile.quality - profile.quality));
      } else {
        slope = Math.max(0.005, Math.log(Math.max(1, first.bytes - metadataBytes) /
          Math.max(1, low.bytes - metadataBytes)));
        // Três janelas podem superestimar um trecho em alguns pontos percentuais.
        // Não descartar q1 por essa margem antes de conferir o arquivo completo:
        // no vídeo de regressão a amostra prevê 1.008 KB e o real tem 989 KB.
        if (first.bytes <= maxBytes + Math.max(0, maxBytes - metadataBytes) * 0.03) {
          profile = firstProfile; fitSample = first;
        }
      }
      const { visual } = await measure(profile);
      if (!visual.accepted) return;
      return { ...profile, predicted: fitSample.bytes, slope, visual, score: imageScore(visual) };
    });
    if (metadataBytes > maxBytes - 2_000) return {};
    const choices = planned.filter((choice): choice is Choice => choice !== undefined)
      .map(choice => ({ ...choice, revisions: 0, upperQuality: maxQuality + 1 }));
    choices.sort((a, b) => b.score - a.score || b.detail - a.detail || b.quality - a.quality);
    const begunAttempts = attempts;
    let best: { profile: Profile; visual: VisualQuality; sticker: Buffer; score: number; upperQuality: number; slope: number } | undefined;
    while (choices.length) {
      const choice = choices.shift()!;
      if (best && (choice.score <= best.score || attempts - begunAttempts >= 3)) break;
      const profile: Profile = { fps, detail: choice.detail, quality: choice.quality };
      const sticker = await fullCandidate(profile);
      if (sticker.length > maxBytes) {
        if (profile.quality === floorQuality) continue;
        const quality = choice.revisions > 0 ? floorQuality : Math.max(floorQuality,
          Math.min(profile.quality - 1, Math.floor(profile.quality +
            Math.log(Math.max(1, target() - metadataBytes) / Math.max(1, sticker.length - metadataBytes)) / choice.slope)));
        const adjusted = { ...profile, quality };
        const measured = await measure(adjusted);
        if (!measured.visual.accepted) continue;
        // Reordenar pela imagem realmente ajustada. Um 512/q0 não herda a
        // pontuação de 512/q5 para vencer um 160/q1 já aprovado.
        choices.push({ ...choice, ...adjusted, visual: measured.visual, score: imageScore(measured.visual),
          revisions: choice.revisions + 1, upperQuality: Math.min(choice.upperQuality, profile.quality) });
        choices.sort((a, b) => b.score - a.score || b.detail - a.detail || b.quality - a.quality);
        continue;
      }
      best = { profile, sticker, visual: choice.visual, score: choice.score,
        upperQuality: choice.upperQuality, slope: choice.slope };
    }
    if (best) {
      let { profile, sticker, visual, upperQuality } = best;
      let localSlope = best.slope;
      const polishBudget = Math.max(profile.quality === 0 ? 1 : 0, Math.min(3, 4 - (attempts - begunAttempts)));
      // A curva q0→q1 pode ter um salto muito diferente da curva q1→q100.
      // Conferir q1 explicitamente evita devolver q0 só porque uma estimativa
      // distante estourou. Depois, no máximo três arquivos completos estreitam
      // o intervalo com os tamanhos observados, guardando sempre o melhor que
      // já coube. O alvo amostrado de 99% não limita o arquivo confirmado.
      for (let polish = 0; polish < polishBudget && profile.quality < maxQuality &&
        profile.quality + 1 < upperQuality && (profile.quality === 0 || sticker.length < maxBytes * 0.985); polish++) {
        const projected = profile.quality === 0 ? 1 : Math.floor(profile.quality +
          Math.log(Math.max(1, maxBytes - metadataBytes) / Math.max(1, sticker.length - metadataBytes)) / localSlope);
        const quality = Math.min(maxQuality, upperQuality - 1, Math.max(profile.quality + 1, projected));
        const polishedProfile = { ...profile, quality };
        const polished = await fullCandidate(polishedProfile);
        localSlope = Math.max(0.005, Math.log(Math.max(1, polished.length - metadataBytes) /
          Math.max(1, sticker.length - metadataBytes)) / (quality - profile.quality));
        if (polished.length > maxBytes) { upperQuality = quality; continue; }
        const measured = await measure(polishedProfile);
        if (!measured.visual.accepted) break;
        sticker = polished; profile = polishedProfile; visual = measured.visual;
      }
      const chosen = result(sticker, profile, visual);
      if (chosen.compression && phaseIndex > 0) chosen.compression.recovery = true;
      return chosen;
    }
  }
  }
  return {};
}
