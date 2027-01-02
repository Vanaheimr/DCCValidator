import {
    DCCGum,
    DCCConformity,
    DCCDecisionRule,
    DSIReal,
    DCCMonteCarlo as mc,
    DSICovarianceMatrix,
    formatPositionalDecimal as fmt,
} from '@vanaheimr/dcc';
import { compare, decimal } from './decimal.js';
import { plus, times, histogram, rounded } from './lab-numbers.js';

function check(ok, code) {
    if (!ok) throw Error(code);
}
function number(text) {
    const value = typeof text === 'string' && decimal(text, 40);
    check(value && value.scale <= 18 && value.n.toString().length <= 28, 'number');
    return text;
}
export function normalize(input) {
    const { unit, components, rho, rule, guardType, interval, probability, seed, trials } = input;
    const value = number(input.value),
        k = number(input.k);
    check(typeof unit === 'string' && unit.length > 0 && unit.length <= 256, 'unit');
    check(compare(k, '0') > 0, 'factor');
    check(components.length >= 1 && components.length <= 6, 'components');
    const uncertainties = components.map((x) => number(x.u));
    check(
        uncertainties.every((u) => compare(u, '0') >= 0),
        'uncertainty',
    );
    const sensitivities = components.map((x) => number(x.c));
    const correlations = components.map((_, i) =>
        components.map((_, j) => {
            if (i === j) return '1';
            const r = number(rho[Math.min(i, j) + '-' + Math.max(i, j)]);
            check(compare(r, '-1') >= 0 && compare(r, '1') <= 0, 'correlation');
            return r;
        }),
    );
    check(
        ['binary', 'nonBinary', 'passOnly', 'failOnly'].includes(rule) &&
            ['fixed', 'expanded'].includes(guardType),
        'rule',
    );
    const tolerance =
        input.lower === '' && input.upper === ''
            ? null
            : { lower: number(input.lower), upper: number(input.upper) };
    if (tolerance) check(compare(tolerance.lower, tolerance.upper) < 0, 'limits');
    const guard = number(input.guard);
    check(compare(guard, '0') >= 0, 'guard');
    check(
        ['0.90', '0.95', '0.99'].includes(probability) && ['symmetric', 'shortest'].includes(interval),
        'coverage',
    );
    check([1000, 5000, 10000].includes(trials) && /^\d{1,10}$/.test(seed), 'sampling');
    return {
        value,
        unit,
        k,
        uncertainties,
        sensitivities,
        correlations,
        rule,
        guardType,
        tolerance,
        guard,
        seed,
        trials,
        interval,
        probability,
    };
}

export function classify(p, expanded, rs) {
    const { unit, value, tolerance, guardType, guard, rule: mode } = p;
    if (!tolerance) return null;
    // Both decision APIs receive the same declared reporting precision.
    // Retain full precision for the budget and for fixed limits.
    const reported = rounded(expanded, 12);
    const w = guardType === 'expanded' ? times(guard, reported) : guard;
    const lo = plus(tolerance.lower, w),
        hi = plus(tolerance.upper, times('-1', w));
    check(decimal(plus(hi, times('-1', lo)), 512)?.n > 0n, 'width');
    const status = rs
        ? rs.decide(
              JSON.stringify({
                  unit,
                  tolerance,
                  mode,
                  ...(guardType === 'expanded' ? { multiplier: guard } : { guard }),
              }),
              value,
              unit,
              guardType === 'expanded' ? reported : undefined,
          )
        : new DCCDecisionRule(DCCConformity.guarded(tolerance, w), unit, mode).decide(
              new DSIReal({ value, unit }),
          );
    return { status, w, lo, hi };
}

function gum(p, rs) {
    const { uncertainties, correlations, sensitivities, k } = p;
    if (rs) {
        const { budget: b } = JSON.parse(
            rs.propagateGum(
                JSON.stringify({ uncertainties, correlations, jacobian: [sensitivities], k, budget: {} }),
            ),
        );
        return {
            variance: b.variance,
            u: b.standard,
            U: b.expanded,
            shares: b.inputs.map((x) => x.allocated),
        };
    }
    const b = DCCGum.fromCorrelations(uncertainties, correlations).budget(sensitivities, k);
    return {
        variance: fmt(b.result.variance),
        u: fmt(b.result.standardUncertainty),
        U: fmt(b.result.expandedUncertainty),
        shares: b.inputs.map((x) => fmt(x.allocatedVariance)),
    };
}

function simulate(p, rs) {
    const { trials, interval, probability, uncertainties, sensitivities, correlations, value } = p;
    const seed = BigInt(p.seed),
        options = { trials, interval, probability };
    const covariance = correlations.map((row, i) =>
        row.map((r, j) => times(times(uncertainties[i], uncertainties[j]), r)),
    );
    const means = uncertainties.map(() => '0');
    // Both engines draw their own correlated inputs. Model evaluation is the
    // same exact linear combination of deviations around the nominal value.
    const values = [];
    const evaluate = (xs) => {
        const y = xs.reduce((v, x, i) => plus(v, times(sensitivities[i], x)), value);
        values.push(y);
        return y;
    };
    if (rs) {
        const draw = new rs.MonteCarloGaussian(JSON.stringify(means), JSON.stringify(covariance));
        const sampler = new rs.MonteCarloSampler(seed);
        try {
            const m = JSON.parse(
                rs.monteCarlo(JSON.stringify(options), () => evaluate(JSON.parse(draw.draw(sampler)))),
            );
            return { mean: m.mean, u: m.u, lower: m.lower, upper: m.upper };
        } finally {
            sampler.free();
            draw.free();
        }
    }
    const draw = mc.multivariateNormal(
        means,
        new DSICovarianceMatrix(covariance.map((col) => col.map((value) => ({ value, unit: '\\one' })))),
    );
    const m = mc.propagate((r) => evaluate(draw(r).map(fmt)), { ...options, seed });
    return {
        mean: fmt(m.estimate),
        u: fmt(m.standardUncertainty),
        lower: fmt(m.lower),
        upper: fmt(m.upper),
        histogram: histogram(values),
    };
}

export function calculate(input, rust) {
    const p = normalize(input);
    function run(rs) {
        const g = gum(p, rs);
        const decision = classify(p, g.U, rs);
        return { gum: g, decision, mc: simulate(p, rs) };
    }
    const ts = run(),
        rs = run(rust);
    // Compare decisions exactly. Engines expose different precision for
    // square roots. The agreement label explicitly states the numeric precision.
    const numeric = (r) =>
        [r.gum.u, r.gum.U, ...r.gum.shares, r.mc.mean, r.mc.u, r.mc.lower, r.mc.upper].map((x) =>
            rounded(x, 12),
        );
    const other = numeric(rs);
    const match =
        ts.decision?.status === rs.decision?.status &&
        decimal(plus(ts.gum.variance, times('-1', rs.gum.variance)), 512)?.n === 0n &&
        numeric(ts).every((v, i) => v === other[i]);
    return { ts, rs, match };
}
