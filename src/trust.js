// Trust configuration is session-local and can only originate in the verifier's controls.
export function trustInput($, t) {
    const required = $('trustMode').value === 'ca';
    const anchors = [];
    let at = Math.floor(Date.now() / 1000);
    if (required) {
        const pem = $('anchors').value.trim();
        const invalid = () =>
            new Error(
                t(
                    'Supply 1–16 independent CA certificates in PEM format.',
                    'Bitte 1–16 unabhängige CA-Zertifikate im PEM-Format angeben.',
                ),
            );
        if (!pem || pem.length > 1500000) throw invalid();
        const remainder = pem.replace(
            /-----BEGIN CERTIFICATE-----([A-Za-z0-9+/\s=]+)-----END CERTIFICATE-----/g,
            (_, body) => {
                const encoded = body.replace(/\s/g, '');
                if (
                    anchors.length >= 16 ||
                    !encoded ||
                    encoded.length > 87384 ||
                    atob(encoded).length > 65536
                )
                    throw invalid();
                anchors.push(encoded);
                return '';
            },
        );
        if (remainder.trim() || !anchors.length) throw invalid();
        const field = $('trustTime');
        if (field.value) at = Date.parse(field.value + 'Z') / 1000;
        if (!field.validity.valid || !Number.isSafeInteger(at) || at < 0 || at > 253402300799)
            throw Error(t('Invalid UTC verification time', 'Ungültiger UTC-Prüfzeitpunkt'));
    }
    return { anchors, at, required };
}

const utc = (n) => new Date(n * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC');
export function showSigners(report, { $, t, el }) {
    const ca = $('trustMode').value === 'ca';
    $('keySettings').hidden = ca;
    $('caSettings').hidden = !ca;
    const container = $('signerDetails');
    container.replaceChildren(el('h3', t('Signature details', 'Signaturdetails')));
    const signers = report?.ts.signers || [];
    if (!signers.length && !report?.rs.signers.length) {
        container.append(el('p', t('No signature details available.', 'Keine Signaturdetails verfügbar.')));
        return;
    }
    container.append(el('p', t('Verified at ', 'Prüfzeitpunkt ') + utc(report.verifiedAt), 'trustNote'));
    const status = {
        trusted: t('Trusted path', 'Vertrauenspfad bestätigt'),
        missing: t('No signer certificate', 'Kein Signaturzertifikat'),
        noAnchor: t('No CA configured', 'Keine CA ausgewählt'),
        time: t('Outside validity period', 'Außerhalb der Gültigkeit'),
        usage: t('Key usage or CA role rejected', 'Schlüsselverwendung oder CA-Rolle abgelehnt'),
        invalid: t('Path rejected', 'Pfad abgelehnt'),
        keyMismatch: t('Signing key differs', 'Signaturschlüssel weicht ab'),
    };
    for (let i = 0; i < Math.max(signers.length, report.rs.signers.length); i++) {
        const a = signers[i],
            b = report.rs.signers[i],
            signer = a || b,
            path = signer.path;
        const box = el('article', '', 'pathCard');
        box.append(el('h4', '#' + (i + 1) + ' · ' + signer.format + ' · ' + (signer.algorithm || '—')));
        for (const [name, item] of [
            ['DCC.TS', a],
            ['DCC.RS', b],
        ]) {
            const ok = item?.valid;
            const label = ok
                ? t('Signature valid', 'Signatur gültig')
                : t('Signature unverified', 'Signatur unbestätigt');
            const desc = item?.path ? status[item.path.status] : '';
            box.append(
                el(
                    'p',
                    name + ' · ' + label + (desc ? ' · ' + desc : ''),
                    ok && item.path?.status === 'trusted' ? 'pathOk' : '',
                ),
            );
        }
        if (path?.certificates.length) {
            box.append(
                el(
                    'p',
                    path.binding === 'KeyInfo'
                        ? t(
                              'KeyInfo · XMLDSig verifies the key. Certificate bytes are outside SignedInfo.',
                              'KeyInfo · XMLDSig bestätigt den Schlüssel. Die Zertifikatsbytes liegen außerhalb von SignedInfo.',
                          )
                        : path.binding === 'x5t'
                          ? t(
                                'x5t · Signed leaf thumbprint',
                                'x5t · Signierter Fingerabdruck des Blattzertifikats',
                            )
                          : t('x5chain · Signed certificate chain', 'x5chain · Signierte Zertifikatskette'),
                    'trustNote',
                ),
            );
            const list = el('ol', '', 'pathList');
            for (const [index, cert] of path.certificates.entries()) {
                const entry = el('li');
                const role =
                    index === 0 ? t('Signer', 'Unterzeichner') : cert.ca ? 'CA' : t('Issuer', 'Aussteller');
                entry.append(
                    el('small', role),
                    el('strong', cert.subject),
                    el('span', t('Issued by ', 'Ausgestellt von ') + cert.issuer),
                    el('span', utc(cert.notBefore) + ' – ' + utc(cert.notAfter)),
                    el('code', 'SHA-256 · ' + cert.fingerprint),
                );
                list.append(entry);
            }
            if (path.anchor) {
                const entry = el('li', '', 'pathOk');
                entry.append(
                    el('strong', t('Configured trust anchor', 'Gewählter Vertrauensanker')),
                    el('code', 'SHA-256 · ' + path.anchor),
                );
                list.append(entry);
            }
            box.append(list);
        }
        container.append(box);
    }
}
