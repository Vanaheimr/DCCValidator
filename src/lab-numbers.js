import { decimal, format, scaled } from './decimal.js';

// Decimal arithmetic for coordinates, signed sensitivities and limits.
// No intermediate rounding of an estimate or decision boundary.
function parts(raw) {
    const d = decimal(raw, 512);
    if (!d) throw Error('number');
    return d;
}
export function plus(x, y) {
    const a = parts(x),
        b = parts(y);
    const s = Math.max(a.scale, b.scale);
    return format(scaled(a, s) + scaled(b, s), s);
}
export function times(x, y) {
    const a = parts(x),
        b = parts(y);
    return format(a.n * b.n, a.scale + b.scale);
}
export function rounded(raw, digits = 6) {
    const { n, scale } = parts(raw);
    if (!n) return '0';
    const value = n < 0n ? -n : n;
    const shift = Math.max(0, value.toString().length - digits);
    const div = 10n ** BigInt(shift);
    const result = ((value + div / 2n) / div) * div;
    return format(n < 0n ? -result : result, scale)
        .replace(/(\.\d*?)0+$/, '$1')
        .replace(/\.$/, '');
}
export function standardFromExpanded(u, k) {
    const a = decimal(u),
        b = decimal(k);
    if (!a || !b || b.n <= 0n || a.n < 0n) return '';
    const divisor = b.n * 10n ** BigInt(a.scale);
    const value = a.n * 10n ** BigInt(18 + b.scale);
    if (value % divisor) return '';
    const exact = format(value / divisor, 18)
        .replace(/(\.\d*?)0+$/, '$1')
        .replace(/\.$/, '');
    return exact.length <= 40 ? exact : '';
}
export function histogram(values, size = 40) {
    const a = values.map(parts);
    const scale = a.reduce((s, d) => Math.max(s, d.scale), 0);
    const xs = a.map((d) => scaled(d, scale));
    let min = xs[0],
        max = min;
    for (const v of xs) {
        if (v < min) min = v;
        if (v > max) max = v;
    }
    const bins = Array(size).fill(0);
    for (const v of xs) {
        const index =
            max === min
                ? Math.floor(size / 2)
                : Math.min(size - 1, Number(((v - min) * BigInt(size)) / (max - min)));
        bins[index]++;
    }
    return { min: format(min, scale), max: format(max, scale), bins };
}
