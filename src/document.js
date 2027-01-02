// A bounded, read-only view over the namespace-resolved parser tree. No XPath
// evaluation, DOM insertion of input markup, or re-serialization of signed XML.
const maxNodes = 25000;
const maxPath = 8192;
const lexical = (name) => (name.prefix ? name.prefix + ':' : '') + name.localName;

export function indexDocument(root, full) {
    const nodes = [];
    let truncated = false;
    function visit(element, parent, occurrence, attribute = false) {
        if (nodes.length === maxNodes) {
            truncated = true;
            return;
        }
        const { name, location } = element;
        const id = nodes.length;
        const text = attribute
            ? element.value
            : element.children
                  .filter((c) => c.kind === 'text')
                  .map((c) => c.value)
                  .join('');
        const node = {
            parent,
            children: [],
            occurrence,
            attribute,
            name: lexical(name),
            namespace:
                name.namespaceUri.length > 512 ? name.namespaceUri.slice(0, 512) + '…' : name.namespaceUri,
            local: name.localName,
            ...location,
            text: text.slice(0, 4096),
            shortened: text.length > 4096,
        };
        if (node.shortened) full?.set(id, text);
        nodes.push(node);
        if (parent !== null) nodes[parent].children.push(id);
        if (attribute) return;
        for (const attr of element.attributes) {
            visit(attr, id, 1, true);
            if (truncated) return;
        }
        const counts = new Map();
        for (const child of element.children) {
            if (child.kind !== 'element') continue;
            const { namespaceUri, localName } = child.name;
            if (!counts.has(namespaceUri)) counts.set(namespaceUri, new Map());
            const names = counts.get(namespaceUri);
            const index = (names.get(localName) || 0) + 1;
            names.set(localName, index);
            visit(child, id, index);
            if (truncated) return;
        }
    }
    visit(root, null, 1);
    return { nodes, truncated };
}

// Build indexes once. Only retain expanded paths actually requested by a
// diagnostic, rather than duplicating the full ancestry of every node.
export function locations(nodes, report) {
    const requested = new Set();
    const positions = new Map();
    const paths = new Map();
    const xsdPath = (message) => /^XSD: (\/Q\{.+?) \[/.exec(message)?.[1];
    for (const row of [report.ts, report.rs]) {
        for (const f of row.findings) requested.add(f.location);
        for (const msg of row.errors) requested.add(xsdPath(msg));
    }
    const ancestors = [];
    nodes.forEach((node, id) => {
        if (node.line) positions.set(node.line + ':' + node.column, id);
        while (ancestors.length && ancestors.at(-1).id !== node.parent) ancestors.pop();
        const parent = ancestors.length ? ancestors.at(-1).path : '';
        const name = 'Q{' + node.namespace + '}' + node.local;
        const step = node.attribute ? '@' + name : name + '[' + node.occurrence + ']';
        const path =
            parent === null || parent.length + step.length > maxPath || node.namespace.length > 512
                ? null
                : parent + '/' + step;
        if (path && requested.has(path)) paths.set(path, id);
        ancestors.push({ id, path });
    });
    function diagnostic(message) {
        const pos = /^Line (\d+), Pos (\d+):/.exec(message);
        return pos ? positions.get(pos[1] + ':' + pos[2]) : paths.get(xsdPath(message));
    }
    return { paths, diagnostic };
}
