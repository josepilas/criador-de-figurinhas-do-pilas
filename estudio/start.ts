// SPDX-License-Identifier: MPL-2.0
/** Carrega a configuração própria do criador antes das ferramentas de mídia. */
import { loadEnvFile } from './lib/env.js';

loadEnvFile();
await import('./server.js');
