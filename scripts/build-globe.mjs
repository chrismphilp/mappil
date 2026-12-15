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

// The checked-in GeoJSON already includes the simplified coastline and camera targets.
const map = JSON.parse(readFileSync('public/data/world.optimized.geo.json', 'utf8'));
const positions = [];
const triangles = [];
const lines = [];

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
  for (const coords of polygonParts(geometry)) {
    append(new ConicPolygonGeometry(coords, 0, 1, false, true, false, resolution), triangles);
    append(
      new GeoJsonGeometry(
        { type: 'MultiLineString', coordinates: coords.flatMap(borderPaths) },
        1,
        resolution,
      ),
      lines,
    );
  }
  return { ...properties, end: positions.length / 4 };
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
  lines: encode(Uint32Array.from(lines), 'INDICES', 4),
};
writeFileSync('public/data/globe-v1.json', JSON.stringify(output));
