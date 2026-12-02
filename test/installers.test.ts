// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTempDir } from '../src/ffmpeg.js';

const bash = process.platform === 'win32' ? 'C:\\Program Files\\Git\\bin\\bash.exe' : '/bin/bash';
const helper = fileURLToPath(new URL('../scripts/iniciar-unix.sh', import.meta.url));

for (const missingNode of [false, true]) {
  test(`instalador Unix: ${missingNode ? 'instala Node ausente e verifica o download' : 'reutiliza ferramentas prontas'} sem alterar configuracao`, async t => {
    if (!existsSync(bash)) { t.skip('Bash nao disponivel neste ambiente de teste'); return; }
    await withTempDir(async root => {
      const bin = join(root, 'mock-bin');
      await mkdir(bin);
      await mkdir(join(root, 'scripts'));
      await mkdir(join(root, 'node_modules', 'tsx'), { recursive: true });
      await copyFile(helper, join(root, 'scripts', 'iniciar-unix.sh'));
      await writeFile(join(root, 'package-lock.json'), '{"lockfileVersion":3}');
      await writeFile(join(root, '.env'), 'MANTER_CONFIGURACAO=sim\n');
      const hash = createHash('sha256').update('archive-placeholder').digest('hex');
      const scripts: Record<string,string> = {
        uname: 'if [ "${1:-}" = -m ]; then echo x86_64; else echo Linux; fi',
        node: missingNode ? 'exit 1' : 'exit 0',
        'node-ready': 'exit 0',
        npm: 'printf "npm:%s\\n" "$*" >> "$MOCK_ROOT/log"; exit 0',
        xz: 'exit 0',
        ffprobe: 'exit 0',
        ffmpeg: 'case "$*" in *-encoders*) printf " V libwebp_anim \\n V libwebp \\n A libopus \\n V libx264 \\n" ;; *-demuxers*) echo " D webp_anim " ;; esac',
        curl: `url=''; out=''; while [ "$#" -gt 0 ]; do case "$1" in -o) out="$2"; shift 2 ;; https:*) url="$1"; shift ;; *) shift ;; esac; done
printf 'download:%s\\n' "$url" >> "$MOCK_ROOT/log"
case "$url" in */SHASUMS256.txt) printf '${hash}  node-v24.23.0-linux-x64.tar.xz\\n' > "$out" ;; *.tar.xz) printf 'archive-placeholder' > "$out" ;; *) exit 9 ;; esac`,
        tar: 'mkdir -p "$MOCK_ROOT/.ferramentas/node/bin"; cp "$MOCK_BIN/node-ready" "$MOCK_ROOT/.ferramentas/node/bin/node"; cp "$MOCK_BIN/npm" "$MOCK_ROOT/.ferramentas/node/bin/npm"; chmod +x "$MOCK_ROOT/.ferramentas/node/bin/"*',
      };
      for (const [name, script] of Object.entries(scripts)) await writeFile(join(bin,name), `#!/bin/bash\n${script}\n`, { mode: 0o755 });
      const normalize = process.platform === 'win32'
        ? 'MOCK_BIN="$(/usr/bin/cygpath -u "$MOCK_BIN")"; MOCK_ROOT="$(/usr/bin/cygpath -u "$MOCK_ROOT")"; export MOCK_BIN MOCK_ROOT; '
        : '';
      const result = spawnSync(bash, ['-c', `${normalize}PATH="$MOCK_BIN:/usr/bin:/bin"; export PATH; exec /bin/bash "$MOCK_ROOT/scripts/iniciar-unix.sh" --so-preparar`], {
        cwd: root, env: { ...process.env, MOCK_BIN: bin, MOCK_ROOT: root }, encoding: 'utf8', timeout: 30000, windowsHide: true,
      });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.equal(await readFile(join(root,'.env'),'utf8'), 'MANTER_CONFIGURACAO=sim\n');
      assert.match(result.stdout, /Preparacao concluida/);
      const log = await readFile(join(root,'log'),'utf8');
      assert.equal(log.includes('download:'), missingNode);
      assert.ok(!log.includes('npm:ci'), 'Dependencias prontas nao devem ser reinstaladas');
      if (missingNode) assert.ok(existsSync(join(root,'.ferramentas','node','bin','node')));
    });
  });
}
