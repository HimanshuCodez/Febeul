import { readFile, writeFile, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { build } from 'vite';

const output = resolve(process.argv[2] || 'dist');
const index = join(output, 'index.html');
const template = await readFile(index, 'utf8');
if (!template.includes('<!--seo-head-start-->') || !template.includes('<div id="root"></div>')) throw new Error('SEO template markers are missing from the Vite build.');
await writeFile(new URL('../seo/template.html', import.meta.url), template);
await build({ configFile: false, logLevel: 'error', build: {
    ssr: 'seo/server-entry.js', outDir: 'seo/compiled', emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: 'storefront.mjs' } },
} });
// A physical root index would take precedence over Vercel's SSR rewrite.
// Move only this generated file; keep every built asset and public file intact.
await unlink(index);
