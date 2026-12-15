import { Difficulty, ContinentFilter } from '../types/game.types';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';

interface RegionProperties {
  name_long: string;
  continent: string;
  pop_est: number;
  focus: { lat: number; lng: number; width: number; height: number };
}
export type WorldMap = FeatureCollection<Polygon | MultiPolygon, RegionProperties>;

let geoJsonData: WorldMap | null = null;
export type GeoJsonLoadStage = 'loading' | 'parsing' | 'ready';
export interface GeoJsonLoadState {
  stage: GeoJsonLoadStage;
  fraction?: number;
}

type ReportProgress = (state: GeoJsonLoadState) => void;

async function readMapResponse(response: Response, report?: ReportProgress) {
  const total = Number(response.headers.get('Content-Length'));
  // A compressed Content-Length cannot be compared to decoded stream bytes.
  const compressed = response.headers.get('Content-Encoding');
  if (!response.body || compressed || !Number.isFinite(total) || total <= 0) {
    return response.text();
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value, { stream: true });
    received += value.length;
    report?.({ stage: 'loading', fraction: received / total });
  }
}

function validRegion({ properties, geometry }: WorldMap['features'][number]) {
  if (!properties?.name_long || !properties.continent || !properties.focus) return false;
  if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') return false;
  const { lat, lng, width, height } = properties.focus;
  if (!geometry.coordinates?.length) return false;
  return [properties.pop_est, lat, lng, width, height].every(Number.isFinite);
}

async function fetchMap(report?: ReportProgress, signal?: AbortSignal): Promise<WorldMap> {
  report?.({ stage: 'loading' });
  const response = await fetch('/data/world.optimized.geo.json?v=2', { signal });
  if (!response.ok) throw new Error('Region data unavailable');

  const text = await readMapResponse(response, report);
  report?.({ stage: 'parsing' });
  const map: WorldMap = JSON.parse(text);
  if (!Array.isArray(map?.features) || !map.features.length || !map.features.every(validRegion)) {
    throw new Error('Invalid region data');
  }
  return map;
}

export async function loadGeoJson(report?: ReportProgress, signal?: AbortSignal): Promise<WorldMap> {
  geoJsonData ??= await fetchMap(report, signal);
  report?.({ stage: 'ready', fraction: 1 });
  return geoJsonData;
}

export function getGeoJsonData(): WorldMap {
  if (!geoJsonData) throw new Error('Region data is not loaded');
  return geoJsonData;
}

const POPULATION_THRESHOLDS: Record<Difficulty, number> = {
  [Difficulty.EASY]: 50_000_000,
  [Difficulty.MEDIUM]: 25_000_000,
  [Difficulty.HARD]: 10_000,
};

const OCEANIA_EASY = ['Australia', 'New Zealand', 'Papua New Guinea', 'Fiji', 'Solomon Islands'];
const OCEANIA_MEDIUM = [...OCEANIA_EASY, 'Vanuatu', 'Samoa', 'Tonga', 'Guam', 'New Caledonia'];

const OCEANIA_POOLS = {
  [Difficulty.EASY]: OCEANIA_EASY,
  [Difficulty.MEDIUM]: OCEANIA_MEDIUM,
};

export function getFilteredRegions(
  difficulty: Difficulty,
  continent?: ContinentFilter,
  legacy = false,
): string[] {
  const features = getGeoJsonData().features.filter(
    ({ properties }) =>
      !continent || continent === ContinentFilter.WORLD || properties.continent === continent,
  );
  const names = features.map((f) => f.properties.name_long);
  if (!legacy && continent === ContinentFilter.OCEANIA && difficulty !== Difficulty.HARD) {
    const pool = OCEANIA_POOLS[difficulty];
    return names.filter((name) => pool.includes(name));
  }

  const filtered = features
    .filter((f) => f.properties.pop_est > POPULATION_THRESHOLDS[difficulty])
    .map((f) => f.properties.name_long);
  if (filtered.length < 2 && continent && continent !== ContinentFilter.WORLD) return names;
  return filtered;
}
