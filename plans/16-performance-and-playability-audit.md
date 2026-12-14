# Mappil performance and playability audit

## Implementation and verification

The original audit below describes [the baseline at c314ba5](https://github.com/chrismphilp/mappil/tree/c314ba5102c5fb84361aecb4102b01b5dfe3ed32). These are the follow-up results from 14 December 2026.

### Rotation and picking

The [region layer](../src/components/globe/regionLayer.ts) combines all land into one indexed mesh and all borders into one set of line segments. Correct and skipped answers change vertex colours at a fixed height. This avoids rebuilding geometry on every answer and keeps adjacent edges aligned. Picking uses the visible side of the same mesh. Dragging never triggers a hover raycast.

On the local production exports, desktop auto-rotation went from 4,085 WebGL draws per frame to four. The old build kept drawing behind About. The new one submitted no draws over a 900 ms sample after the dialog settled. Both builds sustained smooth auto-rotation with hardware acceleration on this machine.

| Revised build | Automatic rotation | Drag | Zoom | Resume | Skip | Drag after skip |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Desktop, 1280 × 800, p95 ms | 16.8 | 16.8 | 16.7 | 16.7 | 16.7 | 16.7 |
| Phone portrait, 390 × 844, p95 ms | 16.8 | 16.8 | 16.7 | 16.7 | 16.8 | 16.8 |
| Phone landscape, 844 × 390, p95 ms | 16.7 | 16.7 | 16.7 | 16.8 | 16.7 | 16.8 |
| Tablet portrait, 768 × 1024, p95 ms | 16.7 | 16.7 | 16.7 | 16.7 | 16.7 | 16.7 |
| Tablet landscape, 1024 × 768, p95 ms | 16.7 | 16.7 | 16.7 | 16.7 | 16.8 | 16.7 |

Chromium 159 used Metal on an Apple M5 Pro. The phone and tablet runs used emulated touch input and a device scale factor of 2. All runs used the same daily target, Poland. The table gives p95 frame intervals from the complete standard runs. The first landscape tablet run stopped when one automatic rotation interval reached 33.3 ms, exceeding the 25 ms budget. The table includes the complete repeat for that size. The additional 20-second landscape rotation sampled 1,200 frames and peaked at 16.8 ms. Across all 7,358 sampled frames, including the interrupted run, one interval exceeded 25 ms.

The camera changed on every sampled frame of automatic rotation. Touch drags and two-finger pinches left the target and attempts untouched. The [benchmark](../scripts/benchmark-globe.mjs) samples animation timestamps with WebGL draw calls and a component of the model-view matrix. It measures submission cadence. Physical display timing, real phone performance and battery use remain unmeasured. In the earlier SwiftShader software run at 390 × 844, rotation and drag each had 11 intervals above 25 ms, peaking at 33.4 ms. Skip peaked at 50 ms.

To reproduce after installing dependencies, run the following commands. Omit the optional frame budget to collect timings on slower machines.

```sh
npm run build
npx playwright-core install chromium webkit
npm run test:displays
npm run test:displays -- --webkit
MAX_FRAME_MS=25 npm run bench:globe
MAX_FRAME_MS=25 npm run bench:globe -- --mobile
MAX_FRAME_MS=25 npm run bench:globe -- --mobile --landscape
MAX_FRAME_MS=25 npm run bench:globe -- --tablet
MAX_FRAME_MS=25 npm run bench:globe -- --tablet --landscape
ROTATE_MS=20000 MAX_FRAME_MS=25 npm run bench:globe -- --tablet --landscape
SOFTWARE=1 npm run bench:globe -- --mobile
```

The [geometry tests](../src/components/globe/regionLayer.test.ts) check every triangle for intersection with the ocean, all 242 target points for containment and centre-screen selection, open water, answer colours and reset. Visual checks covered the South Pole at two zoom levels and a long country name at widths of 320 and 390 px. Skip measured 71 × 44 CSS pixels at both widths.

### Screen sizes and orientation

The [display checks](../scripts/check-displays.mjs) passed in Chromium 159 and WebKit 27.2 on the static export. The script keeps the map geometry and limits the question pool to the Democratic Republic of the Congo. It checks the same canvas across resizes, visibility and hit testing of the controls, a clear centre for gestures and 44 px minimum touch targets on the game screen.

| Input | Viewports in CSS pixels |
| --- | --- |
| Emulated touch, each tested in both orientations | 320 × 568, 375 × 667, 390 × 844, 430 × 932, 600 × 960, 768 × 1024, 820 × 1180, 1024 × 1366 |
| Mouse | 640 × 480, 800 × 600, 1024 × 768, 1280 × 800, 1366 × 768, 1920 × 1080 |

The touch flow preserved an incorrect guess across orientation changes and cancelled settings. It opened and resized Profile, Leaderboard and About, checked the full skip message at 320 px, and completed missed-country practice. These checks use browser emulation. Physical touch hardware and mobile browser controls remain untested.

### Cold startup

Five alternating fresh browser loads per build used Chromium 159, a local gzip server, 390 × 844 touch emulation at device scale factor 2, 4 Mbps download and 100 ms latency. These measurements were taken before the final border and hint adjustments. The original experiments below used a different browser version.

| Median | Baseline | Revised |
| --- | ---: | ---: |
| First loader text | 1,334 ms | 312 ms |
| Globe ready | 4,787 ms | 3,881 ms |
| Longest main-thread task | 1,306 ms | 566 ms |
| Compressed JavaScript requested | 805 KB | 742 KB |

### Gameplay and rollout

- Settings stage changes and show the new run length. Cancelling retained a 1/10 Africa run. Starting North America and reloading retained the new 3-country ruleset.
- Skipped regions remain amber and can be practised separately. Completing a run and then practising it produced one saved result. Profile opened over Results and Escape returned to Results.
- New Oceania pools contain 5, 10 and 21 regions. Existing friend seeds retain the previous order. New runs use versioned seeds for replay.
- Browser checks covered an HTTP 503 for the map, missing challenge configuration, WebGL failure and denied or full browser storage. The preview image is a 1200 × 630 PNG referenced by both Open Graph and Twitter metadata.
- Run `npm test` for recursive discovery. The [standings fixture](../supabase/tests/leaderboard_standings.sql) runs against a disposable PostgreSQL database after loading the schema. Local checks used PGlite and mocked Supabase requests.
- Apply [the standings migration](../supabase/migrations/20261214140000_rank_best_attempts.sql) and redeploy [create-friend-challenge](../supabase/functions/create-friend-challenge/index.ts) before the client. The client falls back to paging when the ranking function is missing and refuses to advertise a replay if the server does not return the requested seed. Live services were untouched.

---

## Original findings at c314ba5

**Start with Antarctica and startup recovery.** Simplifying one Antarctic coastline cut median cold startup by 896 ms in a local test. Several failure paths also leave players unable to start a game. The most useful gameplay fixes are to preserve settings across reloads, show skipped countries accurately and make challenge links reproduce the promised run.

### What changed startup time

| Home page experiment | Cold loads | First loader | Globe ready | Longest main-thread task |
| --- | ---: | ---: | ---: | ---: |
| Baseline export | 7 | 1,364 ms | 4,870 ms | 1,328 ms |
| Preload globe script and map in HTML | 5 | 2,251 ms | 4,556 ms | 1,302 ms |
| Simplify only the largest Antarctic ring | 5 | 1,302 ms | 3,974 ms | 538 ms |
| Simplify that ring and preload both assets | 5 | 2,313 ms | 3,886 ms | 545 ms |

All figures are medians. I served the static export with gzip on localhost and used fresh headless Chrome 158 sessions at 390 × 844, touch enabled, device scale factor 2, 4 Mbps download and 100 ms latency. Chrome used the desktop CPU. These numbers describe a simulated connection, with no physical phone or production CDN measurements.

I measured from navigation to the first loader text and to the first DOM commit with the starfield, which [GameContent](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/game/GameContent.tsx#L131) mounts when the globe signals readiness. This measures loader dismissal. It does not establish how soon a tap registers. I used Chrome's long-task observer for the last column. The map and HTML variants were served in memory.

#### 1. Simplify the Antarctic coastline at build time

The CPU profile led to spherical polygon triangulation. The [map build](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/scripts/simplify-world-geojson.js#L11) preserves Antarctica's original geometry and the [globe](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/globe/Globe.tsx#L28) uses its finest resolution there. In two isolated runs of the installed geometry constructor across all 1,361 polygons, Antarctica accounted for 874 of 1,227 ms and 842 of 1,162 ms. Its population estimate of 4,490 puts it outside all current World question pools.

The successful experiment applied Douglas–Peucker simplification with a tolerance of 0.06 degrees to the largest outer ring of Antarctica in the optimized GeoJSON. It retained 954 of 2,805 points, all 108 Antarctic polygons, the original feature order and all 241 other features unchanged. The compressed map shrank by just 10,226 bytes. Most of the improvement came from reduced CPU work.

The revised ring passed basic segment crossing and containment checks against the other Antarctic polygons. A more aggressive 0.08-degree version crossed a nearby island twice. **Before shipping**, use a topology-preserving build step, validate the output, inspect the pole and date line at high zoom and verify that seeded country sequences stay identical. Keep the precision fixes for playable countries.

#### 2. Give players feedback sooner

The home page requested 805 KB of compressed JavaScript, including a 514 KB globe chunk, plus 446 KB of compressed map data. [GameViewportClient](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/app/GameViewportClient.tsx#L6) loads PlayPage client-side with no loading fallback. [PlayPage](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/views/app/PlayPage.tsx#L111) starts the globe and map together after mounting. Preloading both in HTML saved only another 88 ms with the lighter coastline and delayed the first loader by about a second.

- Render the first loading message in the exported HTML. Offer one dismissible tip such as “Drag to rotate, pinch or scroll to zoom, then tap the country.” Keep answer controls disabled until the globe is ready.
- Fix [download progress](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/data/maps.ts#L22). The reader counts decoded bytes against compressed Content-Length. The display hit 100% a median **1.16 seconds before the download finished**. Use indeterminate progress with compressed or unknown lengths and show a distinct globe setup stage.
- Defer closed panels in [GameContent](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/game/GameContent.tsx#L191) and load the online client when needed. Keep run recording independent of the results panel so a delayed chunk cannot lose a result. Disable automatic prefetch for [About links](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/landing/LandingPageShell.tsx#L134) while closed. Chrome fetched route data for both the map game and daily play before opening About.

#### 3. Stop drawing behind overlays

At 1280 × 800, instrumented WebGL calls showed **4,085 draws per frame** both at idle and behind About. That was 318,630 calls over 78 frames in 1.3 seconds with About open. GPU time and energy use remain unmeasured.

Pause the [globe](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/globe/Globe.tsx#L148) with its existing `pauseAnimation()` API behind full-screen overlays and while hidden. Resume only when all blocking overlays have closed and the tab is visible. Keep the current camera and verify that opening Profile above Results does not resume the globe early. Let [shooting stars](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/app/ShootingStarsBackground.tsx#L93) sleep between spawns. Respect reduced motion for auto-rotation, fly-to and confetti. Cap [streak particles](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/game/FeedbackOverlay.tsx#L35), which can reach 1,834 per correct answer at a 225-country streak on desktop.

### Failures that prevent play

| Reproduction on the local export | Observed behaviour | Recommended fix |
| --- | --- | --- |
| Open a friend link without Supabase configuration | Generic page failure and React error 300. [PlayPage](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/views/app/PlayPage.tsx#L151) returns before a later hook when lookup fails. | Compute loading state before all early returns or use a plain expression. Test missing configuration, invalid IDs and offline lookup separately. |
| Return an HTML 503 for the map | JSON parsing fails and the screen stays on “Preparing regions”. | Check HTTP status and feature shape in [maps.ts](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/data/maps.ts#L22). Catch data and chunk failures, clear failed load state and offer Retry without losing the URL. |
| Deny storage access or simulate a full quota | Both cases lead to a generic page failure before play. | Give [profile storage](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/lib/playerProfileStorage.ts#L372) a session-only fallback with a visible “Progress won’t be saved” notice. Never replace a saved profile solely because a write failed. |
| Make WebGL unavailable | The entire page falls back to a generic error. | Catch renderer failures around the globe and show an explanation, Retry and an accessible way back to help. |

Four closed panels independently initialize [usePlayerProfile](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/hooks/usePlayerProfile.ts#L9). A fresh home load made 12 reads and 13 writes to Mappil keys. Share one profile per game, persist only changes or migrations, and verify that opening a panel never rewrites unchanged history.

### Gameplay and quality of life

| Priority | Finding | Change and verification |
| --- | --- | --- |
| High | **Settings can silently erase progress and revert on reload.** After one skip on the Africa quiz I selected North America. Progress reset from 1/10 to 0/3, then reloading the updated URL restored Africa at 0/10. [Route defaults](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/views/app/PlayPage.tsx#L71) win over the query. | Stage changes in [Settings](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/settings/SettingsPanel.tsx#L348), show the new question count and offer “Start new run” or “Keep playing”. Use the existing free-play URL builder when leaving a preset. Verify reload and shared links preserve all three settings. |
| High | **Skip can point at open water.** The [camera target](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/globe/Globe.tsx#L47) averages boundary vertices. Both spherical and planar containment checks put 33 of 225 World Hard targets outside their own polygons, including France, Fiji and New Zealand. [Skipped countries](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/hooks/game/useGameState.ts#L268) also turn green with a checkmark after the brief amber reveal. | Precompute an interior point on the main landmass and fit zoom to its bounds. Test every target for containment. Keep skipped countries amber, count them toward completion and offer “Practise missed countries” after a game. |
| High | **Sharing a completed free-play run promises the same seed but generates a new one.** [Results](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/game/GameCompleteModal.tsx#L760) send only the rules and username. The [function](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/supabase/functions/create-friend-challenge/index.ts#L62) generates a fresh seed. | Assign each free-play run a seed before shuffling and persist it when creating a challenge. Keep fresh seeds for new games. Assert identical ordered targets for sender and recipient. Until then, describe this as a new challenge with the same settings. |
| High | **Leaderboard standings can be wrong.** A synthetic test with 500 leading attempts by one player followed by 20 other players returned just one player. [The query](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/lib/leaderboard.ts#L196) limits before deduplicating. [World](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/leaderboard/LeaderboardModal.tsx#L191) also omits the continent filter, mixing regional runs into the World ladder. | Select each player's best attempt in SQL before ranking, preserve legacy identity and tiebreak rules, and return the top 20 plus the current player's position, neighbour and total. Filter World explicitly or label a separate all-regions view. Test repeat players, ties and players below the cutoff. |
| Medium | **Oceania Easy and Medium include more regions than Hard.** The [fallback](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/data/maps.ts#L81) gives both 25 regions including Ashmore and Cartier Islands, which has a population estimate of zero in the map. Hard gives 21. North America Medium has only three questions. | Use curated, nested pools for low-population regions. Show the actual run length in Settings. Version changes that affect existing seeded challenges. |
| Medium | **Mobile hides Skip and attempts.** At 390 px the [collapsed HUD](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/game/HUD.tsx#L179) hides both. After expanding it, the Skip button measured only 25 × 16 CSS pixels. | Keep a large Skip button, attempt count and progress in the compact view. Allow a two-line name. Test “Democratic Republic of the Congo” at 320 px and 390 px. |
| Medium | **Keyboard focus enters hidden content.** Tabbing from About reached its invisible Close button. Escape left Settings open. | Make closed [About content](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/components/landing/LandingPageShell.tsx#L76) inert, use labelled dialogs, constrain focus and restore it on close. Add Escape, accessible close buttons and announcements for prompts and feedback. |
| Small fix | **Shared links lack a usable preview.** [The configured image](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/public/og/default.png) is zero bytes. [Sharing](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/lib/share.ts#L1) also treats cancellation and clipboard failure alike. | Supply a valid preview image and test the exported metadata. Keep the generated URL available for manual copying and distinguish copied, shared, cancelled and failed outcomes. |

### Verification and follow-up

The production build and TypeScript check passed. The default `npm test` ran 21 tests and missed [four game-state tests](https://github.com/chrismphilp/mappil/blob/c314ba5102c5fb84361aecb4102b01b5dfe3ed32/src/hooks/game/useGameState.test.ts). Explicit discovery ran all 25 successfully on Node 20.19.0 and Node 24.22.1. On the pinned Node 20 version, quoting the glob alone also failed. Use recursive test discovery in the package script. This command worked on macOS with the pinned runtime.

```sh
find src -type f -name '*.test.ts' -print0 | xargs -0 ./node_modules/.bin/tsx --test
```

In a separate unthrottled touch check, tapping Africa during a North America quiz 95 ms after the ready signal registered one miss. Check warm reloads and touch accuracy after pinch zoom on a physical phone before release. The leaderboard example used a local mock. The database query plan, live Supabase responses and production cache headers remain unmeasured.
