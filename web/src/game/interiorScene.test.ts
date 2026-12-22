import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { interiorLightLevels, interiorVariantFor, SUPPORTED_DECOR_IDS } from './interiorScene';
import { resolveHomeApartment } from './apartments';
import type { ContentPack } from './contentTypes';

describe('apartment interior variants', () => {
  it('routes the base and upgraded apartments to different interiors', () => {
    expect(interiorVariantFor({ id: 'apt_1802' })).toBe('classic');
    expect(interiorVariantFor({ id: 'apt_2802' })).toBe('suite');
    expect(interiorVariantFor({ id: 'apt_x', style: 'suite' })).toBe('suite');
    expect(interiorVariantFor({ id: 'apt_x', style: 'classic' })).toBe('classic');
  });

  it('resolves the active home to the upgraded suite and falls back safely', () => {
    const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
    expect(resolveHomeApartment(content.apartments, 'apt_2802')?.id).toBe('apt_2802');
    expect(resolveHomeApartment(content.apartments, 'apt_1802')?.id).toBe('apt_1802');
    expect(resolveHomeApartment(content.apartments, 'apt_missing')?.id).toBe('apt_1802');
    expect(resolveHomeApartment(content.apartments, undefined)?.id).toBe('apt_1802');
    expect(resolveHomeApartment([], 'apt_2802')).toBeNull();
  });

  it('provides bright, mood and off lighting levels for both interiors', () => {
    for (const variant of ['classic', 'suite'] as const) {
      const bright = interiorLightLevels(variant, 'bright');
      const mood = interiorLightLevels(variant, 'mood');
      const off = interiorLightLevels(variant, 'off');
      expect(bright.hemi).toBeGreaterThan(mood.hemi);
      expect(mood.hemi).toBeGreaterThan(off.hemi);
      expect(bright.key).toBeGreaterThan(mood.key);
      expect(mood.key).toBeGreaterThan(0);
      expect(off).toEqual({ hemi: 0, key: 0, warm: 0, lamp: 0, accent: 0, glow: false });
      expect(bright.glow).toBe(true);
      expect(mood.glow).toBe(true);
    }
    expect(interiorLightLevels('suite', 'bright').accent).toBeGreaterThan(0);
    expect(interiorLightLevels('classic', 'bright').accent).toBe(0);
  });

  it('ships purchasable decor items for both interiors', () => {
    const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
    const decor = content.shop.filter((s) => s.kind === 'decor');
    expect(decor.map((s) => s.item_id).sort()).toEqual([
      'decor_aquarium', 'decor_bonsai', 'decor_clock', 'decor_gramophone', 'decor_ink', 'decor_porcelain', 'decor_teaset',
    ]);
    for (const item of decor) {
      expect(item.price).toBeGreaterThan(0);
      expect(item.desc && item.desc.length > 4, item.item_id).toBe(true);
    }
  });

  it('keeps every shop decor item supported by the interior scene', () => {
    const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
    const shopDecor = content.shop.filter((s) => s.kind === 'decor').map((s) => s.item_id).sort();
    expect([...SUPPORTED_DECOR_IDS].sort()).toEqual(shopDecor);
    expect(shopDecor.length).toBe(7);
  });

  it('ships distinct style and tagline data for both apartments', () => {
    const content = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../content/content.json'), 'utf8')) as ContentPack;
    expect(content.apartments.length).toBe(2);
    const styles = content.apartments.map((a) => a.style);
    expect(new Set(styles).size).toBe(2);
    expect(interiorVariantFor(content.apartments.find((a) => a.id === 'apt_2802')!)).toBe('suite');
    for (const a of content.apartments) {
      expect(a.tagline && a.tagline.length > 4, a.id).toBe(true);
    }
  });
});
