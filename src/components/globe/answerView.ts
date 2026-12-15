import type { WorldMap } from '../../data/maps';
import type { FeedbackState } from '../../types/game.types';

interface View {
  lat: number;
  lng: number;
  altitude: number;
}

export function getAnswerView(
  start: View,
  feedback: Pick<FeedbackState, 'outcome' | 'skippedRegion'>,
  camera: { aspect: number; zoom: number },
  map: WorldMap,
): View | null {
  if (feedback.outcome === 'wrong') return null;
  // Only back out of a close-up. Keep the player's bearing.
  if (feedback.outcome === 'correct' && start.altitude >= 1) return null;
  if (feedback.outcome === 'correct') return { ...start, altitude: 1 };

  const focus = map.features.find((f) => f.properties.name_long === feedback.skippedRegion)
    ?.properties.focus;
  if (!focus) return null;
  // Fit the larger projected dimension and leave room for neighbouring countries.
  // Altitudes are measured in globe radii above the surface.
  const extent = Math.max(focus.height, focus.width / camera.aspect) * camera.zoom;
  return { lat: focus.lat, lng: focus.lng, altitude: Math.min(1.7, 0.65 + extent * 0.045) };
}
