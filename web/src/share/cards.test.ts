import { describe, expect, it } from 'vitest';
import { fitNameSize, shareFileName, stampList, type StampDef } from './cards';

const defs: StampDef[] = [
  { id: 'a', name: '八一大桥', description: '', unlocked_in_mvp: true },
  { id: 'b', name: '滕王阁', description: '', unlocked_in_mvp: true },
  { id: 'c', name: '英雄大桥', description: '', unlocked_in_mvp: false },
];

describe('share cards helpers', () => {
  it('file names follow the contract', () => {
    expect(shareFileName('share_resident_card', '36011326122107')).toBe('nanchang-resident-36011326122107.png');
    expect(shareFileName('share_passport_page', '36011326122107')).toBe('nanchang-passport-36011326122107.png');
    expect(shareFileName('share_postcard', 'x')).toBe('nanchang-postcard.png');
  });

  it('fitNameSize shrinks long names but never below min', () => {
    expect(fitNameSize('南昌小艾')).toBe(118);
    expect(fitNameSize('六个字的昵称')).toBe(118);
    expect(fitNameSize('一二三四五六七八九十')).toBeLessThan(118);
    expect(fitNameSize('一二三四五六七八九十一二三四五六', 118, 56)).toBe(56);
  });

  it('stampList marks ownership and mvp availability', () => {
    const list = stampList(defs, ['b']);
    expect(list.map((s) => [s.id, s.owned, s.mvp])).toEqual([
      ['a', false, true], ['b', true, true], ['c', false, false],
    ]);
  });
});
