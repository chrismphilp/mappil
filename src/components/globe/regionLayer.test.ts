import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import { Mesh, PerspectiveCamera, Triangle, Vector3 } from 'three';
import { getFilteredRegions, loadGeoJson, type GeoJsonLoadState } from '../../data/maps';
import { ContinentFilter, Difficulty } from '../../types/game.types';

const mapText = readFileSync('public/data/world.optimized.geo.json', 'utf8');
function mockMap(t: TestContext) {
  return t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(mapText, { headers: { 'Content-Length': '100', 'Content-Encoding': 'gzip' } }),
  );
}

test('map loading recovers from HTTP and data failures, and skips compressed byte progress', async (t) => {
  const fetch = mockMap(t);
  fetch.mock.mockImplementationOnce(async () => new Response('offline', { status: 503 }));
  await assert.rejects(loadGeoJson(), /unavailable/);
  fetch.mock.mockImplementationOnce(async () => new Response('{"features":[]}'));
  await assert.rejects(loadGeoJson(), /Invalid/);
  const states: GeoJsonLoadState[] = [];
  await loadGeoJson((s) => states.push(s));
  assert.deepEqual(states, [
    { stage: 'loading' },
    { stage: 'parsing' },
    { stage: 'ready', fraction: 1 },
  ]);
});

test('Oceania difficulties are nested and legacy challenges keep the original pool', async (t) => {
  mockMap(t);
  await loadGeoJson();
  const pool = (level: Difficulty, legacy = false) =>
    getFilteredRegions(level, ContinentFilter.OCEANIA, legacy);
  const easy = pool(Difficulty.EASY),
    medium = pool(Difficulty.MEDIUM),
    hard = pool(Difficulty.HARD);
  assert.deepEqual([easy.length, medium.length, hard.length], [5, 10, 21]);
  assert.ok(easy.every((name) => medium.includes(name)));
  assert.ok(medium.every((name) => hard.includes(name)));
  assert.equal(pool(Difficulty.MEDIUM, true).length, 25);
  assert.deepEqual(pool(Difficulty.EASY, true), pool(Difficulty.MEDIUM, true));
});

test('every camera target is inside its polygon and hits its rendered country', async (t) => {
  // The geometry library looks for a browser-provided THREE on import.
  Object.defineProperty(globalThis, 'window', { value: {}, configurable: true });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
  });
  const { createRegionLayer } = await import('./regionLayer');
  mockMap(t);
  const map = await loadGeoJson();
  const layer = createRegionLayer(map, 100);
  t.after(() => layer.dispose());
  const camera = new PerspectiveCamera(50, 1, 0.5, 500);
  function hit(lat: number, lng: number) {
    camera.position.setFromSphericalCoords(200, ((90 - lat) * Math.PI) / 180, (lng * Math.PI) / 180);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    return layer.select(camera, 0, 0);
  }
  layer.update([], []);
  assert.equal(layer.group.children.length, 2);
  // A vertex can be above sea level while its planar triangle cuts through the ocean.
  const surface = layer.group.children[0];
  assert.ok(surface instanceof Mesh);
  const positions = surface.geometry.getAttribute('position');
  const indices = surface.geometry.getIndex();
  const triangle = new Triangle();
  const centre = new Vector3();
  const closest = new Vector3();
  for (let i = 0; i < indices.count; i += 3) {
    triangle.a.fromBufferAttribute(positions, indices.getX(i));
    triangle.b.fromBufferAttribute(positions, indices.getX(i + 1));
    triangle.c.fromBufferAttribute(positions, indices.getX(i + 2));
    triangle.closestPointToPoint(centre, closest);
    assert.ok(closest.length() > 100, 'land crosses the ocean surface at triangle ' + i / 3);
  }
  const colors = surface.geometry.getAttribute('color');
  const base = colors.getX(0);
  const first = map.features[0].properties.name_long;
  layer.update([first], []);
  const correct = colors.getX(0);
  layer.update([first], [first]);
  const skipped = colors.getX(0);
  assert.equal(new Set([base, correct, skipped]).size, 3);
  assert.equal(surface.geometry.getAttribute('position'), positions);
  layer.update([], []);
  assert.equal(colors.getX(0), base);
  assert.equal(map.features.length, 242);
  for (const {
    properties: {
      focus: { lat, lng },
      name_long: name,
    },
    geometry,
  } of map.features) {
    assert.ok(booleanPointInPolygon([lng, lat], geometry), name);
    assert.equal(hit(lat, lng), name, name);
  }
  assert.equal(hit(0, -30), undefined, 'ocean should not select far-side land');
});
