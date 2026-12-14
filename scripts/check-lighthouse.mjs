// Run with npm run test:lighthouse after building the production export.
import { execFile } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { serveExport } from './serve-export.mjs';

const run = promisify(execFile);
const directory = '.lighthouse';
await mkdir(directory, { recursive: true });
const server = await serveExport('out');
const failures = [];
const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

try {
  for (const path of ['/', '/play/', '/world-map-quiz/']) {
    for (const profile of ['mobile', 'desktop']) {
      const scores = [],
        blocking = [];
      for (let i = 1; i <= 3; i++) {
        const file =
          directory + '/' + (path.split('/')[1] || 'home') + '-' + profile + '-' + i + '.json';
        await run(
          'lighthouse',
          [
            server.url + path,
            '--quiet',
            '--output=json',
            '--output-path=' + file,
            '--chrome-flags=--headless --enable-unsafe-swiftshader',
            '--only-categories=performance,accessibility,best-practices,seo',
            ...(profile === 'desktop' ? ['--preset=desktop'] : []),
          ],
          {
            env: {
              ...process.env,
              CHROME_PATH: process.env.CHROME_PATH || chromium.executablePath(),
            },
          },
        );
        const report = JSON.parse(await readFile(file, 'utf8'));
        if (report.runtimeError) throw new Error(report.runtimeError.message);
        // A loading screen or a WebGL error can otherwise produce a high score.
        const timings = report.audits['user-timings'].details.items;
        if (!timings.some((timing) => timing.name === 'mappil-globe-ready'))
          failures.push(file + ' did not render the globe');
        const requests = report.audits['network-requests'].details.items;
        const map = requests.find((r) => r.url.endsWith('/data/globe-v1.json'));
        const bytes = report.audits['total-byte-weight'].numericValue;
        if (!map || map.statusCode !== 200 || map.transferSize > 430000 || bytes > 1000000)
          failures.push(file + ' missing map or exceeded transfer budget');
        for (const name of ['accessibility', 'best-practices', 'seo']) {
          if (report.categories[name].score < 0.95) failures.push(file + ' ' + name + ' below 95');
        }
        scores.push(report.categories.performance.score * 100);
        blocking.push(report.audits['total-blocking-time'].numericValue);
      }
      const score = median(scores);
      const tbt = Math.round(median(blocking));
      console.log(path, profile, 'median performance', score, 'blocking time', tbt, 'ms');
      if (score < (profile === 'mobile' ? 85 : 90) || tbt > (profile === 'mobile' ? 600 : 300))
        failures.push(path + ' ' + profile + ' exceeded startup budget');
    }
  }
} finally {
  server.close();
}
if (failures.length) throw new Error(failures.join('\n'));
