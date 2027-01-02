import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// The conformance suite supplies its own checkouts. Standalone builds use immutable revisions.
const rustCommit = '632cd87947e7a0b5fc4a3bcc8bff0fbf351a539f';
const tsCommit = '94abe1aa303c88d0eab5e078c786514812fe7ed5';
const run = (bin, ...args) => execFileSync(bin, args, { stdio: 'inherit' });

function checkout(repo, commit) {
    const dir = resolve('.build', repo + '-' + commit);
    mkdirSync(dir, { recursive: true });
    const git = (...args) => run('git', '-C', dir, ...args);
    if (!existsSync(join(dir, '.ready'))) {
        git('init', '-q');
        git('fetch', '--depth=1', 'https://github.com/Vanaheimr/' + repo + '.git', commit);
        git('checkout', '--detach', commit);
        writeFileSync(join(dir, '.ready'), commit);
    }
    const head = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    if (head !== commit) throw Error('Unexpected checkout for ' + repo);
    return dir;
}

let tsDir = process.env.DCC_TS_DIR;
// The published 0.7.0 predates the path API. Test newer npm versions directly in Nightly.
if (
    !tsDir &&
    JSON.parse(readFileSync('node_modules/@vanaheimr/dcc/package.json', 'utf8')).version === '0.7.0'
) {
    tsDir = checkout('DCC.TS', tsCommit);
    const npm = process.env.npm_execpath;
    if (!npm) throw Error('Use npm run build to build the pinned DCC.TS sources.');
    run(process.execPath, npm, '--prefix', tsDir, 'ci', '--ignore-scripts', '--no-audit');
    run(process.execPath, npm, '--prefix', tsDir, 'run', 'build');
}
const ts = await import(tsDir ? pathToFileURL(resolve(tsDir, 'dist/index.js')).href : '@vanaheimr/dcc');
if (typeof ts.verifyCertificatePath !== 'function')
    throw Error('Set DCC_TS_DIR to a built DCC.TS checkout supporting X.509 paths.');
const rs = process.env.DCC_RS_DIR ? resolve(process.env.DCC_RS_DIR) : checkout('DCC.RS', rustCommit);
run(process.execPath, join(rs, 'scripts/build-wasm.mjs'), '--install');
const wasm = await import(pathToFileURL(join(rs, 'target/browser/dcc.js')).href);
if (typeof wasm.verifyCertificatePaths !== 'function')
    throw Error('Set DCC_RS_DIR to a DCC.RS checkout supporting X.509 paths.');
mkdirSync('dist', { recursive: true });
for (const name of ['dcc_bg.wasm', 'dcc.js']) copyFileSync(join(rs, 'target/browser', name), 'dist/' + name);
for (const name of ['index.html', 'styles.css', 'sample.xml', 'analysis.xml', 'mark.svg'])
    copyFileSync('src/' + name, 'dist/' + name);
await build({
    entryPoints: ['src/app.js', 'src/worker.js'],
    alias: tsDir
        ? {
              '@vanaheimr/dcc/crypto': resolve(tsDir, 'dist/crypto.js'),
              '@vanaheimr/dcc': resolve(tsDir, 'dist/index.js'),
          }
        : {},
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
