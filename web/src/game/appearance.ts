export interface AvatarAppearance {
  skin?: string;
  hairStyle?: string;
  hairColor?: string;
  hairHighlight?: string;
  hairSheen?: string;
  browColor?: string;
  eyeColor?: string;
  eyeColorR?: string;
  blush?: string;
  lip?: string;
  faceMark?: string;
  expression?: string;
  pants?: string;
  shirtColor?: string;
  vestColor?: string;
  tieColor?: string;
  sockColor?: string;
  shoeColor?: string;
  packColor?: string;
  hatColor?: string;
  beretColor?: string;
  glassesColor?: string;
  headphonesColor?: string;
  scarfColor?: string;
  toteColor?: string;
  hairclipColor?: string;
  maskColor?: string;
  idlePose?: string;
  headShape?: string;
  gender?: string;
  height?: string;
}

/** Shared mutex groups enforced identically by client UI, randomizer, share-code import, and Go presence.go. */
export const ACCESSORY_MUTEX_GROUPS: readonly (readonly string[])[] = [
  ['hat', 'beret', 'headphones'],
  ['glasses', 'roundGlasses'],
  ['mask', 'scarf'],
  ['pack', 'tote'],
];

export const ACCESSORY_COLOR_OPTIONS = [
  { id: 'auto', label: '默认', color: '' },
  { id: 'obsidian', label: '玄黑', color: '#222630' },
  { id: 'ivory', label: '米白', color: '#eee6d6' },
  { id: 'slate', label: '雾灰', color: '#5c6675' },
  { id: 'navy', label: '藏蓝', color: '#263a62' },
  { id: 'wine', label: '酒红', color: '#8f303c' },
  { id: 'forest', label: '森绿', color: '#2d5a46' },
  { id: 'camel', label: '驼棕', color: '#9c714c' },
  { id: 'sakura', label: '樱粉', color: '#d88fa3' },
] as const;

export function sanitizeAccessories(list: readonly string[]): { list: string[]; dropped: string[] } {
  const out: string[] = [];
  const dropped: string[] = [];
  const seen = new Set<string>();
  for (const id of list) {
    if (seen.has(id)) continue;
    let conflict = false;
    for (const grp of ACCESSORY_MUTEX_GROUPS) {
      if (grp.includes(id) && grp.some((other) => other !== id && seen.has(other))) {
        conflict = true;
        break;
      }
    }
    if (conflict) {
      dropped.push(id);
      continue;
    }
    seen.add(id);
    out.push(id);
  }
  return { list: out, dropped };
}

export const SKIN_OPTIONS = [
  { id: 'ivory', label: '冷白', color: '#fae2cf' },
  { id: 'fair', label: '白皙', color: '#f5cfae' },
  { id: 'peach', label: '粉杏', color: '#f1bc9a' },
  { id: 'warm', label: '暖米', color: '#e6b186' },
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
  { id: 'ink', label: '墨黑', color: '#26242a' },
  { id: 'espresso', label: '黑茶', color: '#453229' },
  { id: 'chestnut', label: '栗棕', color: '#6b4230' },
  { id: 'flax', label: '亚麻', color: '#a8845c' },
  { id: 'wine', label: '酒红', color: '#7b2f3a' },
  { id: 'indigo', label: '雾蓝', color: '#334668' },
  { id: 'pink', label: '樱粉', color: '#c88096' },
  { id: 'silver', label: '银灰', color: '#8d9096' },
] as const;

export const HAIR_HIGHLIGHT_OPTIONS = [
  { id: 'none', label: '无挑染', color: '' },
  { id: 'gold', label: '蜜金', color: '#d6b26f' },
  { id: 'rose', label: '玫瑰', color: '#d97b96' },
  { id: 'teal', label: '青碧', color: '#4ea49a' },
  { id: 'sky', label: '晴空', color: '#6ea8dc' },
  { id: 'lilac', label: '丁香', color: '#a58bd4' },
  { id: 'wine', label: '暗红', color: '#a63e52' },
  { id: 'silver', label: '月银', color: '#c4cad4' },
] as const;

export const HAIR_SHEEN_OPTIONS = [
  { id: 'matte', label: '哑光' },
  { id: 'natural', label: '自然' },
  { id: 'glossy', label: '柔亮' },
] as const;

export const BROW_COLOR_OPTIONS = [
  { id: 'auto', label: '随发色', color: '' },
  { id: 'ink', label: '墨黑', color: '#2b2426' },
  { id: 'chestnut', label: '栗棕', color: '#5c3d2e' },
  { id: 'flax', label: '浅棕', color: '#8f6c4f' },
  { id: 'ash', label: '灰褐', color: '#676268' },
] as const;

export const EYE_COLOR_OPTIONS = [
  { id: 'auto', label: '默认', color: '' },
  { id: 'amber', label: '琥珀', color: '#d4862e' },
  { id: 'obsidian', label: '玄黑', color: '#2d2d36' },
  { id: 'chestnut', label: '茶褐', color: '#7a4d30' },
  { id: 'indigo', label: '星蓝', color: '#3b66b8' },
  { id: 'emerald', label: '翡翠', color: '#2f966e' },
  { id: 'crimson', label: '绯红', color: '#b53a4a' },
  { id: 'violet', label: '紫罗兰', color: '#7c56b8' },
  { id: 'sky', label: '冰蓝', color: '#5aa8e0' },
] as const;

export const EYE_COLOR_R_OPTIONS = [
  { id: 'same', label: '同左眼', color: '' },
  ...EYE_COLOR_OPTIONS.filter((o) => o.id !== 'auto'),
] as const;

export const BLUSH_OPTIONS = [
  { id: 'none', label: '无', color: '' },
  { id: 'soft', label: '淡粉', color: '#f28c9c' },
  { id: 'peach', label: '元气橘', color: '#f29a72' },
  { id: 'sunburn', label: '日系微醺', color: '#e66c74' },
] as const;

export const LIP_OPTIONS = [
  { id: 'natural', label: '自然', color: '' },
  { id: 'rose', label: '豆沙', color: '#c86a74' },
  { id: 'coral', label: '珊瑚橘', color: '#d9725e' },
  { id: 'milktea', label: '奶茶', color: '#b87664' },
  { id: 'berry', label: '莓果', color: '#9e3b52' },
] as const;

export const FACE_MARK_OPTIONS = [
  { id: 'none', label: '无' },
  { id: 'tearMoleL', label: '左泪痣' },
  { id: 'tearMoleR', label: '右泪痣' },
  { id: 'freckles', label: '轻雀斑' },
] as const;

export const EXPRESSION_OPTIONS = [
  { id: 'relaxed', label: '温柔' },
  { id: 'happy', label: '元气笑' },
  { id: 'cool', label: '清冷' },
  { id: 'angry', label: '傲娇' },
  { id: 'sorrow', label: '软萌' },
  { id: 'wink', label: 'Wink' },
  { id: 'surprised', label: '惊讶' },
] as const;

export const PANTS_OPTIONS = [
  { id: 'navy', label: '藏青', color: '#2c3550' },
  { id: 'ink', label: '墨黑', color: '#23262c' },
  { id: 'khaki', label: '卡其', color: '#b39c76' },
  { id: 'slate', label: '灰蓝', color: '#56687a' },
  { id: 'burgundy', label: '格红', color: '#6b2938' },
  { id: 'oat', label: '燕麦灰', color: '#9e978c' },
] as const;

export const SHIRT_COLOR_OPTIONS = [
  { id: 'white', label: '纯白', color: '#f7f7f5' },
  { id: 'ivory', label: '奶白', color: '#f5ecdb' },
  { id: 'sky', label: '浅蓝', color: '#dce8f6' },
  { id: 'blush', label: '浅粉', color: '#f5e0e4' },
] as const;

export const VEST_COLOR_OPTIONS = [
  { id: 'uniform', label: '随校服', color: '' },
  { id: 'navy', label: '深海蓝', color: '#243a63' },
  { id: 'charcoal', label: '炭灰', color: '#3b4048' },
  { id: 'forest', label: '森绿', color: '#1f5c4a' },
  { id: 'burgundy', label: '酒红', color: '#6b2434' },
  { id: 'cream', label: '米杏', color: '#d8cbb4' },
  { id: 'sky', label: '雾霾蓝', color: '#547396' },
] as const;

export const TIE_COLOR_OPTIONS = [
  { id: 'uniform', label: '随校服', color: '' },
  { id: 'crimson', label: '绯红', color: '#b53238' },
  { id: 'navy', label: '藏蓝', color: '#263f6e' },
  { id: 'gold', label: '明黄', color: '#d8a63c' },
  { id: 'jade', label: '碧青', color: '#1f7a6c' },
  { id: 'rose', label: '樱粉', color: '#c8647c' },
  { id: 'black', label: '玄黑', color: '#26282e' },
] as const;

export const SOCK_COLOR_OPTIONS = [
  { id: 'default', label: '默认', color: '' },
  { id: 'black', label: '纯黑', color: '#202228' },
  { id: 'brown', label: '深棕', color: '#47332a' },
  { id: 'navy', label: '藏青', color: '#2a3550' },
  { id: 'white', label: '纯白', color: '#ece9e4' },
  { id: 'gray', label: '炭灰', color: '#595d66' },
] as const;

export const SHOE_COLOR_OPTIONS = [
  { id: 'default', label: '默认', color: '' },
  { id: 'caramel', label: '焦糖棕', color: '#7c482d' },
  { id: 'espresso', label: '深咖', color: '#3f2921' },
  { id: 'black', label: '曜黑', color: '#22242a' },
  { id: 'burgundy', label: '酒红', color: '#5f2530' },
  { id: 'cream', label: '米白', color: '#d6ccbc' },
] as const;

export const PACK_COLOR_OPTIONS = [
  { id: 'slate', label: '曜灰', color: '#323946' },
  { id: 'navy', label: '藏蓝', color: '#263858' },
  { id: 'caramel', label: '焦糖', color: '#8a5838' },
  { id: 'olive', label: '军绿', color: '#465442' },
  { id: 'burgundy', label: '酒红', color: '#6b2c39' },
  { id: 'cream', label: '帆布白', color: '#d8d0c0' },
] as const;

export const IDLE_POSE_OPTIONS = [
  { id: 'casual', label: '自然' },
  { id: 'cheerful', label: '元气' },
  { id: 'wave', label: '挥手' },
  { id: 'cool', label: '酷感' },
] as const;

export const GENDER_OPTIONS = [
  { id: 'neutral', label: '中性' },
  { id: 'boy', label: '男生' },
  { id: 'girl', label: '女生' },
] as const;

export const HEIGHT_OPTIONS = [
  { id: 'petite', label: '娇小', scale: 0.93 },
  { id: 'short', label: '轻巧', scale: 0.965 },
  { id: 'standard', label: '标准', scale: 1 },
  { id: 'slender', label: '修长', scale: 1.035 },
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
  hairHighlight: 'none',
  hairSheen: 'natural',
  browColor: 'auto',
  eyeColor: 'auto',
  eyeColorR: 'same',
  blush: 'none',
  lip: 'natural',
  faceMark: 'none',
  expression: 'relaxed',
  pants: 'navy',
  shirtColor: 'white',
  vestColor: 'uniform',
  tieColor: 'uniform',
  sockColor: 'default',
  shoeColor: 'default',
  packColor: 'slate',
  hatColor: 'auto',
  beretColor: 'auto',
  glassesColor: 'auto',
  headphonesColor: 'auto',
  scarfColor: 'auto',
  toteColor: 'auto',
  hairclipColor: 'auto',
  maskColor: 'auto',
  idlePose: 'casual',
  headShape: 'standard',
  gender: 'neutral',
  height: 'standard',
};

const toIds = <T extends readonly { id: string }[]>(list: T): readonly string[] => list.map((o) => o.id);

const SKIN_IDS = toIds(SKIN_OPTIONS);
const HAIR_STYLE_IDS = toIds(HAIR_STYLE_OPTIONS);
const HAIR_COLOR_IDS = toIds(HAIR_COLOR_OPTIONS);
const HAIR_HIGHLIGHT_IDS = toIds(HAIR_HIGHLIGHT_OPTIONS);
const HAIR_SHEEN_IDS = toIds(HAIR_SHEEN_OPTIONS);
const BROW_COLOR_IDS = toIds(BROW_COLOR_OPTIONS);
const EYE_COLOR_IDS = toIds(EYE_COLOR_OPTIONS);
const EYE_COLOR_R_IDS = toIds(EYE_COLOR_R_OPTIONS);
const BLUSH_IDS = toIds(BLUSH_OPTIONS);
const LIP_IDS = toIds(LIP_OPTIONS);
const FACE_MARK_IDS = toIds(FACE_MARK_OPTIONS);
const EXPRESSION_IDS = toIds(EXPRESSION_OPTIONS);
const PANTS_IDS = toIds(PANTS_OPTIONS);
const SHIRT_COLOR_IDS = toIds(SHIRT_COLOR_OPTIONS);
const VEST_COLOR_IDS = toIds(VEST_COLOR_OPTIONS);
const TIE_COLOR_IDS = toIds(TIE_COLOR_OPTIONS);
const SOCK_COLOR_IDS = toIds(SOCK_COLOR_OPTIONS);
const SHOE_COLOR_IDS = toIds(SHOE_COLOR_OPTIONS);
const PACK_COLOR_IDS = toIds(PACK_COLOR_OPTIONS);
const ACC_COLOR_IDS = toIds(ACCESSORY_COLOR_OPTIONS);
const IDLE_POSE_IDS = toIds(IDLE_POSE_OPTIONS);
const GENDER_IDS = toIds(GENDER_OPTIONS);
const HEIGHT_IDS = toIds(HEIGHT_OPTIONS);
const HEAD_SHAPE_IDS = toIds(HEAD_SHAPE_OPTIONS);

const CUSTOM_HEX_RE = /^c[0-9a-f]{6}$/i;

export function encodeCustomHex(hex: string): string {
  const clean = hex.trim().replace(/^#/, '').toLowerCase();
  return /^[0-9a-f]{6}$/.test(clean) ? `c${clean}` : '';
}

export function decodeCustomHex(id: string | undefined): string {
  if (!id || !CUSTOM_HEX_RE.test(id)) return '';
  return `#${id.slice(1).toLowerCase()}`;
}

export function isCustomHexId(id: string | undefined): boolean {
  return !!id && CUSTOM_HEX_RE.test(id);
}

/**
 * Initial `<input type="color">` value for an appearance color field: custom
 * cXXXXXX values decode directly, preset ids resolve to their palette color,
 * and only unknown/auto ids fall back to the provided default.
 */
export function pickerColorHex(id: string | undefined, options: readonly { id: string; color?: string }[], fallback: string): string {
  const custom = decodeCustomHex(id);
  if (custom) return custom;
  return options.find((o) => o.id === id)?.color || fallback;
}

function pick(value: string | undefined, ids: readonly string[], fallback: string): string {
  return value && ids.includes(value) ? value : fallback;
}

function pickColor(value: string | undefined, ids: readonly string[], fallback: string): string {
  if (value && (ids.includes(value) || CUSTOM_HEX_RE.test(value))) return value.toLowerCase();
  return fallback;
}

/** Fill missing or unknown appearance fields from old saves with defaults. */
export function normalizeAppearance(input?: AvatarAppearance | null): Required<AvatarAppearance> {
  return {
    skin: pick(input?.skin, SKIN_IDS, DEFAULT_APPEARANCE.skin),
    hairStyle: pick(input?.hairStyle, HAIR_STYLE_IDS, DEFAULT_APPEARANCE.hairStyle),
    hairColor: pickColor(input?.hairColor, HAIR_COLOR_IDS, DEFAULT_APPEARANCE.hairColor),
    hairHighlight: pickColor(input?.hairHighlight, HAIR_HIGHLIGHT_IDS, DEFAULT_APPEARANCE.hairHighlight),
    hairSheen: pick(input?.hairSheen, HAIR_SHEEN_IDS, DEFAULT_APPEARANCE.hairSheen),
    browColor: pickColor(input?.browColor, BROW_COLOR_IDS, DEFAULT_APPEARANCE.browColor),
    eyeColor: pickColor(input?.eyeColor, EYE_COLOR_IDS, DEFAULT_APPEARANCE.eyeColor),
    eyeColorR: pickColor(input?.eyeColorR, EYE_COLOR_R_IDS, DEFAULT_APPEARANCE.eyeColorR),
    blush: pick(input?.blush, BLUSH_IDS, DEFAULT_APPEARANCE.blush),
    lip: pick(input?.lip, LIP_IDS, DEFAULT_APPEARANCE.lip),
    faceMark: pick(input?.faceMark, FACE_MARK_IDS, DEFAULT_APPEARANCE.faceMark),
    expression: pick(input?.expression, EXPRESSION_IDS, DEFAULT_APPEARANCE.expression),
    pants: pickColor(input?.pants, PANTS_IDS, DEFAULT_APPEARANCE.pants),
    shirtColor: pickColor(input?.shirtColor, SHIRT_COLOR_IDS, DEFAULT_APPEARANCE.shirtColor),
    vestColor: pickColor(input?.vestColor, VEST_COLOR_IDS, DEFAULT_APPEARANCE.vestColor),
    tieColor: pickColor(input?.tieColor, TIE_COLOR_IDS, DEFAULT_APPEARANCE.tieColor),
    sockColor: pickColor(input?.sockColor, SOCK_COLOR_IDS, DEFAULT_APPEARANCE.sockColor),
    shoeColor: pickColor(input?.shoeColor, SHOE_COLOR_IDS, DEFAULT_APPEARANCE.shoeColor),
    packColor: pickColor(input?.packColor, PACK_COLOR_IDS, DEFAULT_APPEARANCE.packColor),
    hatColor: pickColor(input?.hatColor, ACC_COLOR_IDS, DEFAULT_APPEARANCE.hatColor),
    beretColor: pickColor(input?.beretColor, ACC_COLOR_IDS, DEFAULT_APPEARANCE.beretColor),
    glassesColor: pickColor(input?.glassesColor, ACC_COLOR_IDS, DEFAULT_APPEARANCE.glassesColor),
    headphonesColor: pickColor(input?.headphonesColor, ACC_COLOR_IDS, DEFAULT_APPEARANCE.headphonesColor),
    scarfColor: pickColor(input?.scarfColor, ACC_COLOR_IDS, DEFAULT_APPEARANCE.scarfColor),
    toteColor: pickColor(input?.toteColor, ACC_COLOR_IDS, DEFAULT_APPEARANCE.toteColor),
    hairclipColor: pickColor(input?.hairclipColor, ACC_COLOR_IDS, DEFAULT_APPEARANCE.hairclipColor),
    maskColor: pickColor(input?.maskColor, ACC_COLOR_IDS, DEFAULT_APPEARANCE.maskColor),
    idlePose: pick(input?.idlePose, IDLE_POSE_IDS, DEFAULT_APPEARANCE.idlePose),
    headShape: pick(input?.headShape, HEAD_SHAPE_IDS, DEFAULT_APPEARANCE.headShape),
    gender: pick(input?.gender, GENDER_IDS, DEFAULT_APPEARANCE.gender),
    height: pick(input?.height, HEIGHT_IDS, DEFAULT_APPEARANCE.height),
  };
}

function findColor(list: readonly { id: string; color: string }[], id: string, fallback = ''): string {
  const custom = decodeCustomHex(id);
  if (custom) return custom;
  return list.find((o) => o.id === id)?.color ?? fallback;
}

/** Compact versioned shareable look code (`NC2-<base64url>`). Only encodes non-default keys. */
export function encodeLookCode(
  appearance: AvatarAppearance,
  accessories: readonly string[],
  uniformId: string | null,
): string {
  const norm = normalizeAppearance(appearance);
  const diff: Record<string, string> = {};
  for (const k of Object.keys(DEFAULT_APPEARANCE) as (keyof Required<AvatarAppearance>)[]) {
    if (norm[k] !== DEFAULT_APPEARANCE[k]) diff[k] = norm[k];
  }
  const cleanAcc = sanitizeAccessories([...accessories].sort()).list;
  const payload = JSON.stringify({
    v: 2,
    u: uniformId ?? '',
    a: cleanAcc,
    p: diff,
  });
  const bytes = new TextEncoder().encode(payload);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return 'NC2-' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface DecodedLookCode {
  appearance: Required<AvatarAppearance>;
  accessories: string[];
  uniformId: string | null;
  version: 1 | 2;
  warnings: string[];
}

export function decodeLookCode(raw: string): DecodedLookCode | null {
  const trimmed = raw.trim();
  const isV2 = trimmed.startsWith('NC2-');
  const isV1 = trimmed.startsWith('NC1-');
  if ((!isV2 && !isV1) || trimmed.length > 1400) return null;
  try {
    const b64 = trimmed.slice(4).replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      v?: number;
      u?: unknown;
      a?: unknown;
      p?: Record<string, unknown>;
    };
    if ((parsed.v !== 1 && parsed.v !== 2) || typeof parsed.p !== 'object' || parsed.p === null) return null;
    const warnings: string[] = [];
    const rawAcc = Array.isArray(parsed.a)
      ? parsed.a.filter((x): x is string => typeof x === 'string' && /^[a-zA-Z0-9]{1,16}$/.test(x))
      : ['pack'];
    const { list: accessories, dropped } = sanitizeAccessories(rawAcc);
    if (dropped.length) warnings.push(`已自动移除冲突配饰：${dropped.join('、')}`);
    const knownKeys = new Set<string>(Object.keys(DEFAULT_APPEARANCE));
    const cleanApp: AvatarAppearance = {};
    for (const [k, val] of Object.entries(parsed.p)) {
      if (!knownKeys.has(k)) {
        warnings.push(`忽略未知字段：${k}`);
        continue;
      }
      if (typeof val === 'string') (cleanApp as Record<string, string>)[k] = val;
    }
    const uniformId = typeof parsed.u === 'string' && parsed.u.length > 0 && parsed.u.length <= 48 ? parsed.u : null;
    return {
      appearance: normalizeAppearance(cleanApp),
      accessories,
      uniformId,
      version: parsed.v === 2 ? 2 : 1,
      warnings,
    };
  } catch {
    return null;
  }
}

export const skinColor = (id: string): string => findColor(SKIN_OPTIONS, id, SKIN_OPTIONS[1].color);
export const hairColor = (id: string): string => findColor(HAIR_COLOR_OPTIONS, id, HAIR_COLOR_OPTIONS[0].color);
export const hairHighlightColor = (id: string): string => findColor(HAIR_HIGHLIGHT_OPTIONS, id, '');
export const browColor = (id: string): string => findColor(BROW_COLOR_OPTIONS, id, '');
export const eyeColor = (id: string): string => findColor(EYE_COLOR_OPTIONS, id, '');
export const eyeColorR = (id: string): string => findColor(EYE_COLOR_R_OPTIONS, id, '');
export const blushColor = (id: string): string => findColor(BLUSH_OPTIONS, id, '');
export const lipColor = (id: string): string => findColor(LIP_OPTIONS, id, '');
export const pantsColor = (id: string): string => findColor(PANTS_OPTIONS, id, PANTS_OPTIONS[0].color);
export const shirtColor = (id: string): string => findColor(SHIRT_COLOR_OPTIONS, id, '#f7f7f5');
export const vestColor = (id: string): string => findColor(VEST_COLOR_OPTIONS, id, '');
export const tieColor = (id: string): string => findColor(TIE_COLOR_OPTIONS, id, '');
export const sockColor = (id: string): string => findColor(SOCK_COLOR_OPTIONS, id, '');
export const shoeColor = (id: string): string => findColor(SHOE_COLOR_OPTIONS, id, '');
export const packColor = (id: string): string => findColor(PACK_COLOR_OPTIONS, id, '#323946');
export const accessoryColor = (id: string): string => findColor(ACCESSORY_COLOR_OPTIONS, id, '');
export const headScale = (id: string): [number, number, number] =>
  HEAD_SHAPE_OPTIONS.find((o) => o.id === id)?.scale ?? [1, 1, 1];
export const heightScale = (id: string): number =>
  HEIGHT_OPTIONS.find((o) => o.id === id)?.scale ?? 1;
export function genderBuild(id: string): { shoulderX: number; hipX: number; torsoScaleX: number } {
  if (id === 'boy') return { shoulderX: 0.382, hipX: 0.162, torsoScaleX: 1.04 };
  if (id === 'girl') return { shoulderX: 0.338, hipX: 0.149, torsoScaleX: 0.955 };
  return { shoulderX: 0.362, hipX: 0.158, torsoScaleX: 1 };
}
