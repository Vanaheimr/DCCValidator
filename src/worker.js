// All parsing and cryptography run in a disposable, same-origin worker.
import {
    DigitalCalibrationCertificate as Certificate,
    DCCSchema,
    DCCSchematron,
    DCCXmlSignature,
    DCCMcborSignature,
    parseXml,
} from '@vanaheimr/dcc';
import { DCCKey } from '@vanaheimr/dcc/crypto';
import init, * as rust from './dcc.js';
import { compare } from './comparison.js';
import { measurements } from './measurements.js';
import { calculate } from './lab-compute.js';
import { indexDocument } from './document.js';

const wasm = init();
const empty = new Uint8Array();
const message = (e) => String(e.message || e).slice(0, 2000);
const b64 = (s) => Uint8Array.from(atob(s.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
const statuses = () => ({
    format: null,
    xsd: null,
    rules: null,
    signature: null,
    trust: null,
    algorithms: [],
    findings: [],
    errors: [],
    errorStages: [],
});
function issue(row, stage, error) {
    row.errors.push(error);
    row.errorStages.push(stage);
}

async function verify(engine, source, cose, pin) {
    if (engine === 'rs') {
        const key = pin ? new rust.TrustedKey(pin.algorithm, b64(pin.text)) : null;
        try {
            const api = key || rust;
            const r = JSON.parse(cose ? api.verifyCose(source, empty) : api.verifyXml(source));
            return { integrity: r.integrity, authenticated: r.authenticated, algorithms: r.algorithms };
        } finally {
            key?.free();
        }
    }
    const options = pin
        ? { trustedKeys: [await DCCKey.importSubjectPublicKeyInfo(pin.algorithm, b64(pin.text))] }
        : { importEmbeddedKey: (alg, bytes) => DCCKey.importSubjectPublicKeyInfo(alg, bytes) };
    const r = await (cose ? DCCMcborSignature : DCCXmlSignature).verify(source, options);
    return {
        integrity: r.integrity === 'valid',
        authenticated: r.authenticated,
        algorithms: r.signers.map((s) => s.algorithm).filter(Boolean),
        details: r.errors,
        certificate: r.certificate,
    };
}

async function signature(engine, row, source, cose, pin) {
    let result;
    try {
        result = await verify(engine, source, cose, null);
        row.signature = row.signature !== false && result.integrity;
        row.algorithms.push(...result.algorithms);
        if (!result.integrity) {
            for (const error of result.details?.length
                ? result.details
                : ['Signature integrity check failed'])
                issue(row, 'signature', error);
        }
    } catch (e) {
        row.signature = false;
        issue(row, 'signature', message(e));
    }
    if (pin) {
        try {
            const trusted = await verify(engine, source, cose, pin);
            row.trust = row.trust !== false && trusted.authenticated;
        } catch (e) {
            row.trust = false;
            issue(row, 'trust', message(e));
        }
    }
    return result;
}

async function inspect(engine, input, format, pin) {
    const row = statuses();
    const isRust = engine === 'rs';
    let xml, canonical, bytes, signed, root;
    try {
        if (format === 'COSE') {
            const r = await signature(engine, row, input, true, pin);
            if (!r?.integrity) return { row };
            xml = isRust ? rust.previewCose(input, empty) : r.certificate.toCanonicalXmlString();
        } else if (format === 'mCBOR') {
            xml = isRust ? rust.decodeMcbor(input) : Certificate.parseAuto(input).toCanonicalXmlString();
        } else xml = input;
        if (!isRust) root = parseXml(xml).root;
        signed = isRust
            ? rust.xmlSignatureCount(xml) > 0
            : root.children.some(
                  (n) =>
                      n.kind === 'element' &&
                      n.name.namespaceUri === DCCSchema.XMLDSIG_NAMESPACE_URI &&
                      n.name.localName === 'Signature',
              );
        row.format = true;
    } catch (e) {
        row.format = false;
        issue(row, 'format', message(e));
        return { row };
    }
    try {
        if (isRust) rust.validateXml(xml);
        else {
            const schema = DCCSchema.validate(xml);
            if (!schema.isValid) {
                for (const error of schema.errors.slice(0, 20)) issue(row, 'xsd', error);
                row.omittedErrors = Math.max(0, schema.errors.length - 20);
            }
            row.xsd = schema.isValid;
        }
        row.xsd ??= true;
    } catch (e) {
        row.xsd = false;
        issue(row, 'xsd', message(e));
    }
    try {
        const r = isRust ? JSON.parse(rust.validateSchematron(xml)) : DCCSchematron.validate(xml);
        row.rules = r.isValid;
        row.findings = r.findings.map(({ id, role, location, message }) => ({ id, role, location, message }));
    } catch (e) {
        row.rules = false;
        issue(row, 'rules', message(e));
    }
    // Detect actual XMLDSig elements including arbitrary namespace prefixes.
    if (signed) await signature(engine, row, xml, false, pin);
    if (pin && row.signature === null) {
        row.trust = false;
        issue(row, 'trust', 'A key was supplied for an unsigned document');
    }
    if (row.xsd) {
        try {
            if (isRust) {
                canonical = rust.canonicalXml(xml);
                bytes = rust.encodeMcbor(xml);
            } else {
                const doc = Certificate.parse(xml);
                canonical = doc.toCanonicalXmlString();
                bytes = doc.toMcborBytes();
            }
        } catch (e) {
            // A signed source may verify while being unsuitable for re-encoding.
            canonical = undefined;
            bytes = undefined;
            row.exportError = message(e);
        }
    }
    return { row, xml, canonical, bytes, root };
}

async function run({ input, format, pin, example }) {
    await wasm;
    if (rust.schemaVersion() !== DCCSchema.SCHEMA_VERSION) throw Error('Different schema versions');
    if (example) {
        if (example === 'binary') {
            input = rust.encodeMcbor(input);
            format = 'mCBOR';
        } else if (example === 'semantic') input = input.replace('2026-04-15', '2026-04-13');
        else if (example === 'decimal') input = input.replace('800.00', '800,00');
        else if (example !== 'sample' && example !== 'analysis') {
            const signer = new rust.Signer('ed25519');
            try {
                if (example === 'cose') {
                    input = signer.signCose(rust.encodeMcbor(input), empty);
                    format = 'COSE';
                } else {
                    input = signer.signXml(rust.canonicalXml(input));
                    if (example === 'changed') input = input.replace('800.00', '801.00');
                }
            } finally {
                signer.free();
            }
        }
    }
    const a = await inspect('ts', input, format, pin);
    const b = await inspect('rs', input, format, pin);
    const ts = a.row,
        rs = b.row;
    const comparison = compare(a, b);
    const match = comparison.differences === 0;
    const convertible = !!(match && a.bytes && a.canonical && format !== 'COSE');
    const valid =
        match &&
        [ts, rs].every(
            (r) => r.format && r.xsd && r.rules && r.signature !== false && (!pin || r.trust === true),
        );
    const report = {
        profile: rust.schemaVersion(),
        format,
        match,
        valid,
        authenticated: ts.trust === true && rs.trust === true,
        ts,
        rs,
        convertible,
        comparison,
    };
    const full = new Map();
    const tree = a.root && (format === 'XML' || a.xml === b.xml) ? indexDocument(a.root, full) : undefined;
    let plots;
    if (tree && ts.xsd && rs.xsd) {
        // A preview failure must never replace a completed verification report.
        try {
            plots = measurements(tree, report, full);
        } catch {
            plots = { series: [], matrices: [], partial: true };
        }
    }
    return {
        report,
        tree,
        plots,
        analysisExample: example === 'analysis',
        xml: match ? a.xml : undefined,
        canonical: convertible ? a.canonical : undefined,
        binary: convertible ? a.bytes : undefined,
        exampleInput: example ? input : undefined,
    };
}
onmessage = async ({ data }) => {
    try {
        if (data.lab) {
            await wasm;
            postMessage(calculate(data.lab, rust));
            return;
        }
        postMessage(await run(data));
    } catch (e) {
        postMessage({ error: message(e) });
    }
};
