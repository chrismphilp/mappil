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

async function checkDisplays(browser, url, touch) {
  const sizes = touch ? touchSizes : desktopSizes;
  const page = await browser.newPage({
    viewport: { width: sizes[0][0], height: sizes[0][1] },
    hasTouch: touch,
    isMobile: touch,
    deviceScaleFactor: touch ? 2 : 1,
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  // Keep the real geography but force a long prompt and a one-question run.
  await page.route('**/data/globe-v1.json*', async (route) => {
    const map = await (await route.fetch()).json();
    for (const properties of map.regions) {
      if (properties.name_long !== country) properties.pop_est = 0;
    }
    await route.fulfill({ json: map });
  });
  await page.goto(url);
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
  const press = (name) => (touch ? button(name).tap() : button(name).click());
  const canvas = page.locator('canvas[aria-label="Interactive world globe"]');
  await page.locator('.game-hint').waitFor();
  await button('Skip').waitFor();
  assert.equal(await page.locator('#about, [aria-label="About Mappil"]').count(), 0);
  const initialCanvas = await canvas.elementHandle();

  async function resize(width, height) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(
      ([w, h]) => {
        const c = document.querySelector('canvas[aria-label="Interactive world globe"]');
        return c?.clientWidth === w && c.clientHeight === h;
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
        const canvas = document.querySelector('canvas[aria-label="Interactive world globe"]');
        const visible = (el) => {
          const r = el.getBoundingClientRect();
          return (
            r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1
          );
        };
        if (document.elementFromPoint(innerWidth / 2, innerHeight / 2) !== canvas)
          issues.push('centre blocked');
        const prompt = document.querySelector('button[aria-expanded]');
        if (!prompt.textContent.includes(country) || !visible(prompt))
          issues.push('missing prompt');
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
        if (innerHeight <= 500 && innerWidth > innerHeight) {
          const radius = innerHeight * 0.32;
          if (
            prompt.getBoundingClientRect().left < innerWidth / 2 + radius ||
            document.querySelector('.game-hint').getBoundingClientRect().right >
              innerWidth / 2 - radius
          )
            issues.push('controls cover the globe');
        }
        return issues;
      },
      { touch, country },
    );
    assert.deepEqual(issues, [], width + '×' + height + ' ' + issues.join(', '));
  }
  console.log(touch ? 'Touch' : 'Desktop', sizes.map((s) => s.join('×')).join(' '));
  if (touch) {
    await press(/Got it/);
    await resize(390, 844);
    // With automatic rotation disabled, a tap at the centre in Mali is a wrong guess.
    await page.touchscreen.tap(195, 422);
    await page.getByText('2 tries left').waitFor();
    await resize(844, 390);
    await page.getByText('2 tries left').waitFor();
    await resize(768, 1024);
    await press('Profile');
    await button('Close profile').waitFor();
    await resize(1024, 768);
    await press('Close profile');
    await button('Close profile').waitFor({ state: 'hidden' });
    await resize(320, 568);
    await press('Skip');
    await page.getByText('Skipping ahead').waitFor();
    console.log('Tap, orientation change, Profile and Skip passed');
  }
  if (!touch) {
    // WebKit reports requests interrupted by the reload as access-control errors.
    await page.waitForLoadState('networkidle');
    await page.unroute('**/data/globe-v1.json*');
    await page.route('**/data/globe-v1.json*', (route) =>
      route.fulfill({ status: 503, body: 'offline' }),
    );
    await page.reload();
    await page.getByRole('alert').filter({ hasText: 'map could not be loaded' }).waitFor();
    await page.unroute('**/data/globe-v1.json*');
    await page.waitForLoadState('networkidle');
    await press('Retry');
    await page.locator('.game-hint').waitFor();
  }
  assert.deepEqual(errors, []);
  await page.close();
}

const useWebKit = process.argv.includes('--webkit');
const browser = useWebKit
  ? await webkit.launch()
  : await chromium.launch({
      channel: 'chromium',
      executablePath: process.env.CHROME_PATH,
      args: process.env.CI ? ['--enable-unsafe-swiftshader'] : [],
    });
const server = await serveExport('out');
try {
  console.log(browser.browserType().name(), browser.version());
  await checkDisplays(browser, server.url, true);
  await checkDisplays(browser, server.url, false);
} finally {
  await browser.close();
  server.close();
}
