import { booleanDisjoint } from '@turf/boolean-disjoint';
import { booleanValid } from '@turf/boolean-valid';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import { kinks } from '@turf/kinks';
import simplify from 'simplify-js';
import polylabel from 'polylabel';

const polygon = (coordinates) => ({ type: 'Polygon', coordinates });

function area([ring]) {
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    sum += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
  }
  return Math.abs(sum);
}

function simplifyAntarctica(main, parts) {
  // Preserve all islands and the pole seam. Reject a simplified ring that
  // crosses itself or overlaps another part instead of publishing it.
  const points = main[0].map(([x, y]) => ({ x, y }));
  const ring = simplify(points, 0.06, true).map(({ x, y }) => [x, y]);
  const candidate = polygon([ring, ...main.slice(1)]);
  if (
    !booleanValid(candidate) ||
    kinks(candidate).features.length ||
    parts.some((part) => part !== main && !booleanDisjoint(candidate, polygon(part)))
  ) {
    throw new Error('Invalid Antarctic coastline');
  }
  main[0] = ring;
}

function polygonParts(geometry) {
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  return geometry.coordinates;
}

function largerPolygon(a, b) {
  if (area(a) > area(b)) return a;
  return b;
}

export function prepareRegions(data) {
  for (const { geometry, properties } of data.features) {
    const parts = polygonParts(geometry);
    const main = parts.reduce(largerPolygon);
    if (properties.name_long === 'Antarctica') simplifyAntarctica(main, parts);

    const [lng, lat] = polylabel(main, 0.001);
    if (!booleanPointInPolygon([lng, lat], polygon(main))) {
      throw new Error('Invalid camera target for ' + properties.name_long);
    }
    const width =
      Math.max(...main[0].map((p) => Math.abs(p[0] - lng))) * Math.cos((lat * Math.PI) / 180);
    const height = Math.max(...main[0].map((p) => Math.abs(p[1] - lat)));
    properties.focus = { lat, lng, width, height };
  }
  return data;
}
