export type TwgTimeOfDay = 'day' | 'dusk' | 'night';

export interface ShuffledOption {
  label: string;
  originalIndex: number;
}

export interface ShuffledQuestion {
  prompt: string;
  options: ShuffledOption[];
}

export interface PoetryPuzzle {
  id: string;
  title: string;
  author: string;
  tokens: string[];
  distractors: string[];
  appreciation: string;
}

export interface RubbingItem {
  id: string;
  title: string;
  subtitle: string;
  era: string;
  seal: string;
  inscription: string;
  note: string;
}

export interface ViewPreset {
  id: string;
  label: string;
  desc: string;
  yaw: number;
  pitch: number;
  dist: number;
}

export interface TimePreset {
  id: TwgTimeOfDay;
  label: string;
  desc: string;
}

export interface FortuneSlip {
  id: string;
  rank: string;
  title: string;
  poem: string;
  meaning: string;
  goodFor: string;
}

export interface TwgProgress {
  bestStreak: number;
  currentStreak: number;
  completedPoetryIds: string[];
  collectedRubbings: string[];
}

export const TWG_STORAGE_KEY = 'nc_twg_activities_v1';

/** Lightweight deterministic PRNG (Mulberry32) so tests and round retries stay predictable. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithSeed<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  const rand = mulberry32(seed);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Shuffle quiz options while keeping each option's original index for backend submission. */
export function shuffleQuestionOptions(prompt: string, options: readonly string[], seed: number): ShuffledQuestion {
  const indexed: ShuffledOption[] = options.map((label, originalIndex) => ({ label, originalIndex }));
  return {
    prompt,
    options: shuffleWithSeed(indexed, seed),
  };
}

/** Map display choice indices back to original content.json option indices. */
export function mapAnswersToOriginal(questions: readonly ShuffledQuestion[], pickedDisplayIndices: readonly number[]): number[] {
  return pickedDisplayIndices.map((displayIdx, qIdx) => {
    const q = questions[qIdx];
    const opt = q?.options[displayIdx];
    return opt ? opt.originalIndex : -1;
  });
}

export const POETRY_PUZZLES: readonly PoetryPuzzle[] = [
  {
    id: 'p_luoxia',
    title: '落霞千古名句',
    author: '唐 · 王勃《滕王阁序》',
    tokens: ['落霞', '与孤鹜', '齐飞，', '秋水', '共长天', '一色。'],
    distractors: ['明月', '江枫'],
    appreciation: '傍晚的彩霞与一只孤飞的野鸭并肩翱翔，清澈的江水与高远的晴空融为同一片湛蓝，写出滕王阁凭栏远眺的阔大意境。',
  },
  {
    id: 'p_yuzhou',
    title: '鄱湖暮歌',
    author: '唐 · 王勃《滕王阁序》',
    tokens: ['渔舟', '唱晚，', '响穷', '彭蠡', '之滨。'],
    distractors: ['寒钟'],
    appreciation: '傍晚归航的渔船上歌声此起彼伏，清亮回荡在鄱阳湖（古称彭蠡）的岸边，动静相衬，尽显江南水乡烟火。',
  },
  {
    id: 'p_yanzhen',
    title: '南飞雁声',
    author: '唐 · 王勃《滕王阁序》',
    tokens: ['雁阵', '惊寒，', '声断', '衡阳', '之浦。'],
    distractors: ['巫山'],
    appreciation: '南飞的雁群感受到深秋寒意而惊起长鸣，叫声一路传至衡阳回雁峰下的水滨才渐渐消散，空间纵深感极强。',
  },
  {
    id: 'p_xianyun',
    title: '闲云潭影',
    author: '唐 · 王勃《滕王阁诗》',
    tokens: ['闲云', '潭影', '日悠悠，', '物换', '星移', '几度秋。'],
    distractors: ['春风'],
    appreciation: '悠闲的白云倒映在深潭之中，时光缓缓流转，万物更迭、星辰位移，不知不觉已过了几个春秋。',
  },
  {
    id: 'p_gezhong',
    title: '阁中帝子',
    author: '唐 · 王勃《滕王阁诗》',
    tokens: ['阁中', '帝子', '今何在？', '槛外', '长江', '空自流。'],
    distractors: ['故人'],
    appreciation: '昔日修建高阁的滕王李元婴如今在何处？唯有栏杆外的赣江（诗人泛称长江）依旧奔流不息，余韵悠长。',
  },
  {
    id: 'p_linjiang',
    title: '高阁临江',
    author: '唐 · 王勃《滕王阁诗》',
    tokens: ['滕王', '高阁', '临江渚，', '佩玉', '鸣銮', '罢歌舞。'],
    distractors: ['金樽'],
    appreciation: '巍峨的滕王阁矗立在江边沙洲之上，往昔达官贵人佩玉乘车、笙歌曼舞的盛况如今都已停歇，为后文抒怀铺垫。',
  },
  {
    id: 'p_wuhua',
    title: '物华天宝',
    author: '唐 · 王勃《滕王阁序》',
    tokens: ['物华', '天宝，', '龙光', '射', '牛斗之墟。'],
    distractors: ['紫电'],
    appreciation: '南昌自古物产精华、天降宝物，相传丰城宝剑的龙泉光芒直冲牵牛与北斗星宿之间，赞誉洪州人杰地灵。',
  },
];

export function getShuffledTokens(puzzle: PoetryPuzzle, seed: number): string[] {
  return shuffleWithSeed([...puzzle.tokens, ...puzzle.distractors], seed);
}

export function checkVerseAnswer(puzzle: PoetryPuzzle, picked: readonly string[]): { complete: boolean; correct: boolean } {
  const complete = picked.length === puzzle.tokens.length;
  if (!complete) return { complete: false, correct: false };
  const correct = puzzle.tokens.every((tok, idx) => picked[idx] === tok);
  return { complete: true, correct };
}

export const RUBBING_ITEMS: readonly RubbingItem[] = [
  {
    id: 'rb_tengwangge',
    title: '滕王阁',
    subtitle: '主楼正檐金匾',
    era: '唐建今复 · 江南名楼',
    seal: '豫章',
    inscription: '滕王阁',
    note: '滕王阁始建于唐永徽四年（653年），因唐太宗之弟滕王李元婴任洪州都督时修筑而得名，与黄鹤楼、岳阳楼并称“江南三大名楼”。',
  },
  {
    id: 'rb_xijiang',
    title: '西江第一楼',
    subtitle: '临江立面匾额',
    era: '赣江东岸 · 揽胜之首',
    seal: '洪州',
    inscription: '西江第一楼',
    note: '古称江西为西江，“西江第一楼”点出了滕王阁踞守赣江东岸、俯瞰章江与西山群峦的绝佳地理气势。',
  },
  {
    id: 'rb_guiwei',
    title: '瑰伟绝特',
    subtitle: '韩愈题赞 · 碑廊摘录',
    era: '唐 · 韩愈《新修滕王阁记》',
    seal: '昌黎',
    inscription: '瑰伟绝特',
    note: '韩愈在《新修滕王阁记》中以“瑰伟绝特”四字盛赞重修后的高阁雄奇壮丽、举世无双，并感叹未得亲登一游。',
  },
  {
    id: 'rb_dongyu',
    title: '栋宇凌空',
    subtitle: '重檐飞角意境匾',
    era: '宋式规制 · 明三暗七',
    seal: '凌云',
    inscription: '栋宇凌空',
    note: '今之滕王阁采用梁思成草图及现代营造工艺，外看“明三暗七”、碧瓦朱柱，飞檐层叠如鹏鸟展翼直指云霄。',
  },
  {
    id: 'rb_hanyu_ji',
    title: '新修滕王阁记',
    subtitle: '唐 · 韩愈 碑刻选段',
    era: '元和十五年（820年）',
    seal: '文公',
    inscription: '江西观察使中丞公既至，政成俗和，乃新滕王阁。余虽未得登其上，然读其记，想见其瑰伟绝特之状。',
    note: '韩愈虽终身未曾亲临南昌，却应王仲舒之请写下《新修滕王阁记》，与王勃《序》同为流传千古的滕王阁双璧。',
  },
];

export function markRubbingCollected(collected: readonly string[], id: string): string[] {
  if (collected.includes(id)) return [...collected];
  return [...collected, id];
}

export function isAllRubbingsCollected(collected: readonly string[]): boolean {
  return RUBBING_ITEMS.every((item) => collected.includes(item.id));
}

export const TIME_PRESETS: readonly TimePreset[] = [
  { id: 'day', label: '白日晴江', desc: '秋水长天，飞檐明朗' },
  { id: 'dusk', label: '黄昏落霞', desc: '落霞孤鹜，金波浮江' },
  { id: 'night', label: '华灯夜景', desc: '灯火璀璨，一江倒影' },
];

export const VIEW_PRESETS: readonly ViewPreset[] = [
  { id: 'east_steps', label: '东阶仰阁', desc: '朱柱斗拱与临江台阶', yaw: -1.868, pitch: 0.05, dist: 16 },
  { id: 'plaza', label: '广场全景', desc: '正望主阁与前庭', yaw: -1.868, pitch: 0.04, dist: 56 },
  { id: 'south_pond', label: '南园池影', desc: '侧望莲池与红廊', yaw: -1.2, pitch: 0.12, dist: 18 },
  { id: 'north_garden', label: '北园曲景', desc: '远眺飞檐与柳岸', yaw: -2.35, pitch: 0.16, dist: 20 },
];

export const FORTUNE_SLIPS: readonly FortuneSlip[] = [
  {
    id: 'f1',
    rank: '上上签',
    title: '落霞齐飞',
    poem: '落霞与孤鹜齐飞，秋水共长天一色。',
    meaning: '天时与心境恰好共振，所谋之事视野开阔、顺势而上。',
    goodFor: '宜开启新计划、向远方朋友报一声平安。',
  },
  {
    id: 'f2',
    rank: '上吉',
    title: '物华天宝',
    poem: '物华天宝，龙光射牛斗之墟。',
    meaning: '蓄势已久的才华与努力终将显露光芒，贵人常在日常往来中。',
    goodFor: '宜整理作品、专注打磨一件拿手小事。',
  },
  {
    id: 'f3',
    rank: '上吉',
    title: '渔舟唱晚',
    poem: '渔舟唱晚，响穷彭蠡之滨。',
    meaning: '辛劳之后自有悠然回响，今日收尾顺遂、心绪平和。',
    goodFor: '宜准时吃饭、江边散步或听一首舒缓老歌。',
  },
  {
    id: 'f4',
    rank: '中吉',
    title: '闲云潭影',
    poem: '闲云潭影日悠悠，物换星移几度秋。',
    meaning: '急事不妨慢办，退一步看清全局，答案会在安静时浮现。',
    goodFor: '宜泡茶独坐十分钟、读几页闲书。',
  },
  {
    id: 'f5',
    rank: '上吉',
    title: '胜友如云',
    poem: '千里逢迎，高朋满座。',
    meaning: '人缘渐暖，一次随口邀约或许会带来意料之外的灵感与欢喜。',
    goodFor: '宜与老友闲聊、分享一张好看的夕阳照片。',
  },
  {
    id: 'f6',
    rank: '中吉',
    title: '鹏路云程',
    poem: '北海虽赊，扶摇可接。',
    meaning: '路虽略远，但一步一脚印便能借风而起，切勿小看今日微小推进。',
    goodFor: '宜把大目标拆成今天能做完的一件小事。',
  },
  {
    id: 'f7',
    rank: '中吉',
    title: '江天明朗',
    poem: '潦水尽而寒潭清，烟光凝而暮山紫。',
    meaning: '纷扰渐退、眉目渐明，适合理清思绪、放下多余挂碍。',
    goodFor: '宜整理桌面、清空几条待办杂念。',
  },
  {
    id: 'f8',
    rank: '上上签',
    title: '青云之志',
    poem: '穷且益坚，不坠青云之志。',
    meaning: '纵有风波亦不改本心，这份韧劲正是你最稳的底气。',
    goodFor: '宜给坚持已久的自己一个小小的肯定。',
  },
];

export function drawFortuneSlip(seed?: number): FortuneSlip {
  const idx = seed === undefined || !Number.isFinite(seed)
    ? Math.floor(Math.random() * FORTUNE_SLIPS.length)
    : Math.abs(Math.floor(seed)) % FORTUNE_SLIPS.length;
  return FORTUNE_SLIPS[idx] ?? FORTUNE_SLIPS[0];
}

function nonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

export function defaultProgress(): TwgProgress {
  return {
    bestStreak: 0,
    currentStreak: 0,
    completedPoetryIds: [],
    collectedRubbings: [],
  };
}

export function loadTwgProgress(): TwgProgress {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return defaultProgress();
    const raw = window.localStorage.getItem(TWG_STORAGE_KEY);
    if (!raw) return defaultProgress();
    const parsed = JSON.parse(raw) as Partial<TwgProgress>;
    return {
      bestStreak: nonNegativeInt(parsed.bestStreak),
      currentStreak: nonNegativeInt(parsed.currentStreak),
      completedPoetryIds: Array.isArray(parsed.completedPoetryIds)
        ? parsed.completedPoetryIds.filter((x): x is string => typeof x === 'string')
        : [],
      collectedRubbings: Array.isArray(parsed.collectedRubbings)
        ? parsed.collectedRubbings.filter((x): x is string => typeof x === 'string')
        : [],
    };
  } catch {
    return defaultProgress();
  }
}

export function saveTwgProgress(progress: TwgProgress): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(TWG_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // ignore storage quota / privacy mode failures
  }
}
