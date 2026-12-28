import { describe, expect, it } from 'vitest';
import {
  HAIR_COLOR_OPTIONS, SKIN_OPTIONS, pickerColorHex,
} from './appearance';

describe('appearance color picker values', () => {
  it('resolves preset ids to their palette colors instead of the fallback', () => {
    const silver = HAIR_COLOR_OPTIONS.find((o) => o.id === 'silver')!.color;
    expect(pickerColorHex('silver', HAIR_COLOR_OPTIONS, '#6b4230')).toBe(silver);
    expect(pickerColorHex('bronze', SKIN_OPTIONS, '#f5cfae')).toBe(SKIN_OPTIONS.find((o) => o.id === 'bronze')!.color);
  });

  it('prefers custom hex ids and falls back for auto or unknown ids', () => {
    expect(pickerColorHex('cA1B2C3', HAIR_COLOR_OPTIONS, '#6b4230')).toBe('#a1b2c3');
    expect(pickerColorHex('auto', HAIR_COLOR_OPTIONS, '#6b4230')).toBe('#6b4230');
    expect(pickerColorHex('unknown', HAIR_COLOR_OPTIONS, '#6b4230')).toBe('#6b4230');
    expect(pickerColorHex(undefined, HAIR_COLOR_OPTIONS, '#6b4230')).toBe('#6b4230');
  });
});
