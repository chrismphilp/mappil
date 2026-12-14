import {
  BackSide,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Spherical,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { WorldMap } from '../../data/maps';
import { createRegionLayer } from './regionLayer';

const RADIUS = 100;
const DEG = Math.PI / 180;

export function createGlobeScene(canvas: HTMLCanvasElement, map: WorldMap, onReady: () => void) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, powerPreference: 'high-performance' });
  const camera = new PerspectiveCamera(50, 1, 0.1, 600);
  camera.position.setFromSphericalCoords(350, 75 * DEG, 0);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = RADIUS * 1.01;
  controls.maxDistance = RADIUS * 5;
  controls.autoRotateSpeed = 0.4;
  controls.rotateSpeed = 0.5;
  controls.zoomSpeed = 0.6;
  const scene = new Scene();
  const earth = new SphereGeometry(RADIUS, 128, 80);
  const ocean = new Mesh(earth, new MeshBasicMaterial({ color: '#0b1426' }));
  // Soft blue rim, using the same sphere as the ocean. The depth buffer
  // hides the back faces behind the planet.
  const atmosphere = new Mesh(
    earth,
    new ShaderMaterial({
      side: BackSide,
      transparent: true,
      depthWrite: false,
      vertexShader: `
      varying vec3 direction;
      varying vec3 surface;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.);
        direction = view.xyz;
        surface = normalMatrix * normal;
        gl_Position = projectionMatrix * view;
      }`,
      fragmentShader: `
      varying vec3 direction;
      varying vec3 surface;
      void main() {
        float rim = max(0., dot(normalize(direction), normalize(surface)));
        gl_FragColor = vec4(0.12, 0.37, 0.96, .36 * pow(rim / .55, 4.));
      }`,
    }),
  );
  atmosphere.scale.setScalar(1.2);
  const layer = createRegionLayer(map, RADIUS);
  scene.add(ocean, atmosphere, layer.group);

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = true;
  let ready = false;
  let frame = 0;
  let previous = 0;
  let flight: ((now: number) => void) | undefined;

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const ratio = Math.min(window.devicePixelRatio || 1, width < 768 || coarse ? 1 : 1.5);
    renderer.setDrawingBufferSize(width, height, ratio);
    camera.aspect = width / height;
    // Change only projection on tall screens, preserving the orbit and pinch distance.
    camera.zoom = Math.min(1, camera.aspect / 0.7);
    camera.updateProjectionMatrix();
  }

  function draw(now: number) {
    if (paused || document.hidden) return;
    const dt = previous ? Math.min((now - previous) / 1000, 0.05) : 0;
    previous = now;
    flight?.(now);
    controls.autoRotate = !flight && !reducedMotion.matches && camera.position.length() >= 280;
    controls.update(dt);
    renderer.render(scene, camera);
    if (!ready) {
      ready = true;
      performance.mark('mappil-globe-ready');
      onReady();
    }
    frame = requestAnimationFrame(draw);
  }

  function sync() {
    cancelAnimationFrame(frame);
    previous = 0;
    controls.enabled = !paused && !document.hidden;
    if (controls.enabled) frame = requestAnimationFrame(draw);
    else flight = undefined;
  }

  function stopFlight() {
    flight = undefined;
  }

  function focus(name: string) {
    const target = map.regions.find((region) => region.name_long === name)?.focus;
    if (!target || paused || document.hidden) return;
    const { lat, lng, width, height } = target;
    const extent = Math.max(height, width / camera.aspect);
    const altitude = Math.min(1.7, Math.max(0.14, extent * 0.045) * camera.zoom);
    const start = new Spherical().setFromVector3(camera.position);
    // Take the shorter arc across the antimeridian.
    const delta = ((lng * DEG - start.theta + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    const startTime = performance.now();
    flight = (now) => {
      const t = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, (now - startTime) / 950));
      const blend = t * t * (3 - 2 * t);
      camera.position.setFromSphericalCoords(
        start.radius + (RADIUS * (1 + altitude) - start.radius) * blend,
        start.phi + ((90 - lat) * DEG - start.phi) * blend,
        start.theta + delta * blend,
      );
      if (t === 1) stopFlight();
    };
  }

  resize();
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', sync);
  controls.addEventListener('start', stopFlight);
  return {
    focus,
    stopFlight,
    update: layer.update,
    select: (x: number, y: number) => layer.select(camera, x, y),
    setPaused(value: boolean) {
      paused = value;
      sync();
    },
    dispose() {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('resize', resize);
      controls.removeEventListener('start', stopFlight);
      controls.dispose();
      layer.dispose();
      earth.dispose();
      ocean.material.dispose();
      atmosphere.material.dispose();
      renderer.dispose();
    },
  };
}
