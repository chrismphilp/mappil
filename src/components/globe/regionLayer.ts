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
import type { WorldMap } from '../../data/maps';

const land = new Color('#526074');
const found = new Color('#34d399');
const skipped = new Color('#fbbf24');

// Share a single position buffer for drawing, borders and picking. Keep land
// at the same height after a guess so borders never shift during rotation.
export function createRegionLayer(map: WorldMap, radius: number) {
  const positions = new BufferAttribute(map.positions, 3);
  const surface = new BufferGeometry().setAttribute('position', positions);
  const lines = new BufferGeometry().setAttribute('position', positions);
  surface.setIndex(new BufferAttribute(map.triangles, 1));
  lines.setIndex(new BufferAttribute(map.lines, 1));
  const vertexCount = positions.count;
  const regions = map.regions.map(({ name_long: name, end }, index) => ({
    name,
    end,
    start: map.regions[index - 1]?.end ?? 0,
    color: null as Color | null,
  }));
  const colors = new BufferAttribute(new Float32Array(vertexCount * 4), 4);
  surface.setAttribute('color', colors);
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
  group.scale.setScalar(radius * 1.0025);
  group.updateMatrixWorld();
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

  function update(completed: string[], skippedRegion: string | null) {
    const answered = new Set(completed);
    for (const region of regions) {
      const color =
        skippedRegion === region.name ? skipped : answered.has(region.name) ? found : land;
      if (color === region.color) continue;
      region.color = color;
      for (let i = region.start; i < region.end; i++) {
        colors.setXYZW(i, color.r, color.g, color.b, color === land ? 0.6 : 0.85);
      }
      colors.addUpdateRange(region.start * 4, (region.end - region.start) * 4);
      colors.needsUpdate = true;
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
