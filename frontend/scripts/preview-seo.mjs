import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, relative, resolve, sep } from 'node:path';
import { createSeoHandler } from '../seo/compiled/storefront.mjs';
import { publicCatalog } from '../../shared/storefrontSeo.js';

const argument = name => process.argv[process.argv.indexOf(name) + 1];
const root = resolve(process.argv.includes('--dir') ? argument('--dir') : 'dist');
const port = Number(process.argv.includes('--port') ? argument('--port') : 4173);
const loadCatalog = process.env.SEO_CATALOG_FIXTURE ? async () => publicCatalog(JSON.parse(await readFile(process.env.SEO_CATALOG_FIXTURE, 'utf8'))) : undefined;
const handler = createSeoHandler({ ...(loadCatalog ? { loadCatalog } : {}) });
const mime = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.txt': 'text/plain', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
createServer(async (req, res) => {
    try {
        const url = new URL(req.url, 'http://localhost');
        const file = resolve(root, '.' + decodeURIComponent(url.pathname));
        const fromRoot = relative(root, file);
        if (fromRoot === '..' || fromRoot.startsWith('..' + sep) || resolve(file) === root) {
            if (file !== root) { res.statusCode = 403; return res.end(); }
        } else if ((await stat(file).catch(() => null))?.isFile()) {
            res.setHeader('Content-Type', `${mime[extname(file)] || 'application/octet-stream'}; charset=utf-8`);
            return res.end(req.method === 'HEAD' ? '' : await readFile(file));
        }
        req.query = { seo_path: url.pathname };
        await handler(req, res);
    } catch { res.statusCode = 500; res.end('Preview error'); }
}).listen(port, '127.0.0.1', () => console.log(`SEO preview: http://127.0.0.1:${port}`));
