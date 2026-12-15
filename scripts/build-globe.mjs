import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import GeoJsonGeometry from 'three-geojson-geometry';

// The geometry library looks up a browser global even when used in Node.
globalThis.window = {};
const { default: ConicPolygonGeometry } = await import('three-conic-polygon-geometry');
delete globalThis.window;
await MeshoptEncoder.ready;
const HIGH_PRECISION_CAP_COUNTRIES = new Set([
  'Algeria',
  'Angola',
  'Brazil',
  'Canada',
  'Chad',
  'Democratic Republic of the Congo',
  'Djibouti',
  'Egypt',
  'Eritrea',
  'Ethiopia',
  'India',
  'Kazakhstan',
  'Mali',
  'Mongolia',
  'Niger',
  'Norway',
  'Oman',
  'Paraguay',
  'Russian Federation',
  'Saudi Arabia',
  'Sudan',
  'United States',
  'Uruguay',
  'Uzbekistan',
  'Yemen',
]);
const ULTRA_PRECISION_CAP_COUNTRIES = new Set([
  'Argentina',
  'Antarctica',
  'Australia',
  'Bolivia',
  'Chile',
  'China',
  'Greenland',
  'Libya',
  'Somalia',
]);

// The flat GeoJSON closes some polygons at ±180°. On a sphere those
// edges coincide and would draw a false border through the South Pole.
function borderPaths(ring) {
  let start = 0;
  const paths = [];
  for (let i = 1; i < ring.length; i++) {
    if (Math.abs(ring[i - 1][0]) !== 180 || Math.abs(ring[i][0]) !== 180) continue;
    if (i - start > 1) paths.push(ring.slice(start, i));
    start = i;
  }
  if (ring.length - start < 2) return paths;
  if (!start) return [ring];
  paths.push(ring.slice(start));
  return paths;
}

function capResolution(name) {
  if (ULTRA_PRECISION_CAP_COUNTRIES.has(name)) return 1;
  if (HIGH_PRECISION_CAP_COUNTRIES.has(name)) return 2;
  return 5;
}

function polygonParts(geometry) {
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  return geometry.coordinates;
}

// Neighbours can retain different points along the same border after simplification.
// Identify shared points on the original map before splitting the optimised paths.
const original = JSON.parse(readFileSync('public/data/world.geo.json', 'utf8'));
const owners = new Map();
for (const { geometry, properties } of original.features) {
  for (const point of polygonParts(geometry).flat(2)) {
    const key = point.join(',');
    if (!owners.has(key)) owners.set(key, new Set());
    owners.get(key).add(properties.name_long);
  }
}

function isLandBorder(a, b, country) {
  const start = owners.get(a.join(','));
  if (!start || start.size < 2) return false;
  const end = owners.get(b.join(','));
  return [...start].some((name) => name !== country && end?.has(name));
}

function splitOutlines(rings, country) {
  const land = [];
  const sea = [];
  for (const path of rings.flatMap(borderPaths)) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      if (isLandBorder(a, b, country)) land.push([a, b]);
      else sea.push([a, b]);
    }
  }
  return { land, sea };
}

// The checked-in GeoJSON already includes the simplified coastline and camera targets.
const map = JSON.parse(readFileSync('public/data/world.optimized.geo.json', 'utf8'));
// Simplification can reduce a small island to a triangle or drop an islet.
// Keep both sides of a shared border on the same source geometry.
const smallRegions = new Set(
  map.features
    .filter(({ properties: { focus } }) => Math.max(focus.width, focus.height) <= 0.5)
    .map(({ properties }) => properties.name_long),
);
const islands = new Map();
for (const { geometry, properties } of original.features) {
  if (!smallRegions.has(properties.name_long)) continue;
  const points = polygonParts(geometry).flat(2);
  const bordersMainland = points.some((point) =>
    [...owners.get(point.join(','))].some((name) => !smallRegions.has(name)),
  );
  if (!bordersMainland) islands.set(properties.name_long, geometry);
}

const positions = [];
const triangles = [];
const borders = [];
const coasts = [];

const regions = map.features.map(({ geometry, properties }) => {
  const resolution = capResolution(properties.name_long);
  // Share the land and border positions within each country. Countries need
  // separate vertex ranges so recolouring one never bleeds into its neighbour.
  const vertices = new Map();
  function append(mesh, indices) {
    const points = mesh.getAttribute('position');
    const local = [];
    for (let i = 0; i < points.count; i++) {
      const x = Math.round(points.getX(i) * 32767);
      const y = Math.round(points.getY(i) * 32767);
      const z = Math.round(points.getZ(i) * 32767);
      const key = [x, y, z].join(',');
      if (!vertices.has(key)) {
        vertices.set(key, positions.length / 4);
        // Meshopt needs a multiple of four bytes per vertex.
        positions.push(x, y, z, 0);
      }
      local.push(vertices.get(key));
    }
    for (const i of mesh.index.array) indices.push(local[i]);
    mesh.dispose();
  }
  function appendLines(coordinates, indices) {
    if (!coordinates.length) return;
    append(new GeoJsonGeometry({ type: 'MultiLineString', coordinates }, 1, resolution), indices);
  }

  const shape = islands.get(properties.name_long) ?? geometry;
  for (const coords of polygonParts(shape)) {
    append(new ConicPolygonGeometry(coords, 0, 1, false, true, false, resolution), triangles);
    const { land, sea } = splitOutlines(coords, properties.name_long);
    appendLines(land, borders);
    appendLines(sea, coasts);
  }
  return { ...properties, end: positions.length / 4, borderEnd: borders.length };
});

// Reorder triangles for compression, preserving the country ranges above.
// Undo only the vertex renumbering performed by reorderMesh.
const ordered = Uint32Array.from(triangles);
const [remap, count] = MeshoptEncoder.reorderMesh(ordered, true, true);
const inverse = new Uint32Array(count);
remap.forEach((to, from) => {
  inverse[to] = from;
});

function encode(values, mode, stride) {
  const bytes = MeshoptEncoder.encodeGltfBuffer(
    new Uint8Array(values.buffer),
    values.byteLength / stride,
    stride,
    mode,
  );
  return { count: values.byteLength / stride, data: Buffer.from(bytes).toString('base64') };
}

const output = {
  regions,
  positions: encode(Int16Array.from(positions), 'ATTRIBUTES', 8),
  triangles: encode(
    ordered.map((i) => inverse[i]),
    'TRIANGLES',
    4,
  ),
  // Keep the land borders together so highlighting never covers small islands.
  lines: encode(Uint32Array.from(borders.concat(coasts)), 'INDICES', 4),
};
writeFileSync('public/data/globe-v1.json', JSON.stringify(output));
