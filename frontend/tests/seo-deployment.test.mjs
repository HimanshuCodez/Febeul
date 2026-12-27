import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

// Exercise only the generated function in an otherwise empty deployment directory.
// The previous preview tests had the source tree's HTML file available and missed
// Vercel's different filesystem layout.
const artifact = await readFile(new URL('../seo/compiled/storefront.mjs', import.meta.url), 'utf8');
async function isolated(script) {
    const directory = await mkdtemp(join(tmpdir(), 'febeul-seo-deployment-'));
    const file = join(directory, 'storefront.mjs');
    try {
        await writeFile(file, artifact);
        const program = `import assert from 'node:assert/strict';
          import handler, { createSeoHandler } from ${JSON.stringify(pathToFileURL(file).href)};
          const response = () => ({ statusCode: 200, headers: {}, body: '', setHeader(key, value) { this.headers[key.toLowerCase()] = value; }, end(value = '') { this.body = String(value); } });
          ${script}`;
        const result = spawnSync(process.execPath, ['--input-type=module', '-e', program], { cwd: directory, encoding: 'utf8', timeout: 10000, windowsHide: true });
        assert.equal(result.status, 0, result.stderr || result.error?.message);
    } finally {
        // Remove only the file and empty temporary directory created by this test.
        await unlink(file); await rmdir(directory);
    }
}

test('deployed default handler serves auth HTML without any runtime template file or project working directory', async () => {
    await isolated(`
      const res = response();
      await handler({ method: 'GET', url: '/auth' }, res);
      assert.equal(res.statusCode, 200);
      assert.ok(res.body.includes('type="module"'));
      assert.ok(res.body.includes('src="/assets/'));
      assert.equal(res.headers['x-robots-tag'], 'noindex, follow');
      assert.ok(!res.body.includes('Please try again shortly'));
    `);
});

test('isolated deployment renders home, collection and product pages from its embedded production HTML', async () => {
    await isolated(`
      const product = { _id: '507f1f77bcf86cd799439011', name: 'Satin Set', category: 'PAJAMAS', fabric: 'Satin', variations: [{ sku: 'SATIN', images: [], sizes: [{ size: 'M', price: 1299, stock: 3 }] }] };
      const render = createSeoHandler({ loadCatalog: async () => [product], preview: false });
      for (const path of ['/', '/products/pajamas', '/product/' + product._id]) {
        const res = response(); await render({ method: 'GET', url: path }, res);
        assert.equal(res.statusCode, 200);
        assert.ok(res.body.includes('<h1>'));
        assert.ok(res.body.includes('https://www.febeul.com' + path));
        assert.ok(res.body.includes('type="module"'));
        assert.ok(res.body.includes('src="/assets/'));
      }
    `);
});
