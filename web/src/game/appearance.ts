export interface AvatarAppearance {
  skin?: string;
  hairStyle?: string;
  hairColor?: string;
  pants?: string;
  headShape?: string;
  gender?: string;
  height?: string;
}

export const SKIN_OPTIONS = [
  { id: 'fair', label: '白皙', color: '#f5cfae' },
  { id: 'peach', label: '粉杏', color: '#f1bc9a' },
  { id: 'wheat', label: '小麦', color: '#d99d6d' },
  { id: 'bronze', label: '古铜', color: '#b4734c' },
] as const;

export const HAIR_STYLE_OPTIONS = [
  { id: 'short', label: '清爽短发' },
  { id: 'bun', label: '丸子头' },
  { id: 'ponytail', label: '高马尾' },
  { id: 'bob', label: '齐肩发' },
] as const;

export const HAIR_COLOR_OPTIONS = [
  { id: 'ink', label: '墨黑', color: '#3a2a22' },
  { id: 'chestnut', label: '栗棕', color: '#6b4230' },
  { id: 'flax', label: '亚麻', color: '#a8845c' },
  { id: 'wine', label: '酒红', color: '#7b2f3a' },
  { id: 'silver', label: '银灰', color: '#8d9096' },
] as const;

export const PANTS_OPTIONS = [
  { id: 'navy', label: '藏青', color: '#2c3550' },
  { id: 'ink', label: '墨黑', color: '#23262c' },
  { id: 'khaki', label: '卡其', color: '#b39c76' },
  { id: 'slate', label: '灰蓝', color: '#56687a' },
] as const;

export const GENDER_OPTIONS = [
  { id: 'neutral', label: '中性' },
  { id: 'boy', label: '男生' },
  { id: 'girl', label: '女生' },
] as const;

export const HEIGHT_OPTIONS = [
  { id: 'petite', label: '娇小', scale: 0.93 },
  { id: 'standard', label: '标准', scale: 1 },
  { id: 'tall', label: '高挑', scale: 1.07 },
] as const;

export const HEAD_SHAPE_OPTIONS = [
  { id: 'standard', label: '标准', scale: [1, 1, 1] as [number, number, number] },
  { id: 'round', label: '圆润', scale: [1.045, 0.955, 1.03] as [number, number, number] },
  { id: 'oval', label: '鹅蛋', scale: [0.94, 1.045, 0.975] as [number, number, number] },
  { id: 'square', label: '方圆', scale: [1.045, 1.0, 1.015] as [number, number, number] },
] as const;

export const DEFAULT_APPEARANCE: Required<AvatarAppearance> = {
  skin: 'fair',
  hairStyle: 'short',
  hairColor: 'ink',
  pants: 'navy',
  headShape: 'standard',
  gender: 'neutral',
  height: 'standard',
};

const SKIN_IDS = SKIN_OPTIONS.map((o) => o.id) as readonly string[];
const HAIR_STYLE_IDS = HAIR_STYLE_OPTIONS.map((o) => o.id) as readonly string[];
const HAIR_COLOR_IDS = HAIR_COLOR_OPTIONS.map((o) => o.id) as readonly string[];
const PANTS_IDS = PANTS_OPTIONS.map((o) => o.id) as readonly string[];
const GENDER_IDS = GENDER_OPTIONS.map((o) => o.id) as readonly string[];
const HEIGHT_IDS = HEIGHT_OPTIONS.map((o) => o.id) as readonly string[];
const HEAD_SHAPE_IDS = HEAD_SHAPE_OPTIONS.map((o) => o.id) as readonly string[];

function pick(value: string | undefined, ids: readonly string[], fallback: string): string {
  return value && ids.includes(value) ? value : fallback;
}

/** Fill missing or unknown appearance fields from old saves with defaults. */
export function normalizeAppearance(input?: AvatarAppearance | null): Required<AvatarAppearance> {
  return {
    skin: pick(input?.skin, SKIN_IDS, DEFAULT_APPEARANCE.skin),
    hairStyle: pick(input?.hairStyle, HAIR_STYLE_IDS, DEFAULT_APPEARANCE.hairStyle),
    hairColor: pick(input?.hairColor, HAIR_COLOR_IDS, DEFAULT_APPEARANCE.hairColor),
    pants: pick(input?.pants, PANTS_IDS, DEFAULT_APPEARANCE.pants),
    headShape: pick(input?.headShape, HEAD_SHAPE_IDS, DEFAULT_APPEARANCE.headShape),
    gender: pick(input?.gender, GENDER_IDS, DEFAULT_APPEARANCE.gender),
    height: pick(input?.height, HEIGHT_IDS, DEFAULT_APPEARANCE.height),
  };
}

export function skinColor(id: string): string {
  return SKIN_OPTIONS.find((o) => o.id === id)?.color ?? SKIN_OPTIONS[0].color;
}
export function hairColor(id: string): string {
  return HAIR_COLOR_OPTIONS.find((o) => o.id === id)?.color ?? HAIR_COLOR_OPTIONS[0].color;
}
export function pantsColor(id: string): string {
  return PANTS_OPTIONS.find((o) => o.id === id)?.color ?? PANTS_OPTIONS[0].color;
}
export function headScale(id: string): [number, number, number] {
  return HEAD_SHAPE_OPTIONS.find((o) => o.id === id)?.scale ?? [1, 1, 1];
}
export function heightScale(id: string): number {
  return HEIGHT_OPTIONS.find((o) => o.id === id)?.scale ?? 1;
}
export function genderBuild(id: string): { shoulderX: number; hipX: number; torsoScaleX: number } {
  if (id === 'boy') return { shoulderX: 0.382, hipX: 0.162, torsoScaleX: 1.04 };
  if (id === 'girl') return { shoulderX: 0.338, hipX: 0.149, torsoScaleX: 0.955 };
  return { shoulderX: 0.362, hipX: 0.158, torsoScaleX: 1 };
}
