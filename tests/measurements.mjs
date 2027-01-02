import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseXml, DCCSchema, DCCSchematron } from '@vanaheimr/dcc';
import { indexDocument } from '../src/document.js';
import { axis, bounds, correlation } from '../src/decimal.js';
import { measurements } from '../src/measurements.js';

const sample = readFileSync('src/analysis.xml', 'utf8');
function project(xml, findings = []) {
    const row = { rules: true, findings, errors: [] };
    const full = new Map();
    const tree = indexDocument(parseXml(xml).root, full);
    return { ...measurements(tree, { ts: row, rs: row }, full), nodes: tree.nodes };
}
const wrap = (body) =>
    '<measurementResults xmlns="https://ptb.de/dcc" xmlns:u="https://ptb.de/si"><quantity>' +
    body +
    '</quantity></measurementResults>';

test('new example has exact reference points, asymmetric limits and column-major covariance', () => {
    assert.ok(DCCSchema.validate(sample).isValid);
    assert.ok(DCCSchematron.validate(sample).isValid);
    const { series, matrices, partial, nodes } = project(
        sample.replaceAll('si:', 'unit:').replace('xmlns:si', 'xmlns:unit'),
    );
    assert.equal(partial, false);
    assert.deepEqual(
        series.map((s) => s.points.length),
        [7, 7, 5],
    );
    assert.equal(series[0].points[0].raw, '-0.200');
    assert.equal(series[1].points[3].raw, '1.500');
    const { low, high, p } = series[0].points[4].interval;
    assert.deepEqual([low, high, p], ['0.355', '0.438', '0.95']);
    const m = matrices[0];
    assert.equal(m.cols[3][2].raw, '0.089');
    assert.equal(m.cols[0][0].rho, '1');
    assert.match(nodes[m.cols[3][2].node].text, /^-0.018 /);
    assert.match(nodes[series[0].points[2].node].text, /0.050/);
});
test('reject invalid matrices for correlation, including unresolved PSD', () => {
    const broken = sample.replace('0.021', '0.111');
    const findings = DCCSchematron.validate(broken).findings;
    assert.ok(findings.some((f) => f.id === 'COV-SYMMETRY'));
    const m = project(broken, findings).matrices[0];
    assert.equal(m.status, 'invalid');
    assert.equal(m.cols[0][1].raw, '0.111');
    assert.equal(m.cols[1][0].raw, '0.021');
    assert.equal(m.cols[0][1].rho, null);
    const unknown = project(sample, [{ id: 'COV-PSD-UNKNOWN', location: '/unknown' }]).matrices[0];
    assert.equal(unknown.status, 'unknown');
    assert.equal(unknown.cols[0][0].rho, null);
});
test('correlation handles units, zero variance, impossible bounds and exact rounding', () => {
    const cell = (raw, unit = 'U') => ({ raw, unit });
    const a = cell('4.00'),
        b = cell('9');
    assert.equal(correlation(cell('-3'), a, b), '-0.5');
    assert.equal(correlation(cell('1'), a, b), '0.166667');
    assert.equal(correlation(cell('6'), a, b), '1');
    assert.equal(correlation(cell('0'), a, b), '0');
    assert.equal(correlation(cell('6.0001'), a, b), null);
    assert.equal(correlation(cell('0'), a, cell('0')), null);
    assert.equal(correlation(cell('1', 'X'), a, b), null);
    assert.equal(correlation(cell('NaN'), a, b), null);
});
test('project exact large values, sub-unit ticks, signed zeros and singleton axes', () => {
    const a = axis(['9007199254740993.00', '9007199254740993.01']);
    assert.equal(a.tick(1, 2), '9007199254740993.005');
    assert.equal(a.position(a.tick(1, 2)), 0.5);
    assert.equal(axis(['-0.00']).position('0'), 0.5);
    assert.deepEqual(bounds('-0.00', '0.125'), ['-0.125', '0.125']);
    assert.deepEqual(bounds('9007199254740993.00', '.01'), ['9007199254740992.99', '9007199254740993.01']);
    assert.equal(bounds('10', '-1'), null);
});
test('shared, per-item and legacy uncertainty, nested lists and non-finite gaps', () => {
    const { series, partial } = project(
        wrap(String.raw`<u:list>
      <u:realList><u:listUnit>\volt</u:listUnit>
      <u:listMeasurementUncertaintyUnivariate><u:standardMU><u:valueStandardMU>0.010</u:valueStandardMU></u:standardMU></u:listMeasurementUncertaintyUnivariate>
      <u:real><u:value>1.200</u:value></u:real><u:real><u:value>2.500</u:value></u:real></u:realList>
      <u:realListXMLList><u:valueXMLList>1.0 2.0 NaN 4.0</u:valueXMLList><u:unitXMLList>\volt</u:unitXMLList>
      <u:expandedUncXMLList><u:uncertaintyXMLList>0.2 0.3 0.4 0.5</u:uncertaintyXMLList><u:coverageFactorXMLList>2</u:coverageFactorXMLList></u:expandedUncXMLList></u:realListXMLList>
      </u:list>`),
    );
    assert.equal(partial, true);
    assert.equal(series[0].points[1].interval.high, '2.510');
    assert.equal(series[1].points[1].interval.low, '1.7');
    assert.equal(series[1].points[2].interval.k, '2');
    assert.equal(series[1].points[2].ordinal, 4);
    assert.equal(series[1].complete, false);
});
test('structured matrices and complex components, with no cross-unit normalization', () => {
    const body =
        '<u:complex><u:valueReal>-2.50</u:valueReal><u:valueImag>1.250</u:valueImag><u:unit>V</u:unit><u:covarianceMatrix>' +
        [
            [4, -3],
            [-3, 9],
        ]
            .map(
                (column) =>
                    '<u:column>' +
                    column
                        .map(
                            (v) =>
                                '<u:covariance><u:value>' +
                                v +
                                '</u:value><u:unit>V2</u:unit></u:covariance>',
                        )
                        .join('') +
                    '</u:column>',
            )
            .join('') +
        '</u:covarianceMatrix></u:complex>';
    const { series, matrices } = project(wrap(body));
    assert.equal(series[0].points[0].x, '-2.50');
    assert.equal(series[0].points[0].raw, '1.250');
    assert.equal(matrices[0].cols[0][1].rho, '-0.5');
});
test('use the full compact list beyond tree preview, bound output and ignore foreign elements', () => {
    const body =
        '<real xmlns="urn:other"/><u:realListXMLList><u:valueXMLList>' +
        '0.100 '.repeat(10001) +
        '</u:valueXMLList><u:unitXMLList>U</u:unitXMLList></u:realListXMLList>';
    const { series, nodes, partial } = project(wrap(body));
    assert.equal(series.length, 1);
    assert.equal(series[0].points.length, 10000);
    assert.equal(nodes[series[0].points[0].node].shortened, true);
    assert.equal(partial, true);
});
