// SPDX-License-Identifier: MPL-2.0
import { ConversionError } from '../../src/errors.js';
import type { StickerMetadata } from '../../src/webp.js';

export function creationMetadata(input: { packName?: unknown; publisher?: unknown }, defaults: StickerMetadata): StickerMetadata {
  const text = (value: unknown, fallback: string, label: string): string => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string') throw new ConversionError(`${label} precisa ser um texto.`, 'METADADOS');
    const trimmed = value.trim();
    if (trimmed.length > 100) throw new ConversionError(`${label} pode ter até 100 caracteres.`, 'METADADOS');
    return trimmed;
  };
  return {
    packName: text(input.packName, defaults.packName, 'O nome da figurinha') || defaults.packName,
    publisher: text(input.publisher, defaults.publisher ?? '', 'O autor'),
  };
}
