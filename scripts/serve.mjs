import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
const types = {
    js: 'text/javascript',
    css: 'text/css',
    html: 'text/html',
    wasm: 'application/wasm',
    svg: 'image/svg+xml',
    xml: 'application/xml',
};
export function serve(port = 0) {
    const server = createServer(async (req, res) => {
        const file = req.url === '/' ? 'index.html' : req.url.slice(1);
        if (!/^[\w.-]+$/.test(file)) return res.writeHead(404).end();
        try {
            const data = await readFile(new URL('../dist/' + file, import.meta.url));
            res.writeHead(200, {
                'Content-Type': types[file.split('.').pop()] || 'text/plain',
                'X-Content-Type-Options': 'nosniff',
                'Cache-Control': 'no-store',
                'Content-Security-Policy':
                    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            });
            res.end(data);
        } catch {
            res.writeHead(404).end();
        }
    });
    return new Promise((resolve, reject) =>
        server.once('error', reject).listen(port, '127.0.0.1', () => resolve(server)),
    );
}
if (import.meta.main) {
    const server = await serve(Number(process.env.PORT || 4173));
    console.log('http://127.0.0.1:' + server.address().port);
}
