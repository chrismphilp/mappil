import {
  BufferAttribute,
  BufferGeometry,
  Color,
  MathUtils,
  PerspectiveCamera,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import type { Region } from '../../data/maps';

interface Place {
  name: string;
  focus: Region['focus'];
  colour: Color | null;
}

interface Marker {
  place: Place;
  anchor: Vector3;
  extent: number;
  point: Vector2;
  centre: Vector2;
  opacity: number;
}

const MARKER_RADIUS = 5;
const SPACING = 2 * MARKER_RADIUS + 2;
const neutral = new Color('#94a3b8');
const delta = new Vector2();

// Always start from the geographic centres so dragging back restores the same layout.
function separate(markers: Marker[]) {
  for (let pass = 0; pass < 10; pass++) {
    let moved = false;
    for (let i = 0; i < markers.length; i++) {
      const a = markers[i];
      for (let j = 0; j < i; j++) {
        const b = markers[j];
        if (pass === 0) delta.subVectors(a.centre, b.centre);
        else delta.subVectors(a.point, b.point);
        if (delta.lengthSq() >= SPACING * SPACING) continue;
        // Gradually release the space as a dot fades, so its neighbours don't jump.
        const spacing = SPACING * Math.min(1, 2 * a.opacity, 2 * b.opacity);
        const overlap = spacing - delta.length();
        if (overlap < 0.05) continue;
        if (!delta.lengthSq()) delta.set(1, 0);
        delta.setLength(overlap / 2);
        a.point.add(delta);
        b.point.sub(delta);
        moved = true;
      }
    }
    if (!moved) break;
  }
}

export function createSmallRegionMarkers(regions: Place[], land: Color, radius: number) {
  const markers = regions
    .filter(({ focus }) => Math.max(focus.width, focus.height) <= 1)
    .map((place) => {
      const { lat, lng, width, height } = place.focus;
      return {
        place,
        anchor: new Vector3().setFromSphericalCoords(
          radius,
          MathUtils.degToRad(90 - lat),
          MathUtils.degToRad(lng),
        ),
        extent: radius * MathUtils.degToRad(Math.min(width, height)),
        point: new Vector2(),
        centre: new Vector2(),
        opacity: 0,
      };
    });
  const positions = new BufferAttribute(new Float32Array(markers.length * 3), 3);
  const colours = new BufferAttribute(new Float32Array(markers.length * 4), 4);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('tint', colours);
  const material = new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: { diameter: { value: 0 } },
    vertexShader: `
      uniform float diameter;
      attribute vec4 tint;
      varying vec4 ink;
      void main() {
        ink = tint;
        gl_Position = vec4(position.xy, 0., 1.);
        gl_PointSize = diameter;
      }`,
    fragmentShader: `
      varying vec4 ink;
      void main() {
        float r = length(gl_PointCoord - .5) * 2.;
        vec3 fill = mix(ink.rgb, vec3(.005, .014, .037), smoothstep(.57, .73, r));
        gl_FragColor = vec4(fill, ink.a * (1. - smoothstep(.81, 1., r)));
        #include <colorspace_fragment>
      }`,
  });
  const dots = new Points(geometry, material);
  dots.frustumCulled = false;
  dots.renderOrder = 3;
  const visible: Marker[] = [];
  const projected = new Vector3();
  const scale = new Vector2();
  const cursor = new Vector2();

  function project(camera: PerspectiveCamera, width: number, height: number, ratio: number) {
    visible.length = 0;
    scale.set(width / 2, height / 2);
    const distance = camera.position.length() / radius;
    // Keep the overview clear until the player zooms in or answers a country.
    const detail = 1 - MathUtils.smoothstep(distance, 2, 2.5);
    const focalLength = scale.y * camera.projectionMatrix.elements[5];
    for (const marker of markers) {
      const { place, anchor, extent, point } = marker;
      let alpha = 1;
      if (place.colour === land) alpha = detail;
      if (!alpha) continue;
      const depth = anchor.distanceTo(camera.position);
      const facing = (anchor.dot(camera.position) - radius * radius) / (depth * radius);
      if (facing <= 0) continue;
      alpha *= MathUtils.smoothstep(facing, 0, 0.3);
      // Fade back to the real outline once the country can hold the marker.
      alpha *= 1 - MathUtils.smoothstep((focalLength * extent) / depth, 4, 8);
      if (!alpha) continue;
      projected.copy(anchor).project(camera);
      point.set(projected.x, projected.y).multiply(scale);
      if (Math.abs(point.x) > scale.x + SPACING || Math.abs(point.y) > scale.y + SPACING) continue;
      let colour = neutral;
      if (place.colour && place.colour !== land) colour = place.colour;
      colours.setXYZW(visible.length, colour.r, colour.g, colour.b, alpha);
      marker.centre.copy(point);
      marker.opacity = alpha;
      visible.push(marker);
    }
    dots.visible = visible.length > 0;
    if (!dots.visible) return;
    separate(visible);
    for (const [i, { point }] of visible.entries()) {
      positions.setXYZ(i, point.x / scale.x, point.y / scale.y, 0);
    }
    geometry.setDrawRange(0, visible.length);
    material.uniforms.diameter.value = MARKER_RADIUS * 2 * ratio;
    positions.needsUpdate = true;
    colours.needsUpdate = true;
  }

  function select(x: number, y: number, country?: string) {
    cursor.set(x, y).multiply(scale);
    const dot = visible.find(
      ({ point, opacity }) =>
        opacity > 0.5 && cursor.distanceToSquared(point) <= MARKER_RADIUS * MARKER_RADIUS,
    );
    if (!dot) return country;
    // A displaced dot can cover another island. Keep both original centres pickable.
    const actual = visible.find(({ place }) => place.name === country);
    if (actual && cursor.distanceToSquared(actual.centre) < cursor.distanceToSquared(dot.point)) {
      return country;
    }
    return dot.place.name;
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
  }

  return { dots, project, select, dispose };
}
