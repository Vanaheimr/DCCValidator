import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import init, * as rs from '../dist/dcc.js';
import { scenario } from '../src/lab.js';
import { calculate, classify, normalize } from '../src/lab-compute.js';
import { rounded, standardFromExpanded, histogram } from '../src/lab-numbers.js';
await init({ module_or_path: readFileSync('dist/dcc_bg.wasm') });

// Independent Decimal references from DCCConformanceTests vectors.monte_carlo.
// Y = 800 + (0.4 + 0.2 rho) Z1 + 0.2 sqrt(1 - rho^2) Z2, seed 340.
for (const [rho, interval, expected] of [
    ['0', 'symmetric', ['0.2', '800.008493957', '0.451660081819', '799.160701955', '800.972546558']],
    ['0.5', 'shortest', ['0.28', '800.006014562', '0.52988808379', '798.990129274', '801.010474448']],
]) {
    test('GUM variance and Monte Carlo reference with rho ' + rho, () => {
        const s = scenario();
        s.rho['0-1'] = rho;
        s.interval = interval;
        const out = calculate(s, rs);
        assert.equal(out.match, true);
        for (const row of [out.ts, out.rs]) {
            const { mean, u, lower, upper } = row.mc;
            assert.deepEqual(
                [row.gum.variance, mean, u, lower, upper].map((x) => rounded(x, 12)),
                expected,
            );
            assert.equal(row.decision.status, 'pass');
        }
        assert.equal(
            out.ts.mc.histogram.bins.reduce((a, b) => a + b),
            1000,
        );
    });
}
test('Both engines agree at inner, tolerance and outer boundaries on each side', () => {
    for (const [rule, value, expected] of [
        ['binary', '798.20', 'pass'],
        ['binary', '801.8000000000000001', 'fail'],
        ['nonBinary', '797.79', 'fail'],
        ['nonBinary', '797.80', 'conditionalFail'],
        ['nonBinary', '798', 'conditionalPass'],
        ['nonBinary', '798.20', 'conditionalPass'],
        ['nonBinary', '798.21', 'pass'],
        ['nonBinary', '801.8', 'conditionalPass'],
        ['nonBinary', '802.00', 'conditionalPass'],
        ['nonBinary', '802.20', 'conditionalFail'],
        ['nonBinary', '802.21', 'fail'],
        ['passOnly', '803', 'noPass'],
        ['failOnly', '801', 'noFail'],
    ]) {
        const p = normalize({ ...scenario(), value, rule });
        for (const engine of [undefined, rs]) assert.equal(classify(p, '1', engine).status, expected, value);
    }
});
test('Guard from reported GUM U, zero guard and exact large decimal readings', () => {
    for (const engine of [undefined, rs]) {
        const p = normalize({ ...scenario(), guardType: 'expanded', value: '801.9' });
        assert.equal(classify(p, '0.5', engine).status, 'pass');
        assert.equal(classify(p, '1', engine).status, 'fail');
        const edge = normalize({ ...scenario(), guardType: 'expanded', guard: '1', value: '801.105572809' });
        const d = classify(edge, '0.89442719099991587856', engine);
        assert.equal(d.w, '0.894427191');
        assert.equal(d.status, 'pass');
        const q = normalize({
            ...scenario(),
            rule: 'nonBinary',
            guard: '0',
            lower: '9007199254740993',
            upper: '9007199254740994',
            value: '9007199254740994.00',
        });
        assert.equal(classify(q, '1', engine).status, 'pass');
    }
    assert.equal(standardFromExpanded('0.040', '2'), '0.02');
    assert.equal(standardFromExpanded('1', '3'), '');
});
test('A singular covariance can cancel all uncertainty without producing a decision', () => {
    const s = scenario();
    s.components = [
        { u: '1', c: '1' },
        { u: '1', c: '-1' },
    ];
    s.rho['0-1'] = '1';
    s.lower = s.upper = '';
    const r = calculate(s, rs);
    for (const x of [r.ts, r.rs]) {
        assert.equal(rounded(x.gum.u), '0');
        assert.equal(rounded(x.mc.u), '0');
        assert.equal(x.decision, null);
    }
    assert.equal(Math.max(...r.ts.mc.histogram.bins), 1000);
    assert.deepEqual(histogram(['-1', '0', '1'], 2).bins, [1, 2]);
});
test('No result on invalid correlations, ambiguous limits, resource violations or degenerate acceptance', () => {
    const s = scenario();
    for (const bad of [
        { seed: '-2' },
        { trials: 10000000 },
        { lower: '' },
        { upper: '797' },
        { value: 'NaN' },
        { rho: { '0-1': '1.01' } },
        { guard: '-0.1' },
        { k: '0' },
    ]) {
        assert.throws(() => normalize({ ...s, ...bad }));
    }
    assert.throws(() => classify(normalize({ ...s, guard: '2' }), '1', rs), /width/);
    const invalid = {
        ...s,
        components: [...s.components, { u: '1', c: '1' }],
        rho: { '0-1': '0.9', '0-2': '0.9', '1-2': '-0.9' },
    };
    assert.throws(() => calculate(invalid, rs));
});
