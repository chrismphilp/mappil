// Exercise the production export in one continuous run per input type.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright-core';
import { serveExport } from './serve-export.mjs';

const touchSizes = [
  [320, 568],
  [375, 667],
  [390, 844],
  [430, 932],
  [600, 960],
  [768, 1024],
  [820, 1180],
  [1024, 1366],
].flatMap(([w, h]) => [
  [w, h],
  [h, w],
]);
const desktopSizes = [
  [640, 480],
  [800, 600],
  [1024, 768],
  [1280, 800],
  [1366, 768],
  [1920, 1080],
];
const country = 'Democratic Republic of the Congo';

async function limitPrompts(page, countries) {
  // Keep the real geography and control only the pool of quiz questions.
  await page.route('**/data/world.optimized.geo.json*', async (route) => {
    const map = await (await route.fetch()).json();
    for (const { properties } of map.features) {
      if (!countries.includes(properties.name_long)) properties.pop_est = 0;
    }
    await route.fulfill({ json: map });
  });
}

async function checkDisplays(browser, url, { sizes, touch, deviceScaleFactor, label }) {
  const page = await browser.newPage({
    viewport: { width: sizes[0][0], height: sizes[0][1] },
    hasTouch: touch,
    isMobile: touch,
    deviceScaleFactor,
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  // A resized WebGL canvas can stay mounted but blank while a dialog pauses the globe.
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const draw = gl.drawElements;
    gl.drawElements = function (...args) {
      window.lastGlobeFrame = { width: this.canvas.width, height: this.canvas.height };
      return draw.apply(this, args);
    };
  });
  // Never contact a configured leaderboard while exercising its dialog.
  await page.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }));
  await limitPrompts(page, [country]);
  await page.goto(url);
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
  const press = (name) => {
    if (touch) return button(name).tap();
    return button(name).click();
  };
  const canvas = page.locator('.scene-container canvas');
  await button('Skip').waitFor();
  assert.equal(await page.locator('#about, [aria-label="About Mappil"]').count(), 0);
  const initialCanvas = await canvas.elementHandle();

  async function resize(width, height) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(
      ([w, h]) => {
        const c = document.querySelector('.scene-container canvas');
        const frame = window.lastGlobeFrame;
        return (
          c?.clientWidth === w &&
          c.clientHeight === h &&
          frame?.width === c.width &&
          frame.height === c.height
        );
      },
      [width, height],
    );
    assert.ok(await initialCanvas.evaluate((c) => c.isConnected), 'globe remounted');
  }

  for (const [width, height] of sizes) {
    await resize(width, height);
    const issues = await page.evaluate(
      ({ touch, country }) => {
        const issues = [];
        const canvas = document.querySelector('.scene-container canvas');
        const visible = (el) => {
          const r = el.getBoundingClientRect();
          return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
        };
        if (document.elementFromPoint(innerWidth / 2, innerHeight / 2) !== canvas)
          issues.push('centre blocked');
        const prompt = document.querySelector('button[aria-expanded]');
        if (!prompt.textContent.includes(country) || !visible(prompt)) issues.push('missing prompt');
        for (const el of document.querySelectorAll('button')) {
          if (!el.offsetWidth) continue;
          const r = el.getBoundingClientRect();
          const label = el.getAttribute('aria-label') || el.innerText;
          if (
            !visible(el) ||
            !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
          )
            issues.push('obscured ' + label);
          if (touch && (r.width < 44 || r.height < 44)) issues.push('small target ' + label);
        }
        if (innerHeight > 500 || innerWidth <= innerHeight) return issues;
        const radius = innerHeight * 0.32;
        if (
          prompt.getBoundingClientRect().left < innerWidth / 2 + radius ||
          document.querySelector('.game-hint').getBoundingClientRect().right > innerWidth / 2 - radius
        )
          issues.push('controls cover the globe');
        return issues;
      },
      { touch, country },
    );
    assert.deepEqual(issues, [], width + '×' + height + ' ' + issues.join(', '));
  }
  console.log(label, sizes.map((s) => s.join('×')).join(' '));
  if (touch) {
    await press(/Got it/);
    await resize(390, 844);
    // With automatic rotation disabled, a tap in North Africa is a wrong guess.
    await page.touchscreen.tap(221, 332);
    await page.getByText('2 tries left').waitFor();
    await resize(844, 390);
  }

  // First open must work offline, including cancelling a rule change mid-game.
  await page.context().setOffline(true);
  try {
    await press('Settings');
    if (touch) {
      await press('N. America');
      await resize(768, 1024);
      await press('Keep playing');
      await page.getByText('2 tries left').waitFor();
    } else {
      await resize(1120, 740);
      await page.mouse.move(180, 320);
      await page.mouse.wheel(0, 300);
      await page.waitForFunction(
        () => document.querySelector('dialog .settings-panel')?.scrollTop > 0,
      );
      await resize(1120, 695);
      await resize(1120, 740);
      assert.equal(await page.evaluate(() => window.scrollY), 0);
      await press('Close settings');
    }
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.ok(await initialCanvas.evaluate((c) => c.isConnected), 'Settings remounted the globe');

    for (const [open, close] of [
      ['Profile', 'Close profile'],
      ['Leaderboard', 'Close leaderboard'],
    ]) {
      await press(open);
      if (touch) await resize(1024, 768);
      await press(close);
      if (touch) await resize(768, 1024);
      assert.ok(await initialCanvas.evaluate((c) => c.isConnected), open + ' remounted the globe');
    }
  } finally {
    await page.context().setOffline(false);
  }

  if (touch) {
    await resize(320, 568);
  } else {
    // Exercise the optional celebration with its script unavailable.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }

  // A first finish must show the scorecard even if the connection drops mid-run.
  await page.context().setOffline(true);
  try {
    await press('Skip');
    const status = page.getByRole('status').filter({ hasText: country });
    await status.waitFor();
    assert.ok(
      await status.evaluate(
        (el) => el.getBoundingClientRect().right <= innerWidth && el.getBoundingClientRect().left >= 0,
      ),
      'feedback clipped',
    );
    const results = page.getByRole('dialog', { name: 'Game complete' });
    await results.getByRole('heading', { name: 'Run Complete' }).waitFor();
    await results.getByText(/0 correct, 1 skipped/).waitFor();
    const scorecard = results.getByRole('region', { name: 'Run Complete' });
    assert.equal(await scorecard.evaluate((el) => el.scrollTop), 0, 'Results opened below the score');
    assert.ok(await scorecard.evaluate((el) => document.activeElement === el), 'Results lost focus');
    assert.ok(await initialCanvas.evaluate((c) => c.isConnected), 'Results remounted the globe');
  } finally {
    await page.context().setOffline(false);
  }
  if (touch) {
    await resize(568, 320);
    await press(/Practise missed countries/);
    await resize(820, 1180);
    await press('Skip');
    await page.getByRole('dialog', { name: 'Practice complete' }).waitFor();
    await resize(320, 568);
    await press('Back to free play');
    await button('Settings').waitFor();
    console.log('Tap, rotation, settings, dialogs, results and practice passed');
  }
  assert.deepEqual(errors, []);
  await page.close();
}

async function checkZoomedLabels(browser, url) {
  const width = 1120;
  const height = 740;
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(8000);
  // Skipping either country centres the camera well inside its borders.
  await limitPrompts(page, ['Algeria', 'Egypt']);
  await page.goto(url);
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.getByText('1 / 2 cleared').waitFor();
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.wheel(0, -6000);

  const prompt = await page.locator('.game-hud-panel').boundingBox();
  const label = page.getByRole('tooltip').filter({ hasText: 'Skipped' });
  for (const [x, y] of [[width - 4, height - 4], [prompt.x - 4, prompt.y + 40]]) {
    await page.mouse.move(x, y);
    await label.waitFor();
    const box = await label.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width, 'country label clipped horizontally');
    assert.ok(box.y >= 0 && box.y + box.height <= height, 'country label clipped vertically');
    assert.ok(
      box.x + box.width <= prompt.x || box.y >= prompt.y + prompt.height,
      'country label behind prompt',
    );
  }
  await page.close();
  console.log('Zoomed country labels cleared the screen edges and prompt');
}

async function launchBrowser() {
  if (process.argv.includes('--webkit')) return webkit.launch();
  return chromium.launch({ channel: 'chromium' });
}

const browser = await launchBrowser();
const server = await serveExport('out');
try {
  console.log(browser.browserType().name(), browser.version());
  await checkDisplays(browser, server.url, {
    label: 'Touch', sizes: touchSizes, touch: true, deviceScaleFactor: 2,
  });
  await checkDisplays(browser, server.url, {
    label: 'Desktop', sizes: desktopSizes, touch: false, deviceScaleFactor: 1,
  });
  await checkZoomedLabels(browser, server.url);
} finally {
  await browser.close();
  server.close();
}
