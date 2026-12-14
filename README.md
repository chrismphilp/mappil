# Mappil

Learn the world one map at a time.

Check out the website here: https://www.mappil.com!

## Development

Use Node.js 24 LTS (24.22.1 is pinned in `.node-version`) and npm. The Node.js
type definitions stay on version 24 to match the supported runtime.

```sh
npm ci
npm run dev
```

Before opening a PR, run:

```sh
npm test
npm run typecheck
npm run build
npm audit
```

The build exports the site to `out/`. If changing Supabase Edge Functions, also
check both entry points with Deno:

```sh
deno check --no-lock supabase/functions/submit-score/index.ts supabase/functions/create-friend-challenge/index.ts
```

## Browser support

The globe requires WebGL 2. Tailwind CSS 4 requires Safari 16.4+, Chrome 111+,
and Firefox 128+; see the [Tailwind upgrade guide](https://tailwindcss.com/docs/upgrade-guide#browser-requirements).

## Supported Maps

| Map | Description |
|:--------|:-------------|
| World Countries | All 230 Countries from across the globe |
| US States | States of the United States of America |
| UK Administrative Regions | The administrative regions of the UK |

## Globe build and performance checks

Use `npm run dev` or `npm run build` to generate the globe before Next.js starts. The source is `public/data/world.optimized.geo.json`. The build triangulates each country once and stores positions, land and border indices, camera targets and country metadata in `public/data/globe-v1.json`. Keep the source feature order stable because it determines seeded challenges. Run `npm run prepare:globe` after editing the source during development.

Use Node 24 for the Lighthouse checks. From a clean checkout, run the following commands.

```sh
npm ci
npm test
npm run typecheck
npm run build
npx playwright-core install chromium webkit
npm run test:displays
npm run test:displays -- --webkit
npm run test:lighthouse
```

The Lighthouse workflow reuses one browser process and runs three cold navigations per device profile on the homepage, `/play/` and `/world-map-quiz/`. Lighthouse resets storage between navigations. The server uses gzip compression and the audit checks that each navigation transfers the map. Each report must contain the `mappil-globe-ready` performance mark from the first WebGL render. The raw reports are available under `.lighthouse/` and in the workflow artifacts.

| Regression check | Mobile | Desktop |
| --- | ---: | ---: |
| Minimum median Performance score | 85 | 90 |
| Maximum median Total Blocking Time | 600 ms | 300 ms |
| Minimum Accessibility, Best Practices and SEO score per run | 95 | 95 |
| Maximum transferred bytes per run | 1,000,000 | 1,000,000 |
| Maximum map transfer per run | 430,000 | 430,000 |

### Rotation and input

Use a hardware-accelerated Chromium browser for frame measurements. The benchmark records WebGL submissions, checks for repeated camera poses and jumps, and exercises drag, zoom, pause, resume and skip. Touch profiles also verify that dragging and pinching leave the question and attempts unchanged.

```sh
npm run bench:globe
npm run bench:globe -- --mobile
npm run bench:globe -- --mobile --landscape
npm run bench:globe -- --tablet
npm run bench:globe -- --tablet --landscape
```

On CPU-only WebGL renderers such as SwiftShader, the globe stays still until the player interacts. Dragging, zooming, answer highlights and camera flights still render. Run `SOFTWARE=1 npm run bench:globe -- --mobile` to exercise this path in the Chromium headless shell. With reduced motion enabled, the globe also rests between interactions and moves directly to a skipped country.

Set `ROTATE_MS=20000` for a longer rotation sample or `MAX_FRAME_MS=25` to enforce a frame interval budget on a 60 Hz test machine. These timings measure submitted frames. Physical devices and displays may behave differently.
