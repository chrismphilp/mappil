import {
  BufferAttribute,
  BufferGeometry,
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
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { WorldMap } from '../../data/maps';
import { createSmallRegionMarkers } from './smallRegionMarkers';

const land = new Color('#526074');
const found = new Color('#34d399');
const skipped = new Color('#fbbf24');

function createOutlines(positions: Float32Array, software: boolean) {
  const style = { color: '#102036', transparent: true, depthWrite: false };
  // Reuse the native line shader on CPU renderers to avoid a stall on the first answer.
  if (software) {
    const geometry = new BufferGeometry().setAttribute(
      'position',
      new BufferAttribute(positions, 3),
    );
    return new LineSegments(geometry, new LineBasicMaterial({ ...style, opacity: 0.9 }));
  }
  return new LineSegments2(
    new LineSegmentsGeometry().setPositions(positions),
    new LineMaterial({ ...style, linewidth: 1.6, opacity: 0.75 }),
  );
}

// Share a single position buffer for drawing, borders and picking. Keep land
// at the same height after a guess so borders never shift during rotation.
export function createRegionLayer(map: WorldMap, radius: number, software: boolean) {
  const positions = new BufferAttribute(map.positions, 3);
  const surface = new BufferGeometry().setAttribute('position', positions);
  const lines = new BufferGeometry().setAttribute('position', positions);
  surface.setIndex(new BufferAttribute(map.triangles, 1));
  lines.setIndex(new BufferAttribute(map.lines, 1));
  const vertexCount = positions.count;
  const regions = map.regions.map(({ name_long: name, end, borderEnd, focus }, index) => ({
    name,
    focus,
    end,
    start: map.regions[index - 1]?.end ?? 0,
    borderStart: map.regions[index - 1]?.borderEnd ?? 0,
    borderEnd,
    colour: null as Color | null,
  }));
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
  // Batch the highlighted land borders into one draw call.
  const borderPositions = new Float32Array(regions[regions.length - 1].borderEnd * 3);
  const borderPoints = new BufferAttribute(borderPositions, 3);
  const outlines = createOutlines(borderPositions, software);
  outlines.visible = false;
  outlines.frustumCulled = false;
  outlines.renderOrder = 2;
  const surfaceRadius = radius * 1.0025;
  const markers = createSmallRegionMarkers(regions, land, surfaceRadius);
  const group = new Group().add(mesh, strokes, outlines, markers.dots);
  group.scale.setScalar(surfaceRadius);
  group.updateMatrixWorld();
  const raycaster = new Raycaster();
  const earth = new Sphere(new Vector3(), radius);
  const point = new Vector3();

  function pickLand(camera: Camera, x: number, y: number) {
    raycaster.setFromCamera(new Vector2(x, y), camera);
    // Do not select a country through the ocean on the back of the globe.
    const nearest = raycaster.ray.intersectSphere(earth, point);
    if (!nearest) return;
    raycaster.far = raycaster.ray.origin.distanceTo(nearest) + 0.01;
    const vertex = raycaster.intersectObject(mesh, false)[0]?.face?.a;
    if (vertex === undefined) return;
    return regions.find((r) => vertex >= r.start && vertex < r.end)?.name;
  }

  function select(camera: Camera, x: number, y: number) {
    return markers.select(x, y, pickLand(camera, x, y));
  }

  function updateBorders() {
    let count = 0;
    for (const region of regions) {
      if (region.colour === land) continue;
      for (let i = region.borderStart; i < region.borderEnd; i++) {
        borderPoints.copyAt(count++, positions, map.lines[i]);
      }
    }
    outlines.visible = count > 0;
    if (outlines instanceof LineSegments2) {
      outlines.geometry.instanceCount = count / 2;
      outlines.geometry.attributes.instanceStart.needsUpdate = true;
      return;
    }
    outlines.geometry.setDrawRange(0, count);
    outlines.geometry.attributes.position.needsUpdate = true;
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
    updateBorders();
  }

  function dispose() {
    group.removeFromParent();
    surface.dispose();
    lines.dispose();
    material.dispose();
    strokes.material.dispose();
    outlines.geometry.dispose();
    outlines.material.dispose();
    markers.dispose();
  }
  return { group, select, update, projectMarkers: markers.project, dispose };
}
