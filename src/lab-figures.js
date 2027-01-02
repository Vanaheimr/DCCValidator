import { axis, bounds } from './decimal.js';
import { plus, rounded, times } from './lab-numbers.js';
import { unit } from './plots.js';

const labels = {
    pass: ['Pass', 'Bestanden'],
    fail: ['Fail', 'Nicht bestanden'],
    conditionalPass: ['Conditional pass', 'Bedingt bestanden'],
    conditionalFail: ['Conditional fail', 'Bedingt nicht bestanden'],
    noPass: ['No pass', 'Kein Bestehen bestätigt'],
    noFail: ['No fail', 'Kein Durchfallen bestätigt'],
};
function svg(parent, name, attrs, content) {
    const n = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (content !== undefined) n.textContent = content;
    parent.append(n);
    return n;
}
function histogram(parent, mc, prob, t, el) {
    const { bins, min, max } = mc.histogram;
    const a = axis([min, max, mc.lower, mc.upper, mc.mean]);
    const pos = (v) => 48 + 426 * a.position(v);
    const top = Math.max(...bins);
    const chart = svg(parent, 'svg', {
        viewBox: '0 0 510 242',
        role: 'img',
        'aria-label': t('Monte Carlo frequencies', 'Monte-Carlo-Häufigkeiten'),
        id: 'distribution',
    });
    const line = (x1, y1, x2, y2, cls) => svg(chart, 'line', { x1, y1, x2, y2, class: cls });
    for (let i = 0; i <= 4; i++) {
        const count = Math.round((top * i) / 4),
            y = 202 - (180 * count) / top;
        line(48, y, 474, y, 'gridLine');
        svg(chart, 'text', { x: 40, y: y + 4, 'text-anchor': 'end' }, count);
    }
    const width = 426 / bins.length;
    bins.forEach((v, i) => {
        const h = (180 * v) / top;
        const bar = svg(chart, 'rect', {
            x: 48 + i * width + 0.6,
            y: 202 - h,
            width: width - 1.2,
            height: h,
            class: 'bin',
            'data-count': v,
        });
        svg(bar, 'title', {}, [a.tick(i, bins.length), a.tick(i + 1, bins.length)].join(' … ') + ' · ' + v);
    });
    for (const v of [mc.lower, mc.upper]) line(pos(v), 10, pos(v), 202, 'coverageMark');
    line(pos(mc.mean), 10, pos(mc.mean), 202, 'meanMark');
    line(48, 202, 474, 202, 'axisLine');
    for (const v of a.flat ? [min] : [min, a.tick(1, 2), max]) {
        const text = svg(chart, 'text', { x: pos(v), y: 226, 'text-anchor': 'middle' }, rounded(v, 7));
        svg(text, 'title', {}, v);
    }
    const legend = el('div', '', 'distributionKey');
    for (const [name, value, cls] of [
        [t('Trials', 'Ziehungen'), bins.reduce((s, n) => s + n, 0), 'frequency'],
        [t('Mean', 'Mittelwert'), rounded(mc.mean, 9), 'mean'],
        [
            t('Coverage', 'Überdeckung') + ' · ' + rounded(times(prob, '100')) + ' %',
            rounded(mc.lower, 8) + ' … ' + rounded(mc.upper, 8),
            'coverage',
        ],
    ]) {
        const key = el('div', '', cls);
        key.append(el('span', name), el('strong', value));
        legend.append(key);
    }
    parent.append(legend);
}

function scale(panel, input, result, t, el) {
    const { decision: d, gum } = result;
    const header = el('div', '', 'labLine');
    header.append(el('h3', t('Conformity decision', 'Konformitätsentscheidung')));
    panel.append(header);
    if (!d) {
        panel.append(
            el(
                'p',
                t(
                    'Enter both tolerance limits for a decision.',
                    'Für eine Entscheidung beide Toleranzgrenzen eingeben.',
                ),
                'labHint',
            ),
        );
        return;
    }
    const status = el('strong', t(...labels[d.status]), 'decision ' + d.status);
    status.id = 'labDecision';
    status.dataset.status = d.status;
    header.append(status);
    const u = unit(input.unit);
    const limits = bounds(input.value, gum.U);
    const multi = input.rule === 'nonBinary';
    const outer = [plus(input.lower, times('-1', d.w)), plus(input.upper, d.w)];
    const domain = axis([input.lower, input.upper, d.lo, d.hi, ...limits, ...outer, input.value]);
    const pos = (v) => 8 + 84 * domain.position(v);
    const chart = svg(panel, 'svg', {
        viewBox: '0 0 700 106',
        class: 'decisionScale',
        role: 'img',
        'aria-label': t('Tolerance and acceptance', 'Toleranz und Annahme') + ' · ' + status.textContent,
    });
    function region(left, right, cls) {
        svg(chart, 'rect', {
            x: 7 * left,
            width: 7 * Math.max(0, right - left),
            y: 30,
            height: 38,
            class: cls,
        });
    }
    region(0, 100, 'outside');
    if (multi) region(pos(outer[0]), pos(outer[1]), 'conditional');
    region(pos(input.lower), pos(input.upper), 'guardZone');
    region(pos(d.lo), pos(d.hi), 'accept');
    for (const v of [input.lower, input.upper]) {
        const x = pos(v) * 7;
        svg(chart, 'line', { x1: x, x2: x, y1: 23, y2: 75, class: 'axisLine' });
    }
    const left = pos(limits[0]) * 7,
        right = pos(limits[1]) * 7,
        mid = pos(input.value) * 7;
    svg(chart, 'path', { d: 'M' + left + ' 40v18m0 -9H' + right + 'm0 -9v18', class: 'uncertaintyMark' });
    svg(chart, 'circle', { cx: mid, cy: 49, r: 6, class: 'estimateMark' });
    svg(chart, 'text', { x: mid, y: 17, 'text-anchor': 'middle' }, rounded(input.value, 8));
    if (pos(input.upper) - pos(input.lower) > 24) {
        for (const v of [input.lower, input.upper])
            svg(chart, 'text', { x: pos(v) * 7, y: 94, 'text-anchor': 'middle' }, rounded(v, 8));
    }
    const legend = el('div', '', 'zoneLegend');
    for (const [cls, label] of [
        [
            'accept',
            (input.rule === 'failOnly' ? t(...labels.noFail) : t('Acceptance', 'Annahme')) +
                ' ' +
                rounded(d.lo, 10) +
                ' … ' +
                rounded(d.hi, 10) +
                ' ' +
                u,
        ],
        ['guardZone', t('Guard band', 'Schutzband') + ' ' + rounded(d.w, 7) + ' ' + u],
        ...(multi ? [['conditional', t('Conditional fail', 'Bedingt nicht bestanden')]] : []),
        ['outside', input.rule === 'passOnly' ? t(...labels.noPass) : t('Rejection', 'Ablehnung')],
        ['estimateMark', '±U ' + rounded(gum.U, 7) + ' ' + u],
    ]) {
        const l = el('span', label);
        const swatch = el('i', '', cls);
        l.prepend(swatch);
        legend.append(l);
    }
    panel.append(legend);
    const notes =
        t('Tolerance', 'Toleranz') +
        ' [' +
        input.lower +
        ', ' +
        input.upper +
        '] ' +
        u +
        ' · ' +
        (multi
            ? t(
                  'With a positive guard, inner edges and tolerance limits give a conditional pass.',
                  'Bei positivem Schutzband gilt auf den inneren Grenzen und Toleranzgrenzen „bedingt bestanden“.',
              )
            : t('Acceptance limits included.', 'Annahmegrenzen eingeschlossen.'));
    panel.append(el('p', notes, 'labHint'));
}

export function paintResults(panel, input, result, { t, el }) {
    panel.replaceChildren();
    const u = unit(input.unit);
    const heading = el('div', '', 'labLine');
    const match = el(
        'span',
        result.match
            ? t(
                  'TS and Rust agree · 12 significant digits',
                  'TS und Rust stimmen überein · 12 signifikante Stellen',
              )
            : t('TS and Rust differ', 'TS und Rust weichen ab'),
        result.match ? 'agree' : 'conflict',
    );
    match.id = 'labAgreement';
    heading.append(el('h3', 'Monte Carlo'), match);
    const graph = el('div', '', 'distribution');
    histogram(graph, result.ts.mc, input.probability, t, el);
    const table = el('table', '', 'labSummary');
    const headingRow = table.createTHead().insertRow();
    for (const label of [
        t('Method', 'Methode'),
        t('Standard uncertainty u', 'Standard\u00adunsicherheit u'),
        t('Interval', 'Intervall') + ' [' + u + ']',
    ])
        headingRow.append(el('th', label));
    const tbody = table.createTBody();
    for (const [engine, v] of Object.entries(
        result.match ? { ts: result.ts } : { ts: result.ts, rs: result.rs },
    )) {
        const gum = bounds(input.value, v.gum.U, 512);
        const prefix = result.match ? '' : engine === 'ts' ? 'TS · ' : 'Rust · ';
        for (const [method, standard, interval] of [
            ['GUM · k=' + input.k, v.gum.u, gum],
            ['MC · ' + rounded(times(input.probability, '100')) + ' %', v.mc.u, [v.mc.lower, v.mc.upper]],
        ]) {
            const tr = tbody.insertRow();
            for (const x of [
                prefix + method,
                rounded(standard, 7) + ' ' + u,
                interval.map((v) => rounded(v, 10)).join(' … '),
            ])
                tr.append(el('td', x));
        }
    }
    panel.append(heading, graph, table);
    const decision = el('section', '', 'decisionPanel');
    panel.append(decision);
    if (result.match) scale(decision, input, result.ts, t, el);
    else
        decision.append(
            el(
                'p',
                t(
                    'No shared decision. Histogram from DCC.TS. Inspect both results below.',
                    'Kein gemeinsames Urteil. Histogramm aus DCC.TS. Beide Ergebnisse stehen unten.',
                ),
                'conflict',
            ),
        );
    const details = el('details', '', 'labDetails');
    details.append(
        el(
            'summary',
            t('Calculation details and variance contributions', 'Rechendetails und Varianzbeiträge'),
        ),
    );
    for (const [key, r] of [
        ['DCC.TS', result.ts],
        ['DCC.RS', result.rs],
    ]) {
        const { histogram: unused, ...mc } = r.mc;
        details.append(
            el('h4', key),
            el(
                'pre',
                JSON.stringify(
                    {
                        gum: {
                            ...r.gum,
                            shares: r.gum.shares.map((allocated, i) => ({
                                name: input.components[i].name,
                                allocated,
                            })),
                        },
                        mc,
                        decision: r.decision,
                    },
                    null,
                    2,
                ),
            ),
        );
    }
    panel.append(details);
}
