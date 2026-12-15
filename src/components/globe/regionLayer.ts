import {
  BufferAttribute,
  Camera,
  Color,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Sphere,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import ConicPolygonGeometry from 'three-conic-polygon-geometry';
import GeoJsonGeometry from 'three-geojson-geometry';
import type { WorldMap } from '../../data/maps';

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

const land = new Color('#526074');
const found = new Color('#34d399');
const skipped = new Color('#fbbf24');

// The flat GeoJSON closes some polygons at ±180°. On a sphere those
// edges coincide and would draw a false border through the South Pole.
function borderPaths(ring: number[][]): number[][][] {
  let start = 0;
  const paths: number[][][] = [];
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

function capResolution(name: string) {
  if (ULTRA_PRECISION_CAP_COUNTRIES.has(name)) return 1;
  if (HIGH_PRECISION_CAP_COUNTRIES.has(name)) return 2;
  return 5;
}

function polygonParts(geometry: WorldMap['features'][number]['geometry']) {
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  return geometry.coordinates;
}

// Triangulate once. The same indexed mesh handles drawing and hit testing.
// Adjacent vertex ranges let us recolour a country without rebuilding the map.
export function createRegionLayer(map: WorldMap, radius: number) {
  const caps: ConicPolygonGeometry[] = [];
  const borders: GeoJsonGeometry[] = [];
  // Use a consistent height on shared edges to prevent shifting seams during rotation.
  const surfaceRadius = radius * 1.0025;
  let vertexCount = 0;
  const regions = map.features.map(({ geometry, properties }) => {
    const name = properties.name_long;
    const resolution = capResolution(name);
    const start = vertexCount;
    for (const coords of polygonParts(geometry)) {
      const cap = new ConicPolygonGeometry(coords, 0, surfaceRadius, false, true, false, resolution);
      vertexCount += cap.getAttribute('position').count;
      caps.push(cap);
      borders.push(
        new GeoJsonGeometry(
          { type: 'MultiLineString', coordinates: coords.flatMap(borderPaths) },
          surfaceRadius,
          resolution,
        ),
      );
    }
    return { name, start, end: vertexCount, colour: null as Color | null };
  });

  const surface = mergeGeometries(caps);
  const lines = mergeGeometries(borders);
  for (const geometry of [...caps, ...borders]) geometry.dispose();
  const colours = new BufferAttribute(new Float32Array(vertexCount * 4), 4);
  surface.setAttribute('color', colours);
  const material = new MeshBasicMaterial({
    vertexColors: true,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  material.forceSinglePass = true;
  const mesh = new Mesh(surface, material);
  const strokes = new LineSegments(
    lines,
    new LineBasicMaterial({
      color: '#94a3b8',
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    }),
  );
  strokes.renderOrder = 1;
  const group = new Group().add(mesh, strokes);
  const raycaster = new Raycaster();
  const earth = new Sphere(new Vector3(), radius);
  const point = new Vector3();

  function select(camera: Camera, x: number, y: number) {
    raycaster.setFromCamera(new Vector2(x, y), camera);
    // Do not select a country through the ocean on the back of the globe.
    const nearest = raycaster.ray.intersectSphere(earth, point);
    if (!nearest) return;
    raycaster.far = raycaster.ray.origin.distanceTo(nearest) + 0.01;
    const vertex = raycaster.intersectObject(mesh, false)[0]?.face?.a;
    if (vertex === undefined) return;
    return regions.find((r) => vertex >= r.start && vertex < r.end)?.name;
  }

  function update(completed: string[], misses: string[]) {
    const answered = new Set(completed);
    const missed = new Set(misses);
    for (const region of regions) {
      let colour = land;
      if (answered.has(region.name)) colour = found;
      if (missed.has(region.name)) colour = skipped;
      if (colour === region.colour) continue;
      region.colour = colour;
      let opacity = 0.85;
      if (colour === land) opacity = 0.6;
      for (let i = region.start; i < region.end; i++) {
        colours.setXYZW(i, colour.r, colour.g, colour.b, opacity);
      }
      colours.addUpdateRange(region.start * 4, (region.end - region.start) * 4);
      colours.needsUpdate = true;
    }
  }

  function dispose() {
    group.removeFromParent();
    surface.dispose();
    lines.dispose();
    material.dispose();
    strokes.material.dispose();
  }
  return { group, select, update, dispose };
}
