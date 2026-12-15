import {
  BackSide,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Spherical,
  Vector2,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { WorldMap } from '../../data/maps';
import type { FeedbackState } from '../../types/game.types';
import { getAnswerView } from './answerView';
import { createRegionLayer } from './regionLayer';

const RADIUS = 100;
const DEG = Math.PI / 180;

export function createGlobeScene(
  canvas: HTMLCanvasElement,
  map: WorldMap,
  onReady: (software: boolean) => void,
) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, powerPreference: 'high-performance' });
  // CPU rasterisers can spend longer drawing each idle frame than processing
  // input. Keep the same mesh and controls, but only draw on demand there.
  const gl = renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const software =
    !!debug &&
    /swiftshader|llvmpipe|softpipe|software rasterizer|basic render driver/i.test(
      gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
    );
  const camera = new PerspectiveCamera(50, 1, 0.1, 600);
  camera.position.setFromSphericalCoords(350, 75 * DEG, 0);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = RADIUS * 1.01;
  controls.maxDistance = RADIUS * 5;
  controls.autoRotateSpeed = 0.4;
  controls.dampingFactor = 0.1;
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
  const layer = createRegionLayer(map, RADIUS, software);
  const viewport = new Vector2();
  scene.add(ocean, atmosphere, layer.group);

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = true;
  let ready = false;
  let frame = 0;
  let previous = 0;
  let flight: ((now: number) => void) | undefined;

  function requestFrame() {
    if (!frame && !paused && !document.hidden) frame = requestAnimationFrame(draw);
  }

  function render() {
    camera.updateMatrixWorld();
    layer.projectMarkers(camera, viewport.x, viewport.y, renderer.getPixelRatio());
    renderer.render(scene, camera);
  }

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    viewport.set(width, height);
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    let maxRatio = 1.5;
    if (software || width < 768 || coarse) maxRatio = 1;
    const ratio = Math.min(window.devicePixelRatio || 1, maxRatio);
    camera.aspect = width / height;
    camera.zoom = Math.min(1, camera.aspect / 0.7);
    camera.updateProjectionMatrix();
    renderer.setDrawingBufferSize(width, height, ratio);
    // Resizing clears the drawing buffer. Repaint the current pose even behind a dialog.
    if (ready) render();
  }

  // A fixed drag speed would cross several countries at close range.
  function adjustSensitivity() {
    const altitude = Math.max(0.01, camera.position.length() / RADIUS - 1);
    controls.rotateSpeed = altitude * 0.3;
    controls.zoomSpeed = Math.sqrt(altitude) * 0.5;
    requestFrame();
  }

  function draw(now: number) {
    frame = 0;
    if (paused || document.hidden) return;
    let dt = 0;
    if (previous) dt = Math.min((now - previous) / 1000, 0.05);
    previous = now;
    flight?.(now);
    const animate = !software && !reducedMotion.matches;
    controls.autoRotate = animate && !flight && camera.position.length() >= 280;
    controls.update(dt);
    render();
    if (!ready) {
      ready = true;
      performance.mark('mappil-globe-ready');
      onReady(software);
    }
    // Maintain frame pacing across automatic rotation, zoom and skip transitions.
    // In on-demand mode, the controls request frames until damping settles.
    if (animate || flight) requestFrame();
    if (!frame) previous = 0;
  }

  function sync() {
    cancelAnimationFrame(frame);
    frame = 0;
    previous = 0;
    controls.enabled = !paused && !document.hidden;
    if (controls.enabled) requestFrame();
    else flight = undefined;
  }

  function stopFlight() {
    flight = undefined;
  }

  function focus(feedback: FeedbackState) {
    if (paused || document.hidden) return;
    const start = new Spherical().setFromVector3(camera.position);
    const target = getAnswerView(
      { lat: 90 - start.phi / DEG, lng: start.theta / DEG, altitude: start.radius / RADIUS - 1 },
      feedback,
      camera,
      map,
    );
    if (!target) return;
    // Take the shorter arc across the antimeridian.
    const delta = ((target.lng * DEG - start.theta + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    const startTime = performance.now();
    let duration = 500;
    if (feedback.outcome === 'skip') duration = 950;
    flight = (now) => {
      let t = Math.min(1, Math.max(0, (now - startTime) / duration));
      if (reducedMotion.matches) t = 1;
      const blend = t * t * (3 - 2 * t);
      camera.position.setFromSphericalCoords(
        start.radius + (RADIUS * (1 + target.altitude) - start.radius) * blend,
        start.phi + ((90 - target.lat) * DEG - start.phi) * blend,
        start.theta + delta * blend,
      );
      if (t === 1) stopFlight();
    };
    requestFrame();
  }

  resize();
  adjustSensitivity();
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', sync);
  controls.addEventListener('start', stopFlight);
  controls.addEventListener('change', adjustSensitivity);
  reducedMotion.addEventListener('change', requestFrame);
  return {
    focus,
    stopFlight,
    update(...args: Parameters<typeof layer.update>) {
      layer.update(...args);
      requestFrame();
    },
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
      controls.removeEventListener('change', adjustSensitivity);
      reducedMotion.removeEventListener('change', requestFrame);
      controls.dispose();
      layer.dispose();
      earth.dispose();
      ocean.material.dispose();
      atmosphere.material.dispose();
      renderer.dispose();
    },
  };
}
