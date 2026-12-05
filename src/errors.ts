// SPDX-License-Identifier: MPL-2.0 AND MIT
/** Erro de domínio, compartilhado pelos adaptadores nativos e do navegador. */
export class ConversionError extends Error {
  constructor(message: string, readonly code = 'CONVERSAO') { super(message); }
}

/** Falha interna de uma ferramenta. O adaptador decide como apresentá-la. */
export class ToolError extends Error {}
