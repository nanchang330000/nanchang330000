import { describe, expect, it } from 'vitest';
import {
  ambientCueAt, melodyNoteAt, MUSIC_BEAT_MS, PENTATONIC_FREQS, SOUNDSCAPE_MELODY,
} from './soundscape';

describe('soundscape scheduling', () => {
  it('uses an ascending D-major pentatonic scale', () => {
    expect(PENTATONIC_FREQS.length).toBeGreaterThanOrEqual(8);
    for (let i = 1; i < PENTATONIC_FREQS.length; i++) {
      expect(PENTATONIC_FREQS[i]).toBeGreaterThan(PENTATONIC_FREQS[i - 1]);
    }
    expect(PENTATONIC_FREQS[0]).toBeCloseTo(293.66, 2);
    expect(MUSIC_BEAT_MS).toBeGreaterThanOrEqual(400);
    expect(MUSIC_BEAT_MS).toBeLessThanOrEqual(800);
  });

  it('loops the melody deterministically with rests and valid frequencies', () => {
    expect(SOUNDSCAPE_MELODY.length).toBe(32);
    expect(SOUNDSCAPE_MELODY.some((x) => x === null)).toBe(true);
    expect(SOUNDSCAPE_MELODY.some((x) => x !== null)).toBe(true);
    for (let i = 0; i < 64; i++) {
      const f = melodyNoteAt(i);
      if (f !== null) expect(PENTATONIC_FREQS).toContain(f);
      expect(melodyNoteAt(i)).toBe(melodyNoteAt(i + SOUNDSCAPE_MELODY.length));
    }
    expect(melodyNoteAt(0)).toBe(PENTATONIC_FREQS[0]);
    expect(melodyNoteAt(3)).toBeNull();
    expect(melodyNoteAt(-1)).toBe(melodyNoteAt(SOUNDSCAPE_MELODY.length - 1));
  });

  it('schedules bird chirps and distant traffic at distinct intervals', () => {
    expect(ambientCueAt(0)).toBe('none');
    expect(ambientCueAt(24)).toBe('whoosh');
    expect(ambientCueAt(34)).toBe('bird');
    expect(ambientCueAt(68)).toBe('bird');
    expect(ambientCueAt(48)).toBe('whoosh');
    expect(ambientCueAt(11)).toBe('none');
    const cues = Array.from({ length: 200 }, (_, i) => ambientCueAt(i));
    expect(cues.filter((c) => c === 'bird').length).toBeGreaterThan(3);
    expect(cues.filter((c) => c === 'whoosh').length).toBeGreaterThan(3);
    expect(cues).toContain('none');
  });
});
