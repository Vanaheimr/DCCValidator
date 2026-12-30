import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, firefox, webkit } from 'playwright';
import { serve } from '../scripts/serve.mjs';
import init, * as rs from '../dist/dcc.js';
await init({ module_or_path: readFileSync('dist/dcc_bg.wasm') });
const input = readFileSync('dist/sample.xml', 'utf8');
const key = new rs.Signer('ed25519'),
    wrong = new rs.Signer('ed25519');
const signed = key.signXml(rs.canonicalXml(input));
const pin = Buffer.from(key.spki()).toString('base64');
const wrongPin = Buffer.from(wrong.spki()).toString('base64');
key.free();
wrong.free();
const server = await serve();
const url = 'http://127.0.0.1:' + server.address().port;
try {
    for (const engine of [chromium, firefox, webkit]) {
        const browser = await engine.launch();
        try {
            const context = await browser.newContext({ locale: 'en-US', acceptDownloads: true });
            const page = await context.newPage();
            const errors = [];
            context.on('request', (req) => {
                if (new URL(req.url()).origin !== url || req.method() !== 'GET')
                    errors.push(req.method() + ' ' + req.url());
            });
            page.on('pageerror', (e) => errors.push(e.message));
            const done = async () => {
                await page.waitForFunction(() => !document.querySelector('#report').disabled);
                const [file] = await Promise.all([page.waitForEvent('download'), page.click('#report')]);
                return JSON.parse(readFileSync(await file.path(), 'utf8'));
            };
            await page.goto(url);
            const first = await done();
            assert.ok(first.match && first.valid && !first.authenticated && first.convertible);
            assert.equal(first.ts.signature, null);
            assert.match(await page.locator('#overview').textContent(), /800\.00/);
            for (const example of ['binary', 'semantic', 'signed', 'changed', 'cose']) {
                await page.selectOption('#examples', example);
                const r = await done();
                assert.equal(r.valid, !['semantic', 'changed'].includes(example), example);
                assert.equal(r.authenticated, false);
                assert.equal(
                    r.match,
                    true,
                    example +
                        ' ' +
                        JSON.stringify([r.ts.algorithms, r.rs.algorithms, r.ts.errors, r.rs.errors]),
                );
                if (example === 'semantic') {
                    assert.equal(r.ts.xsd, true);
                    assert.ok(r.rs.findings.some((f) => f.id === 'DATE-ORDER' && f.role === 'error'));
                }
                if (example === 'signed' || example === 'cose') assert.equal(r.ts.signature, true);
                if (example === 'changed') assert.equal(r.rs.signature, false);
                if (example === 'binary') {
                    await page.click('[data-tab=encoding]');
                    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#binary')]);
                    assert.deepEqual(readFileSync(await file.path()), Buffer.from(rs.encodeMcbor(input)));
                }
            }
            const upload = async (data, name = 'document.xml') => {
                await page.setInputFiles('#upload', {
                    name,
                    mimeType: 'application/octet-stream',
                    buffer: Buffer.from(data),
                });
                return done();
            };
            const broken = await upload(input.replace('800.00', '800,00'));
            assert.equal(broken.ts.xsd, false);
            assert.equal(broken.rs.xsd, false);
            assert.equal(broken.valid, false);
            assert.equal((await upload(rs.encodeMcbor(input).slice(0, -1), 'bad.cbor')).valid, false);
            assert.equal((await upload(signed)).ts.signature, true);
            for (const [text, expected] of [
                [pin, true],
                [wrongPin, false],
            ]) {
                await page.click('[data-tab=trust]');
                await page.fill('#pin', text);
                await page.click('#apply');
                const r = await done();
                assert.equal(r.authenticated, expected);
                assert.equal(r.valid, expected);
                assert.equal(r.rs.signature, true);
                assert.equal(r.ts.signature, true);
            }
            await page.click('#clear');
            assert.ok(await page.isDisabled('#report'));
            await page.fill('#source', Buffer.from(rs.encodeMcbor(input)).toString('base64'));
            await page.click('#run');
            assert.equal((await done()).valid, true);
            await page.click('#lang');
            await page.setViewportSize({ width: 375, height: 812 });
            assert.equal(await page.locator('html').getAttribute('lang'), 'de');
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            assert.deepEqual(errors, []);
            console.log(
                engine.name(),
                browser.version(),
                'passed examples, uploads, downloads, trust, mutations, language and mobile checks',
            );
        } finally {
            await browser.close();
        }
    }
} finally {
    server.close();
}
