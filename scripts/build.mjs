import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

// Before R9 is published, bootstrap its bindings on the exact public R8 source.
// An explicit checkout lets the conformance suite test its own Rust revision.
const commit = 'a519509a7a48c3ed0ac4d2ce9d50db7887d66b03';
const patch = resolve('vendor/dcc-rs.patch');
const hash = createHash('sha256').update(readFileSync(patch)).digest('hex');
const rs = resolve(process.env.DCC_RS_DIR || '.build/dcc-' + hash.slice(0, 12));
const run = (bin, ...args) => execFileSync(bin, args, { stdio: 'inherit' });
if (!process.env.DCC_RS_DIR && !existsSync(join(rs, '.ready'))) {
    mkdirSync(rs, { recursive: true });
    const git = (...args) => run('git', '-C', rs, ...args);
    git('init', '-q');
    git('fetch', '--depth=1', 'https://github.com/Vanaheimr/DCC.RS.git', commit);
    git('checkout', '--detach', commit);
    git('apply', patch);
    writeFileSync(join(rs, '.ready'), hash);
}
run(process.execPath, join(rs, 'scripts/build-wasm.mjs'), '--install');
mkdirSync('dist', { recursive: true });
for (const name of ['dcc_bg.wasm', 'dcc.js']) copyFileSync(join(rs, 'target/browser', name), 'dist/' + name);
for (const name of ['index.html', 'styles.css', 'sample.xml', 'mark.svg'])
    copyFileSync('src/' + name, 'dist/' + name);
await build({
    entryPoints: ['src/app.js', 'src/worker.js'],
    outdir: 'dist',
    format: 'esm',
    target: 'es2022',
    bundle: true,
    external: ['./dcc.js'],
    minify: true,
    legalComments: 'eof',
});
copyFileSync('LICENSE', 'dist/LICENSE');
copyFileSync('NOTICE', 'dist/NOTICE');
copyFileSync(join(rs, 'schemas/COPYING.LESSER'), 'dist/COPYING.LESSER');
copyFileSync(join(rs, 'schemas/xmldsig-core-schema.xsd'), 'dist/xmldsig-core-schema.xsd');
