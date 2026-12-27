import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseURL = process.env.BASE_URL || 'https://www.crytoedge.xyz';
const browser = await chromium.launch({ headless: true });
const failures = [];
const apiCalls = [];
try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    page.on('pageerror', error => failures.push(viewport.width + 'px page error: ' + error.message));
    page.on('console', message => { if (message.type() === 'error') failures.push(viewport.width + 'px console error: ' + message.text()); });
    await page.route('**/api/leaderboard', async route => {
      apiCalls.push({ method: route.request().method(), viewport: viewport.width });
      if (route.request().method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ leaderboard: [{ nickname: 'E2E Player', score: 1250 }] }) });
      } else {
        await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
      }
    });
    const response = await page.goto(baseURL, { waitUntil: 'networkidle', timeout: 30000 });
    assert.equal(response.status(), 200, 'homepage must load');
    await page.locator('#startScreen').waitFor({ state: 'visible' });
    await page.locator('.ce-home').waitFor({ state: 'visible' });
    for (const href of [
      'https://app.doma.xyz/join/puot3uu3rzm4m',
      'https://frontier.d3.com/r/84xwyxy58ctog',
      'https://x.com/domaprotocol',
      'https://x.com/OG_Cryptooo',
      'https://discord.gg/doma'
    ]) assert.equal(await page.locator('.ce-home a[href="' + href + '"]').count(), 1, 'header link exists: ' + href);

    await page.locator('#startBtn').click();
    await page.locator('#pauseBtn').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => window.DOMACatcherAgent.getState().status), 'playing');
    await page.locator('#pauseBtn').click();
    assert.equal(await page.evaluate(() => window.DOMACatcherAgent.getState().status), 'paused');
    await page.locator('#resumeBtn').click();
    assert.equal(await page.evaluate(() => window.DOMACatcherAgent.getState().status), 'playing');

    await page.locator('#quickLeaderboardBtn').click();
    await page.locator('#leaderboardScreen').waitFor({ state: 'visible' });
    await page.locator('#leaderboardList li').filter({ hasText: 'E2E Player' }).waitFor({ state: 'visible' });
    assert.ok(apiCalls.some(call => call.method === 'GET' && call.viewport === viewport.width), 'leaderboard GET is issued');

    if (viewport.width < 600) {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(overflow, false, 'mobile page must not have horizontal document overflow');
    }
    await page.close();
  }
  assert.deepEqual(failures, [], 'no browser console or uncaught page errors');
  console.log('Production browser E2E passed: desktop + mobile, header links, start/pause/resume, leaderboard fetch and render.');
} finally {
  await browser.close();
}
