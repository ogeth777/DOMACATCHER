import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const baseURL = process.env.PREVIEW_URL;
assert.ok(baseURL, 'PREVIEW_URL must be supplied by the deployed-runtime isolation check');
const preview = new URL(baseURL);
assert.equal(preview.protocol, 'https:', 'Preview must use HTTPS');
assert.ok(
  preview.hostname.endsWith('.workers.dev') && preview.hostname.includes('domacatcher-preview'),
  'Browser tests must run only against the isolated Cloudflare Preview hostname'
);

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const rootHtmlRoutes = readdirSync(repoRoot, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
  .map((entry) => '/' + entry.name);
const knowledgeHtmlRoutes = readdirSync(join(repoRoot, 'knowledge'), { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
  .map((entry) => '/knowledge/' + entry.name);
const routes = [...new Set(['/', ...rootHtmlRoutes, ...knowledgeHtmlRoutes])].sort();
assert.ok(routes.length >= 39, 'Browser coverage must include every published root and Knowledge Vault HTML page');
const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 1024, height: 768 },
  { name: 'mobile', width: 390, height: 844 },
  { name: 'small-mobile', width: 360, height: 800 }
];

const browser = await chromium.launch({ headless: true });
const pageErrors = [];
const layoutFailures = [];
const accessibilityFailures = new Set();
let checkedPages = 0;
try {
  for (const viewport of viewports) {
    const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
    page.on('pageerror', (error) => pageErrors.push(`${viewport.name} ${page.url()}: ${error.message}`));
    page.setDefaultNavigationTimeout(20000);
    const leaderboardMethods = [];
    await page.route('**/api/leaderboard', async (route) => {
      const method = route.request().method();
      leaderboardMethods.push(method);
      if (method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ leaderboard: [{ nickname: 'Preview Test', score: 1250 }] })
        });
      } else {
        // Preview browser smoke is read-only. Any write attempt must fail closed.
        await route.fulfill({
          status: 405,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Preview browser smoke is read-only' })
        });
      }
    });

    for (const route of routes) {
      const response = await page.goto(new URL(route, preview).toString(), {
        waitUntil: 'domcontentloaded',
        timeout: 20000
      });
      assert.ok(response, `${viewport.name} ${route}: navigation returned no response`);
      assert.equal(response.status(), 200, `${viewport.name} ${route}: expected HTTP 200`);

      const finalURL = new URL(page.url());
      assert.ok(
        finalURL.hostname.endsWith('.workers.dev') && finalURL.hostname.includes('domacatcher-preview'),
        `${viewport.name} ${route}: navigation escaped the isolated Preview hostname (${finalURL.hostname})`
      );

      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const accessibility = await page.evaluate(() => {
        const failures = [];
        const lang = document.documentElement.getAttribute('lang')?.trim();
        if (!lang) failures.push('document is missing html[lang]');
        if (!document.title.trim()) failures.push('document title is empty');
        const isVisible = (element) => {
          if (element.closest('[aria-hidden="true"]') || element.closest('[hidden]')) return false;
          const style = getComputedStyle(element);
          return style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0;
        };
        const textOf = (element) => (element?.textContent || '').replace(/\s+/g, ' ').trim();
        const accessibleName = (element) => {
          const aria = element.getAttribute('aria-label')?.trim();
          if (aria) return aria;
          const labelledBy = element.getAttribute('aria-labelledby');
          if (labelledBy) {
            const value = labelledBy.split(/\s+/).map((id) => textOf(document.getElementById(id))).filter(Boolean).join(' ');
            if (value) return value;
          }
          if (element.labels?.length) {
            const value = [...element.labels].map(textOf).filter(Boolean).join(' ');
            if (value) return value;
          }
          const text = textOf(element);
          if (text) return text;
          const imageAlt = [...element.querySelectorAll('img[alt]')].map((image) => image.getAttribute('alt') || '').filter(Boolean).join(' ');
          if (imageAlt) return imageAlt;
          return element.getAttribute('title')?.trim() || '';
        };
        for (const element of document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"]')) {
          if (!isVisible(element)) continue;
          if (!accessibleName(element)) {
            const identity = element.id ? '#' + element.id : element.tagName.toLowerCase() + (element.className && typeof element.className === 'string' ? '.' + element.className.trim().replace(/\s+/g, '.') : '');
            failures.push('interactive element has no accessible name: ' + identity);
          }
        }
        for (const image of document.querySelectorAll('img')) {
          if (!image.hasAttribute('alt')) {
            failures.push('image is missing an alt attribute: ' + (image.getAttribute('src') || '(no src)'));
          }
        }
        return failures;
      });
      if (accessibility.length) {
        for (const failure of accessibility) accessibilityFailures.add(viewport.name + ' ' + route + ': ' + failure);
      }
      const layout = await page.evaluate(() => ({
        viewportWidth: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
        bodyWidth: document.body.scrollWidth,
        title: document.title,
        hasBody: Boolean(document.body?.textContent?.trim()),
        offenders: [...document.querySelectorAll('body *')].map((element) => {
          const box = element.getBoundingClientRect();
          return {
            tag: element.tagName.toLowerCase(),
            id: element.id || '',
            className: typeof element.className === 'string' ? element.className.slice(0, 100) : '',
            left: Math.round(box.left),
            right: Math.round(box.right),
            width: Math.round(box.width)
          };
        }).filter((box) => box.right > window.innerWidth + 1 || box.left < -1)
          .sort((a, b) => b.right - a.right).slice(0, 8)
      }));
      assert.ok(layout.hasBody, `${viewport.name} ${route}: empty page body`);
      if (layout.documentWidth > viewport.width + 1 || layout.bodyWidth > viewport.width + 1) {
        layoutFailures.push(
          `${viewport.name} ${route}: viewport=${viewport.width}px, client=${layout.viewportWidth}px, document=${layout.documentWidth}px, body=${layout.bodyWidth}px, offenders=${JSON.stringify(layout.offenders)}`
        );
      }
      checkedPages += 1;

      if (route === '/daily-challenge.html' && viewport.name === 'desktop') {
        await page.waitForFunction(
          () => {
            const title = document.getElementById('task-title')?.textContent?.trim() || '';
            return Boolean(title && !title.includes('Preparing your daily objective'));
          },
          null,
          { timeout: 8000 }
        );
        const title = await page.locator('#task-title').textContent();
        assert.ok(title?.trim(), 'Daily Challenge must render a real task title or a clear fallback');
        assert.equal(await page.locator('#continuity-note').count(), 1, 'Daily Challenge must expose its continuity note');
        const note = 'Preview-only continuity regression: one genuine next step.';
        await page.locator('#continuity-note').fill(note);
        await page.locator('#save-note').click();
        assert.equal(await page.locator('#note-status').textContent(), 'Saved on this device.');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(
          () => {
            const title = document.getElementById('task-title')?.textContent?.trim() || '';
            return Boolean(title && !title.includes('Preparing your daily objective'));
          },
          null,
          { timeout: 8000 }
        );
        assert.equal(await page.locator('#continuity-note').inputValue(), note,
          'Daily Challenge continuity note must survive a reload on this device');
        await page.locator('#clear-note').click();
        assert.equal(await page.locator('#continuity-note').inputValue(), '',
          'Daily Challenge clear action must empty the note');
        assert.equal(await page.locator('#note-status').textContent(), 'Device note cleared.');
        assert.ok(!await page.evaluate(() => localStorage.getItem('doma-catcher-continuity-note-v1')),
          'Daily Challenge clear action must remove the localStorage value');
      }

      if (route === '/') {
        await page.locator('.ce-home').waitFor({ state: 'visible' });
        await page.locator('#startScreen').waitFor({ state: 'visible' });
        const header = await page.locator('.ce-home').boundingBox();
        assert.ok(header, `${viewport.name}: homepage header has no layout box`);
        assert.ok(header.x >= -1 && header.x + header.width <= viewport.width + 1,
          `${viewport.name}: homepage header exceeds the viewport bounds`);
        assert.equal(await page.locator('#gameCanvas').count(), 1, 'homepage must preserve the game canvas');
        if (viewport.name === 'desktop' || viewport.name === 'mobile') {
          await page.locator('#startBtn').click();
          await page.waitForFunction(
            () => window.DOMACatcherAgent?.getState().status === 'playing',
            null,
            { timeout: 8000 }
          );
          await page.locator('#pauseBtn').waitFor({ state: 'visible' });
          await page.locator('#pauseBtn').click();
          await page.waitForFunction(
            () => window.DOMACatcherAgent?.getState().status === 'paused',
            null,
            { timeout: 5000 }
          );
          await page.locator('#resumeBtn').click();
          await page.waitForFunction(
            () => window.DOMACatcherAgent?.getState().status === 'playing',
            null,
            { timeout: 5000 }
          );
          // Exercise the real leaderboard UI with a read-only in-memory API fixture.
          const leaderboardTrigger = page.locator('#quickLeaderboardBtn');
          await leaderboardTrigger.click();
          await page.locator('#leaderboardScreen.active').waitFor({ state: 'visible', timeout: 5000 });
          await page.locator('#leaderboardList li').filter({ hasText: 'Preview Test' }).waitFor({ state: 'visible', timeout: 5000 });
          assert.equal(await page.locator('#leaderboardStatus').textContent(), 'Top 50 players · shared leaderboard');
          assert.deepEqual(leaderboardMethods, ['GET'], 'opening the leaderboard must be read-only');
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => document.getElementById('leaderboardScreen')?.getAttribute('aria-hidden') === 'true');
          assert.equal(
            await page.evaluate(() => document.activeElement?.id),
            'quickLeaderboardBtn',
            'closing the leaderboard with Escape must return keyboard focus to its trigger'
          );
          assert.deepEqual(leaderboardMethods, ['GET'], 'leaderboard UI must not issue write requests');
        }
      }
    }
    await page.close();
  }

  assert.deepEqual(layoutFailures, [], 'No horizontal overflow is allowed across tested pages/viewports');
  assert.deepEqual([...accessibilityFailures], [], 'All pages must have document metadata, accessible interactive names, and image alt attributes');
  assert.deepEqual(pageErrors, [], 'No uncaught JavaScript page errors are allowed');

  console.log(
    'PASS Preview browser E2E: ' + checkedPages + ' page/view combinations across ' +
    routes.length + ' HTML routes at desktop 1440px, tablet 1024px, mobile 390px and small mobile 360px; no horizontal overflow, accessibility-name/alt/document metadata violations or uncaught JS errors; homepage header/canvas, game start/pause/resume, mocked read-only leaderboard and Escape focus return, plus Daily Challenge local continuity save/reload/clear verified. ' + preview.href
  );
} finally {
  await browser.close();
}
