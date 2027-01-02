// Pair exact duplicates first so engine traversal order never creates a difference.
// Indexes reference the original, unmodified findings in the downloadable report.
export function pairFindings(left, right) {
    const key = (f) => JSON.stringify([f.id, f.location]);
    const exact = (f) => JSON.stringify([f.id, f.location, f.role, f.message]);
    const rows = left.map((_, ts) => ({ ts, rs: null, status: 'ts' }));
    const used = new Set();
    for (const [identity, status] of [
        [exact, 'same'],
        [key, 'changed'],
    ]) {
        const buckets = new Map();
        for (let i = right.length - 1; i >= 0; i--) {
            if (used.has(i)) continue;
            const id = identity(right[i]);
            if (!buckets.has(id)) buckets.set(id, []);
            buckets.get(id).push(i);
        }
        for (const pair of rows) {
            if (pair.rs !== null) continue;
            const index = buckets.get(identity(left[pair.ts]))?.pop();
            if (index === undefined) continue;
            used.add(index);
            pair.rs = index;
            pair.status = status;
        }
    }
    right.forEach((_, rs) => {
        if (!used.has(rs)) rows.push({ ts: null, rs, status: 'rs' });
    });
    return rows;
}

// The original exact string and byte comparisons remain authoritative.
// Store lengths and the first differing offset, never the payload itself.
function encoding(key, left, right) {
    let offset = null;
    if (left != null && right != null && left !== right) {
        const length = Math.min(left.length, right.length);
        let i = 0;
        while (i < length && left[i] === right[i]) i++;
        if (i !== length || left.length !== right.length) offset = i;
    }
    const ts = left?.length ?? null,
        rs = right?.length ?? null;
    return { key, ts, rs, offset, same: ts === rs && offset === null };
}

export function compare(a, b) {
    const ts = a.row,
        rs = b.row;
    const checks = ['format', 'xsd', 'rules', 'signature', 'trust', 'algorithms'].map((key) => ({
        key,
        ts: ts[key],
        rs: rs[key],
        same: JSON.stringify(ts[key]) === JSON.stringify(rs[key]),
    }));
    if ([ts, rs].some((row) => row.signers?.some((s) => s.path?.certificates.length))) {
        const paths = (row) =>
            JSON.stringify(
                row.signers.map((s) => [
                    s.format,
                    s.valid,
                    s.path?.status,
                    s.path?.binding,
                    s.path?.anchor ?? null,
                    s.path?.certificates.map((c) => c.fingerprint),
                ]),
            );
        const left = paths(ts),
            right = paths(rs);
        checks.push({ key: 'paths', ts: left, rs: right, same: left === right });
    }
    checks.push(
        encoding('xml', a.xml, b.xml),
        encoding('canonical', a.canonical, b.canonical),
        encoding('bytes', a.bytes, b.bytes),
    );
    const findings = pairFindings(ts.findings, rs.findings);
    const differences =
        checks.filter((c) => !c.same).length + findings.filter((f) => f.status !== 'same').length;
    // Provider-specific exception strings are useful for diagnosis but are not verdicts.
    const diagnostics = [];
    for (const stage of ['format', 'xsd', 'rules', 'signature', 'trust', 'export']) {
        const collect = (row) =>
            stage === 'export'
                ? row.exportError
                    ? [row.exportError]
                    : []
                : row.errors.filter((_, i) => row.errorStages[i] === stage);
        const left = collect(ts),
            right = collect(rs);
        if (left.length || right.length)
            diagnostics.push({
                key: stage,
                ts: left,
                rs: right,
                same: JSON.stringify(left) === JSON.stringify(right),
            });
    }
    return { checks, findings, differences, diagnostics };
}
