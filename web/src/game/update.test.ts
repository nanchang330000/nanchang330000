import { describe, expect, it } from 'vitest';
import { evaluateMeta, type BuildMeta } from './update';

const base: BuildMeta = { app_build: 'build-a', world_version: 'world-a', content_version: 'content-a' };

describe('evaluateMeta', () => {
  it('reports no update when every build field matches', () => {
    expect(evaluateMeta(base, { ...base })).toEqual({ maintenance: false, updateAvailable: false, changed: [] });
  });

  it('detects an app_build change', () => {
    expect(evaluateMeta(base, { ...base, app_build: 'build-b' })).toEqual({
      maintenance: false, updateAvailable: true, changed: ['app_build'],
    });
  });

  it('detects a world_version change', () => {
    expect(evaluateMeta(base, { ...base, world_version: 'world-b' })).toEqual({
      maintenance: false, updateAvailable: true, changed: ['world_version'],
    });
  });

  it('detects a content_version change', () => {
    expect(evaluateMeta(base, { ...base, content_version: 'content-b' })).toEqual({
      maintenance: false, updateAvailable: true, changed: ['content_version'],
    });
  });

  it('treats a missing content_version as different from a present one', () => {
    const { content_version: _drop, ...withoutContent } = base;
    expect(evaluateMeta(withoutContent, base).changed).toEqual(['content_version']);
    expect(evaluateMeta(base, withoutContent).changed).toEqual(['content_version']);
  });

  it('reports maintenance from the next meta', () => {
    expect(evaluateMeta(base, { ...base, maintenance: true })).toEqual({
      maintenance: true, updateAvailable: false, changed: [],
    });
    expect(evaluateMeta(base, { ...base, maintenance: false }).maintenance).toBe(false);
  });

  it('lists multiple changed fields', () => {
    const res = evaluateMeta(base, { ...base, app_build: 'build-b', content_version: 'content-b' });
    expect(res.updateAvailable).toBe(true);
    expect(res.changed).toEqual(['app_build', 'content_version']);
  });
});
