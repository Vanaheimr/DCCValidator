import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, firefox, webkit } from 'playwright';
import { checkGolden } from './golden.mjs';
import { serve } from '../scripts/serve.mjs';
import init, * as rs from '../dist/dcc.js';
await init({ module_or_path: readFileSync('dist/dcc_bg.wasm') });
if (process.env.DCC_GOLDEN_DIR) checkGolden(process.env.DCC_GOLDEN_DIR, rs);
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
            page.on('console', (m) => {
                if (m.type() === 'error') errors.push(m.text());
            });
            const selectedSource = () =>
                page.locator('#source').evaluate((s) => s.value.slice(s.selectionStart, s.selectionEnd));
            const selectedNode = () => page.locator('#tree [aria-selected=true]').innerText();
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
            assert.equal(await page.title(), 'DCC Validator');
            assert.equal(first.comparison.differences, 0);
            assert.equal(first.comparison.checks.length, 9);
            assert.ok(first.comparison.checks.every((c) => c.same));
            assert.ok(!('tree' in first));
            await page.click('#treeMode');
            await page.press('#tree', 'ArrowLeft');
            assert.equal(await page.locator('#tree [role=treeitem]').count(), 1);
            await page.press('#tree', 'ArrowRight');
            await page.press('#tree', 'ArrowDown');
            assert.match(await selectedNode(), /@schemaVersion/);
            await page.fill('#query', 'usedLangCodeISO639_1');
            assert.equal(await page.innerText('#hits'), '1/2');
            await page.press('#query', 'Enter');
            assert.match(await selectedNode(), /usedLangCodeISO639_1\[2\]/);
            await page.click('#previous');
            assert.equal(await page.innerText('#hits'), '1/2');
            await page.fill('#query', '800.00');
            assert.match(await selectedNode(), /si:value/);
            assert.equal(await page.innerText('#selection .value'), '800.00');
            await page.getByText('Show source', { exact: false }).click();
            assert.equal(await selectedSource(), '<si:value');
            await page.click('#summary');
            await page.check('#differences');
            assert.match(await page.innerText('#comparisonRows'), /No differences/);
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
                if (example === 'binary' || example === 'cose') {
                    const original = await page.inputValue('#source');
                    await page.click('#treeMode');
                    await page.fill('#query', '800.00');
                    assert.match(await page.innerText('#selection'), /Decoded XML/);
                    assert.equal(await page.innerText('#selection .value'), '800.00');
                    assert.equal(await page.locator('#selection button').count(), 0);
                    await page.click('#sourceMode');
                    assert.equal(await page.inputValue('#source'), original);
                }
                if (example === 'semantic') {
                    assert.equal(r.comparison.differences, 0);
                    assert.equal(r.comparison.findings.length, r.ts.findings.length);
                    const date = page.locator('#findings article').filter({ hasText: 'DATE-ORDER' });
                    await date.locator('button').click();
                    assert.match(await selectedNode(), /endPerformanceDate/);
                    assert.equal(await page.innerText('#selection .value'), '2026-04-13');
                    await page.locator('#selection button').first().click();
                    assert.equal(await page.locator('#findings article').count(), 1);
                    await page.click('#findings > button');
                    assert.equal(await page.locator('#findings article').count(), r.ts.findings.length);
                    await page.click('[data-tab=comparison]');
                    await page.selectOption('#scope', 'findings');
                    const row = page.locator('.diffTable tr').filter({ hasText: 'DATE-ORDER' });
                    assert.equal(await row.getAttribute('data-status'), 'same');
                    assert.equal(await row.locator('td').count(), 2);
                    await row.locator('button').click();
                    await page.locator('#selection button').last().click();
                    assert.equal(await selectedSource(), '<dcc:endPerformanceDate');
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
            if (process.env.DCC_PATH_CASES) {
                const { cases, expected } = JSON.parse(readFileSync(process.env.DCC_PATH_CASES, 'utf8'));
                const paths = await page.evaluate(async (rows) => {
                    const worker = new Worker('./worker.js', { type: 'module' });
                    const out = {};
                    try {
                        for (const [name, r] of Object.entries(rows)) {
                            const data = await new Promise((resolve, reject) => {
                                const timer = setTimeout(() => reject(Error(name + ' timeout')), 60000);
                                worker.onerror = (e) => reject(Error(e.message));
                                worker.onmessage = (e) => {
                                    clearTimeout(timer);
                                    resolve(e.data);
                                };
                                worker.postMessage({
                                    input: r.xml ?? Uint8Array.from(atob(r.cose), (c) => c.charCodeAt(0)),
                                    format: r.xml ? 'XML' : 'COSE',
                                    authority: { at: r.at, anchors: r.anchors, required: true },
                                });
                            });
                            if (data.error) throw Error(data.error);
                            out[name] = [data.report.ts, data.report.rs].map((row) => [
                                row.signature,
                                row.trust,
                                row.signers[0]?.path?.status ?? null,
                                row.signers[0]?.path?.binding ?? null,
                                row.signers[1]?.path?.status ?? null,
                                data.report.authenticated,
                            ]);
                        }
                        return out;
                    } finally {
                        worker.terminate();
                    }
                }, cases);
                for (const [name, [status, , binding]] of Object.entries(expected)) {
                    const target = [
                        status !== null,
                        status === 'trusted' && name !== 'mixed-signers',
                        status,
                        status ? binding : null,
                        name === 'multiple' ? 'trusted' : name === 'mixed-signers' ? 'missing' : null,
                        status === 'trusted' && name !== 'mixed-signers',
                    ];
                    assert.deepEqual(paths[name], [target, target], engine.name() + ' ' + name);
                }
                console.log(engine.name(), Object.keys(paths).length, 'CA path cases passed in both engines');
            }
            if (process.env.DCC_GOLDEN_DIR) {
                for (const kind of ['input.xml', 'certificate.cbor']) {
                    const load = (fixture) =>
                        upload(readFileSync(process.env.DCC_GOLDEN_DIR + '/' + fixture + '/' + kind), kind);
                    const curve = await load('calibration-curve');
                    assert.ok(curve.match && curve.ts.xsd && curve.rs.xsd);
                    await page.click('[data-tab=measurements]');
                    await page.waitForSelector('#graph .dot');
                    assert.match(await page.innerText('.chartPanel h3'), /Calibration curve/);
                    assert.equal(await page.locator('.dot').count(), 5);
                    assert.equal(await page.locator('.whisker.horizontal').count(), 5);
                    assert.match(await page.textContent('#readingInfo'), /200\.00 V.*200\.20 V/);
                    const matrix = await load('covariance');
                    assert.ok(matrix.match && matrix.ts.xsd && matrix.rs.xsd);
                    await page.click('[data-tab=measurements]');
                    assert.equal(await page.locator('.heatCell').count(), 4);
                    await page.click('[data-cell="0-1"]');
                    assert.match(await page.innerText('#pairInfo'), /0\.000001/);
                    await page.click('#correlation');
                    assert.match(await page.innerText('#pairInfo'), /0\.166667/);
                }
            }
            const publicPath = JSON.parse(readFileSync('tests/authority.json', 'utf8'));
            const publicOnly = await upload(publicPath.xml);
            assert.ok(publicOnly.ts.signature && !publicOnly.authenticated);
            await page.click('[data-tab=trust]');
            assert.match(await page.innerText('#signerDetails'), /DCC Lab/);
            await page.selectOption('#trustMode', 'ca');
            const pem = (der) => '-----BEGIN CERTIFICATE-----\n' + der + '\n-----END CERTIFICATE-----';
            await page.fill('#anchors', pem(publicPath.wrong));
            await page.fill('#trustTime', '2027-01-01T00:00');
            await page.click('#apply');
            const denied = await done();
            assert.ok(denied.match && denied.rs.signature && !denied.ts.trust && !denied.valid);
            await page.click('[data-tab=trust]');
            await page.fill('#anchors', pem(publicPath.root));
            assert.ok(await page.isDisabled('#report'));
            await page.click('#apply');
            const accepted = await done();
            assert.ok(accepted.match && accepted.valid && accepted.authenticated);
            assert.ok(!JSON.stringify(accepted).includes(publicPath.root));
            await page.click('[data-tab=trust]');
            assert.equal(await page.locator('.pathList li').count(), 3);
            assert.match(await page.innerText('#signerDetails'), /Trusted path/);
            await page.fill('#trustTime', '2041-01-01T00:00');
            await page.click('#apply');
            const expired = await done();
            assert.ok(!expired.authenticated && expired.ts.signers[0].path.status === 'time');
            await page.click('#clear');
            assert.equal(await page.inputValue('#anchors'), '');
            await page.click('[data-tab=measurements]');
            await page.selectOption('#examples', 'analysis');
            const plot = await done();
            assert.ok(plot.valid && plot.match && plot.convertible);
            assert.ok(!('plots' in plot));
            await page.waitForSelector('#graph .dot');
            assert.equal(await page.locator('#graph .dot').count(), 7);
            assert.equal(await page.locator('#graph .whisker').count(), 7);
            assert.match(await page.textContent('#readingInfo'), /1\.500 V.*0\.270 mV.*0\.240, 0\.300/);
            await page.click('[data-point="4"]');
            assert.match(await page.textContent('#readingInfo'), /0\.400 mV.*0\.355, 0\.438/);
            await page.click('#zoomIn');
            assert.equal(await page.locator('.dot').count(), 4);
            await page.click('#resetPlot');
            await page.uncheck('#intervals');
            assert.equal(await page.locator('.whisker').count(), 0);
            await page.press('#pointIndex', 'ArrowLeft');
            assert.match(await page.textContent('#readingInfo'), /1\.500 V/);
            await page.click('#readingInfo button:not(#explorePoint)');
            assert.match(await page.innerText('#selection'), /-0\.200 -0\.100/);
            assert.equal(await page.locator('.heatCell').count(), 25);
            await page.click('[data-cell="0-2"]');
            assert.match(await page.innerText('#pairInfo'), /-0\.047 mV²/);
            await page.click('#correlation');
            assert.match(await page.innerText('#pairInfo'), /-0\.121/);
            await page.click('#pairInfo button');
            assert.match(await page.innerText('#selection'), /-0\.047 0\.035 0\.412/);
            await page.selectOption('#measureY', '2');
            assert.equal(await page.locator('#measureX').count(), 0);
            assert.equal(await page.locator('.dot').count(), 5);
            await page.selectOption('#measureY', '0');
            await page.selectOption('#measureX', '1');
            assert.match(await page.innerText('.chartPanel h3'), /Calibration curve/);
            const calculated = async () => {
                await page.waitForSelector('#labAgreement, #labOutput [role=alert]', { timeout: 75000 });
                assert.equal(
                    await page.locator('#labAgreement.agree').count(),
                    1,
                    await page.innerText('#labOutput'),
                );
            };
            await page.click('[data-tab=lab]');
            await calculated();
            const counts = await page
                .locator('#distribution .bin')
                .evaluateAll((nodes) => nodes.map((n) => Number(n.dataset.count)));
            assert.equal(counts.length, 40);
            assert.equal(
                counts.reduce((x, y) => x + y),
                1000,
            );
            assert.match(await page.innerText('.labSummary'), /0\.4472136/);
            assert.match(await page.innerText('.labSummary'), /0\.4516601/);
            assert.equal(await page.getAttribute('#labDecision', 'data-status'), 'pass');
            await page.fill('#lab-value', '801.80');
            assert.equal(await page.locator('#labDecision').count(), 0);
            await page.selectOption('#lab-rule', 'nonBinary');
            await page.fill('#rho-0-1', '0,5');
            await page.selectOption('#lab-interval', 'shortest');
            await page.click('#calculate');
            await calculated();
            assert.equal(await page.getAttribute('#labDecision', 'data-status'), 'conditionalPass');
            assert.match(await page.innerText('.labSummary'), /0\.5291503/);
            await page.fill('#lab-guard', '2');
            await page.click('#calculate');
            assert.match(await page.innerText('#labOutput [role=alert]'), /no acceptance range/);
            assert.equal(await page.locator('#labDecision').count(), 0);
            await page.click('#addPart');
            assert.equal(await page.locator('.labCorrelations input').count(), 3);
            await page.locator('.removePart').last().click();
            assert.equal(await page.inputValue('#rho-0-1'), '0.5');
            await page.click('[data-tab=measurements]');
            await page.click('[data-point="3"]');
            await page.click('#explorePoint');
            assert.equal(await page.inputValue('#lab-value'), '0.270');
            assert.equal(await page.inputValue('#part-0-u'), '0.015');
            assert.equal(await page.inputValue('#lab-lower'), '');
            assert.equal(await page.inputValue('#lab-upper'), '');
            await page.click('#calculate');
            await calculated();
            assert.equal(await page.locator('#labDecision').count(), 0);
            assert.deepEqual(await done(), plot);
            const analysis = readFileSync('dist/analysis.xml', 'utf8');
            const invalid = await upload(analysis.replace('0.021', '0.111'));
            assert.ok(!invalid.valid && invalid.ts.findings.some((f) => f.id === 'COV-SYMMETRY'));
            await page.click('[data-tab=measurements]');
            assert.match(await page.innerText('.plotStatus'), /Invalid/);
            await page.click('#correlation');
            assert.match(await page.innerText('#pairInfo'), /Undefined/);
            const encoded = rs.encodeMcbor(analysis);
            const demoKey = new rs.Signer('ed25519');
            const cose = demoKey.signCose(encoded, new Uint8Array());
            demoKey.free();
            for (const payload of [encoded, cose]) {
                const r = await upload(payload, 'analysis.cbor');
                assert.ok(r.valid && r.match);
                await page.click('[data-tab=measurements]');
                assert.equal(await page.locator('.heatCell').count(), 25);
                assert.equal(await page.locator('.dot').count(), 7);
                await page.click('#readingInfo button:not(#explorePoint)');
                assert.match(await page.innerText('#selection'), /-0\.200 -0\.100/);
            }
            await page.selectOption('#examples', 'decimal');

            const decimal = await done();
            assert.ok(decimal.match && !decimal.valid);
            assert.ok(await page.isVisible('#comparison'));
            const broken = await upload(input.replace('800.00', '800,00'));
            assert.equal(await page.locator('.heatCell,.dot').count(), 0);
            assert.equal(broken.ts.xsd, false);
            assert.equal(broken.rs.xsd, false);
            assert.equal(broken.valid, false);
            assert.equal(broken.match, true);
            assert.ok(broken.comparison.diagnostics.some((d) => d.key === 'xsd' && !d.same));
            await page.click('[data-tab=comparison]');
            await page.selectOption('#scope', 'diagnostics');
            await page.check('#differences');
            const diagnostic = page
                .locator('.diffTable tr[data-status=changed]')
                .filter({ hasText: 'XML Schema' });
            assert.equal(await diagnostic.locator('td button').count(), 2);
            for (const link of await diagnostic.locator('td button').all()) {
                await link.click();
                assert.match(await selectedNode(), /si:value/);
                assert.equal(await page.innerText('#selection .value'), '800,00');
            }
            const many = '<data>' + '<v>1</v>'.repeat(1400) + '<v>needle</v></data>';
            await upload(many);
            await page.click('#treeMode');
            await page.fill('#query', 'needle');
            assert.match(await selectedNode(), /needle/);
            assert.ok((await page.locator('#tree [role=treeitem]').count()) < 60);
            await page.press('#tree', 'Home');
            assert.match(await selectedNode(), /data/);
            await page.press('#tree', 'End');
            assert.match(await selectedNode(), /needle/);
            await page.click('#collapse');
            assert.equal(await page.locator('#tree [role=treeitem]').count(), 1);
            const aliases = input
                .replaceAll('dcc:', 'lab:')
                .replace('xmlns:dcc', 'xmlns:lab')
                .replace('refId="meter"', 'refId="missing"')
                .replace(/\r?\n/g, '\r\n');
            const unresolved = await upload(aliases);
            assert.equal(unresolved.valid, false);
            await page
                .locator('#findings article')
                .filter({ hasText: 'REF-UNKNOWN' })
                .locator('button')
                .click();
            assert.match(await selectedNode(), /@refId/);
            assert.match(await page.innerText('#selection .trail'), /lab:quantity/);
            await page.locator('#selection button').last().click();
            assert.equal(await selectedSource(), 'refId');
            const literal = '&lt;img src=&quot;https://example.invalid/x&quot;&gt;';
            await upload(input.replace('Digital multimeter', literal));
            await page.click('#treeMode');
            await page.fill('#query', 'example.invalid');
            assert.equal(await page.innerText('#selection .value'), '<img src="https://example.invalid/x">');
            assert.equal(await page.locator('#explorer img').count(), 0);
            await page.click('#sourceMode');
            await page.fill('#source', '<invalid>');
            assert.ok(await page.isDisabled('#treeMode'));
            assert.equal(await page.locator('#tree [role=treeitem]').count(), 0);
            assert.equal(await page.locator('.diffTable').count(), 0);
            await page.click('#run');
            assert.equal((await done()).valid, false);
            assert.ok(await page.isDisabled('#treeMode'));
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
            await page.click('#treeMode');
            await page.fill('#query', '800.00');
            assert.match(await page.innerText('#selection'), /Dekodiertes XML/);
            await page.click('[data-tab=comparison]');
            assert.equal(await page.innerText('[data-tab=comparison]'), 'Vergleich');
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            await page.selectOption('#examples', 'analysis');
            assert.ok((await done()).valid);
            await page.click('#correlation');
            assert.match(await page.innerText('#pairInfo'), /Paar.*0\.240281/);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            await page.click('[data-tab=lab]');
            await calculated();
            assert.equal(await page.innerText('#labDecision'), 'Bestanden');
            await page.selectOption('#lab-guardType', 'expanded');
            await page.fill('#lab-guard', '1');
            await page.fill('#lab-value', '801,50');
            await page.click('#calculateBelow');
            await calculated();
            assert.equal(await page.innerText('#labDecision'), 'Nicht bestanden');
            assert.match(await page.innerText('.zoneLegend'), /Schutzband 0\.8944272 V/);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            assert.deepEqual(errors, []);
            console.log(
                engine.name(),
                browser.version(),
                'passed GUM, Monte Carlo, decisions, plots, matrices, tree, comparison, examples, uploads, downloads, trust, mutations, language and mobile checks',
            );
        } finally {
            await browser.close();
        }
    }
} finally {
    server.close();
}
