// SPDX-License-Identifier: MPL-2.0
/** Monta apenas arquivos estáticos. Node é usado no build, nunca no site publicado. */
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'web-dist');
if (relative(root, resolve(output)) !== 'web-dist') throw new Error('Destino de build fora do diretório esperado.');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(join(root, 'web/index.html'), join(output, 'index.html'));
await cp(join(root, 'estudio/public/favicon.svg'), join(output, 'favicon.svg'));
await writeFile(join(output, '.nojekyll'), '');
await cp(join(root, 'web/THIRD-PARTY-NOTICES.md'), join(output, 'THIRD-PARTY-NOTICES.md'));
await cp(join(root, 'NOTICE'), join(output, 'NOTICE'));
await mkdir(join(output, 'licenses'), { recursive: true });
await cp(join(root, 'LICENSE'), join(output, 'licenses/MPL-2.0.txt'));
await cp(join(root, 'LICENSES'), join(output, 'licenses'), { recursive: true });
for (const [source, name] of [
  ['web/poc-whatsapp/node_modules/@oxidezap/baileyrs/LICENSE', 'baileyrs-MIT.txt'],
  ['web/poc-whatsapp/node_modules/qrcode/license', 'qrcode-MIT.txt'],
]) await cp(join(root, source), join(output, 'licenses', name));
for (const project of ['poc-whatsapp', 'poc-media']) {
  const source = join(root, 'web', project, 'dist');
  const index = await readFile(join(source, 'index.html'), 'utf8');
  if (/\b(?:src|href)=["']\/(?!\/)/.test(index)) throw new Error(`${project}: caminho absoluto incompatível com a subpasta do Pages.`);
  await cp(source, join(output, project), { recursive: true });
}

let count = 0, total = 0;
async function audit(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Links simbólicos não são permitidos no artefato do Pages.');
    if (entry.isDirectory()) { await audit(path); continue; }
    if (/^(?:\.env(?:\..*)?|config\.json|creds\.json)$/.test(entry.name) || /\.(?:sqlite|db)$/.test(entry.name))
      throw new Error('Arquivo de configuração ou sessão não permitido no artefato estático.');
    const bytes = await readFile(path);
    if (bytes.length > 100 * 1024 * 1024) throw new Error(`Arquivo muito grande no artefato: ${entry.name}`);
    if (/\.(?:m?js)$/.test(entry.name)) {
      const code = bytes.toString('utf8');
      if (/\b(?:import|require)\s*\(\s*["']node:/.test(code) || /\bfrom\s*["']node:/.test(code))
        throw new Error(`Importação Node no caminho de execução web: ${entry.name}`);
    }
    count++; total += bytes.length;
  }
}
await audit(output);
console.log(`Artefato estático: ${count} arquivos, ${(total / 1024 / 1024).toFixed(1)} MiB. ${output}`);
