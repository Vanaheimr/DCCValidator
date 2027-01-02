import { readFileSync as read } from 'node:fs';
import { parseXml, DigitalCalibrationCertificate as C, DCCSchematron } from '@vanaheimr/dcc';
import { indexDocument } from '../src/document.js';
import { measurements } from '../src/measurements.js';
import assert from 'node:assert/strict';
import { join } from 'node:path';

// Compare semantic series with the source. Canonicalization can change node indexes.
function project(xml, rust) {
    const full = new Map();
    const tree = indexDocument(parseXml(xml).root, full);
    const row = (r) => ({ rules: r.isValid, findings: r.findings, errors: [] });
    const r = measurements(
        tree,
        { ts: row(DCCSchematron.validate(xml)), rs: row(JSON.parse(rust.validateSchematron(xml))) },
        full,
    );
    return {
        series: r.series.map((s) => [
            s.label,
            s.unit,
            s.xUnit,
            s.component,
            s.reference,
            s.points.map((p) => [p.raw, p.x, p.interval]),
        ]),
        matrices: r.matrices.map((m) => [m.status, m.cols.map((c) => c.map((x) => [x.raw, x.rho, x.unit]))]),
        partial: r.partial,
    };
}
export function checkGolden(root, rust) {
    const { documents } = JSON.parse(read(join(root, 'manifest.json'), 'utf8'));
    let withSeries = 0,
        withMatrix = 0;
    for (const { id, input, mcbor } of documents) {
        const expected = project(read(join(root, input), 'utf8'), rust);
        const bytes = read(join(root, mcbor));
        const a = C.parseAuto(bytes).toCanonicalXmlString(),
            b = rust.decodeMcbor(bytes);
        assert.equal(a, b, id + ' decoded XML');
        assert.deepEqual(project(a, rust), expected, id + ' measurement projection');
        assert.equal(expected.partial, false, id + ' preview is incomplete');
        if (expected.series.length) withSeries++;
        if (expected.matrices.length) withMatrix++;
    }
    assert.ok(
        documents.length >= 111 && withSeries >= 103 && withMatrix >= 19,
        'Golden measurement coverage decreased',
    );
    console.log('Golden measurements passed', { documents: documents.length, withSeries, withMatrix });
}
