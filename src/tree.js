// Keep one focus target even when scrolling a large document. Only rows near
// the viewport are mounted. Indexes are stable across expansion and filtering.
export function createTree({ $, el, t, icon, showFindings }) {
    const tree = $('tree'),
        query = $('query'),
        source = $('source');
    const height = 31;
    const expanded = new Set();
    let nodes = [],
        marks,
        selected = 0,
        visible = [],
        hits = [],
        hit = 0,
        xml = false;
    function rebuild() {
        visible = [];
        function add(id, depth, position, siblings) {
            visible.push({ id, depth, position, siblings });
            const { children } = nodes[id];
            if (expanded.has(id))
                children.forEach((child, i) => add(child, depth + 1, i + 1, children.length));
        }
        if (nodes.length) add(0, 0, 1, 1);
    }
    function draw() {
        if ($('explorer').hidden) return;
        const first = Math.max(0, Math.floor(tree.scrollTop / height) - 6);
        const end = Math.min(visible.length, first + Math.ceil(tree.clientHeight / height) + 13);
        const list = document.createDocumentFragment();
        tree.removeAttribute('aria-activedescendant');
        for (let i = first; i < end; i++) {
            const { id, depth, position, siblings } = visible[i];
            const n = nodes[id],
                open = expanded.has(id);
            const row = el('div', '', 'branch');
            row.id = 'node-' + id;
            row.setAttribute('role', 'treeitem');
            row.setAttribute('aria-level', depth + 1);
            row.setAttribute('aria-posinset', position);
            row.setAttribute('aria-setsize', siblings);
            row.setAttribute('aria-selected', id === selected);
            if (id === selected) tree.setAttribute('aria-activedescendant', row.id);
            row.style.top = i * height + 'px';
            const indent = el('span', '', 'guides');
            indent.style.width = Math.min(depth, tree.clientWidth < 450 ? 5 : 12) * 16 + 'px';
            const arrow = el('i');
            if (n.children.length) {
                arrow.append(icon(open ? 'down' : 'right'));
                row.setAttribute('aria-expanded', open);
            }
            const label = el('span', '', 'nodeName');
            label.append(
                el('span', (n.attribute ? '@' : '') + n.name.slice(0, -n.local.length)),
                n.local,
                n.occurrence > 1 ? '[' + n.occurrence + ']' : '',
            );
            row.append(indent, arrow, label);
            if (n.text.trim()) row.append(el('span', n.text.slice(0, 180), 'nodeValue'));
            const found = marks.get(id);
            if (found) row.append(el('span', found.length, 'nodeMark ' + severity(found)));
            row.onclick = () => {
                tree.focus({ preventScroll: true });
                if (n.children.length) toggle(id);
                else select(id);
            };
            list.append(row);
        }
        tree.firstChild?.replaceChildren(list);
    }
    function severity(rows) {
        return rows.some((r) => r.role === 'error')
            ? 'error'
            : rows.some((r) => r.role === 'warning')
              ? 'warning'
              : 'information';
    }
    function sourceJump(n) {
        mode(false);
        const text = source.value;
        let start = 0;
        for (let i = 1; i < n.line; i++) start = text.indexOf('\n', start) + 1;
        start += n.column - 1 + (n.line === 1 && text.startsWith('\uFEFF') ? 1 : 0);
        const token = (n.attribute ? '' : '<') + n.name;
        if (!text.startsWith(token, start)) return;
        source.focus({ preventScroll: true });
        source.setSelectionRange(start, start + token.length);
        const css = getComputedStyle(source);
        source.scrollTop = (n.line - 1) * parseFloat(css.lineHeight) - source.clientHeight / 3;
        const prefix = text.slice(text.lastIndexOf('\n', start - 1) + 1, start);
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.font = css.fontSize + ' ' + css.fontFamily;
        source.scrollLeft = ctx.measureText(prefix.replaceAll('\t', '  ')).width - source.clientWidth / 4;
        source.scrollIntoView({ block: 'nearest' });
    }
    function details() {
        const panel = $('selection');
        panel.replaceChildren();
        const n = nodes[selected];
        if (!n) return;
        const title = el('div', '', 'selectedTitle');
        const name = el('strong', (n.attribute ? '@' : '') + n.name);
        name.title = n.namespace;
        title.append(name);
        if (marks.has(selected)) {
            const button = el(
                'button',
                t('Findings', 'Befunde') + ' (' + marks.get(selected).length + ')',
                'link',
            );
            button.onclick = () => showFindings(selected);
            title.append(button);
        }
        if (xml && n.line) {
            const jump = el('button', t('Show source', 'Zur Quelle') + ' ' + n.line + ':' + n.column, 'link');
            jump.onclick = () => sourceJump(n);
            title.append(jump);
        } else if (!xml) title.append(el('small', t('Decoded XML', 'Dekodiertes XML')));
        const path = [];
        for (let id = selected; id !== null; id = nodes[id].parent) {
            const item = nodes[id];
            path.unshift(item.attribute ? '@' + item.name : item.name + '[' + item.occurrence + ']');
        }
        const trail = el('div', '', 'trail');
        trail.append(el('bdi', '/' + path.join('/')));
        trail.title = trail.textContent;
        panel.append(title, trail);
        if (n.text.trim()) panel.append(el('div', n.text + (n.shortened ? '…' : ''), 'value'));
        if (n.namespace) panel.append(el('div', n.namespace, 'uri'));
    }
    function select(id, focus = false) {
        if (!nodes[id]) return;
        selected = id;
        for (let p = nodes[id].parent; p !== null; p = nodes[p].parent) expanded.add(p);
        rebuild();
        details();
        // Set the scroll extent before revealing a newly expanded branch.
        if (!tree.firstChild) tree.append(el('div', '', 'branches'));
        tree.firstChild.style.height = visible.length * height + 'px';
        reveal();
        if (focus) {
            tree.focus({ preventScroll: true });
            $('drop').scrollIntoView({ block: 'nearest' });
        }
    }
    function reveal() {
        if ($('explorer').hidden) return;
        const index = visible.findIndex((v) => v.id === selected);
        const top = index * height;
        if (top < tree.scrollTop || top + height + 8 > tree.scrollTop + tree.clientHeight) {
            const rows = Math.floor((tree.clientHeight - 8) / height);
            tree.scrollTop = Math.max(0, (index - Math.floor(rows / 2)) * height);
        }
        draw();
    }
    function toggle(id) {
        if (expanded.has(id)) expanded.delete(id);
        else expanded.add(id);
        select(id);
    }
    function mode(active) {
        $('editor').hidden = active;
        $('explorer').hidden = !active;
        $('treeMode').setAttribute('aria-pressed', active);
        $('sourceMode').setAttribute('aria-pressed', !active);
    }
    function open(id) {
        if (!nodes[id]) return;
        if (id !== selected) {
            query.value = '';
            search();
        }
        mode(true);
        select(id, true);
    }
    function search(step = 0) {
        const term = query.value.trim().toLowerCase();
        if (!step) {
            hits = [];
            hit = 0;
            if (term)
                nodes.forEach((n, i) => {
                    if (
                        n.name.toLowerCase().includes(term) ||
                        n.text.toLowerCase().includes(term) ||
                        (n.attribute && ('@' + n.name).toLowerCase().includes(term))
                    )
                        hits.push(i);
                });
        }
        if (hits.length) {
            hit = (hit + step + hits.length) % hits.length;
            select(hits[hit]);
        }
        $('hits').textContent = term ? (hits.length ? hit + 1 + '/' + hits.length : '0') : '';
        $('next').disabled = $('previous').disabled = !hits.length;
    }
    $('treeMode').onclick = () => open(selected);
    $('sourceMode').onclick = () => mode(false);
    tree.onscroll = draw;
    new ResizeObserver(reveal).observe(tree);
    $('collapse').onclick = () => {
        expanded.clear();
        select(0);
    };
    query.oninput = () => search();
    query.onkeydown = (e) => {
        if (e.key === 'Enter') search(e.shiftKey ? -1 : 1);
    };
    $('previous').onclick = () => search(-1);
    $('next').onclick = () => search(1);
    tree.onkeydown = (e) => {
        const index = visible.findIndex((v) => v.id === selected);
        const n = nodes[selected];
        switch (e.key) {
            case 'ArrowDown':
                select(visible[index + 1]?.id);
                break;
            case 'ArrowUp':
                select(visible[index - 1]?.id);
                break;
            case 'Home':
                select(0);
                break;
            case 'End':
                select(visible.at(-1)?.id);
                break;
            case 'ArrowRight':
                if (expanded.has(selected)) select(n.children[0]);
                else if (n.children.length) toggle(selected);
                break;
            case 'ArrowLeft':
                if (expanded.has(selected)) toggle(selected);
                else if (n.parent !== null) select(n.parent);
                break;
            case 'Enter':
            case ' ':
                if (n.children.length) toggle(selected);
                else if (marks.has(selected)) showFindings(selected);
                else if (xml) sourceJump(n);
                break;
            default:
                return;
        }
        e.preventDefault();
    };
    function update(data, links) {
        if (nodes !== data?.tree?.nodes) {
            nodes = data?.tree?.nodes || [];
            marks = links;
            xml = data?.report.format === 'XML';
            expanded.clear();
            expanded.add(0);
            selected = 0;
            visible = [];
            query.value = '';
            search();
            tree.replaceChildren();
            mode(false);
            $('treeMode').disabled = !nodes.length;
            $('treeLimit').hidden = !data?.tree?.truncated;
        }
        tree.setAttribute('aria-label', t('Document tree', 'Dokumentbaum'));
        query.placeholder = t('Search elements and values', 'Elemente und Werte suchen');
        query.setAttribute('aria-label', query.placeholder);
        for (const [id, label] of Object.entries({
            previous: t('Previous result', 'Vorheriger Treffer'),
            next: t('Next result', 'Nächster Treffer'),
            collapse: t('Collapse all', 'Alle einklappen'),
        })) {
            $(id).title = label;
            $(id).setAttribute('aria-label', label);
        }
        if (!nodes.length) $('selection').replaceChildren();
        else if (!$('explorer').hidden) {
            details();
            draw();
        }
    }
    return { open, update };
}
