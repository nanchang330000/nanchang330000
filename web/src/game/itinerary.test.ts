import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isItineraryStopDone, itineraryProgress, type ItineraryState } from './itinerary';
import type { ContentPack } from './contentTypes';

function readContent(): ContentPack {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
}

describe('Nanchang one-day itinerary', () => {
  it('tracks quest, stamp and best-score completion markers', () => {
    const state: ItineraryState = { quests: ['q_breakfast'], stamps: ['stamp_tengwangge'], best: (id) => (id === 'mg_stall' ? 80 : 0) };
    expect(isItineraryStopDone({ id: 'a', time: '07:30', title: 't', place: 'p', kind: 'food', target: { x: 0, z: 0 }, detail: 'd', done: { type: 'quest', id: 'q_breakfast' } }, state)).toBe(true);
    expect(isItineraryStopDone({ id: 'b', time: '09:00', title: 't', place: 'p', kind: 'landmark', target: { x: 0, z: 0 }, detail: 'd', done: { type: 'stamp', id: 'stamp_tengwangge' } }, state)).toBe(true);
    expect(isItineraryStopDone({ id: 'c', time: '10:00', title: 't', place: 'p', kind: 'market', target: { x: 0, z: 0 }, detail: 'd', done: { type: 'best', id: 'mg_stall' } }, state)).toBe(true);
    expect(isItineraryStopDone({ id: 'd', time: '11:00', title: 't', place: 'p', kind: 'fishing', target: { x: 0, z: 0 }, detail: 'd', done: { type: 'best', id: 'mg_fishing' } }, state)).toBe(false);
    expect(isItineraryStopDone({ id: 'e', time: '21:00', title: 't', place: 'p', kind: 'free', target: { x: 0, z: 0 }, detail: 'd', optional: true }, state)).toBe(false);
  });

  it('ships eight ordered stops with seven required checkpoints and picks the next stop', () => {
    const content = readContent();
    const stops = content.itinerary_stops ?? [];
    expect(stops.length).toBe(8);
    expect(stops.filter((s) => !s.optional).length).toBe(7);
    for (let i = 1; i < stops.length; i++) expect(stops[i].time > stops[i - 1].time).toBe(true);
    for (const s of stops) {
      expect(s.target.x).toBeGreaterThan(15);
      expect(s.target.x).toBeLessThan(8785);
      expect(s.target.z).toBeGreaterThan(15);
      expect(s.target.z).toBeLessThan(7185);
      expect(s.detail.length).toBeGreaterThan(8);
    }
    const empty: ItineraryState = { quests: [], stamps: [], best: () => 0 };
    const first = itineraryProgress(stops, empty);
    expect(first).toEqual({ done: 0, total: 7, next: stops[0] });
    const partial = itineraryProgress(stops, { quests: ['q_breakfast', 'q_riddle'], stamps: ['stamp_tengwangge'], best: () => 0 });
    expect(partial.done).toBe(3);
    expect(partial.next?.id).toBe('it_metro');
    const allRequired = stops.filter((s) => !s.optional).map((s) => s.done!);
    const doneState: ItineraryState = {
      quests: allRequired.filter((d) => d.type === 'quest').map((d) => d.id),
      stamps: allRequired.filter((d) => d.type === 'stamp').map((d) => d.id),
      best: () => 60,
    };
    expect(itineraryProgress(stops, doneState)).toEqual({ done: 7, total: 7, next: null });
  });
});
