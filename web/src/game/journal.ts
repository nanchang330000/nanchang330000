import type { ContentPack, Manifest } from './contentTypes';
import { collectMapPois, type MapPoi, type MapPoiKind } from './mapModel';

export type JournalChapterId = 'landmark' | 'street' | 'fire' | 'transit' | 'river';

export interface JournalChapterDef { id: JournalChapterId; label: string; kinds: MapPoiKind[] }

export const JOURNAL_CHAPTERS: JournalChapterDef[] = [
  { id: 'landmark', label: '名胜', kinds: ['landmark'] },
  { id: 'street', label: '街巷', kinds: ['street'] },
  { id: 'fire', label: '烟火', kinds: ['food', 'market'] },
  { id: 'transit', label: '通达', kinds: ['bridge', 'metro', 'cruise'] },
  { id: 'river', label: '江畔', kinds: ['fishing', 'riddle'] },
];

export interface JournalSpot {
  id: string;
  name: string;
  kind: MapPoiKind;
  kindLabel: string;
  chapter: JournalChapterId;
  x: number;
  z: number;
  /** 0 表示只能由经过触发区收录（过江通道）。 */
  radius: number;
  desc: string;
  major: boolean;
}

export function chapterForKind(kind: MapPoiKind): JournalChapterId {
  for (const ch of JOURNAL_CHAPTERS) {
    if (ch.kinds.includes(kind)) return ch.id;
  }
  return 'fire';
}

export function journalRadius(kind: MapPoiKind): number {
  switch (kind) {
    case 'landmark': return 55;
    case 'street': return 24;
    case 'bridge': return 0;
    case 'metro': return 22;
    case 'market': return 18;
    case 'cruise': return 18;
    case 'fishing': return 18;
    case 'riddle': return 18;
    default: return 16;
  }
}

export function collectJournalSpots(content: ContentPack, manifest?: Manifest): JournalSpot[] {
  return collectMapPois(content, 'all', manifest).map((p: MapPoi) => ({
    id: p.id,
    name: p.name,
    kind: p.kind,
    kindLabel: p.kindLabel,
    chapter: chapterForKind(p.kind),
    x: p.x,
    z: p.z,
    radius: journalRadius(p.kind),
    desc: p.desc,
    major: p.major,
  }));
}

export interface JournalChapterProgress { id: JournalChapterId; label: string; total: number; count: number }
export interface JournalProgress { total: number; count: number; pct: number; chapters: JournalChapterProgress[] }

export function journalProgress(spots: JournalSpot[], discovered: readonly string[]): JournalProgress {
  const seen = new Set(discovered);
  const chapters = JOURNAL_CHAPTERS.map((ch) => {
    const list = spots.filter((s) => s.chapter === ch.id);
    return { id: ch.id, label: ch.label, total: list.length, count: list.filter((s) => seen.has(s.id)).length };
  });
  const total = spots.length;
  const count = spots.filter((s) => seen.has(s.id)).length;
  return { total, count, pct: total ? Math.round((count / total) * 100) : 0, chapters };
}

export function nearestUndiscovered(
  spots: JournalSpot[],
  discovered: readonly string[],
  x: number,
  z: number,
): { spot: JournalSpot; dist: number } | null {
  const seen = new Set(discovered);
  let best: { spot: JournalSpot; dist: number } | null = null;
  for (const spot of spots) {
    if (seen.has(spot.id)) continue;
    const d = Math.hypot(spot.x - x, spot.z - z);
    if (!best || d < best.dist) best = { spot, dist: d };
  }
  return best;
}

export function journalReward(content: ContentPack): number {
  const reward = content.journal?.reward;
  return typeof reward === 'number' && Number.isFinite(reward) && reward >= 0 ? reward : 5;
}

export function journalMilestones(content: ContentPack): { count?: number; all?: boolean; title_id: string }[] {
  return content.journal?.milestones ?? [];
}

export function journalTitleFor(count: number, total: number, content: ContentPack): string | null {
  let picked: string | null = null;
  for (const m of journalMilestones(content)) {
    const reached = m.all ? total > 0 && count >= total : (m.count ?? 0) > 0 && count >= (m.count ?? 0);
    if (reached) picked = m.title_id;
  }
  return picked;
}

const TITLE_RANK: Record<string, number> = {
  title_new_resident: 0,
  title_new_nanchang: 1,
  title_city_walker: 1,
  title_city_atlas: 2,
};

export function titleRank(id: string): number {
  return TITLE_RANK[id] ?? 1;
}

export function preferredTitle(current: string, candidate: string | null | undefined): string | null {
  if (!candidate) return null;
  return titleRank(candidate) > titleRank(current) ? candidate : null;
}
