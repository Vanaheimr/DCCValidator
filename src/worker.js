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

const wasm = init();
const empty = new Uint8Array();
const message = (e) => String(e.message || e).slice(0, 2000);
const b64 = (s) => Uint8Array.from(atob(s.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const statuses = () => ({
    format: null,
    xsd: null,
    rules: null,
    signature: null,
    trust: null,
    algorithms: [],
    findings: [],
    errors: [],
});
const normalize = (rows) => rows.map((f) => JSON.stringify([f.id, f.role, f.location, f.message])).sort();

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
        if (!result.integrity) row.errors.push(...(result.details || ['Signature integrity check failed']));
    } catch (e) {
        row.signature = false;
        row.errors.push(message(e));
    }
    if (pin) {
        try {
            const trusted = await verify(engine, source, cose, pin);
            row.trust = row.trust !== false && trusted.authenticated;
        } catch (e) {
            row.trust = false;
            row.errors.push(message(e));
        }
    }
    return result;
}

async function inspect(engine, input, format, pin) {
    const row = statuses();
    const isRust = engine === 'rs';
    let xml, canonical, bytes, signed;
    try {
        if (format === 'COSE') {
            const r = await signature(engine, row, input, true, pin);
            if (!r?.integrity) return { row };
            xml = isRust ? rust.previewCose(input, empty) : r.certificate.toCanonicalXmlString();
        } else if (format === 'mCBOR') {
            xml = isRust ? rust.decodeMcbor(input) : Certificate.parseAuto(input).toCanonicalXmlString();
        } else xml = input;
        signed = isRust
            ? rust.xmlSignatureCount(xml) > 0
            : parseXml(xml).root.children.some(
                  (n) =>
                      n.kind === 'element' &&
                      n.name.namespaceUri === DCCSchema.XMLDSIG_NAMESPACE_URI &&
                      n.name.localName === 'Signature',
              );
        row.format = true;
    } catch (e) {
        row.format = false;
        row.errors.push(message(e));
        return { row };
    }
    try {
        if (isRust) rust.validateXml(xml);
        else {
            const schema = DCCSchema.validate(xml);
            if (!schema.isValid) row.errors.push(...schema.errors.slice(0, 20));
            row.xsd = schema.isValid;
        }
        row.xsd ??= true;
    } catch (e) {
        row.xsd = false;
        row.errors.push(message(e));
    }
    try {
        const r = isRust ? JSON.parse(rust.validateSchematron(xml)) : DCCSchematron.validate(xml);
        row.rules = r.isValid;
        row.findings = r.findings.map(({ id, role, location, message }) => ({ id, role, location, message }));
    } catch (e) {
        row.rules = false;
        row.errors.push(message(e));
    }
    // Detect actual XMLDSig elements including arbitrary namespace prefixes.
    if (signed) await signature(engine, row, xml, false, pin);
    if (pin && row.signature === null) {
        row.trust = false;
        row.errors.push('A key was supplied for an unsigned document');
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
    return { row, xml, canonical, bytes };
}

async function run({ input, format, pin, example }) {
    await wasm;
    if (rust.schemaVersion() !== DCCSchema.SCHEMA_VERSION) throw Error('Different schema versions');
    if (example) {
        if (example === 'binary') {
            input = rust.encodeMcbor(input);
            format = 'mCBOR';
        } else if (example === 'semantic') input = input.replace('2026-04-15', '2026-04-13');
        else if (example !== 'sample') {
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
    const match =
        ['xsd', 'rules', 'signature', 'trust', 'format'].every((k) => ts[k] === rs[k]) &&
        equal(normalize(ts.findings), normalize(rs.findings)) &&
        equal(ts.algorithms, rs.algorithms) &&
        a.xml === b.xml &&
        a.canonical === b.canonical &&
        (a.bytes && b.bytes ? equal(a.bytes, b.bytes) : !a.bytes && !b.bytes);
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
    };
    return {
        report,
        xml: match ? a.xml : undefined,
        canonical: convertible ? a.canonical : undefined,
        binary: convertible ? a.bytes : undefined,
        exampleInput: example ? input : undefined,
    };
}
onmessage = async ({ data }) => {
    try {
        postMessage(await run(data));
    } catch (e) {
        postMessage({ error: message(e) });
    }
};
