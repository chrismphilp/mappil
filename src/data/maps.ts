import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { Difficulty, ContinentFilter } from '../types/game.types';

export interface Region {
  name_long: string;
  continent: string;
  pop_est: number;
  focus: { lat: number; lng: number; width: number; height: number };
  end: number;
}

interface Stream {
  count: number;
  data: string;
}

interface PackedMap {
  regions: Region[];
  positions: Stream;
  triangles: Stream;
  lines: Stream;
}

export interface WorldMap {
  regions: Region[];
  positions: Float32Array;
  triangles: Uint32Array;
  lines: Uint32Array;
}

let world: WorldMap | undefined;

function decode(stream: Stream, mode: 'ATTRIBUTES' | 'TRIANGLES' | 'INDICES', stride: number) {
  if (!Number.isSafeInteger(stream.count) || stream.count <= 0 || stream.count > 2_000_000) {
    throw new Error('Invalid map buffer size');
  }
  const binary = atob(stream.data);
  const source = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) source[i] = binary.charCodeAt(i);
  const bytes = new Uint8Array(stream.count * stride);
  MeshoptDecoder.decodeGltfBuffer(bytes, stream.count, stride, source, mode);
  return bytes.buffer;
}

export async function loadMap(signal?: AbortSignal): Promise<WorldMap> {
  if (world) return world;
  const response = await fetch('/data/globe-v1.json', { signal });
  if (!response.ok) throw new Error('Map unavailable');
  const [map]: [PackedMap, void] = await Promise.all([response.json(), MeshoptDecoder.ready]);
  signal?.throwIfAborted();
  if (!map.regions?.length || map.regions.at(-1)?.end !== map.positions?.count) {
    throw new Error('Invalid map');
  }

  // Unpack normalized XYZ coordinates. The fourth component is alignment padding.
  const packed = new Int16Array(decode(map.positions, 'ATTRIBUTES', 8));
  const positions = new Float32Array(map.positions.count * 3);
  for (let i = 0, j = 0; i < packed.length; i += 4) {
    positions[j++] = packed[i] / 32767;
    positions[j++] = packed[i + 1] / 32767;
    positions[j++] = packed[i + 2] / 32767;
  }
  world = {
    regions: map.regions,
    positions,
    triangles: new Uint32Array(decode(map.triangles, 'TRIANGLES', 4)),
    lines: new Uint32Array(decode(map.lines, 'INDICES', 4)),
  };
  return world;
}

export function getMap() {
  if (!world) throw new Error('Map is not ready');
  return world;
}

const POPULATION_THRESHOLDS: Record<Difficulty, number> = {
  [Difficulty.EASY]: 50_000_000,
  [Difficulty.MEDIUM]: 25_000_000,
  [Difficulty.HARD]: 10_000,
};

export function getFilteredRegions(difficulty: Difficulty, continent?: ContinentFilter): string[] {
  const { regions } = getMap();
  const regional = continent && continent !== ContinentFilter.WORLD;
  const pool = regional ? regions.filter((region) => region.continent === continent) : regions;
  const filtered = pool.filter((region) => region.pop_est > POPULATION_THRESHOLDS[difficulty]);
  return (regional && filtered.length < 2 ? pool : filtered).map((region) => region.name_long);
}
