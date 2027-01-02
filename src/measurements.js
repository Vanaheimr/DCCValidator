import { bounds, compare, correlation, decimal } from './decimal.js';
import { locations } from './document.js';

const SI = 'https://ptb.de/si',
    DCC = 'https://ptb.de/dcc';
const maxPoints = 10000,
    maxCells = 4096,
    maxSeries = 200,
    maxMatrices = 32;
const base = (name) => name.replace(/XMLList$/, '');
const wrappers =
    /^(?:listMeasurementUncertaintyUnivariate|listUnivariateUnc|measurementUncertaintyUnivariate|measurementUncertaintyUnivaraite)$/;
const kinds = /^(standardMU|expandedMU|coverageIntervalMU|expandedUnc|coverageInterval)$/;

// Project only quantities under DCC measurement results. Ordinal references
// point into the very same tree as the findings, even for alternative prefixes.
export function measurements(tree, report, full = new Map()) {
    const { nodes } = tree;
    const series = [],
        matrices = [];
    let partial = tree.truncated,
        remaining = maxPoints,
        cells = maxCells;
    const is = (i, local, ns = SI) =>
        nodes[i]?.namespace === ns && !nodes[i].attribute && base(nodes[i].local) === local;
    const children = (i) => nodes[i]?.children || [];
    const child = (i, key, ns = SI) => children(i).find((j) => is(j, key, ns));
    const text = (i) => (full.get(i) ?? nodes[i]?.text ?? '').trim();
    const cache = new Map();
    function tokens(i) {
        if (i === undefined) return [];
        if (!cache.has(i)) {
            const raw = text(i);
            cache.set(i, raw ? raw.split(/\s+/, maxPoints + 1) : []);
        }
        return cache.get(i);
    }
    function field(i, key, k = 0, size = 1) {
        const a = tokens(child(i, key));
        if (!a.length) return '';
        if (a.length !== 1 && a.length !== size) {
            partial = true;
            return '';
        }
        const token = a[a.length === 1 ? 0 : k] || '';
        if (token.length > 256) {
            partial = true;
            return '';
        }
        return token;
    }
    function interval(id, k, size, raw) {
        if (id === undefined) return null;
        const kind = base(nodes[id].local);
        const get = (key) => field(id, key, k, size);
        const limits = kind.startsWith('coverageInterval');
        const magnitude = get(
            kind === 'standardMU'
                ? 'valueStandardMU'
                : kind === 'expandedUnc'
                  ? 'uncertainty'
                  : 'valueExpandedMU',
        );
        const pair = limits ? [get('intervalMin'), get('intervalMax')] : bounds(raw, magnitude);
        if (
            !pair ||
            pair.some((v) => v.length > 116) ||
            !decimal(pair[0]) ||
            !decimal(pair[1]) ||
            compare(...pair) > 0n
        ) {
            partial = true;
            return null;
        }
        return {
            low: pair[0],
            high: pair[1],
            kind,
            standard: limits ? get(kind === 'coverageInterval' ? 'standardUnc' : 'valueStandardMU') : '',
            magnitude: limits ? '' : magnitude,
            k: get('coverageFactor'),
            p: get('coverageProbability'),
        };
    }
    function uncertainty(i) {
        for (const j of children(i)) {
            const n = nodes[j];
            if (n.namespace !== SI || n.attribute) continue;
            if (kinds.test(base(n.local))) return j;
            if (wrappers.test(base(n.local)))
                return children(j).find((k) => nodes[k].namespace === SI && kinds.test(base(nodes[k].local)));
        }
    }
    function readSeries(id, label) {
        const owner = nodes[id].parent;
        const roles = is(owner, 'quantity', DCC)
            ? text(
                  children(owner).find(
                      (i) => nodes[i].attribute && !nodes[i].namespace && nodes[i].local === 'refType',
                  ),
              ).split(/\s+/)
            : [];
        const container = nodes[owner]?.parent;
        if (!remaining || series.length >= maxSeries) {
            partial = true;
            return;
        }
        const complex = base(nodes[id].local).startsWith('complex');
        const list = is(id, complex ? 'complexList' : 'realList');
        const compact = nodes[id].local.endsWith('XMLList');
        const rows =
            list && !compact ? children(id).filter((j) => is(j, complex ? 'complex' : 'real')) : [id];
        const shared = uncertainty(id);
        const unit = field(id, 'listUnit');
        const groups = new Map();
        let ordinal = 0,
            incomplete = false;
        for (const row of rows) {
            const polar = complex && child(row, 'valuePhase') !== undefined;
            const source = child(row, !complex ? 'value' : polar ? 'valueMagnitude' : 'valueReal');
            const second = complex ? child(row, polar ? 'valuePhase' : 'valueImag') : undefined;
            const vals = tokens(source);
            const size = vals.length;
            const unc = row === id ? shared : (uncertainty(row) ?? shared);
            for (let k = 0; k < size; k++) {
                ++ordinal;
                if (!remaining) {
                    incomplete = partial = true;
                    break;
                }
                remaining--;
                const raw = vals[k],
                    other = tokens(second)[k];
                const u = field(row, 'unit', k, size) || unit;
                const phase = polar ? field(row, 'unitPhase', k, size) || field(id, 'listUnitPhase') : '';
                if (
                    raw.length > 56 ||
                    other?.length > 56 ||
                    !decimal(raw) ||
                    !u ||
                    (complex && (!decimal(other) || (polar && !phase)))
                ) {
                    partial = true;
                    continue;
                }
                const key = JSON.stringify([u, phase]);
                if (!groups.has(key)) {
                    if (series.length === maxSeries) {
                        partial = true;
                        return;
                    }
                    const s = {
                        label,
                        roles,
                        container,
                        unit: polar ? phase : u,
                        component: complex ? (polar ? 'polar' : 'cartesian') : null,
                        xUnit: u,
                        points: [],
                        id,
                    };
                    groups.set(key, s);
                    series.push(s);
                }
                groups.get(key).points.push({
                    ordinal,
                    raw: complex ? other : raw,
                    x: complex ? raw : null,
                    node: complex ? second : source,
                    interval: interval(unc, k, size, raw),
                });
            }
            if (!remaining && row !== rows.at(-1)) {
                incomplete = partial = true;
                break;
            }
        }
        for (const group of groups.values())
            group.complete =
                !incomplete && !tree.truncated && group.points.length === ordinal && groups.size === 1;
    }

    const markers = new Map();
    let unresolved = false;
    const { paths } = locations(nodes, report);
    for (const engine of ['ts', 'rs']) {
        for (const f of report[engine].findings) {
            if (!f.id.startsWith('COV-')) continue;
            const id = paths.get(f.location);
            if (id === undefined) {
                unresolved = true;
                continue;
            }
            if (!markers.has(id)) markers.set(id, { ts: [], rs: [] });
            markers.get(id)[engine].push(f.id);
        }
    }
    function readMatrix(id, label) {
        const columns = children(id).filter((j) => is(j, 'column'));
        const n = columns.length;
        if (!n || n * n > cells || matrices.length === maxMatrices) {
            partial = true;
            return;
        }
        const cols = [];
        for (const col of columns) {
            const values = [];
            for (const cell of children(col).filter((j) => is(j, 'covariance'))) {
                const node = child(cell, 'value');
                const raw = tokens(node);
                if (values.length + raw.length > n) {
                    partial = true;
                    return;
                }
                for (let k = 0; k < raw.length; k++) {
                    values.push({ raw: raw[k], unit: field(cell, 'unit', k, raw.length), node });
                }
            }
            if (values.length !== n) {
                partial = true;
                return;
            }
            cols.push(values);
        }
        cells -= n * n;
        const flags = markers.get(id) || { ts: [], rs: [] };
        const checked =
            !tree.truncated &&
            !unresolved &&
            [report.ts, report.rs].every(
                (r) => typeof r.rules === 'boolean' && !r.errorStages?.includes('rules'),
            );
        const issues = [...flags.ts, ...flags.rs];
        const bad = issues.some((issue) => issue !== 'COV-PSD-UNKNOWN');
        const status = bad ? 'invalid' : !checked || issues.length ? 'unknown' : 'ok';
        for (let c = 0; c < n; c++)
            for (let r = 0; r < n; r++) {
                const item = cols[c][r];
                item.rho = status === 'ok' ? correlation(item, cols[c][c], cols[r][r]) : null;
            }
        matrices.push({ id, label, cols, status, flags });
    }
    function visit(id, inside, label) {
        const n = nodes[id];
        if (n.attribute || (n.namespace !== DCC && n.namespace !== SI) || is(id, 'xml', DCC)) return;
        if (is(id, 'measurementResults', DCC)) inside = true;
        if (inside) {
            if (is(id, 'result', DCC) || is(id, 'quantity', DCC)) {
                label = text(child(child(id, 'name', DCC), 'content', DCC)).slice(0, 100) || label;
            }
            if (n.namespace === SI) {
                const kind = base(n.local);
                if (/^(real|realList|complex|complexList)$/.test(kind) && !is(n.parent, kind + 'List')) {
                    readSeries(id, text(child(id, 'label')).slice(0, 100) || label);
                }
                if (kind === 'covarianceMatrix') readMatrix(id, label);
            }
        }
        for (const j of children(id)) visit(j, inside, label);
    }
    if (nodes.length) visit(0, false, '');
    // Only suggest an unambiguous in-table pairing. Other associations
    // require explicit selection of both axes.
    for (const s of series) {
        if (!s.complete || s.component || s.points.length < 2 || !s.roles.includes('basic_measuredValue'))
            continue;
        const peers = series.filter(
            (p) =>
                p !== s &&
                p.container === s.container &&
                p.roles.includes('basic_referenceValue') &&
                p.complete &&
                !p.component &&
                p.unit === s.unit &&
                p.points.length === s.points.length,
        );
        if (peers.length === 1) s.reference = series.indexOf(peers[0]);
    }
    return { series, matrices, partial };
}
