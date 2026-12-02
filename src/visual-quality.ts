// SPDX-License-Identifier: MPL-2.0
import { ffmpeg, probe, ToolError } from './ffmpeg.js';

/**
 * Limites de uma comparação perceptual pequena, não uma garantia de legibilidade.
 * A análise em 128 px avalia o assunto sem dar peso excessivo ao grão; a de
 * 256 px também confere detalhes. Cores e estrutura são avaliadas separadamente para não aceitar um
 * vídeo sem cor só porque os contornos continuam parecidos.
 */
export const MIN_VISUAL_STRUCTURE = 0.80;
export const MIN_VISUAL_COLOR = 0.85;
export const MIN_SATURATION_RETENTION = 0.70;
const COLORFUL_REFERENCE = 8;

export type VisualQuality = {
  structure: number;
  color: number;
  saturationRetention: number;
  accepted: boolean;
};

const bounded = (value: number): number => Math.max(0, Math.min(1, value));

/**
 * Compara amostras enquadradas do mesmo trecho. O candidato é um WebP animado
 * com tela 512×512. Quando a referência é retangular, ignora as bordas transparentes
 * do candidato: a pontuação deve refletir o conteúdo, não o espaço vazio.
 * Falhas do FFmpeg/decoder são propagadas para o chamador decidir o tratamento.
 */
export async function measureVisualQuality(referencePath: string, candidatePath: string, fps: number, analysisSize: 128 | 256 = 128): Promise<VisualQuality> {
  if (!Number.isFinite(fps) || fps <= 0 || fps > 60) throw new ToolError('Taxa de quadros inválida para comparar a qualidade.');
  const reference = await probe(referencePath);
  const width = reference.width ?? 0, height = reference.height ?? 0;
  if (!reference.hasVideo || width < 2 || height < 2 || width > 512 || height > 512)
    throw new ToolError('A amostra de referência precisa estar enquadrada em até 512×512.');

  const ratio = analysisSize / Math.max(width, height);
  const analysisWidth = Math.max(2, Math.round(width * ratio / 2) * 2);
  const analysisHeight = Math.max(2, Math.round(height * ratio / 2) * 2);
  const normalize = `fps=${fps},setpts=PTS-STARTPTS,scale=${analysisWidth}:${analysisHeight}:flags=area,setsar=1,format=yuv444p`;
  const crop = `crop=${width}:${height}:(iw-${width})/2:(ih-${height})/2,`;
  const filter = [
    `[0:v:0]${normalize},signalstats,metadata@reference=mode=print:key=lavfi.signalstats.SATAVG[reference]`,
    `[1:v:0]${crop}${normalize},signalstats,metadata@candidate=mode=print:key=lavfi.signalstats.SATAVG[candidate]`,
    '[reference][candidate]ssim=shortest=1:repeatlast=0[quality]',
  ].join(';');
  const { stderr } = await ffmpeg(['-loglevel', 'info', '-threads', '1', '-i', referencePath,
    '-threads', '1', '-i', candidatePath, '-filter_complex_threads', '1', '-filter_complex', filter,
    '-map', '[quality]', '-an', '-sn', '-dn', '-f', 'null', '-'], 30_000);

  const scores = /SSIM Y:([\d.]+)[^\r\n]*? U:([\d.]+)[^\r\n]*? V:([\d.]+)/.exec(stderr);
  const saturation = (name: string): number => {
    const values = [...stderr.matchAll(new RegExp(`\\[metadata@${name}[^\\]]*\\]\\s+lavfi\\.signalstats\\.SATAVG=([\\d.]+)`, 'g'))]
      .map(match => Number(match[1]));
    if (!values.length) throw new ToolError('O FFmpeg não informou a preservação das cores da amostra.');
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  };
  if (!scores) throw new ToolError('O FFmpeg não informou a qualidade visual da amostra.');
  const structure = bounded(Number(scores[1]));
  const color = bounded((Number(scores[2]) + Number(scores[3])) / 2);
  const originalSaturation = saturation('reference'), candidateSaturation = saturation('candidate');
  const saturationRetention = originalSaturation < COLORFUL_REFERENCE ? 1 : bounded(candidateSaturation / originalSaturation);
  return {
    structure, color, saturationRetention,
    accepted: structure >= MIN_VISUAL_STRUCTURE && color >= MIN_VISUAL_COLOR && saturationRetention >= MIN_SATURATION_RETENTION,
  };
}
