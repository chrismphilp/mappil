import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import { Mesh, PerspectiveCamera, Triangle, Vector3 } from 'three';
import { loadMap } from '../../data/maps';
import { createRegionLayer } from './regionLayer';

const mapText = readFileSync('public/data/globe-v1.json', 'utf8');
function mockMap(t: TestContext) {
  return t.mock.method(globalThis, 'fetch', async () => new Response(mapText));
}

test('failed or cancelled downloads leave the map retryable', async (t) => {
  const fetch = mockMap(t);
  fetch.mock.mockImplementationOnce(async () => new Response('offline', { status: 503 }));
  await assert.rejects(loadMap(), /unavailable/);
  fetch.mock.mockImplementationOnce(async () => new Response('{}'));
  await assert.rejects(loadMap(), /Invalid/);
  await assert.rejects(loadMap(AbortSignal.abort()), { name: 'AbortError' });
});

test('all countries survive packing in order and can be selected from their camera targets', async (t) => {
  mockMap(t);
  const map = await loadMap();
  const original = JSON.parse(readFileSync('public/data/world.optimized.geo.json', 'utf8'));
  assert.deepEqual(
    map.regions.map(({ name_long, continent, pop_est }) => ({ name_long, continent, pop_est })),
    original.features.map((feature: { properties: unknown }) => feature.properties),
  );
  for (const index of map.lines) assert.ok(index < map.positions.length / 3);
  const layer = createRegionLayer(map, 100);
  t.after(() => layer.dispose());
  const camera = new PerspectiveCamera(50, 1, 0.5, 500);
  function hit(lat: number, lng: number) {
    camera.position.setFromSphericalCoords(
      200,
      ((90 - lat) * Math.PI) / 180,
      (lng * Math.PI) / 180,
    );
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    return layer.select(camera, 0, 0);
  }
  layer.update([], null);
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
    assert.ok(
      closest.length() * layer.group.scale.x > 100,
      'land crosses the ocean surface at triangle ' + i / 3,
    );
  }
  const colors = surface.geometry.getAttribute('color');
  const base = colors.getX(0);
  const first = map.regions[0].name_long;
  layer.update([first], null);
  const correct = colors.getX(0);
  layer.update([first], first);
  const skipped = colors.getX(0);
  assert.equal(new Set([base, correct, skipped]).size, 3);
  assert.equal(surface.geometry.getAttribute('position'), positions);
  layer.update([], null);
  assert.equal(colors.getX(0), base);
  for (const [
    i,
    {
      name_long: name,
      focus: { lat, lng },
    },
  ] of map.regions.entries()) {
    assert.ok(booleanPointInPolygon([lng, lat], original.features[i].geometry), name);
    assert.equal(hit(lat, lng), name, name);
  }
  assert.equal(hit(0, -30), undefined, 'ocean should not select far-side land');
});
