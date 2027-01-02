import { paintResults } from './lab-figures.js';
import { standardFromExpanded } from './lab-numbers.js';
import { unit } from './plots.js';

export function scenario() {
    return {
        value: '800.00',
        unit: '\\volt',
        k: '2',
        guard: '0.20',
        lower: '798.00',
        upper: '802.00',
        rule: 'binary',
        guardType: 'fixed',
        components: [
            { name: 'A', u: '0.40', c: '1' },
            { name: 'B', u: '0.20', c: '1' },
        ],
        rho: { '0-1': '0' },
        probability: '0.95',
        interval: 'symmetric',
        trials: 1000,
        seed: '340',
    };
}

export function createLab({ $, el, t, icon }) {
    const pane = $('lab');
    let documentData,
        series = [],
        source = -1,
        point = 0,
        input = scenario(),
        worker,
        timer,
        result,
        error = '',
        started = false;
    const label = (s, i) => s.label || t('Reading ', 'Messwert ') + (i + 1);
    const dec = (s) => s.trim().replace(',', '.');
    function stop() {
        clearTimeout(timer);
        worker?.terminate();
        worker = undefined;
    }
    function clear() {
        stop();
        result = undefined;
        error = '';
        if ($('labOutput')) output();
    }
    function select(i, n = 0) {
        clear();
        source = i;
        point = n;
        input = scenario();
        if (source >= 0) {
            const s = series[i],
                p = s.points[n],
                a = p.interval;
            let u = '';
            if (a?.standard) u = a.standard;
            else if (a?.kind === 'standardMU') u = a.magnitude;
            else if (a?.magnitude && a.k) u = standardFromExpanded(a.magnitude, a.k);
            input = {
                ...input,
                unit: s.unit,
                value: p.raw,
                components: [{ name: label(s, i).slice(0, 40), u, c: '1' }],
                rho: {},
                k: a?.magnitude && a.k ? a.k : '2',
                lower: '',
                upper: '',
                guard: '0',
            };
        }
        started = true;
        render();
        if (i < 0) calculate(false);
    }
    function output() {
        const panel = $('labOutput');
        panel.replaceChildren();
        $('calculate').disabled = $('calculateBelow').disabled = !!worker;
        if (result) {
            paintResults(panel, input, result, { t, el });
            return;
        }
        const errors = {
            number: t(
                'Enter finite decimals for every input. Supply both limits or leave both blank.',
                'Alle Felder benötigen Dezimalzahlen. Beide Grenzen eintragen oder beide leer lassen.',
            ),
            factor: t('Use a positive k.', 'k muss positiv sein.'),
            correlation: t(
                'Correlation must be between −1 and 1.',
                'Korrelationen müssen zwischen −1 und 1 liegen.',
            ),
            uncertainty: t(
                'Standard uncertainties must be non-negative.',
                'Standardunsicherheiten dürfen nicht negativ sein.',
            ),
            width: t(
                'The guard band leaves no acceptance range.',
                'Das Schutzband lässt keinen Annahmebereich übrig.',
            ),
            limits: t(
                'Lower limit must be below upper limit.',
                'Die Untergrenze muss kleiner als die Obergrenze sein.',
            ),
            guard: t('Use a non-negative guard.', 'Das Schutzband darf nicht negativ sein.'),
            sampling: t('Enter a seed with 1 to 10 digits.', 'Startwert mit 1 bis 10 Ziffern eingeben.'),
            timeout: t(
                'Time limit reached. Try fewer trials.',
                'Zeitlimit erreicht. Weniger Ziehungen versuchen.',
            ),
            worker: t('Calculation worker unavailable.', 'Rechenprozess nicht verfügbar.'),
        };
        const hint = el('div', '', 'labEmpty');
        if (worker) {
            hint.append(
                el('strong', t('Calculating in TypeScript and Rust…', 'TypeScript und Rust rechnen…')),
                button(t('Cancel', 'Abbrechen'), clear),
            );
        } else if (error) {
            hint.setAttribute('role', 'alert');
            hint.append(
                el(
                    'strong',
                    errors[error] ||
                        t('Check the model and correlation matrix.', 'Modell und Korrelationsmatrix prüfen.'),
                    'conflict',
                ),
            );
            if (!errors[error]) hint.append(el('p', error));
        } else {
            hint.append(
                el('strong', t('Ready to calculate', 'Bereit zur Berechnung')),
                el(
                    'p',
                    t(
                        'Set the uncertainty budget. Leave both tolerance limits blank for uncertainty only.',
                        'Unsicherheitsbudget eintragen. Für eine reine Unsicherheitsrechnung beide Toleranzgrenzen leer lassen.',
                    ),
                ),
            );
        }
        panel.append(hint);
    }
    function calculate(scroll = true) {
        stop();
        result = undefined;
        error = '';
        const w = new Worker('./worker.js', { type: 'module' });
        worker = w;
        output();
        function done(data) {
            if (w !== worker) return;
            stop();
            error = data.error || '';
            if (!error) result = data;
            output();
            if (scroll && !pane.hidden && matchMedia('(max-width: 950px)').matches)
                $('labOutput').scrollIntoView({ block: 'start' });
        }
        w.onmessage = ({ data }) => done(data);
        w.onerror = () => done({ error: 'worker' });
        timer = setTimeout(() => done({ error: 'timeout' }), 60000);
        w.postMessage({ lab: input });
    }
    function button(text, fn, cls = '', glyph) {
        const b = el('button', text, cls);
        b.type = 'button';
        b.onclick = fn;
        if (glyph) b.prepend(icon(glyph));
        return b;
    }
    function field(id, title, node) {
        const box = el('label', title);
        node.id = id;
        node.setAttribute('aria-label', title);
        box.append(node);
        return box;
    }
    function pick(id, title, value, options, fn) {
        const s = el('select');
        for (const [k, text] of options) s.add(new Option(text, k));
        s.value = String(value);
        s.onchange = () => fn(s.value);
        return field(id, title, s);
    }
    function edit(id, title, obj, key, name = false) {
        const e = el('input');
        e.type = 'text';
        e.maxLength = name ? 40 : 48;
        e.value = obj[key];
        if (!name) e.inputMode = 'decimal';
        e.oninput = () => {
            obj[key] = name ? e.value : dec(e.value);
            clear();
        };
        e.setAttribute('aria-label', title);
        e.id = id;
        return e;
    }
    function num(key, title) {
        return field('lab-' + key, title, edit('lab-' + key, title, input, key));
    }
    function choice(key, title, options, rerender = false) {
        return pick('lab-' + key, title, input[key], options, (v) => {
            input[key] = key === 'trials' ? Number(v) : v;
            clear();
            if (rerender) render();
        });
    }
    function pair(...items) {
        const line = el('div', '', 'labPair');
        line.append(...items);
        return line;
    }
    function budget(form, u) {
        const box = el('div', '', 'budgetBox');
        const head = el('div', '', 'budgetRow budgetTitle');
        const headers = [t('Component', 'Beitrag'), 'u [' + u + ']', t('Sensitivity', 'Sensitivität')];
        head.append(...headers.map((s) => el('span', s)));
        box.append(head);
        const rows = input.components;
        rows.forEach((v, i) => {
            const row = el('div', '', 'budgetRow');
            ['name', 'u', 'c'].forEach((key, j) =>
                row.append(edit('part-' + i + '-' + key, headers[j] + ' ' + (i + 1), v, key, j === 0)),
            );
            const del = button(
                '×',
                () => {
                    const old = rows.map((_, k) => k).filter((k) => k !== i);
                    const next = {};
                    old.forEach((a, j) =>
                        old.forEach((b, k) => {
                            if (j < k) next[j + '-' + k] = input.rho[a + '-' + b];
                        }),
                    );
                    rows.splice(i, 1);
                    input.rho = next;
                    clear();
                    render();
                },
                'removePart',
            );
            del.disabled = rows.length === 1;
            del.setAttribute('aria-label', t('Remove component ', 'Beitrag entfernen ') + (i + 1));
            row.append(del);
            box.append(row);
        });
        const add = button(
            t('+ Add component', '+ Beitrag hinzufügen'),
            () => {
                const i = rows.length;
                for (let j = 0; j < i; j++) input.rho[j + '-' + i] = '0';
                rows.push({ name: 'X' + (i + 1), u: '', c: '1' });
                clear();
                render();
                $('part-' + i + '-u').focus();
            },
            'link',
        );
        add.id = 'addPart';
        add.disabled = rows.length >= 6;
        box.append(add);
        form.append(box);
        if (rows.length > 1) {
            const corr = el('div', '', 'labCorrelations');
            for (let i = 0; i < rows.length; i++)
                for (let j = i + 1; j < rows.length; j++) {
                    const key = i + '-' + j,
                        name = t('Correlation', 'Korrelation') + ' ρ' + (i + 1) + ',' + (j + 1);
                    const id = 'rho-' + key;
                    corr.append(field(id, name, edit(id, name, input.rho, key)));
                }
            form.append(corr);
        }
    }
    function render() {
        const u = unit(input.unit);
        const top = el('div', '', 'labLine labHeader');
        const run = button(t('Calculate', 'Berechnen'), calculate, 'labRun', 'lab');
        run.id = 'calculate';
        const reset = button(t('Reset', 'Zurücksetzen'), () => select(source, point), '', 'reset');
        reset.id = 'resetLab';
        top.append(
            el('h3', t('Uncertainty & conformity', 'Unsicherheit und Konformität')),
            el(
                'span',
                t(
                    'Local scenario · Original certificate unchanged',
                    'Lokales Szenario · Originaldokument unverändert',
                ),
                'labHint',
            ),
            reset,
            run,
        );
        const grid = el('div', '', 'labGrid'),
            form = el('form', '', 'labForm');
        form.onsubmit = (e) => {
            e.preventDefault();
            calculate();
        };
        form.onkeydown = (e) => {
            if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
                e.preventDefault();
                calculate();
            }
        };
        const opts = [[-1, t('Example · 800.00 V', 'Beispiel · 800.00 V')]];
        series.forEach((s, i) => {
            if (!s.component) opts.push([i, label(s, i) + ' [' + unit(s.unit) + '] · ' + (i + 1)]);
        });
        const list = pick('labSource', t('Reading', 'Messwert'), source, opts, (v) => select(Number(v)));
        if (source >= 0 && series[source].points.length > 1) {
            const pts = series[source].points;
            const position = el('input');
            position.type = 'number';
            position.min = 1;
            position.max = pts.length;
            position.value = point + 1;
            position.onchange = () => {
                const i = position.valueAsNumber - 1;
                if (Number.isInteger(i) && i >= 0 && i < pts.length) select(source, i);
                else position.value = point + 1;
            };
            form.append(pair(list, field('labPoint', t('Point', 'Punkt') + ' / ' + pts.length, position)));
        } else form.append(list);
        if (source >= 0) {
            const note =
                t('Source value', 'Quellwert') +
                ' ' +
                series[source].points[point].raw +
                ' ' +
                u +
                (documentData.report.valid ? '' : t(' · Validation failed', ' · Prüfung fehlgeschlagen'));
            form.append(el('p', note, documentData.report.valid ? 'labHint' : 'conflict'));
        }
        form.append(
            pair(
                num('value', t('Estimate', 'Schätzwert') + ' [' + u + ']'),
                num('k', t('Coverage factor k', 'Erweiterungsfaktor k')),
            ),
        );
        budget(form, u);
        form.append(
            el(
                'p',
                t(
                    'Linear model with normally distributed inputs.',
                    'Lineares Modell mit normalverteilten Eingangsgrößen.',
                ),
                'labHint',
            ),
            pair(
                choice(
                    'trials',
                    t('Trials', 'Ziehungen'),
                    [1000, 5000, 10000].map((n) => [n, n]),
                ),
                choice('probability', t('MC coverage', 'MC-Überdeckung'), [
                    ['0.90', '90 %'],
                    ['0.95', '95 %'],
                    ['0.99', '99 %'],
                ]),
            ),
            pair(
                choice('interval', t('MC interval', 'MC-Intervall'), [
                    ['symmetric', t('Symmetric', 'Symmetrisch')],
                    ['shortest', t('Shortest', 'Kürzestes')],
                ]),
                num('seed', t('Seed', 'Startwert')),
            ),
        );
        form.append(
            el('h4', t('Tolerance limits', 'Toleranzgrenzen')),
            pair(
                num('lower', t('Lower', 'Untergrenze') + ' [' + u + ']'),
                num('upper', t('Upper', 'Obergrenze') + ' [' + u + ']'),
            ),
            pair(
                num(
                    'guard',
                    input.guardType === 'fixed'
                        ? t('Guard band', 'Schutzband') + ' [' + u + ']'
                        : t('Multiplier r', 'Multiplikator r'),
                ),
                choice(
                    'guardType',
                    t('Guard type', 'Schutzbandtyp'),
                    [
                        ['fixed', t('Fixed', 'Fest')],
                        ['expanded', 'w = r × U'],
                    ],
                    true,
                ),
            ),
            choice('rule', t('Decision rule', 'Entscheidungsregel'), [
                ['binary', t('Binary', 'Binär')],
                ['nonBinary', t('Non-binary', 'Nicht binär')],
                ['passOnly', 'pass / noPass'],
                ['failOnly', 'fail / noFail'],
            ]),
        );
        if (input.guardType === 'expanded')
            form.append(
                el(
                    'p',
                    t(
                        'r multiplies GUM U rounded to 12 significant digits.',
                        'r multipliziert GUM-U, gerundet auf 12 signifikante Stellen.',
                    ),
                    'labHint',
                ),
            );
        const submit = button(t('Calculate', 'Berechnen'), () => calculate(), 'labRun', 'lab');
        submit.id = 'calculateBelow';
        form.append(submit);
        const panel = el('div');
        panel.id = 'labOutput';
        panel.setAttribute('aria-live', 'polite');
        grid.append(form, panel);
        pane.replaceChildren(top, grid);
        output();
    }
    function update(data) {
        if (data !== documentData) {
            stop();
            documentData = data;
            series = data?.plots?.series || [];
            source = -1;
            point = 0;
            input = scenario();
            result = undefined;
            error = '';
            started = false;
            pane.replaceChildren();
        }
        if (!pane.hidden || started) render();
    }
    function show() {
        if (!started) select(-1);
        else render();
    }
    return { show, update, select };
}
