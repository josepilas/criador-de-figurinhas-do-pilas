// SPDX-License-Identifier: MPL-2.0
/** Gera ZIPs reproduzíveis de um commit, com conteúdo e permissões conferidos. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const options = { ref: 'HEAD' };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--help') {
    console.log('node scripts/empacotar-release.mjs --output <pasta> [--work <pasta>] [--ref HEAD] [--version 0.1.3]');
    process.exit(0);
  }
  const key = { '--output': 'output', '--work': 'work', '--ref': 'ref', '--version': 'version' }[args[i]];
  if (!key || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`Argumento inválido: ${args[i]}`);
  options[key] = args[++i];
}
if (!options.output) throw new Error('Informe --output com a pasta de destino dos ZIPs.');
const outputDir = resolve(options.output);
const workDir = resolve(options.work || join(dirname(outputDir), 'work', 'release'));
const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
const commit = git('rev-parse', '--verify', `${options.ref}^{commit}`).trim();
const pkg = JSON.parse(git('show', `${commit}:package.json`));
const version = pkg.version;
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error('Versão inválida no package.json do commit.');
if (options.version && options.version !== version) throw new Error(`O commit contém v${version}, mas foi solicitada v${options.version}. Faça o commit da versão correta.`);

const tree = git('ls-tree', '-r', '-z', '--full-tree', commit).split('\0').filter(Boolean).map(record => {
  const tab = record.indexOf('\t');
  const [mode, type] = record.slice(0, tab).split(' ');
  return { mode, type, path: record.slice(tab + 1) };
});
const commonFiles = new Set(['.env.example', 'README.md', 'LICENSE', 'NOTICE', 'package.json', 'package-lock.json', 'tsconfig.json',
  'estudio/server.ts', 'estudio/start.ts', 'estudio/tsconfig.json']);
const platforms = {
  windows: ['ABRIR-CRIADOR-DE-FIGURINHAS.bat', 'scripts/iniciar.ps1'],
  macos: ['ABRIR-CRIADOR-DE-FIGURINHAS.command', 'iniciar-macos.sh', 'scripts/iniciar-unix.sh'],
  linux: ['iniciar-linux.sh', 'scripts/iniciar-unix.sh'],
};
const common = path => commonFiles.has(path) || /^src\/[^/]+\.ts$/.test(path) ||
  /^estudio\/lib\/[^/]+\.ts$/.test(path) || path.startsWith('estudio/public/') ||
  path.startsWith('LICENSES/') || path.startsWith('docs/');
const forbidden = path => /(^|\/)(node_modules|sessao|dados|saida|tmp|thumbs|\.ferramentas|\.git|\.github|test|work|outputs)(\/|$)/i.test(path) ||
  /(^|\/)AGENTS\.md$/i.test(path) || /(^|\/)config\.json$/i.test(path) ||
  (/(^|\/)\.env(?:\.|$)/i.test(path) && path !== '.env.example');
const prefix = 'criador-de-figurinhas-do-pilas/';

/** Lê o diretório central do ZIP sem extrair nem executar nenhum arquivo. */
function inspectZip(bytes, expected) {
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50 && i + 22 + bytes.readUInt16LE(i + 20) === bytes.length) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP sem diretório central válido.');
  const count = bytes.readUInt16LE(eocd + 10), offset = bytes.readUInt32LE(eocd + 16);
  if (bytes.readUInt16LE(eocd + 4) || bytes.readUInt16LE(eocd + 6) || count === 0xffff || offset === 0xffffffff)
    throw new Error('Formato ZIP multipartes/ZIP64 não esperado.');
  const actual = new Map();
  let position = offset;
  for (let i = 0; i < count; i++) {
    if (position + 46 > eocd || bytes.readUInt32LE(position) !== 0x02014b50) throw new Error('Entrada ZIP inválida.');
    const nameLength = bytes.readUInt16LE(position + 28), extraLength = bytes.readUInt16LE(position + 30), commentLength = bytes.readUInt16LE(position + 32);
    const end = position + 46 + nameLength + extraLength + commentLength;
    if (end > eocd) throw new Error('Entrada ZIP incompleta.');
    const name = bytes.subarray(position + 46, position + 46 + nameLength).toString('utf8');
    if (!name.startsWith(prefix) || name.includes('\\') || name.includes('\0') || name.split('/').some(part => part === '..' || part === '.'))
      throw new Error(`Caminho inseguro no ZIP: ${name}`);
    const relative = name.slice(prefix.length);
    if (forbidden(relative)) throw new Error(`Arquivo privado ou desnecessário no ZIP: ${relative}`);
    if (relative && !relative.endsWith('/')) {
      if (!expected.has(relative) || actual.has(relative)) throw new Error(`Arquivo inesperado/duplicado no ZIP: ${relative}`);
      const mode = bytes.readUInt32LE(position + 38) >>> 16;
      if (expected.get(relative) === '100755' && !(mode & 0o111)) throw new Error(`Permissão executável perdida: ${relative}`);
      actual.set(relative, mode);
    }
    position = end;
  }
  if (position !== offset + bytes.readUInt32LE(eocd + 12) || actual.size !== expected.size)
    throw new Error('O conteúdo do ZIP diverge da seleção rastreada.');
  for (const path of expected.keys()) if (!actual.has(path)) throw new Error(`Arquivo ausente no ZIP: ${path}`);
  return actual.size;
}

await mkdir(outputDir, { recursive: true });
await mkdir(workDir, { recursive: true });
const scratch = await mkdtemp(join(workDir, 'pilas-release-'));
const checksums = [];
console.log(`Empacotando v${version}, commit ${commit}`);
for (const [platform, launchers] of Object.entries(platforms)) {
  const selected = tree.filter(entry => common(entry.path) || launchers.includes(entry.path)).sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const expected = new Map(selected.map(entry => [entry.path, entry.mode]));
  for (const required of [...commonFiles, ...launchers, 'LICENSES/upstream-MIT.txt', 'docs/banner.svg'])
    if (!expected.has(required)) throw new Error(`Arquivo obrigatório não rastreado no commit: ${required}`);
  for (const entry of selected) {
    if (entry.type !== 'blob' || !['100644', '100755'].includes(entry.mode) || forbidden(entry.path))
      throw new Error(`Arquivo recusado no pacote: ${entry.path}`);
  }
  for (const launcher of launchers.filter(path => /\.(sh|command)$/.test(path)))
    if (expected.get(launcher) !== '100755') throw new Error(`Marque o inicializador como executável antes do commit: git update-index --chmod=+x -- ${launcher}`);
  const filename = `criador-de-figurinhas-do-pilas-v${version}-${platform}.zip`;
  const staged = join(scratch, filename);
  git('archive', '--format=zip', `--prefix=${prefix}`, `--output=${staged}`, commit, '--', ...expected.keys());
  const bytes = await readFile(staged);
  const fileCount = inspectZip(bytes, expected);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const destination = join(outputDir, filename);
  try { await copyFile(staged, destination, constants.COPYFILE_EXCL); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const existing = createHash('sha256').update(await readFile(destination)).digest('hex');
    if (existing !== digest) throw new Error(`Já existe um arquivo diferente em ${destination}. Use outra pasta de saída.`);
  }
  checksums.push(`${digest}  ${filename}`);
  console.log(`${platform}: ${fileCount} arquivos, ${bytes.length} bytes; conteúdo e permissões conferidos.\n${destination}`);
}
await writeFile(join(outputDir, 'SHA256SUMS.txt'), checksums.join('\n') + '\n', 'utf8');
console.log(`Checksums: ${join(outputDir, 'SHA256SUMS.txt')}`);
console.log(`Intermediários mantidos em ${scratch}`);
