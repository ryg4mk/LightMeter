import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { once } from 'node:events';

test('the beta page identifies the publisher and requests no indexing', async ({ page }) => {
  await page.goto('');
  await expect(page).toHaveTitle('LightMeter v0.6.0 Beta | Roo’s Workshop');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('.beta-mark')).toHaveText('Beta');
  await expect(page.locator('.footer')).toContainText('Roo’s Workshop · v0.6.0 Beta');
});

test('a waiting PWA update activates from the UI and replaces its scoped offline cache', async ({ page, context }) => {
  const mount = '/LightMeter/';
  const unrelatedCache = 'lightmeter:unrelated:fixture';
  const assets = new Map(readdirSync('dist', { recursive:true, withFileTypes:true })
    .filter(file => file.isFile()).map(file => {
      const path = (file.parentPath + '/' + file.name).replaceAll('\\', '/');
      return [path.slice('dist/'.length), readFileSync(path)] as const;
    }));
  const index = assets.get('index.html')!.toString();
  const worker = assets.get('sw.js')!.toString();
  const revision = /const revision = "([^"]+)"/.exec(worker)![1];
  const mime: Record<string, string> = {
    '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.webmanifest':'application/manifest+json',
    '.png':'image/png',
  };
  let newer = false;
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://127.0.0.1').pathname;
    const name = path.slice(mount.length) || 'index.html';
    let asset: string | Buffer | undefined = path.startsWith(mount) ? assets.get(name) : undefined;
    if (newer && name === 'index.html') asset = index.replace('<html ', '<html data-release-probe="new" ');
    if (newer && name === 'sw.js') asset = worker.replace(revision, revision + '-update-fixture');
    if (!asset) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type':mime[extname(name)] ?? 'application/octet-stream', 'Cache-Control':'no-cache' }).end(asset);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port');
  const origin = 'http://127.0.0.1:' + address.port;
  const prefix = 'lightmeter:' + origin + mount + ':';
  try {
    await page.goto(origin + mount);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.evaluate(async name => { await caches.open(name); }, unrelatedCache);
    await page.locator('#mode-manual').click();
    await page.locator('#manual-ev').fill('7.5');
    await page.locator('#ev-form button').click();
    await expect(page.locator('#ev-value')).toHaveText('7.5');
    await expect(page.locator('#update-app')).toBeHidden();

    newer = true;
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
    await expect(page.locator('#update-app')).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-release-probe', 'new');
    await page.locator('#update-app').click();
    await expect(page.locator('html')).toHaveAttribute('data-release-probe', 'new');
    expect(await page.evaluate(() => caches.keys())).toEqual(expect.arrayContaining([
      unrelatedCache, prefix + revision + '-update-fixture',
    ]));
    expect(await page.evaluate(() => caches.keys())).not.toContain(prefix + revision);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-release-probe', 'new');
    await page.locator('#mode-manual').click();
    await expect(page.locator('#ev-value')).toHaveText('7.5');
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
