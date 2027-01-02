import { locations } from './document.js';
import { createTree } from './tree.js';

const pageSize = 50;
export function createInspector({ $, el, t, icon, tab }) {
    let current,
        rows = [],
        marks = new Map(),
        nodeFilter;
    const tree = createTree({ $, el, t, icon, showFindings });
    const label = (key) =>
        ({
            format: t('Document format', 'Dokumentformat'),
            xsd: 'XML Schema',
            rules: 'Schematron',
            signature: t('Signature', 'Signatur'),
            trust: t('Key trust', 'Schlüsselvertrauen'),
            algorithms: t('Algorithms', 'Verfahren'),
            paths: t('Certificate paths', 'Zertifikatspfade'),
            xml: t('Parsed XML', 'Gelesenes XML'),
            canonical: t('Canonical XML', 'Kanonisches XML'),
            bytes: 'mCBOR-DCC',
            export: 'Export',
        })[key];
    const role = (name) =>
        ({
            error: t('Error', 'Fehler'),
            warning: t('Warning', 'Warnung'),
            information: t('Information', 'Hinweis'),
        })[name] || name;
    const status = (value) =>
        ({
            same: t('Both', 'Beide'),
            changed: t('Different', 'Abweichend'),
            ts: t('TS only', 'Nur TS'),
            rs: t('Rust only', 'Nur Rust'),
        })[value];
    const engines = { ts: 'DCC.TS', rs: 'Rust/Wasm' };
    function collect(data) {
        rows = [];
        marks = new Map();
        if (!data) return;
        const { report: r } = data;
        const { paths, diagnostic } = locations(data.tree?.nodes || [], r);
        function add(item) {
            rows.push(item);
            for (const id of item.targets) {
                if (!marks.has(id)) marks.set(id, []);
                marks.get(id).push(item);
            }
        }
        for (const pair of r.comparison.findings) {
            const ts = pair.ts === null ? null : r.ts.findings[pair.ts];
            const rs = pair.rs === null ? null : r.rs.findings[pair.rs];
            const f = ts ?? rs,
                id = paths.get(f.location);
            const severity = [ts?.role, rs?.role];
            add({
                type: 'findings',
                ts,
                rs,
                key: f.id,
                status: pair.status,
                location: f.location,
                role: severity.includes('error')
                    ? 'error'
                    : severity.includes('warning')
                      ? 'warning'
                      : f.role,
                targets: id === undefined ? [] : [id],
            });
        }
        for (const item of r.comparison.diagnostics) {
            const targets = new Set([...item.ts, ...item.rs].map(diagnostic));
            targets.delete(undefined);
            add({
                ...item,
                type: 'diagnostics',
                role: item.key === 'export' ? 'warning' : 'error',
                status: !item.rs.length ? 'ts' : !item.ts.length ? 'rs' : item.same ? 'same' : 'changed',
                targets: [...targets],
                diagnostic,
            });
        }
        const rank = { error: 0, warning: 1, information: 2 };
        rows.sort((a, b) => rank[a.role] - rank[b.role]);
    }
    function link(id) {
        const node = current.tree.nodes[id];
        const xml = current.report.format === 'XML';
        const text = (node.attribute ? '@' : '') + node.name;
        const button = el('button', text + (xml ? ' · ' + node.line + ':' + node.column : ''), 'link');
        button.title = t('Show in document tree', 'Im Dokumentbaum zeigen');
        button.onclick = () => tree.open(id);
        return button;
    }
    function paged(panel, items, render, start) {
        for (const item of items.slice(start, start + pageSize)) render(item);
        if (start + pageSize >= items.length) return;
        const more = el('button', t('Show more', 'Weitere anzeigen'), 'more');
        more.onclick = () => {
            more.remove();
            paged(panel, items, render, start + pageSize);
        };
        panel.append(more);
    }
    function showFindings(id) {
        nodeFilter = id;
        renderFindings();
        tab('findings');
        const panel = $('findings');
        panel.scrollIntoView({ block: 'nearest' });
        panel.querySelector('button')?.focus({ preventScroll: true });
    }
    function renderFindings() {
        const panel = $('findings');
        panel.replaceChildren();
        $('count').textContent = rows.length;
        if (nodeFilter !== undefined) {
            const clear = el('button', t('Show all findings', 'Alle Befunde anzeigen'), 'link');
            clear.onclick = () => showFindings(undefined);
            panel.append(clear);
        }
        if (!rows.length)
            panel.append(
                el(
                    'p',
                    current
                        ? t('No findings.', 'Keine Befunde.')
                        : t(
                              'Validate a certificate to see findings.',
                              'Für Befunde bitte einen Kalibrierschein prüfen.',
                          ),
                ),
            );
        if (current?.report.ts.omittedErrors)
            panel.append(
                el(
                    'p',
                    t('Additional XSD errors omitted by TS', 'Weitere ausgelassene XSD-Fehler in TS') +
                        ' · ' +
                        current.report.ts.omittedErrors,
                ),
            );
        paged(
            panel,
            marks.get(nodeFilter) ?? rows,
            (item) => {
                const a = el('article', '', item.role);
                const title = item.type === 'findings' ? item.key : label(item.key);
                a.append(
                    el('strong', title + ' · ' + role(item.role)),
                    el('small', status(item.status), 'origin'),
                );
                if (item.type === 'findings') {
                    if (item.status === 'changed') {
                        for (const k of ['ts', 'rs'])
                            a.append(
                                el('p', engines[k] + ' · ' + role(item[k].role) + ' · ' + item[k].message),
                            );
                    } else a.append(el('p', (item.ts ?? item.rs).message));
                    if (item.targets.length) a.append(link(item.targets[0]));
                    a.append(el('small', item.location, 'location'));
                } else {
                    for (const k of ['ts', 'rs']) {
                        if (k === 'rs' && item.same) continue;
                        for (const message of item[k]) {
                            const id = item.diagnostic(message);
                            if (nodeFilter !== undefined && id !== nodeFilter) continue;
                            a.append(el('p', (item.same ? '' : engines[k] + ' · ') + message));
                            if (id !== undefined) a.append(link(id));
                        }
                    }
                }
                panel.append(a);
            },
            0,
        );
    }
    function checkText(item, k) {
        const value = item[k];
        if (value === null) {
            if (item.key === 'signature' && current.report[k].format) return t('Unsigned', 'Unsigniert');
            return 'offset' in item ? t('Unavailable', 'Nicht verfügbar') : t('Not checked', 'Ungeprüft');
        }
        if (Array.isArray(value)) return value.join(', ') || '—';
        if (typeof value === 'boolean') return value ? t('Pass', 'Bestanden') : t('Fail', 'Fehler');
        return value + (item.key === 'bytes' ? ' B' : t(' UTF-16 units', ' UTF-16-Einheiten'));
    }
    function cell(item, k) {
        const td = el('td', '');
        td.dataset.engine = engines[k];
        if (item.type === 'checks') td.textContent = checkText(item, k);
        else if (item.type === 'findings') {
            const f = item[k];
            if (f) td.append(el('b', role(f.role), f.role), el('p', f.message));
            else td.textContent = t('No finding', 'Kein Befund');
        } else {
            for (const message of item[k]) {
                td.append(el('p', message));
                const id = item.diagnostic(message);
                if (id !== undefined) td.append(link(id));
            }
            if (!item[k].length) td.textContent = '—';
        }
        return td;
    }
    function comparison() {
        const panel = $('comparisonRows'),
            scope = $('scope').value,
            diff = $('differences').checked;
        panel.replaceChildren();
        $('scope').disabled = $('differences').disabled = !current;
        $('comparisonStatus').textContent = '';
        if (!current) {
            panel.append(
                el(
                    'p',
                    t(
                        'Validate a certificate to compare results.',
                        'Zum Vergleich bitte einen Kalibrierschein prüfen.',
                    ),
                ),
            );
            return;
        }
        const { checks, differences, diagnostics } = current.report.comparison;
        const notes = diagnostics.filter((d) => !d.same).length;
        $('comparisonStatus').textContent =
            t('Differences', 'Unterschiede') +
            ' · ' +
            differences +
            (notes ? '   |   ' + t('Diagnostic differences', 'Diagnoseunterschiede') + ' · ' + notes : '');
        const items = [
            ...rows,
            ...checks.map((c) => ({
                ...c,
                type: 'checks',
                status: c.same ? 'same' : 'changed',
            })),
        ].filter((r) => (scope === 'all' || scope === r.type) && (!diff || r.status !== 'same'));
        if (!items.length) {
            panel.append(
                el(
                    'p',
                    diff
                        ? t('No differences in this selection.', 'Keine Unterschiede in dieser Auswahl.')
                        : t('No entries in this selection.', 'Keine Einträge in dieser Auswahl.'),
                ),
            );
            return;
        }
        if (items.some((item) => item.type === 'diagnostics')) {
            panel.append(
                el(
                    'p',
                    t(
                        'Diagnostic wording can vary without changing the verdict.',
                        'Der Wortlaut der Diagnosen kann bei gleichem Prüfurteil abweichen.',
                    ),
                    'note',
                ),
            );
        }
        const table = el('table', '', 'diffTable');
        const header = table.createTHead().insertRow();
        for (const text of [t('Rule or check', 'Regel oder Prüfung'), engines.ts, engines.rs])
            header.append(el('th', text));
        const body = table.createTBody();
        panel.append(table);
        paged(
            panel,
            items,
            (item) => {
                const tr = body.insertRow();
                const key = item.type === 'findings' ? item.key : label(item.key);
                const th = el('th', '');
                th.scope = 'row';
                tr.dataset.status = item.status;
                const title = el('strong', key);
                if (item.type === 'findings') {
                    const symbol = icon(item.role === 'error' ? 'bad' : 'info');
                    symbol.classList.add('findingSymbol', item.role);
                    title.prepend(symbol);
                }
                if (item.status !== 'same') th.append(el('small', status(item.status), 'delta'));
                th.append(title);
                if (item.type === 'findings') {
                    if (item.targets.length) th.append(link(item.targets[0]));
                    const details = el('details', '');
                    details.append(el('summary', t('Location', 'Fundstelle')), el('small', item.location));
                    th.append(details);
                } else if (item.type === 'diagnostics') th.append(el('small', t('Diagnostic', 'Diagnose')));
                else if (item.offset != null)
                    th.append(
                        el(
                            'small',
                            t('First difference at offset ', 'Erste Abweichung bei Offset ') + item.offset,
                        ),
                    );
                tr.append(th, cell(item, 'ts'), cell(item, 'rs'));
            },
            0,
        );
    }
    $('scope').onchange = $('differences').onchange = comparison;
    function update(data) {
        if (current !== data) {
            current = data;
            nodeFilter = undefined;
            collect(data);
            $('scope').value = 'all';
            $('differences').checked = !!data && !data.report.match;
        }
        const differences = data?.report.comparison.differences;
        $('diffCount').hidden = !differences;
        $('diffCount').textContent = differences || '';
        $('scope').setAttribute('aria-label', t('Comparison', 'Vergleich'));
        tree.update(data, marks);
        renderFindings();
        comparison();
    }
    return { update, label, open: tree.open };
}
