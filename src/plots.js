import { axis, compare, decimal, scaled, format } from './decimal.js';

const units = new Map(
    Object.entries({
        '\\volt': 'V',
        '\\milli\\volt': 'mV',
        '\\micro\\volt': 'µV',
        '\\ampere': 'A',
        '\\milli\\ampere': 'mA',
        '\\ohm': 'Ω',
        '\\radian': 'rad',
        '\\kelvin': 'K',
        '\\metre': 'm',
        '\\second': 's',
        '\\one': '1',
        '\\volt\\tothe{2}': 'V²',
        '\\milli\\volt\\tothe{2}': 'mV²',
    }),
);
export const unit = (v) => units.get(v) || v;
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const windowSize = 160;
function compactNumber(raw) {
    const d = decimal(raw);
    if (!d || raw.length <= 6) return clip(raw, 6);
    if (d.scale <= 3) return clip(raw, 6);
    const divisor = 10n ** BigInt(d.scale - 3);
    const magnitude = ((d.n < 0n ? -d.n : d.n) + divisor / 2n) / divisor;
    if (!magnitude && d.n) {
        const digits = (d.n < 0n ? -d.n : d.n).toString();
        return (d.n < 0n ? '-' : '') + digits[0] + 'e' + (digits.length - d.scale - 1);
    }
    return clip(format(d.n < 0n ? -magnitude : magnitude, 3), 6);
}
function svg(parent, name, attrs, content) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (content !== undefined) node.textContent = content;
    parent.append(node);
    return node;
}
function ticks(model, count) {
    return model.flat
        ? [model.tick(0, 1)]
        : Array.from({ length: count + 1 }, (_, i) => model.tick(i, count));
}

export function createPlots({ $, el, t, icon, open, explore }) {
    const pane = $('measurements');
    let current, series, matrices, yIndex, xIndex, index, zoom, showIntervals, mIndex, row, col, rho;
    const title = (s, i) => s.label || t('Series ', 'Messreihe ') + (i + 1);
    let frame;
    const observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
            if (!pane.hidden && series?.length) draw();
        });
    });
    function button(label, fn, cls = '', glyph) {
        const b = el('button', glyph ? '' : label, cls);
        b.type = 'button';
        if (glyph) {
            b.append(icon(glyph));
            b.title = label;
            b.setAttribute('aria-label', label);
        }
        b.onclick = fn;
        return b;
    }
    function selector(id, label, items, value, change) {
        const s = el('select');
        s.id = id;
        s.setAttribute('aria-label', label);
        s.title = label;
        for (const [key, caption] of items) s.add(new Option(caption, String(key)));
        s.value = String(value);
        s.onchange = () => change(Number(s.value));
        return s;
    }
    function detail(box, items, id) {
        box.replaceChildren(
            ...items.map(([k, v]) => {
                const part = el('span');
                part.append(el('strong', k + ' '), v);
                return part;
            }),
            button(t('Show in tree', 'Im Baum zeigen'), () => open(id), 'link'),
        );
    }
    function selectPoint(i) {
        index = Math.max(0, Math.min(series[yIndex].points.length - 1, i));
        draw();
    }
    function chart(section) {
        const y = series[yIndex];
        const heading = y.component
            ? y.component === 'polar'
                ? t('Polar coordinates', 'Polarkoordinaten')
                : t('Complex plane', 'Komplexe Ebene')
            : xIndex < 0
              ? t('Readings', 'Messwerte')
              : t('Calibration curve', 'Kalibrierkurve');
        section.append(el('h3', heading));
        const tools = el('div', '', 'plotTools');
        const options = series.map((s, i) => [i, title(s, i) + ' [' + unit(s.unit) + ']']);
        const ys = selector('measureY', t('Vertical axis', 'Y-Achse'), options, yIndex, (i) => {
            yIndex = i;
            xIndex = series[i].reference ?? -1;
            index = zoom = 0;
            render();
        });
        tools.append(ys);
        if (!y.component && y.complete && y.points.length > 1) {
            const peers = options.filter(
                ([i]) =>
                    i !== yIndex &&
                    series[i].complete &&
                    !series[i].component &&
                    series[i].points.length === y.points.length,
            );
            if (peers.length)
                tools.append(
                    selector(
                        'measureX',
                        t('Horizontal axis', 'X-Achse'),
                        [[-1, t('Reading no.', 'Messwert-Nr.')], ...peers],
                        xIndex,
                        (i) => {
                            xIndex = i;
                            zoom = 0;
                            render();
                        },
                    ),
                );
        }
        if (y.points.some((p) => p.interval) || series[xIndex]?.points.some((p) => p.interval)) {
            const label = el('label'),
                box = el('input');
            box.type = 'checkbox';
            box.checked = showIntervals;
            box.id = 'intervals';
            box.onchange = () => {
                showIntervals = box.checked;
                draw();
            };
            label.append(box, t('Intervals', 'Intervalle'));
            tools.append(label);
        }
        const controls = el('div', '', 'zoom');
        const out = button(
            t('Zoom out', 'Verkleinern'),
            () => {
                zoom--;
                draw();
            },
            '',
            'minus',
        );
        const into = button(
            t('Zoom in', 'Vergrößern'),
            () => {
                zoom++;
                draw();
            },
            '',
            'plus',
        );
        const reset = button(
            t('Reset view', 'Ansicht zurücksetzen'),
            () => {
                zoom = 0;
                draw();
            },
            '',
            'reset',
        );
        out.id = 'zoomOut';
        into.id = 'zoomIn';
        reset.id = 'resetPlot';
        controls.append(out, into, reset);
        tools.append(controls);
        section.append(tools);
        const area = el('div', '', 'plotArea');
        area.id = 'graph';
        const chart = svg(area, 'svg', { role: 'img', 'aria-label': heading });
        const slider = el('input');
        slider.type = 'range';
        slider.id = 'pointIndex';
        slider.min = 1;
        slider.max = y.points.length;
        slider.setAttribute('aria-label', t('Select reading', 'Messwert auswählen'));
        slider.oninput = () => selectPoint(slider.valueAsNumber - 1);
        slider.hidden = y.points.length <= 1;
        const info = el('div', '', 'plotInfo');
        info.id = 'readingInfo';
        info.setAttribute('aria-live', 'polite');
        section.append(area, slider, info);
        observer.observe(area);
    }
    function draw() {
        const area = $('graph');
        if (!area || !area.clientWidth) return;
        const chart = area.firstChild;
        const w = area.clientWidth,
            h = w < 460 ? 280 : 352;
        chart.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
        chart.replaceChildren();
        const y = series[yIndex],
            x = series[xIndex],
            p = y.points[index];
        const xName = y.component
            ? y.component === 'polar'
                ? t('Magnitude', 'Betrag')
                : 'Re'
            : x
              ? title(x, xIndex)
              : t('Reading no.', 'Messwert-Nr.');
        const yName = y.component ? (y.component === 'polar' ? 'Phase' : 'Im') : title(y, yIndex);
        const ux = y.component ? unit(y.xUnit) : x ? unit(x.unit) : '',
            uy = unit(y.unit);
        const n = y.points.length;
        const count = Math.min(n, Math.max(3, Math.ceil(Math.min(n, windowSize) / 2 ** zoom)));
        $('zoomOut').disabled = $('resetPlot').disabled = !zoom;
        $('zoomIn').disabled = count <= 3;
        const start = Math.min(n - count, Math.max(0, index - Math.floor(count / 2)));
        const points = y.points.slice(start, start + count).map((pt, i) => ({
            ...pt,
            vx: pt.x ?? x?.points[start + i].raw ?? String(pt.ordinal),
            xi: x?.points[start + i].interval,
            i: start + i,
        }));
        const a = axis(
            points.flatMap((pt) => (showIntervals && pt.xi ? [pt.vx, pt.xi.low, pt.xi.high] : [pt.vx])),
        );
        const b = axis(
            points.flatMap((pt) =>
                showIntervals && pt.interval ? [pt.raw, pt.interval.low, pt.interval.high] : [pt.raw],
            ),
            true,
        );
        const yl = ticks(b, b.divisions || 1);
        // Keep axis labels legible without rounding a high-precision reading
        // into a different one. Full inputs are available in the inspector.
        const margin = Math.min(w * 0.32, Math.max(64, Math.max(...yl.map((v) => v.length)) * 7 + 32));
        const right = w - 26,
            bottom = h - 55,
            top = 18;
        const X = (v) => margin + a.position(v) * (right - margin);
        const Y = (v) => bottom - b.position(v) * (bottom - top);
        const text = (x, y, str, attrs = {}) => svg(chart, 'text', { x, y, ...attrs }, str);
        const line = (x1, y1, x2, y2, cls) => svg(chart, 'line', { x1, y1, x2, y2, class: cls });
        for (const v of yl) {
            const yy = Y(v);
            line(margin, yy, right, yy, 'gridLine');
            const label = text(margin - 9, yy + 4, clip(v, Math.max(3, Math.floor((margin - 20) / 7))), {
                'text-anchor': 'end',
            });
            svg(label, 'title', {}, v);
        }
        const monotonous =
            points.every((v, i) => !i || compare(v.vx, points[i - 1].vx) > 0n) ||
            points.every((v, i) => !i || compare(v.vx, points[i - 1].vx) < 0n);
        const xs = monotonous
            ? points.map((pt) => pt.vx).sort((a, b) => (compare(a, b) < 0n ? -1 : 1))
            : ticks(a, w < 460 ? 2 : 4);
        let last = -Infinity;
        for (const v of xs) {
            const xx = X(v);
            if (xx - last < (w < 460 ? 48 : 64)) continue;
            line(xx, bottom + 9, xx, bottom + 14, 'axisLine');
            const label = text(xx, bottom + 29, clip(v, w < 460 ? 6 : 8));
            svg(label, 'title', {}, v);
            last = xx;
        }
        line(margin, top - 9, margin, bottom + 9, 'axisLine');
        line(margin, bottom + 9, right, bottom + 9, 'axisLine');
        text(
            (margin + right) / 2,
            h - 4,
            clip(xName + (ux ? ' [' + ux + ']' : ''), Math.floor((right - margin) / 7)),
        );
        text(0, 0, clip(yName + ' [' + uy + ']', 32), {
            transform: 'translate(13 ' + (bottom + top) / 2 + ') rotate(-90)',
        });
        const active = points[index - start];
        line(X(active.vx), top - 9, X(active.vx), bottom + 9, 'cursorLine');
        if (!y.component && y.complete && monotonous && count > 1)
            svg(chart, 'polyline', {
                points: points.map((pt) => X(pt.vx) + ',' + Y(pt.raw)).join(' '),
                class: 'seriesLine',
            });
        for (const pt of points) {
            const xx = X(pt.vx),
                yy = Y(pt.raw);
            if (pt.xi && showIntervals) {
                const lo = X(pt.xi.low),
                    hi = X(pt.xi.high);
                svg(chart, 'path', {
                    d: 'M' + lo + ' ' + yy + 'H' + hi + 'm0 -5v10M' + lo + ' ' + (yy - 5) + 'v10',
                    class: 'whisker horizontal',
                });
            }
            if (pt.interval && showIntervals) {
                const lo = Y(pt.interval.low),
                    hi = Y(pt.interval.high);
                svg(chart, 'path', {
                    d: 'M' + xx + ' ' + lo + 'V' + hi + 'm-5 0h10M' + (xx - 5) + ' ' + lo + 'h10',
                    class: 'whisker',
                });
            }
            if (pt.i === index) svg(chart, 'circle', { cx: xx, cy: yy, r: 10, class: 'activeDot' });
            const dot = svg(chart, 'circle', {
                cx: xx,
                cy: yy,
                r: pt.i === index ? 6 : count > 50 ? 3 : 5,
                class: 'dot',
                'data-point': pt.i,
            });
            svg(
                dot,
                'title',
                {},
                pt.vx +
                    ' ' +
                    ux +
                    ' · ' +
                    pt.raw +
                    ' ' +
                    uy +
                    (pt.interval ? ' [' + pt.interval.low + ', ' + pt.interval.high + ']' : ''),
            );
            dot.onclick = () => selectPoint(pt.i);
        }
        const details = [
            [xName, active.vx + ' ' + ux],
            [yName, p.raw + ' ' + uy],
        ];
        for (const [interval, axisUnit, direction] of [
            [active.xi, ux, 'X'],
            [p.interval, uy, 'Y'],
        ]) {
            if (!interval) continue;
            const { low, high, magnitude, k, p: prob, kind } = interval;
            const key = magnitude ? (kind === 'standardMU' ? '±u' : '±U') : t('Interval', 'Intervall');
            details.push([
                (active.xi ? direction + ' · ' : '') + key,
                (magnitude ? magnitude + ' ' : '') +
                    '[' +
                    low +
                    ', ' +
                    high +
                    '] ' +
                    axisUnit +
                    (k ? ' · k=' + k : '') +
                    (prob ? ' · p=' + prob : ''),
            ]);
        }
        const range = $('pointIndex');
        range.value = index + 1;
        const where = index + 1 + ' / ' + n;
        range.setAttribute('aria-valuetext', where + ' · ' + p.raw + ' ' + uy);
        range.title = where;
        if (count < n) details.unshift([t('Point', 'Punkt'), where]);
        detail($('readingInfo'), details, p.node);
        if (!y.component) {
            const launch = button(t('Open in lab', 'Im Labor öffnen'), () => explore(yIndex, index), 'link');
            launch.id = 'explorePoint';
            $('readingInfo').append(launch);
        }
    }

    function matrix(section) {
        const m = matrices[mIndex],
            n = m.cols.length;
        const heading = el('h3', 'Matrix');
        heading.append(el('small', title(m, mIndex) + ' · ' + n + ' × ' + n));
        section.append(heading);
        if (matrices.length > 1)
            section.append(
                selector(
                    'matrixIndex',
                    'Matrix',
                    matrices.map((s, i) => [i, title(s, i) + ' · ' + (i + 1)]),
                    mIndex,
                    (i) => {
                        mIndex = i;
                        row = col = 0;
                        rho = false;
                        render();
                    },
                ),
            );
        const tools = el('div', '', 'plotTools');
        for (const [mode, label] of [
            [false, t('Covariance', 'Kovarianz')],
            [true, t('Correlation', 'Korrelation')],
        ]) {
            const b = button(
                label,
                () => {
                    rho = mode;
                    render();
                    $(mode ? 'correlation' : 'covariance').focus({ preventScroll: true });
                },
                'switchPlot',
            );
            b.id = mode ? 'correlation' : 'covariance';
            b.setAttribute('aria-pressed', mode === rho);
            tools.append(b);
        }
        const status =
            m.status === 'ok'
                ? t('PSD check passed', 'PSD-Prüfung bestanden')
                : m.status === 'invalid'
                  ? t('Invalid matrix', 'Ungültige Matrix')
                  : t('PSD unresolved', 'PSD ungeklärt');
        const badge = el('span', status, 'plotStatus ' + m.status);
        tools.append(badge);
        section.append(tools);
        if (m.status !== 'ok')
            section.append(
                el(
                    'p',
                    ['ts', 'rs']
                        .map((k) => (k === 'ts' ? 'TS' : 'Rust') + ' · ' + (m.flags[k].join(', ') || '—'))
                        .join(' / '),
                    'plotNote',
                ),
            );

        const value = (c) => (rho ? c.rho : c.raw);
        const items = m.cols.flat();
        const uniform = items.every((item) => item.unit && item.unit === items[0].unit);
        let max = rho ? '1' : '0';
        if (!rho && uniform)
            for (const item of items) {
                const abs = item.raw.replace(/^[+-]/, '');
                if (compare(abs, max) > 0n) max = abs;
            }
        const denom = decimal(max);
        const box = el('div', '', 'heatScroll');
        const table = el('div', '', 'heat');
        table.style.gridTemplateColumns = '24px repeat(' + n + ',minmax(50px,1fr))';
        table.append(el('span'));
        for (let i = 1; i <= n; i++) {
            const header = el('b', i);
            header.dataset.header = '';
            table.append(header);
        }
        const info = el('div', '', 'plotInfo');
        info.id = 'pairInfo';
        info.setAttribute('aria-live', 'polite');
        function mark(r, c) {
            row = r;
            col = c;
            const item = m.cols[c][r];
            const selected = table.querySelector('[aria-pressed=true]');
            if (selected) selected.setAttribute('aria-pressed', false);
            table.querySelector('[data-cell="' + r + '-' + c + '"]').setAttribute('aria-pressed', true);
            detail(
                info,
                [
                    [
                        t('Pair', 'Paar') + ' (' + (r + 1) + ', ' + (c + 1) + ')',
                        rho
                            ? (item.rho ?? t('Undefined', 'Nicht definiert'))
                            : item.raw + ' ' + unit(item.unit),
                    ],
                ],
                item.node,
            );
        }
        let missing = false;
        for (let r = 0; r < n; r++) {
            table.append(el('b', r + 1));
            for (let c = 0; c < n; c++) {
                const v = value(m.cols[c][r]);
                const d = decimal(v);
                if (!d) missing = true;
                const cell = button(v ? compactNumber(v) : '—', () => mark(r, c), 'heatCell');
                cell.dataset.cell = r + '-' + c;
                cell.title = r + 1 + ', ' + (c + 1) + ' · ' + (v ?? '—');
                cell.setAttribute('aria-label', cell.title);
                if (d && denom.n && (uniform || rho)) {
                    const level = Number(
                        (scaled(d, denom.scale + d.scale) * 100n) / scaled(denom, denom.scale + d.scale),
                    );
                    cell.style.setProperty('--color', level < 0 ? '#ec7022' : '#00988d');
                    cell.style.setProperty('--level', Math.min(94, Math.abs(level) * 0.82 + 8) + '%');
                }
                table.append(cell);
            }
        }
        box.append(table);
        section.append(box);
        if ((rho || uniform) && denom.n && (!rho || items.some((item) => item.rho !== null))) {
            const legend = el('div', '', 'scaleBar');
            for (const v of ['−' + max, '0', max]) legend.append(el('span', clip(v, 12)));
            section.append(legend);
        }
        if (!uniform && !rho)
            section.append(
                el(
                    'p',
                    t(
                        'Mixed units. No shared color scale.',
                        'Verschiedene Einheiten. Keine gemeinsame Farbskala.',
                    ),
                    'plotNote',
                ),
            );
        if (rho && missing)
            section.append(
                el(
                    'p',
                    t(
                        '— Undefined for zero variance, incompatible units or unverified matrices.',
                        '— Bei Nullvarianz, unvereinbaren Einheiten oder ungeprüften Matrizen nicht definiert.',
                    ),
                    'plotNote',
                ),
            );
        section.append(info);
        mark(row, col);
    }
    function render() {
        observer.disconnect();
        pane.replaceChildren();
        const data = current?.plots;
        if (!data) {
            pane.append(
                el(
                    'p',
                    t(
                        'Validate a schema-valid certificate to explore its measurements.',
                        'Ein schemagültiges Zertifikat prüfen, um Messwerte anzuzeigen.',
                    ),
                ),
            );
            return;
        }
        if (!current.report.valid)
            pane.append(
                el(
                    'p',
                    t(
                        'Validation failed. These values are for inspection only.',
                        'Prüfung fehlgeschlagen. Werte nur zur Diagnose.',
                    ),
                    'plotWarning',
                ),
            );
        if (data.partial)
            pane.append(
                el(
                    'p',
                    t(
                        'Partial preview. Some values, intervals or matrices are unsupported or exceed display limits.',
                        'Teilansicht. Einige Werte, Intervalle oder Matrizen sind nicht darstellbar oder überschreiten die Anzeigegrenzen.',
                    ),
                    'plotWarning',
                ),
            );
        const grid = el('div', '', 'plotGrid');
        pane.append(grid);
        if (!series.length && !matrices.length) {
            pane.append(
                el(
                    'p',
                    t(
                        'No supported measurement series or matrices found.',
                        'Keine darstellbaren Messreihen oder Matrizen gefunden.',
                    ),
                ),
            );
            return;
        }
        if (series.length) {
            const left = el('section', '', 'chartPanel');
            grid.append(left);
            chart(left);
        }
        if (matrices.length) {
            const right = el('section', '', 'matrixPanel');
            grid.append(right);
            matrix(right);
        }
        if (series.length) draw();
    }
    function update(data) {
        if (current !== data) {
            current = data;
            series = data?.plots?.series || [];
            matrices = data?.plots?.matrices || [];
            mIndex = yIndex = zoom = 0;
            rho = false;
            showIntervals = true;
            const demo =
                data?.analysisExample &&
                series.length === 3 &&
                series[0].points.length === 7 &&
                series[1].points.length === 7 &&
                matrices[0]?.cols.length === 5;
            yIndex = Math.max(
                0,
                series.findIndex((s) => s.reference !== undefined),
            );
            xIndex = demo ? 1 : (series[yIndex]?.reference ?? -1);
            index = demo ? 3 : 0;
            row = demo ? 2 : 0;
            col = demo ? 3 : 0;
        }
        render();
    }
    return { update };
}
