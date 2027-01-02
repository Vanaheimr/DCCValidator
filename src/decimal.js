// Exact fixed point for the plot. Only bounded, dimensionless pixel coordinates
// and color levels are converted to Number. The UI retains the source lexemes.
export function decimal(value, limit = 128) {
    if (!value || value.length > limit || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return null;
    const dot = value.indexOf('.');
    return { n: BigInt(value.replace('.', '')), scale: dot < 0 ? 0 : value.length - dot - 1 };
}
export function scaled(d, scale) {
    return d.n * 10n ** BigInt(scale - d.scale);
}
export function format(n, scale) {
    const digits = (n < 0n ? -n : n).toString().padStart(scale + 1, '0');
    return (n < 0n ? '-' : '') + (scale ? digits.slice(0, -scale) + '.' + digits.slice(-scale) : digits);
}
export function bounds(raw, width, limit = 128) {
    const d = decimal(raw, limit),
        u = decimal(width, limit);
    if (!d || !u || u.n < 0n) return null;
    const s = Math.max(d.scale, u.scale);
    return [format(scaled(d, s) - scaled(u, s), s), format(scaled(d, s) + scaled(u, s), s)];
}
export function compare(x, y) {
    const a = decimal(x),
        b = decimal(y);
    if (!a || !b) return null;
    const s = Math.max(a.scale, b.scale);
    return scaled(a, s) - scaled(b, s);
}

// Round Cij / sqrt(Cii Cjj) to six decimal places by comparing
// squared integers to the exact midpoint. Zero variance is undefined.
export function correlation(cell, a, b) {
    if (!cell || !a || !b || !cell.unit || a.unit !== cell.unit || b.unit !== cell.unit) return null;
    const x = decimal(cell.raw),
        y = decimal(a.raw),
        z = decimal(b.raw);
    if (!x || !y || !z || y.n <= 0n || z.n <= 0n) return null;
    const top = x.n * x.n * 10n ** BigInt(y.scale + z.scale);
    const bottom = y.n * z.n * 10n ** BigInt(2 * x.scale);
    if (top > bottom) return null;
    let lo = 0n,
        hi = 1000000n;
    while (lo < hi) {
        const mid = (lo + hi) / 2n;
        if ((2n * mid + 1n) ** 2n * bottom <= 4000000000000n * top) lo = mid + 1n;
        else hi = mid;
    }
    return format(x.n < 0n ? -lo : lo, 6).replace(/\.?0+$/, '');
}

export function axis(values, nice = false) {
    const ds = values.map((v) => decimal(v));
    const scale = ds.reduce((m, d) => Math.max(m, d.scale), 0);
    const ns = ds.map((d) => scaled(d, scale));
    let min = ns[0],
        max = ns[0];
    for (const n of ns) {
        if (n < min) min = n;
        if (n > max) max = n;
    }
    let divisions;
    if (nice && max > min) {
        // Use a 1, 2, 5 grid in integer space, including for negative offsets.
        const target = (max - min + 7n) / 8n;
        const decade = 10n ** BigInt(target.toString().length - 1);
        const step = [1n, 2n, 5n, 10n].map((n) => n * decade).find((n) => n >= target);
        min = ((min < 0n ? min - step + 1n : min) / step) * step;
        max = ((max > 0n ? max + step - 1n : max) / step) * step;
        divisions = Number((max - min) / step);
    }
    const span = max - min;
    return {
        position(raw) {
            return span
                ? Number(((scaled(decimal(raw, 270), scale + 3) - min * 1000n) * 1000n) / span) / 1000000
                : 0.5;
        },
        tick(i, count) {
            // Powers of ten and divisors of 1000 give exact display ticks.
            return format(min * 1000n + (span * BigInt(i) * 1000n) / BigInt(count), scale + 3)
                .replace(/(\.\d*?)0+$/, '$1')
                .replace(/\.$/, '');
        },
        flat: span === 0n,
        divisions,
    };
}
