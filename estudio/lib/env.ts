// SPDX-License-Identifier: MPL-2.0
/** Caminhos e configuração exclusivos do Criador de Figurinhas do Pilas. */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ESTUDIO_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = resolve(ESTUDIO_DIR, '..');
export const PUBLIC_DIR = join(ESTUDIO_DIR, 'public');
export const SAIDA_DIR = join(ROOT, 'saida');
export const AUTH_DIR = join(ESTUDIO_DIR, 'sessao');
export const THUMBS_DIR = join(ESTUDIO_DIR, 'thumbs');
export const TMP_DIR = join(ESTUDIO_DIR, 'tmp');
export const CONFIG_FILE = join(ESTUDIO_DIR, 'config.json');
const ENV_FILE = join(ROOT, '.env');

function unquote(value: string): string {
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))))
    return value.slice(1, -1);
  return value;
}

/** Lê o .env deste projeto sem substituir variáveis já definidas no ambiente. */
export function loadEnvFile(): void {
  if (!existsSync(ENV_FILE)) return;
  for (const raw of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice(7).trim();
    const at = line.indexOf('=');
    if (at <= 0) continue;
    const key = line.slice(0, at).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] === undefined) process.env[key] = unquote(line.slice(at + 1).trim());
  }
}

export const packName = (): string => process.env.STICKER_PACK_NAME?.trim() || 'Criador de Figurinhas do Pilas';
export const publisher = (): string => process.env.STICKER_PUBLISHER?.trim() || 'Criador de Figurinhas do Pilas';
