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

    await page.locator('[data-mult="5"]').click();
    await page.locator('#startBtn').click();
    await page.locator('#pauseBtn').waitFor({ state: 'visible' });
    const started = await page.evaluate(() => window.DOMACatcherAgent.getState());
    assert.equal(started.status, 'playing');
    assert.equal(started.speed, 5, 'selected difficulty must reach the game state');
    const beforeMove = { score: started.score, lives: started.lives };
    await page.evaluate(() => window.DOMACatcherAgent.moveTo(999999, 300));
    const moved = await page.evaluate(() => window.DOMACatcherAgent.getState());
    assert.ok(moved.player.x <= moved.player.canvasWidth, 'agent movement must clamp to the canvas');
    assert.deepEqual({ score: moved.score, lives: moved.lives }, beforeMove, 'movement API must not alter score or lives');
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
  // Verify the real production API separately from the deterministic UI fixture.
  const apiPage = await browser.newPage();
  await apiPage.goto(baseURL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  const apiCheck = await apiPage.evaluate(async () => {
    const beforeResponse = await fetch('/api/leaderboard', { headers: { accept: 'application/json', 'cache-control': 'no-cache' } });
    const beforeText = await beforeResponse.text();
    let before;
    try { before = JSON.parse(beforeText); } catch { throw new Error('Live leaderboard GET returned invalid JSON: ' + beforeText.slice(0, 160)); }
    if (!beforeResponse.ok || !Array.isArray(before.leaderboard)) throw new Error('Live leaderboard GET contract failed: HTTP ' + beforeResponse.status);
    for (const row of before.leaderboard) {
      if (typeof row.nickname !== 'string' || !Number.isFinite(Number(row.score)) || Number(row.score) < 0) {
        throw new Error('Live leaderboard contains an invalid row');
      }
    }
    const invalidResponse = await fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ nickname: '', score: -1 })
    });
    const invalidText = await invalidResponse.text();
    if (![400, 422, 429].includes(invalidResponse.status)) {
      throw new Error('Invalid leaderboard submission must be rejected without writing; got HTTP ' + invalidResponse.status + ': ' + invalidText.slice(0, 160));
    }
    const afterResponse = await fetch('/api/leaderboard', { headers: { accept: 'application/json', 'cache-control': 'no-cache' } });
    const afterText = await afterResponse.text();
    const after = JSON.parse(afterText);
    if (!afterResponse.ok || !Array.isArray(after.leaderboard) || JSON.stringify(after.leaderboard) !== JSON.stringify(before.leaderboard)) {
      throw new Error('Rejected invalid submission changed the live leaderboard');
    }
    return { rows: before.leaderboard.length, invalidPostStatus: invalidResponse.status };
  });
  await apiPage.close();
  // Run a complete natural game-over cycle and submit through the real Production API.
  // Reuse an existing high-score nickname with a lower score so the test cannot alter its record.
  const gameOverPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  let submittedRecord = null;
  let saveResponse = null;
  let gameOverApiGets = 0;
  gameOverPage.on('pageerror', error => failures.push('game-over page error: ' + error.message));
  gameOverPage.on('console', message => { if (message.type() === 'error') failures.push('game-over console error: ' + message.text()); });
  gameOverPage.on('request', request => {
    if (new URL(request.url()).pathname === '/api/leaderboard' && request.method() === 'POST') submittedRecord = request.postDataJSON();
    if (new URL(request.url()).pathname === '/api/leaderboard' && request.method() === 'GET') gameOverApiGets++;
  });
  const gameOverResponse = await gameOverPage.goto(baseURL, { waitUntil: 'networkidle', timeout: 30000 });
  assert.equal(gameOverResponse.status(), 200, 'game-over test homepage must load');
  await gameOverPage.locator('[data-mult="5"]').click();
  await gameOverPage.locator('#startBtn').click();
  await gameOverPage.waitForFunction(
    () => window.DOMACatcherAgent?.getState().status === 'game_over',
    null,
    { timeout: 60000, polling: 100 }
  );
  await gameOverPage.locator('#recordPrompt').waitFor({ state: 'visible', timeout: 10000 });
  const finalScoreText = await gameOverPage.locator('#finalScore').textContent();
  assert.match(finalScoreText || '', /^\$[\d,]+$/, 'game-over screen must show a formatted final score');
  await gameOverPage.locator('#recordNickname').fill('gg');
  assert.ok(Number((finalScoreText || '').replace(/[^0-9]/g, '')) < 1042950, 'test score must remain below the existing gg high score');
  const formValidity = await gameOverPage.locator('#recordForm').evaluate(form => form.checkValidity());
  assert.equal(formValidity, true, 'nickname form must pass native validation');
  const postResponsePromise = gameOverPage.waitForResponse(response => new URL(response.url()).pathname === '/api/leaderboard' && response.request().method() === 'POST', { timeout: 15000 });
  await gameOverPage.locator('#recordForm').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  const postResponse = await postResponsePromise;
  saveResponse = { status: postResponse.status(), body: await postResponse.json() };
  assert.ok(submittedRecord, 'save-record form must issue a POST request');
  assert.deepEqual(submittedRecord, {
    nickname: 'gg',
    score: Number((finalScoreText || '').replace(/[^0-9]/g, ''))
  }, 'save-record form must submit the completed run score and nickname');
  if (saveResponse?.status === 429) {
    // The production per-IP write limiter is expected to reject excess CI runs.
    // Keep the game-over/browser assertions, but do not claim a DB roundtrip.
    console.log('Production leaderboard write was rate-limited (HTTP 429); save persistence assertion skipped.');
  } else {
    assert.equal(saveResponse?.status, 200, 'real Production leaderboard POST must succeed: ' + JSON.stringify(saveResponse));
    assert.equal(saveResponse?.body?.ok, true, 'Production API must confirm the saved record');
    assert.ok(Array.isArray(saveResponse?.body?.leaderboard), 'Production POST must return persisted leaderboard rows');
    assert.ok(saveResponse.body.leaderboard.some(row => row.nickname.toLowerCase() === 'gg' && Number(row.score) === 1042950), 'POST response must include the unchanged existing D1 record');
    await gameOverPage.waitForFunction(
      () => document.querySelector('#leaderboardList')?.textContent?.includes('gg'),
      null,
      { timeout: 10000 }
    );
    assert.ok(gameOverApiGets >= 2, 'game-over save flow must reload the real leaderboard after saving');
  }
  await gameOverPage.close();

  assert.deepEqual(failures, [], 'no browser console or uncaught page errors');
  console.log('Production browser E2E passed: desktop + mobile, header links, difficulty, bounded agent movement, pause/resume, real leaderboard read, rejected invalid write, and game-over form flow (' + JSON.stringify(apiCheck) + ').');
} finally {
  await browser.close();
}
