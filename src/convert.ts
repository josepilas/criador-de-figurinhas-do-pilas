// SPDX-License-Identifier: MPL-2.0 AND MIT
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConversionError, ffmpeg, probe, ToolError, withTempDir } from './ffmpeg.js';
import { addStickerMetadata, inspectWebp, type StickerMetadata } from './webp.js';
import type { VisualQuality } from './visual-quality.js';
import { encodeFramePriority } from './frame-priority.js';
import { encodeAdvanced, normalizeAdvancedOptions, type AdvancedOptions } from './advanced.js';
export type { AdvancedOptions } from './advanced.js';

/** Limites das figurinhas do WhatsApp (repositório oficial WhatsApp/stickers). */
export const STICKER_SIZE = 512;
export const MAX_STATIC_BYTES = 100_000;
export const MAX_ANIMATED_BYTES = 500_000;
export const MAX_SECONDS = 10;
/** Duração usada quando ninguém pede um trecho ("!som" sem tempo, ou só com o início). */
export const DEFAULT_SECONDS = 10;
/**
 * Figurinha COM SOM: o WhatsApp aceita bem mais que os limites oficiais da figurinha comum.
 * Medido em novembro de 2026 (Android): tocaram até o fim figurinhas de 60 s e de 1,36 MB.
 *
 * MAX_SOUND_SECONDS pode ser aumentado para até 60. Ficou em 30 porque, quanto mais longa, mais a conversão
 * demora (segura a fila do grupo) e mais a imagem perde qualidade para caber no tamanho. Para mudar, troque
 * só o número abaixo: o limite do áudio e os textos de ajuda acompanham.
 */
export const MAX_SOUND_SECONDS = 30;
/** Com folga abaixo do 1,36 MB que tocou no teste (há relato de que a partir de 1,4 MB a figurinha não abre). */
export const MAX_SOUND_BYTES = 1_000_000;
export const MAX_INPUT_BYTES = 16 * 1024 * 1024;
/** Áudio Opus a 64 kbit/s: ~9,5 KB por segundo, com folga. */
export const MAX_AUDIO_BYTES = Math.max(256_000, MAX_SOUND_SECONDS * 12_000);
/** Resolução máxima aceita (vídeo até 4K; foto até 100 megapixels): acima disso só gasta CPU e memória. */
export const MAX_VIDEO_PIXELS = 4096 * 2304;
export const MAX_IMAGE_PIXELS = 100_000_000;

/** Espaço guardado para o bloco EXIF com nome do pacote. */
const METADATA_RESERVE = 2_000;
/** Volume máximo abaixo disso (dBFS) conta como "sem som audível". */
const SILENCE_DB = -50;

/**
 * Como o vídeo ocupa o quadrado 512×512:
 * - `cortar` (padrão): preenche o quadrado inteiro cortando o excesso no centro, sem bordas.
 * - `inteiro`: mostra o quadro todo, com bordas transparentes onde sobrar espaço.
 */
export type FitMode = 'cortar' | 'inteiro';

/** Coordenadas relativas ao quadro original, entre 0 e 1. */
export type FramingCrop = { x: number; y: number; width: number; height: number };

export type CompressionInfo = { attempts: number; quality: number; fps: number; detail: number; samples?: number; visualQuality?: VisualQuality; recovery?: boolean; lossless?: boolean; autoAdjusted?: boolean };

export type StickerOptions = {
  fit?: FitMode;
  meta?: StickerMetadata;
  /** Também extrai o áudio (em paralelo com a imagem). */
  withAudio?: boolean;
  /** Começa neste segundo do vídeo (padrão 0). */
  startSeconds?: number;
  /** Duração desejada. Padrão 10 s; no máximo 30 s com som (MAX_SOUND_SECONDS) ou 10 s sem som. */
  maxSeconds?: number;
  /** Recorte do editor, aplicado antes de enquadrar e comprimir. */
  framingCrop?: FramingCrop;
  /** Prioriza FPS nativo, mede cores e detalhes em amostras e confirma o tamanho real. */
  compression?: 'balanced';
  /** Controles explícitos do editor. Manual e sem perdas não degradam em silêncio. */
  advanced?: AdvancedOptions;
  /** Recebe o tempo de cada etapa, para medir desempenho. */
  onStep?: (step: string, ms: number) => void;
  /** Chamado antes da etapa, para o progresso continuar visível durante o FFmpeg. */
  onStepStart?: (step: string) => void;
  /** Chamado assim que o áudio fica pronto (e não está mudo), antes da imagem: dá para começar a enviá-lo. */
  onAudio?: (audio: Buffer) => void;
};

export type StickerResult = {
  sticker: Buffer;
  animated: boolean;
  durationMs: number;
  /** O vídeo era mais longo que 10 s e só o começo foi usado. */
  trimmed: boolean;
  /** Trecho usado, em segundos do vídeo de origem. */
  startSeconds?: number;
  clipSeconds?: number;
  /** O arquivo de origem tem uma faixa de áudio. */
  hasAudio: boolean;
  /**
   * Passou dos limites da figurinha comum (500 KB, 10 s): só serve para mandar com som.
   * Se o som não puder ir junto, é preciso converter de novo sem `withAudio`.
   */
  soundOnly?: boolean;
  /** Áudio Ogg/Opus pronto, quando `withAudio` foi pedido e deu certo. */
  audio?: Buffer;
  /** A faixa de áudio existe, mas está em silêncio. */
  audioSilent?: boolean;
  /** Por que o áudio não pôde ser preparado (a figurinha em si saiu). */
  audioError?: Error;
  /** Perfil realmente utilizado pelo compressor do editor. */
  compression?: CompressionInfo;
};

/**
 * Degraus de qualidade, do melhor para o mais leve: [quadros/s, qualidade WebP, resolução de trabalho].
 * Abaixo de 512 o conteúdo é reduzido e ampliado de volta: o arquivo fica menor e a figurinha
 * continua do mesmo tamanho na tela.
 */
const LADDER: readonly (readonly [number, number, number])[] = [
  [15, 60, 512], [12, 50, 512], [10, 45, 448], [10, 35, 384], [8, 30, 320], [6, 25, 256], [5, 20, 192],
];

function withMetadata(webp: Buffer, meta?: StickerMetadata): Buffer {
  return meta?.packName || meta?.publisher ? addStickerMetadata(webp, meta) : webp;
}

/**
 * Pulo até o início do trecho. Antes do -i, o FFmpeg pula direto para perto do ponto e decodifica
 * só a partir dali: rápido e preciso no quadro (porque o vídeo é recodificado depois).
 */
function seekArgs(start: number): string[] {
  return start > 0 ? ['-ss', start.toFixed(3)] : [];
}

function formatSeconds(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Recusa logo, antes de decodificar, imagens e vídeos com resolução absurda (8K, fotos de 200 MP, arquivos forjados). */
function checkResolution(info: { width?: number; height?: number }, maxPixels: number, kind: 'vídeo' | 'imagem'): void {
  const { width = 0, height = 0 } = info;
  if (width * height > maxPixels || Math.max(width, height) > 16384)
    throw new ConversionError(`Esse ${kind} tem resolução alta demais (${width}×${height}). ` +
      (kind === 'vídeo' ? 'Mande em 4K ou menos.' : 'Mande uma foto menor.'), 'RESOLUCAO');
}

function checkInput(input: Buffer): void {
  if (!input.length) throw new ConversionError('O arquivo veio vazio.', 'ARQUIVO-VAZIO');
  if (input.length > MAX_INPUT_BYTES) throw new ConversionError('O arquivo passa de 16 MB.', 'TAMANHO');
}

/** Primeira etapa: só ajusta o enquadramento (o resto fica para os degraus). */
function framingFilter(fit: FitMode, fps?: number, crop?: FramingCrop): string {
  const S = STICKER_SIZE;
  const steps = [fps ? `fps=${fps}` : ''];
  if (crop) steps.push(`crop=iw*${crop.width}:ih*${crop.height}:iw*${crop.x}:ih*${crop.y}`);
  if (fit === 'cortar') steps.push(`scale=${S}:${S}:force_original_aspect_ratio=increase:flags=lanczos`, `crop=${S}:${S}`);
  else steps.push(`scale=${S}:${S}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos`);
  steps.push('setsar=1');
  return steps.filter(Boolean).join(',');
}

/** Filtro de um degrau, aplicado sobre o intermediário já enquadrado (largura w × altura h). */
function stepFilter(fit: FitMode, [fps, , detail]: readonly [number, number, number], w: number, h: number, prefix = ''): string {
  const S = STICKER_SIZE;
  const steps = [prefix, `fps=${fps}`];
  if (detail < S) {
    if (w > 0 && h > 0) {
      const dw = Math.max(2, Math.round(w * detail / S / 2) * 2), dh = Math.max(2, Math.round(h * detail / S / 2) * 2);
      steps.push(`scale=${dw}:${dh}:flags=area`, `scale=${w}:${h}:flags=bicubic`);
    } else {
      // No editor o quadro vem direto da origem; o FFmpeg conserva a proporção,
      // inclusive quando a orientação real é diferente da informada pelo ffprobe.
      steps.push(`scale=${detail}:${detail}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=area`,
        `scale=${S}:${S}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic`);
    }
  }
  if (fit === 'inteiro') {
    // yuva420p em todos os quadros: as sobras ficam transparentes (e não pretas).
    steps.push('format=rgba', `pad=${S}:${S}:(ow-iw)/2:(oh-ih)/2:color=black@0`, 'format=yuva420p');
  } else steps.push('format=yuv420p');
  return steps.filter(Boolean).join(',');
}

async function encodeWebp(source: string, output: string, filter: string, quality: number, timeoutMs = 120_000, inputArgs: string[] = [], compressionLevel = 4): Promise<number> {
  await ffmpeg(['-loglevel', 'error', ...inputArgs, '-i', source, '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', filter,
    '-c:v', 'libwebp_anim', '-lossless', '0', '-quality', String(quality), '-compression_level', String(compressionLevel),
    '-loop', '0', '-f', 'webp', output], timeoutMs);
  return (await stat(output)).size;
}

/**
 * Extrai o áudio do trecho usado: Ogg/Opus mono 48 kHz (o formato das mensagens de voz, que
 * toca em todos os aparelhos), com um fade curto nas pontas para não estalar quando repete.
 */
async function extractAudio(source: string, start: number, seconds: number, output: string, advanced?: AdvancedOptions): Promise<{ audio: Buffer; silent: boolean }> {
  const fadeOut = Math.max(0, seconds - 0.12).toFixed(3);
  const { stderr } = await ffmpeg(['-loglevel', 'info', ...seekArgs(start), '-t', seconds.toFixed(3), '-i', source,
    '-map', '0:a:0', '-vn', '-sn', '-dn', '-ac', String(advanced?.audioChannels ?? 1), '-ar', '48000',
    // aresample ... first_pts=0: o Ogg precisa começar no instante zero. Em vídeos cujo som começa um pouco depois (ou
    // antes) da imagem, o arquivo saía com o início deslocado, e há aparelhos em que o WhatsApp recusa tocar um áudio
    // assim ("Não foi possível reproduzir o som"). O filtro completa o começo com silêncio, sem perder o sincronismo.
    '-af', `aresample=async=1:first_pts=0,afade=t=in:d=0.02,afade=t=out:st=${fadeOut}:d=0.12${advanced?.audioVolume !== undefined ? `,volume=${advanced.audioVolume}` : ''},volumedetect`,
    '-c:a', 'libopus', '-b:a', `${advanced?.audioBitrate ?? 64}k`, '-application', 'audio', '-map_metadata', '-1', '-f', 'ogg', output], 60_000);
  const audio = await readFile(output);
  if (!audio.length) throw new ConversionError('O áudio saiu vazio.', 'AUDIO');
  const audioBudget = Math.max(MAX_AUDIO_BYTES, Math.ceil(seconds * (advanced?.audioBitrate ?? 64) * 125 * 1.2) + 4096);
  if (audio.length > audioBudget) throw new ConversionError('O áudio ficou grande demais.', 'AUDIO');
  const raw = /max_volume:\s*(-?[\d.]+|-inf) dB/.exec(stderr)?.[1];
  const maxVolume = raw === '-inf' ? -Infinity : Number(raw);
  return { audio, silent: raw !== undefined && maxVolume <= SILENCE_DB };
}

/** Foto → figurinha estática (WebP 512×512, até 100 KB). */
export async function createStaticSticker(input: Buffer, fit: FitMode = 'cortar', meta?: StickerMetadata): Promise<StickerResult> {
  checkInput(input);
  return withTempDir(async dir => {
    const source = join(dir, 'entrada'), output = join(dir, 'figurinha.webp');
    await writeFile(source, input);
    const info = await probe(source);
    if (!info.hasVideo) throw new ConversionError('Não encontrei uma imagem nesse arquivo.', 'SEM-IMAGEM');
    checkResolution(info, MAX_IMAGE_PIXELS, 'imagem');
    const S = STICKER_SIZE;
    const filter = fit === 'cortar'
      ? `scale=${S}:${S}:force_original_aspect_ratio=increase:flags=lanczos,crop=${S}:${S},setsar=1`
      : `scale=${S}:${S}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=${S}:${S}:(ow-iw)/2:(oh-ih)/2:color=black@0,setsar=1`;
    for (const quality of [80, 65, 50, 35, 20]) {
      await ffmpeg(['-loglevel', 'error', '-i', source, '-frames:v', '1', '-vf', filter,
        '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6', '-f', 'webp', output], 30_000);
      const sticker = withMetadata(await readFile(output), meta);
      if (sticker.length <= MAX_STATIC_BYTES) {
        inspectWebp(sticker);
        return { sticker, animated: false, durationMs: 0, trimmed: false, hasAudio: false };
      }
    }
    throw new ConversionError('Não consegui deixar a figurinha abaixo de 100 KB.', 'LIMITE-100KB');
  });
}

/**
 * Vídeo/GIF → figurinha animada (WebP 512×512, em loop), opcionalmente com o áudio.
 * Sem som: até 10 s e 500 KB (limites oficiais). Com som: até 30 s e 1 MB (veja MAX_SOUND_SECONDS).
 *
 * Para ser rápido mesmo com vídeos pesados:
 * 1. decodifica o vídeo uma única vez para um intermediário 512 px (e, em paralelo, extrai o áudio);
 * 2. estima o tamanho final de cada degrau de qualidade com amostras curtas, codificadas em paralelo;
 * 3. faz a codificação completa direto no melhor degrau que deve caber (e desce um se não couber).
 */
export async function createAnimatedSticker(input: Buffer, options: StickerOptions = {}): Promise<StickerResult> {
  checkInput(input);
  return withTempDir(async dir => {
    const source = join(dir, 'entrada');
    await writeFile(source, input);
    return convertAnimatedSource(source, dir, options, true);
  });
}

/** O editor converte diretamente do disco: o limite de 16 MB do bot não se aplica. */
export async function createAnimatedStickerFromFile(source: string, options: StickerOptions = {}): Promise<StickerResult> {
  const file = await stat(source);
  if (!file.isFile() || !file.size) throw new ConversionError('O arquivo veio vazio.', 'ARQUIVO-VAZIO');
  return withTempDir(dir => convertAnimatedSource(source, dir, options, false));
}

async function convertAnimatedSource(source: string, dir: string, options: StickerOptions, limitResolution: boolean): Promise<StickerResult> {
  const advanced = normalizeAdvancedOptions(options.advanced);
  if (advanced) options = { ...options, advanced };
  const fit = options.fit ?? 'cortar';
  const crop = options.framingCrop;
  if (crop && (![crop.x, crop.y, crop.width, crop.height].every(Number.isFinite) ||
    crop.x < 0 || crop.y < 0 || crop.width <= 0 || crop.height <= 0 ||
    crop.x + crop.width > 1.000001 || crop.y + crop.height > 1.000001))
    throw new ConversionError('O recorte ficou fora do vídeo. Ajuste o quadrado e tente de novo.', 'RECORTE');
  if (!Number.isFinite(options.startSeconds ?? 0) || !Number.isFinite(options.maxSeconds ?? DEFAULT_SECONDS))
    throw new ConversionError('O trecho escolhido é inválido.', 'TRECHO');
  const timed = async <T>(step: string, work: () => Promise<T>): Promise<T> => {
    options.onStepStart?.(step);
    const t = performance.now();
    try { return await work(); } finally { options.onStep?.(step, performance.now() - t); }
  };
  const info = await timed('analisar', () => probe(source));
  if (!info.hasVideo) throw new ConversionError('Não encontrei vídeo nesse arquivo.', 'SEM-VIDEO');
  if (limitResolution) checkResolution(info, MAX_VIDEO_PIXELS, 'vídeo');
  const start = Math.max(0, options.startSeconds ?? 0);
  const total = info.durationSec;
  if (total !== undefined && start > 0 && start > total - 0.2)
    throw new ConversionError(`O vídeo tem só ${formatSeconds(total)}. Escolha um início antes disso.`, 'TRECHO');
  // Os limites maiores só valem quando o som vai junto; vídeo sem faixa de áudio sai como figurinha comum.
  const sound = !!options.withAudio && info.hasAudio;
  const standardMaxBytes = sound ? MAX_SOUND_BYTES : MAX_ANIMATED_BYTES;
  const maxBytes = Math.min(standardMaxBytes, advanced?.maxStickerBytes ?? standardMaxBytes);
  const limit = maxBytes - METADATA_RESERVE;
  const wanted = Math.min(sound ? MAX_SOUND_SECONDS : MAX_SECONDS, options.maxSeconds ?? DEFAULT_SECONDS);
  const seconds = Math.min(wanted, (total ?? start + wanted) - start);
  if (seconds < 0.2) throw new ConversionError('O trecho é curto demais (mínimo 0,2 s).', 'TRECHO');

  // Áudio em paralelo com todo o trabalho de imagem. Falha no áudio não derruba a figurinha.
  const audioTask = options.withAudio && info.hasAudio
    ? timed('áudio', () => extractAudio(source, start, seconds, join(dir, 'audio.ogg'), advanced)).then(
      result => {
        if (!result.silent) options.onAudio?.(result.audio);
        return { ...result, error: undefined };
      },
      (error: Error) => ({ audio: undefined, silent: false, error }))
    : undefined;

  // Se qualquer etapa falhar, espera o áudio antes de apagar a pasta temporária.
  try {
    const baseFps = Math.min(15, Math.round(info.fps ?? 15)) || 15;
    let sticker: Buffer | undefined;
    let compression: CompressionInfo | undefined;
    if (advanced && advanced.mode !== 'auto') {
      try {
        ({ sticker, compression } = await encodeAdvanced(source, dir, fit, info.fps ?? 30, start, seconds, maxBytes, options, advanced));
      } catch (error) {
        if (!(error instanceof ConversionError) || error.code !== 'AVANCADO-TAMANHO' || !advanced.autoFit || advanced.mode === 'lossless') throw error;
        const autoOptions = { ...options, advanced: { ...advanced, quality: advanced.quality ?? 80 } };
        ({ sticker, compression } = await encodeFramePriority(source, dir, fit, info.fps ?? 30, start, seconds, maxBytes, autoOptions));
        if (compression) compression = { ...compression, attempts: compression.attempts + 1, autoAdjusted: true };
      }
    } else if (options.compression === 'balanced' || advanced) {
      // O editor não grava vídeo intermediário: cada candidato lê só o trecho
      // da origem e ocupa no disco apenas o WebP e o áudio em conversão.
      ({ sticker, compression } = await encodeFramePriority(source, dir, fit, info.fps ?? 30, start, seconds, maxBytes, options));
    } else {
      // 1. Bot: intermediário 512 px para acelerar as estimativas e codificações.
      const base = join(dir, 'base.mkv');
      await timed('decodificar', () => ffmpeg(['-loglevel', 'error', ...seekArgs(start), '-t', seconds.toFixed(3), '-i', source,
        '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', framingFilter(fit, baseFps, crop),
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '10', '-pix_fmt', 'yuv444p', base], 120_000)
        .catch((error: unknown) => {
          throw error instanceof ToolError && !/não foi encontrado/.test(error.message)
            ? new ConversionError('Não consegui ler o vídeo. Ele pode estar corrompido ou num formato não suportado.', 'ARQUIVO-ILEGIVEL') : error;
        }));
      const baseInfo = await probe(base);
      const w = baseInfo.width ?? STICKER_SIZE, h = baseInfo.height ?? STICKER_SIZE;

      // 2. Estimativa: amostra de três janelas curtas (começo, meio, fim), ~1,5 s de vídeo.
      //    Busca binária pelo melhor degrau que deve caber: 2–3 amostras em vez de codificar tudo.
      let first = 0;
      if (seconds > 3) {
        const win = 0.5, mid = seconds / 2 - win / 2, end = seconds - win;
        // Entre aspas simples as vírgulas fazem parte da expressão, não separam filtros.
        const select = `select='between(t,0,${win})+between(t,${mid.toFixed(2)},${(mid + win).toFixed(2)})+between(t,${end.toFixed(2)},${seconds.toFixed(2)})',setpts=N/${baseFps}/TB`;
        const fitsEstimate = async (i: number) => {
          const size = await encodeWebp(base, join(dir, `amostra-${i}.webp`), stepFilter(fit, LADDER[i]!, w, h, select), LADDER[i]![1], 60_000);
          return size * seconds / (3 * win) <= limit * 0.85;
        };
        // Duas rodadas de duas amostras em paralelo (7 degraus):
        //   1ª: degraus 1 e 4. Se o 1 cabe, pronto (vídeos leves param aqui).
        //   2ª: degraus 2 e 3 (se o 4 cabe) ou 5 e 6 (se não); o 7 é o último recurso.
        first = await timed('estimar', async () => {
          const check = (steps: number[]) => Promise.all(steps.map(fitsEstimate));
          const [top, middle] = await check([0, 3]);
          if (top) return 0;
          const [a, b] = await check(middle ? [1, 2] : [4, 5]);
          if (middle) return a ? 1 : b ? 2 : 3;
          return a ? 4 : b ? 5 : 6;
        });
      }

      // 3. Codificação final no degrau escolhido; se a estimativa errou, desce um degrau.
      for (let i = first; i < LADDER.length && !sticker; i++) {
        const output = join(dir, `final-${i}.webp`), step = LADDER[i]!;
        const size = await timed(`codificar (degrau ${i + 1})`, () => encodeWebp(base, output, stepFilter(fit, step, w, h), step[1]));
        if (size <= limit) sticker = withMetadata(await readFile(output), options.meta);
      }
    }
    if (!sticker && advanced?.minQuality !== undefined) throw new ConversionError(
      `O trecho não cabe no limite de ${Math.floor(maxBytes / 1000)} KB mantendo a qualidade mínima ${advanced.minQuality} escolhida. ` +
      'Diminua o trecho ou altere as opções avançadas; a qualidade mínima não foi reduzida.', 'AVANCADO-QUALIDADE');
    if (!sticker && advanced?.maxStickerBytes !== undefined) throw new ConversionError(
      `Não consegui encaixar esse trecho no limite escolhido de ${Math.floor(maxBytes / 1000)} KB preservando as cores e a estrutura. ` +
      'Diminua o trecho ou altere o orçamento e os controles avançados.', 'AVANCADO-TAMANHO');
    if (!sticker) throw sound
      ? new ConversionError(options.compression === 'balanced'
        ? 'Não consegui encaixar esse trecho em 1 MB preservando as cores e a estrutura nas amostras. Escolha um trecho menor.'
        : 'Não consegui deixar a animação abaixo de 1 MB. Tente um trecho mais curto.', 'LIMITE-1MB')
      : new ConversionError('Não consegui deixar a animação abaixo de 500 KB. Tente um trecho mais curto.', 'LIMITE-500KB');

    const webp = inspectWebp(sticker);
    if (!webp.animated || webp.frames < 2) throw new ConversionError('Esse vídeo é curto ou parado demais para virar animação.', 'ANIMACAO');
    if (webp.width !== STICKER_SIZE || webp.height !== STICKER_SIZE) throw new ToolError(`Figurinha saiu com ${webp.width}×${webp.height}.`);

    const audio = await audioTask;
    return {
      sticker, animated: true, durationMs: webp.durationMs,
      trimmed: (total ?? 0) > start + seconds + 0.05, hasAudio: info.hasAudio,
      startSeconds: start, clipSeconds: seconds,
      soundOnly: sticker.length > MAX_ANIMATED_BYTES || seconds > MAX_SECONDS + 0.05,
      audio: audio?.audio, audioSilent: audio?.silent, audioError: audio?.error,
      compression,
    };
  } finally { await audioTask; }
}
