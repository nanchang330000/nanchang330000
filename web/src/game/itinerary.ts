import type { ItineraryStop } from './contentTypes';

export interface ItineraryState {
  quests: string[];
  stamps: string[];
  best: (gameId: string) => number;
}

export function isItineraryStopDone(stop: ItineraryStop, state: ItineraryState): boolean {
  if (!stop.done) return false;
  if (stop.done.type === 'quest') return state.quests.includes(stop.done.id);
  if (stop.done.type === 'stamp') return state.stamps.includes(stop.done.id);
  if (stop.done.type === 'best') return state.best(stop.done.id) > 0;
  return false;
}

export function itineraryProgress(stops: ItineraryStop[], state: ItineraryState): { done: number; total: number; next: ItineraryStop | null } {
  const required = stops.filter((s) => !s.optional);
  const done = required.filter((s) => isItineraryStopDone(s, state)).length;
  const next = required.find((s) => !isItineraryStopDone(s, state)) ?? null;
  return { done, total: required.length, next };
}
