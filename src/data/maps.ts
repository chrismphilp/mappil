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

export async function loadGeoJson(
  onStateChange?: (state: GeoJsonLoadState) => void,
  signal?: AbortSignal,
): Promise<WorldMap> {
  if (!geoJsonData) {
    onStateChange?.({ stage: 'loading' });
    const response = await fetch('/data/world.optimized.geo.json?v=2', { signal });
    if (!response.ok) throw new Error('Region data unavailable');
    const total = Number(response.headers.get('Content-Length'));
    // A compressed Content-Length cannot be compared to decoded stream bytes.
    let text: string;
    if (response.body && total > 0 && !response.headers.get('Content-Encoding')) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let received = 0;
      text = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        received += value.length;
        onStateChange?.({ stage: 'loading', fraction: received / total });
      }
      text += decoder.decode();
    } else {
      text = await response.text();
    }
    onStateChange?.({ stage: 'parsing' });
    const parsed: WorldMap = JSON.parse(text);
    if (
      !Array.isArray(parsed?.features) ||
      !parsed.features.length ||
      !parsed.features.every(
        ({ properties: p, geometry: g }) =>
          p?.name_long &&
          p.continent &&
          Number.isFinite(p.pop_est) &&
          Number.isFinite(p.focus?.lat) &&
          Number.isFinite(p.focus.lng) &&
          Number.isFinite(p.focus.width) &&
          Number.isFinite(p.focus.height) &&
          (g?.type === 'Polygon' || g?.type === 'MultiPolygon') &&
          g.coordinates?.length,
      )
    ) {
      throw new Error('Invalid region data');
    }
    geoJsonData = parsed;
  }
  onStateChange?.({ stage: 'ready', fraction: 1 });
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
    const pool = difficulty === Difficulty.EASY ? OCEANIA_EASY : OCEANIA_MEDIUM;
    return names.filter((name) => pool.includes(name));
  }

  const filtered = features
    .filter((f) => f.properties.pop_est > POPULATION_THRESHOLDS[difficulty])
    .map((f) => f.properties.name_long);
  return filtered.length < 2 && continent && continent !== ContinentFilter.WORLD ? names : filtered;
}
