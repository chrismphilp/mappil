// Run against a production export with Playwright Chromium. Use the same browser and
// viewport on both revisions. Frame intervals reflect submission, not display.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const root = resolve(process.argv[2] ?? 'out');
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const file = resolve(root, '.' + (path.endsWith('/') ? path + 'index.html' : path));
  const mime = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.json': 'application/json',
  };
  try {
    if (!file.startsWith(root + sep)) throw new Error();
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const mobile = process.argv.includes('--mobile');
const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
let browser;
try {
  browser = await chromium.launch(process.env.SOFTWARE ? {} : { channel: 'chromium' });
  const page = await browser.newPage({
    viewport,
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
  });
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => {
    console.error(error);
    process.exitCode = 1;
  });
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const locations = new WeakSet();
    const lookup = gl.getUniformLocation;
    gl.getUniformLocation = function (program, name) {
      const result = lookup.call(this, program, name);
      if (result && name === 'modelViewMatrix') locations.add(result);
      return result;
    };
    let orientation,
      draws = 0;
    const matrix = gl.uniformMatrix4fv;
    gl.uniformMatrix4fv = function (location, transpose, value) {
      if (orientation === undefined && locations.has(location)) orientation = value[0];
      return matrix.apply(this, arguments);
    };
    for (const method of ['drawElements', 'drawArrays']) {
      const draw = gl[method];
      gl[method] = function () {
        draws++;
        return draw.apply(this, arguments);
      };
    }
    window.globeFrames = [];
    function sample(time) {
      if (draws) window.globeFrames.push({ time, draws, orientation });
      orientation = undefined;
      draws = 0;
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });

  await page.goto('http://127.0.0.1:' + server.address().port + '/?daily=true');
  await page.waitForSelector('.starfield-background__nebula', { state: 'attached' });
  await page.waitForTimeout(650);
  console.log(
    browser.version(),
    viewport,
    await page.evaluate(() => {
      const gl = Array.from(document.querySelectorAll('canvas'))
        .map((c) => c.getContext('webgl2'))
        .find(Boolean);
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      return debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
    }),
  );
  const target = (await page.locator('body').innerText()).split('\n').slice(0, 5);
  console.log('Initial prompt', target);
  async function measure(name, action) {
    await page.evaluate(() => {
      window.globeFrames = [];
    });
    await action();
    const frames = await page.evaluate(() => window.globeFrames);
    const intervals = frames
      .slice(1)
      .map((f, i) => f.time - frames[i].time)
      .sort((a, b) => a - b);
    const p = (quantile) => Number(intervals[Math.floor((intervals.length - 1) * quantile)]?.toFixed(1));
    const moving = new Set(frames.map((f) => f.orientation)).size;
    const jumps = frames.slice(1).map((f, i) => Math.abs(f.orientation - frames[i].orientation));
    const maxStep = Math.max(0, ...jumps);
    console.log(
      name,
      JSON.stringify({
        frames: frames.length,
        moving,
        maxStep: Number(maxStep.toFixed(5)),
        draws: frames.at(-1)?.draws,
        p50: p(0.5),
        p95: p(0.95),
        p99: p(0.99),
        max: p(1),
        over25ms: intervals.filter((t) => t > 25).length,
      }),
    );
    if (name === 'paused') assert.equal(frames.length, 0);
    else {
      assert.ok(frames.length > 10, 'no rendering during ' + name);
      if (name === 'rotate') {
        assert.ok(moving >= frames.length * 0.95, 'repeated camera poses during rotation');
        assert.ok(maxStep < 0.01, 'rotation jumped');
      }
      if (process.env.MAX_FRAME_MS) {
        assert.ok(p(1) <= Number(process.env.MAX_FRAME_MS), 'frame budget exceeded during ' + name);
      }
      if (['drag', 'resume', 'drag after skip'].includes(name))
        assert.ok(moving > 10, 'camera stalled during ' + name);
    }
  }
  await measure('rotate', () => page.waitForTimeout(4000));
  const x = viewport.width / 2,
    y = viewport.height / 2;
  const cdp = mobile && (await page.context().newCDPSession(page));
  const touch = (type, points) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  async function drag(name, duration) {
    if (mobile) await touch('touchStart', [[x, y]]);
    else {
      await page.mouse.move(x, y);
      await page.mouse.down();
    }
    await measure(name, async () => {
      const start = performance.now();
      while (performance.now() - start < duration) {
        const t = (performance.now() - start) / 400;
        const point = [x + Math.sin(t) * x * 0.72, y + Math.sin(t * 2) * 80];
        if (mobile) await touch('touchMove', [point]);
        else await page.mouse.move(...point);
        await page.waitForTimeout(12);
      }
      if (mobile) await touch('touchEnd', []);
      else await page.mouse.up();
    });
  }
  await drag('drag', 4000);
  await measure('zoom', async () => {
    if (mobile) {
      const pinch = (r) => [
        [x - r, y],
        [x + r, y],
      ];
      await touch('touchStart', pinch(45));
      for (let i = 1; i <= 56; i++) {
        await touch('touchMove', pinch(45 + (28 - Math.abs(28 - i)) * 3.5));
        await page.waitForTimeout(18);
      }
      await touch('touchEnd', []);
      return;
    }
    for (let i = 0; i < 28; i++) {
      await page.mouse.wheel(0, i < 14 ? -100 : 100);
      await page.waitForTimeout(45);
    }
  });
  if (mobile) {
    assert.ok(
      (await page.locator('body').innerText()).includes('3 tries left'),
      'gesture counted as a guess',
    );
    assert.ok(
      (await page.locator('body').innerText()).includes('0 / 10 cleared'),
      'gesture changed prompt',
    );
  }
  await page.getByRole('button', { name: 'About Mappil', exact: true }).click();
  await page.waitForTimeout(500);
  await measure('paused', () => page.waitForTimeout(900));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await measure('resume', () => page.waitForTimeout(1800));
  await measure('skip', async () => {
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.waitForTimeout(1800);
  });
  await drag('drag after skip', 2600);
} finally {
  await browser?.close();
  server.close();
}
