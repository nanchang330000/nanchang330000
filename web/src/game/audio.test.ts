import { describe, expect, it } from 'vitest';
import { assetUrl, resolveVoiceUrl } from './audio';

describe('resolveVoiceUrl', () => {
  const voices = [
    { id: 'voice_metro_01', audio_url: '/voices/voice_metro_01.m4a' },
    { id: 'voice_old' },
  ];
  it('resolves existing clips and ignores missing ids', () => {
    expect(resolveVoiceUrl(voices, 'voice_metro_01')).toBe('/voices/voice_metro_01.m4a');
    expect(resolveVoiceUrl(voices, 'voice_old')).toBeNull();
    expect(resolveVoiceUrl(voices, 'nope')).toBeNull();
    expect(resolveVoiceUrl(voices, null)).toBeNull();
    expect(resolveVoiceUrl(voices, undefined)).toBeNull();
  });

  it('keeps assetUrl idempotent when called twice', () => {
    const once = assetUrl('/voices/voice_metro_01.m4a');
    expect(assetUrl(once)).toBe(once);
  });
});
