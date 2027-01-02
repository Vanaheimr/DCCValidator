import { createPlots } from './plots.js';
import { trustInput, showSigners } from './trust.js';
import { createLab } from './lab.js';
import { createInspector } from './inspector.js';

const $ = (id) => document.getElementById(id);
const paths = {
    lab: 'M8 3h8M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8',
    plot: 'M6 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0M5 15l4-6m4 0 3 2m3-1 2-5M13 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M20 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    plus: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6M7 10h6m-3 3V7',
    minus: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6M7 10h6',
    reset: 'M3 4v6h6M3 10a9 9 0 1 1 1 7',
    up: 'm6 15 6-6 6 6',
    right: 'm9 6 6 6-6 6',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
    compare: 'M4 8h16l-4-4M20 16H4l4 4',
    collapse: 'M5 5h14M5 19h14M9 10l3 3 3-3',
    sheet: 'M5 21V3h9l5 5v13z M14 3v6h5 M9 13h6 M9 17h4',
    pen: 'M4 16 16 4l4 4L8 20l-5 1z M13 7l4 4 M14 20h7',
    lock: 'M6 10h12v11H6z M8 10V7a4 4 0 1 1 8 0v3 M12 14v3',
    globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M2 12h20 M12 2c-6 6-6 14 0 20 6-6 6-14 0-20',
    layers: 'm12 3 10 5-10 5L2 8z M2 12l10 5 10-5 M2 16l10 5 10-5',
    down: 'm6 9 6 6 6-6',
    file: 'M5 21V3h9l5 5v13z M14 3v6h5 M9 15h6 M12 12v6',
    code: 'M7 6l-5 6 5 6 M17 6l5 6-5 6 M14 3l-4 18',
    copy: 'M9 9h12v12H9z M15 6V3H3v12h3',
    trash: 'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
    play: 'M6 4v16l13-8z',
    checklist: 'M9 4H5v17h14V4h-4 M9 2h6v5H9z M8 14l3 3 5-6',
    download: 'M4 16v5h16v-5 M12 3v13 M7 11l5 5 5-5',
    info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 16v-5 M12 7v.5',
    grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    list: 'M4 5h1 M4 12h1 M4 19h1 M9 5h11 M9 12h11 M9 19h11',
    key: 'M13 11a5.5 5.5 0 1 1 1 1L4 22l-2-2 2-2 1 1 2-2-1-1z',
    ok: 'm5 12 4 4 10-10',
    bad: 'M6 6l12 12M6 18 18 6',
    wait: 'M5 3h14M5 21h14M6 3c0 6 5 7 6 9-1 2-6 3-6 9M18 3c0 6-5 7-6 9 1 2 6 3 6 9',
};
function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', paths[name]);
    for (const [k, v] of Object.entries({
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': name === 'ok' ? 2.6 : 1.75,
        'aria-hidden': 'true',
    }))
        svg.setAttribute(k, v);
    svg.append(path);
    return svg;
}
document.querySelectorAll('[data-icon]').forEach((n) => n.append(icon(n.dataset.icon)));
const el = (tag, text, cls = '') => {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = cls;
    return node;
};
const source = $('source'),
    encoder = new TextEncoder(),
    decoder = new TextDecoder('utf-8', { fatal: true });
const limit = 8 * 1024 * 1024;
const sample = fetch('./sample.xml').then((r) => r.text());
let de = navigator.language.startsWith('de'),
    revision = 0,
    result,
    worker,
    timer,
    original,
    failure = '',
    busy = false;
const t = (en, ger) => (de ? ger : en);
const hex = (b) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join(' ');
const bytesOf = (input) => (typeof input === 'string' ? encoder.encode(input) : input);
const inspector = createInspector({ $, el, t, icon, tab });
const lab = createLab({ $, el, t, icon });
const plots = createPlots({
    $,
    el,
    t,
    icon,
    open: inspector.open,
    explore: (series, point) => {
        lab.select(series, point);
        tab('lab');
        $('lab').parentElement.scrollIntoView();
    },
});
function translate() {
    document.documentElement.lang = de ? 'de' : 'en';
    document.querySelectorAll('[data-de]').forEach((node) => {
        node.dataset.en ??= node.textContent;
        node.textContent = de ? node.dataset.de : node.dataset.en;
    });
    $('lang').lastElementChild.textContent = t('DE', 'EN');
    for (const [id, title] of Object.entries({
        clear: t('Clear', 'Leeren'),
        copy: t('Copy', 'Kopieren'),
        examples: t('Examples', 'Beispiele'),
        source: t('Certificate input', 'Eingabe'),
    })) {
        $(id).title = title;
        $(id).setAttribute('aria-label', title);
    }
    render();
}
$('lang').onclick = () => {
    de = !de;
    translate();
};
function tab(id) {
    document.querySelectorAll('.pane').forEach((p) => (p.hidden = p.id !== id));
    if (id === 'lab') lab.show();
    document.querySelectorAll('[data-tab]').forEach((b) => {
        b.classList.toggle('active', b.dataset.tab === id);
        b.setAttribute('aria-pressed', String(b.dataset.tab === id));
    });
}
document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => tab(b.dataset.tab)));
function sync() {
    $('lines').scrollTop = source.scrollTop;
    $('colors').scrollTop = source.scrollTop;
    $('colors').scrollLeft = source.scrollLeft;
}
function paint() {
    const s = source.value,
        plain = s.length > 98000;
    $('hint').hidden = !!s;
    $('colors').replaceChildren();
    source.classList.toggle('plain', plain);
    $('lines').textContent = plain
        ? ''
        : Array.from({ length: s.split('\n').length }, (_, i) => i + 1).join('\n') + '\n';
    if (!plain) {
        const frag = document.createDocumentFragment();
        let start = 0;
        for (const m of s.matchAll(/<\/?[\w:.-]+|\/?>|[\w:.-]+(?==)|"[^"\n]*"/g)) {
            frag.append(
                s.slice(start, m.index),
                el(m[0][0] === '"' ? 'b' : /^[\w]/.test(m[0]) ? 'em' : 'span', m[0]),
            );
            start = m.index + m[0].length;
        }
        frag.append(s.slice(start) + '\n');
        $('colors').append(frag);
    }
    sync();
}
source.onscroll = sync;
function summary(xml) {
    const panel = $('overview');
    panel.replaceChildren();
    if (!xml || /<!DOCTYPE/i.test(xml)) {
        panel.append(el('p', t('No certificate details available.', 'Keine Zertifikatsdaten verfügbar.')));
        return;
    }
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const d = 'https://ptb.de/dcc',
        s = 'https://ptb.de/si';
    const find = (tag, root = doc, ns = d) => root?.getElementsByTagNameNS(ns, tag)[0];
    const txt = (tag, root = doc, ns = d) => find(tag, root, ns)?.textContent;
    const core = find('coreData'),
        meter = find('item'),
        reading = find('real', find('measurementResults'), s);
    const entries = [
        [t('Certificate ID', 'Zertifikats-ID'), txt('uniqueIdentifier', core)],
        [
            t('Calibration laboratory', 'Kalibrierlabor'),
            txt('content', find('name', find('calibrationLaboratory'))),
        ],
        [t('Instrument', 'Messgerät'), meter && txt('content', find('name', meter))],
        [t('Calibration date', 'Kalibrierdatum'), txt('endPerformanceDate', core)],
        [
            t('First reading', 'Erster Messwert'),
            reading && [txt('value', reading, s), txt('unit', reading, s)].join(' '),
        ],
    ];
    for (const [label, value] of entries) {
        const field = el('div', '', 'field');
        field.append(el('span', label), el('strong', value || '—'));
        panel.append(field);
    }
}
function render() {
    const r = result?.report;
    inspector.update(result);
    lab.update(result);
    showSigners(r, { $, el, t });
    plots.update(result);
    const signature = r?.ts.signature;
    const warning =
        r?.ts.findings.some((f) => f.role === 'warning') || r?.ts.exportError || r?.rs.exportError;
    let tone = '',
        title = t('Ready to validate', 'Bereit zur Prüfung'),
        detail = t('Open a file or paste its contents.', 'Datei öffnen oder Inhalt einfügen.');
    if (busy) {
        title = t('Checking certificate…', 'Prüfung läuft…');
        detail = t('Running both engines locally.', 'Beide Prüfungen laufen lokal.');
    } else if (failure) {
        tone = 'bad';
        title = t('Unable to validate', 'Prüfung nicht möglich');
        detail = failure;
    } else if (r) {
        tone = !r.match ? 'warn' : !r.valid ? 'bad' : warning ? 'warn' : 'ok';
        title = !r.match
            ? t('Results differ', 'Ergebnisse weichen ab')
            : !r.valid
              ? t('Validation failed', 'Prüfung fehlgeschlagen')
              : warning
                ? t('Passed with warnings', 'Bestanden mit Warnungen')
                : t('Validation passed', 'Prüfung bestanden');
        detail = r.match
            ? t('Both engines agree', 'Beide Prüfungen stimmen überein')
            : t('Compare results', 'Ergebnisse vergleichen');
    }
    $('banner').className = tone;
    $('verdict').textContent = title;
    $('summary').textContent = detail;
    $('summary').disabled = !r;
    $('summary').title = r ? t('Compare results', 'Ergebnisse vergleichen') : '';
    $('signal').replaceChildren(icon(busy ? 'wait' : tone === 'ok' || tone === 'bad' ? tone : 'info'));
    const table = $('matrix');
    table.replaceChildren();
    for (const key of ['format', 'xsd', 'rules', 'signature', 'trust']) {
        const label = inspector.label(key);
        const tr = el('tr', '');
        const cell = el('td', '');
        const glyph = { format: 'sheet', xsd: 'code', rules: 'checklist', signature: 'pen', trust: 'key' };
        cell.append(icon(glyph[key]), label);
        tr.append(cell);
        if (r && r.ts[key] !== r.rs[key]) tr.classList.add('disagree');
        for (const id of ['ts', 'rs']) {
            const value = r?.[id][key],
                td = el('td', '');
            const off = !r
                ? '—'
                : key === 'signature' && r[id].format
                  ? t('Unsigned', 'Unsigniert')
                  : t('Not checked', 'Ungeprüft');
            const state = value == null ? el('span', off) : el('span', '', value ? 'ok' : 'bad');
            if (value != null)
                state.append(
                    icon(value ? 'ok' : 'bad'),
                    value ? t('Pass', 'Bestanden') : t('Fail', 'Fehler'),
                );
            td.append(state);
            tr.append(td);
        }
        table.append(tr);
    }
    $('context').textContent = !r
        ? t('All checks run on this device.', 'Alle Prüfungen laufen lokal.')
        : !r.valid || !r.match
          ? t('Review the individual findings below.', 'Einzelne Befunde unten prüfen.')
          : signature === null
            ? t(
                  'Unsigned document. The issuer is not authenticated.',
                  'Unsigniert. Die Identität des Ausstellers ist ungeprüft.',
              )
            : r.ts.algorithms.join(', ') +
              ' · ' +
              (r.authenticated
                  ? r.trustSource === 'anchors'
                      ? t('Trusted certificate paths.', 'Zertifikatspfade bestätigt.')
                      : t('Trusted key matched.', 'Vertrauensschlüssel stimmt überein.')
                  : t(
                        'Integrity verified. Key trust is unconfirmed.',
                        'Integrität bestätigt. Schlüsselvertrauen ist offen.',
                    ));
    $('report').disabled = !r;
    $('xml').disabled = $('binary').disabled = !r?.convertible;
    $('run').disabled = busy || !source.value;
    $('copy').disabled = !source.value;
    $('hex').textContent = result?.binary
        ? Array.from(
              { length: Math.min(32, Math.ceil(result.binary.length / 16)) },
              (_, i) =>
                  (i * 16).toString(16).padStart(6, '0') +
                  '  ' +
                  hex(result.binary.slice(16 * i, 16 * i + 16)),
          ).join('\n')
        : '';
    summary(result?.xml);
}
function invalidate() {
    revision++;
    worker?.terminate();
    worker = undefined;
    clearTimeout(timer);
    result = undefined;
    failure = '';
    busy = false;
}
function fill(data, name, format) {
    original = data;
    source.value =
        typeof data === 'string' ? data : hex(data.slice(0, 8192)) + (data.length > 8192 ? '\n…' : '');
    source.readOnly = typeof data !== 'string';
    $('filename').textContent = name;
    $('format').textContent = format;
    $('size').textContent = bytesOf(data).length.toLocaleString() + ' B';
    paint();
}
function parse(text) {
    if (text.trimStart().startsWith('<')) return text;
    const s = text.replace(/\s+/g, '');
    if (s.length % 2 === 0 && /^[0-9a-f]+$/i.test(s)) {
        const out = new Uint8Array(s.length / 2);
        for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
        return out;
    }
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
function type(data) {
    return typeof data === 'string' ? 'XML' : data[0] === 216 && data[1] === 98 ? 'COSE' : 'mCBOR';
}
function fail(error) {
    invalidate();
    failure = String(error.message || error).slice(0, 250);
    render();
}
async function run(example, file) {
    invalidate();
    const epoch = revision;
    busy = true;
    render();
    try {
        let input = original ?? source.value;
        if (file) {
            if (file.size > limit) throw Error('Maximum 8 MiB');
            const bytes = new Uint8Array(await file.arrayBuffer());
            if (epoch !== revision) return;
            input = bytes[0] === 217 || bytes[0] === 216 ? bytes : parse(decoder.decode(bytes));
            fill(input, file.name, type(input));
        } else if (example === 'analysis') input = await fetch('./analysis.xml').then((r) => r.text());
        else if (example) input = await sample;
        else if (typeof input === 'string') {
            if (input.length > limit * 2) throw Error('Maximum 8 MiB');
            input = parse(input);
        }
        if (epoch !== revision) return;
        if (bytesOf(input).length > limit) throw Error('Maximum 8 MiB');
        const format = type(input);
        $('format').textContent = format;
        const authority = trustInput($, t);
        const text = authority.required ? '' : $('pin').value.trim();
        if (text.includes('PRIVATE KEY'))
            throw Error(t('Only public keys are accepted.', 'Nur öffentliche Schlüssel verwenden.'));
        if (text && !/^[a-zA-Z0-9+\/=\s-]+$/.test(text)) throw Error('Invalid SPKI');
        if (text.length > 262144) throw Error('SPKI exceeds 256 KiB');
        worker = new Worker('./worker.js', { type: 'module' });
        timer = setTimeout(() => fail(t('Time limit reached.', 'Zeitlimit erreicht.')), 60000);
        worker.onerror = (e) => {
            if (epoch === revision) fail(e.message || 'Worker unavailable');
        };
        worker.onmessage = ({ data }) => {
            if (epoch !== revision) return;
            if (data.error) {
                fail(data.error);
                return;
            }
            invalidate();
            result = data;
            if (example)
                fill(
                    data.exampleInput,
                    example + { XML: '.xml', COSE: '.cose', mCBOR: '.cbor' }[data.report.format],
                    data.report.format,
                );
            render();
            tab(
                !data.report.match || example === 'decimal'
                    ? 'comparison'
                    : data.report.valid
                      ? example === 'analysis'
                          ? 'measurements'
                          : 'overview'
                      : 'findings',
            );
            if (data.analysisExample && data.report.valid) $('measurements').parentElement.scrollIntoView();
        };
        worker.postMessage({
            input,
            format,
            authority,
            pin: text ? { text, algorithm: $('algorithm').value } : null,
            example,
        });
    } catch (e) {
        if (epoch === revision) fail(e);
    }
}
function open(file) {
    if (!file) return;
    fill('', '', 'XML');
    run(null, file);
}
source.oninput = () => {
    invalidate();
    original = undefined;
    $('format').textContent = source.value.trimStart().startsWith('<') ? 'XML' : 'Auto';
    $('size').textContent = encoder.encode(source.value).length.toLocaleString() + ' B';
    $('filename').textContent = t('Edited input', 'Bearbeitet');
    paint();
    render();
};
source.onkeydown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) run();
};
$('open').onclick = () => $('upload').click();
$('upload').onchange = (e) => {
    open(e.target.files[0]);
    e.target.value = '';
};
$('examples').onchange = (e) => {
    if (e.target.value) run(e.target.value);
    e.target.value = '';
};
$('run').onclick = $('apply').onclick = () => run();
$('pin').oninput =
    $('algorithm').onchange =
    $('trustMode').onchange =
    $('anchors').oninput =
    $('trustTime').oninput =
        () => {
            invalidate();
            render();
        };
$('clear').onclick = () => {
    invalidate();
    fill('', '', 'XML');
    $('pin').value = $('anchors').value = $('trustTime').value = '';
    $('trustMode').value = 'pin';
    render();
    tab('overview');
    source.focus();
};
document.ondragover = (e) => {
    e.preventDefault();
    $('drop').classList.add('over');
};
document.ondragleave = () => $('drop').classList.remove('over');
document.ondrop = (e) => {
    e.preventDefault();
    $('drop').classList.remove('over');
    open(e.dataTransfer.files[0]);
};
$('copy').onclick = async () => {
    try {
        await navigator.clipboard.writeText(typeof original === 'object' ? hex(original) : source.value);
        $('toast').textContent = t('Copied', 'Kopiert');
    } catch {
        $('toast').textContent = t('Clipboard unavailable', 'Zwischenablage nicht verfügbar');
    }
    $('toast').hidden = false;
    setTimeout(() => ($('toast').hidden = true), 2000);
};
function download(name, data, type) {
    const a = el('a', '');
    a.href = URL.createObjectURL(new Blob([data], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
$('xml').onclick = () => download('certificate.xml', result.canonical, 'application/xml');
$('binary').onclick = () => download('certificate.cbor', result.binary, 'application/vnd.ptb.dcc+cbor');
$('report').onclick = () =>
    download('validation.json', JSON.stringify(result.report, null, 2), 'application/json');
$('summary').onclick = () => {
    tab('comparison');
    $('scope').focus();
};
translate();
run('sample');
