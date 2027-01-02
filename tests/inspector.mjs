import assert from 'node:assert/strict';
import test from 'node:test';
import { parseXml } from '@vanaheimr/dcc';
import { compare, pairFindings } from '../src/comparison.js';
import { indexDocument, locations } from '../src/document.js';

const finding = (id, location = '/x', message = 'text', role = 'error') => ({ id, location, message, role });
const result = () => ({
    row: {
        format: true,
        xsd: true,
        rules: true,
        signature: true,
        trust: null,
        algorithms: ['ed25519'],
        findings: [],
        errors: [],
        errorStages: [],
    },
    xml: 'test',
    canonical: 'canon',
    bytes: new Uint8Array([0, 1, 2]),
});

test('match exact duplicates before changed details, preserve extra and moved findings', () => {
    const a = finding('A'),
        b = finding('B');
    const changed = finding('A', '/x', 'different');
    assert.deepEqual(pairFindings([a, a, b], [changed, b, a]), [
        { ts: 0, rs: 2, status: 'same' },
        { ts: 1, rs: 0, status: 'changed' },
        { ts: 2, rs: 1, status: 'same' },
    ]);
    assert.deepEqual(pairFindings([a, a], [a, finding('A', '/y')]), [
        { ts: 0, rs: 0, status: 'same' },
        { ts: 1, rs: null, status: 'ts' },
        { ts: null, rs: 1, status: 'rs' },
    ]);
    assert.equal(pairFindings([a], [{ ...a, role: 'warning' }])[0].status, 'changed');
});

test('report offsets and missing output without including certificate contents', () => {
    const ts = result(),
        rs = result();
    assert.equal(compare(ts, rs).differences, 0);
    rs.xml = 'test!';
    rs.canonical = 'CANON';
    rs.bytes[2] = 9;
    rs.row.algorithms.push('p256');
    rs.row.trust = false;
    rs.row.findings.push(finding('B'));
    const comparison = compare(ts, rs);
    assert.equal(comparison.differences, 6);
    assert.deepEqual(
        comparison.checks.filter((c) => c.offset != null).map((c) => c.offset),
        [4, 0, 2],
    );
    assert.ok(!JSON.stringify(comparison).includes('CANON'));
    delete rs.bytes;
    assert.deepEqual(compare(ts, rs).checks.at(-1), {
        key: 'bytes',
        same: false,
        ts: 3,
        rs: null,
        offset: null,
    });
});

test('diagnostic text and export notes do not override the comparison of verdicts', () => {
    const ts = result(),
        rs = result();
    ts.row.errors = ['bad number'];
    rs.row.errors = ['invalid double'];
    ts.row.errorStages = rs.row.errorStages = ['xsd'];
    ts.row.exportError = 'cannot export';
    ts.row.xsd = rs.row.xsd = false;
    const c = compare(ts, rs);
    assert.equal(c.differences, 0);
    assert.deepEqual(
        c.diagnostics.map(({ key, same }) => [key, same]),
        [
            ['xsd', false],
            ['export', false],
        ],
    );
});

test('resolve expanded names, occurrence, attributes and source positions independently of prefixes', () => {
    const root = parseXml(
        '<a xmlns="urn:x" xmlns:z="urn:x"><b/><b xmlns="urn:y"/>\r\n<z:b id="v">1.00</z:b></a>',
    ).root;
    const { nodes, truncated } = indexDocument(root);
    assert.equal(truncated, false);
    const path = '/Q{urn:x}a[1]/Q{urn:x}b[2]';
    const msg = 'XSD: ' + path + ' [rule] invalid';
    const row = { findings: [finding('A', path + '/@Q{}id')], errors: [msg] };
    const { paths, diagnostic } = locations(nodes, { ts: row, rs: row });
    assert.equal(nodes[paths.get(path + '/@Q{}id')].text, 'v');
    assert.equal(nodes[diagnostic(msg)].text, '1.00');
    assert.equal(diagnostic('Line 2, Pos 1: error'), diagnostic(msg));
    assert.equal(diagnostic('Line 2, Pos 2: error'), undefined);
    assert.equal(diagnostic('No location'), undefined);
});

test('bound interactive previews without changing source values or inventing nodes', () => {
    const xml = '<a><b>' + '9'.repeat(5000) + '</b>' + '<v/>'.repeat(25000) + '</a>';
    const root = parseXml(xml).root;
    const { nodes, truncated } = indexDocument(root);
    assert.equal(nodes.length, 25000);
    assert.equal(truncated, true);
    assert.equal(nodes[1].shortened, true);
    assert.equal(nodes[1].text.length, 4096);
    assert.equal(root.children[0].children[0].value.length, 5000);
});
