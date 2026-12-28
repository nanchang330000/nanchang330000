<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import { DEFAULT_ACCENT, DEFAULT_PRIMARY } from '../game/avatar';
import { attributionCardLines } from '../game/attribution';
import {
  ACCESSORY_COLOR_OPTIONS,
  ACCESSORY_MUTEX_GROUPS,
  BLUSH_OPTIONS,
  BROW_COLOR_OPTIONS,
  DEFAULT_APPEARANCE,
  EXPRESSION_OPTIONS,
  EYE_COLOR_OPTIONS,
  EYE_COLOR_R_OPTIONS,
  FACE_MARK_OPTIONS,
  GENDER_OPTIONS,
  HAIR_COLOR_OPTIONS,
  HAIR_HIGHLIGHT_OPTIONS,
  HAIR_SHEEN_OPTIONS,
  HAIR_STYLE_OPTIONS,
  HEAD_SHAPE_OPTIONS,
  HEIGHT_OPTIONS,
  IDLE_POSE_OPTIONS,
  LIP_OPTIONS,
  PACK_COLOR_OPTIONS,
  PANTS_OPTIONS,
  SHIRT_COLOR_OPTIONS,
  SHOE_COLOR_OPTIONS,
  SKIN_OPTIONS,
  SOCK_COLOR_OPTIONS,
  TIE_COLOR_OPTIONS,
  VEST_COLOR_OPTIONS,
  decodeCustomHex,
  decodeLookCode,
  encodeCustomHex,
  encodeLookCode,
  isCustomHexId,
  normalizeAppearance,
  pickerColorHex,
  sanitizeAccessories,
  type AvatarAppearance,
} from '../game/appearance';
import AvatarPreview from './AvatarPreview.vue';
import { exportSharePng, renderShareCard, shareFileName, type ShareData, type ShareTemplate } from '../share/cards';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void; (e: 'open-panel', panel: string): void }>();
const signName = ref('南昌游客');
const exporting = ref('');
const checking = ref(false);

type CustomTab = 'base' | 'face' | 'hair' | 'outfit' | 'acc';
const previewRef = ref<InstanceType<typeof AvatarPreview> | null>(null);
const previewAnim = ref<'idle' | 'walk' | 'run'>('idle');
const autoRotate = ref(false);
const activeTab = ref<CustomTab>('base');
const previewLighting = ref<'day' | 'night'>('day');
const manualFocus = ref<'auto' | 'full' | 'face' | 'feet'>('auto');
const lookCodeInput = ref('');
const showCodeBox = ref(false);

interface LookSnapshot {
  appearance: Required<AvatarAppearance>;
  accessories: string[];
  uniformId: string | null;
}

const PRESET_KEY = 'nc-look-presets-v1';
const presets = ref<(LookSnapshot | null)[]>([null, null, null]);
const undoStack = ref<LookSnapshot[]>([]);
const redoStack = ref<LookSnapshot[]>([]);
const MUTEX_GROUPS = ACCESSORY_MUTEX_GROUPS;

const TABS: { id: CustomTab; label: string; focus: 'full' | 'face' | 'feet' }[] = [
  { id: 'base', label: '基础', focus: 'full' },
  { id: 'face', label: '面部', focus: 'face' },
  { id: 'hair', label: '发型', focus: 'face' },
  { id: 'outfit', label: '穿搭', focus: 'full' },
  { id: 'acc', label: '配饰', focus: 'full' },
];

const previewFocus = computed<'full' | 'face' | 'feet'>(() =>
  manualFocus.value === 'auto'
    ? (TABS.find((t) => t.id === activeTab.value)?.focus ?? 'full')
    : manualFocus.value,
);

const uniformList = computed(() => store.content?.uniforms ?? []);
const activeUniform = computed(() => uniformList.value.find((u) => u.id === store.activeUniformId) ?? null);
const activeChecked = computed(() => !!activeUniform.value && store.alumniCheckins.includes(activeUniform.value.id));
const checkinReward = computed(() => store.content?.economy.alumni_checkin_reward ?? 0);
const registeredAt = computed(() => store.profile?.resident.created_at ?? new Date().toISOString());

const ACCESSORY_OPTIONS = [
  { id: 'hat', label: '棒球帽' },
  { id: 'beret', label: '贝雷帽' },
  { id: 'hairclip', label: '星光发夹' },
  { id: 'glasses', label: '墨镜' },
  { id: 'roundGlasses', label: '圆框眼镜' },
  { id: 'mask', label: '口罩' },
  { id: 'headphones', label: '头戴耳机' },
  { id: 'scarf', label: '针织围巾' },
  { id: 'pack', label: '双肩包' },
  { id: 'tote', label: '帆布斜挎' },
];

const previewPalette = computed(() => activeUniform.value?.palette ?? [DEFAULT_PRIMARY, DEFAULT_ACCENT]);
const previewPattern = computed(() => activeUniform.value?.pattern ?? 'band');
const appearance = computed(() => store.appearance);

function currentSnapshot(): LookSnapshot {
  return {
    appearance: { ...normalizeAppearance(store.appearance) },
    accessories: [...store.accessories],
    uniformId: store.activeUniformId ?? null,
  };
}

function pushUndo(): void {
  undoStack.value.push(currentSnapshot());
  if (undoStack.value.length > 25) undoStack.value.shift();
  redoStack.value = [];
}

function applySnapshot(snap: LookSnapshot): void {
  const validUniform = snap.uniformId && uniformList.value.some((u) => u.id === snap.uniformId) ? snap.uniformId : null;
  store.updateSave((s) => {
    s.inventory.active_uniform = validUniform;
    s.inventory.accessories = sanitizeAccessories(snap.accessories).list;
    s.appearance = { ...normalizeAppearance(snap.appearance) };
  });
}

function undoLook(): void {
  const prev = undoStack.value.pop();
  if (!prev) return;
  redoStack.value.push(currentSnapshot());
  applySnapshot(prev);
}

function redoLook(): void {
  const next = redoStack.value.pop();
  if (!next) return;
  undoStack.value.push(currentSnapshot());
  applySnapshot(next);
}

function savePreset(slot: number): void {
  presets.value[slot] = currentSnapshot();
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(presets.value));
  } catch { /* ignore quota errors */ }
  store.toast(`已保存到穿搭槽 ${slot + 1}`, 'success');
}

function loadPreset(slot: number): void {
  const snap = presets.value[slot];
  if (!snap) return;
  pushUndo();
  applySnapshot(snap);
  store.toast(`已切换至穿搭槽 ${slot + 1}`, 'info');
}

async function copyLookCode(): Promise<void> {
  const code = encodeLookCode(store.appearance, store.accessories, store.activeUniformId ?? null);
  lookCodeInput.value = code;
  showCodeBox.value = true;
  try {
    await navigator.clipboard.writeText(code);
    store.toast('已复制形象码，可分享给好友', 'success');
  } catch {
    store.toast('已生成形象码，请手动复制', 'info');
  }
}

function importLookCode(): void {
  const decoded = decodeLookCode(lookCodeInput.value);
  if (!decoded) {
    store.toast('形象码格式不正确（应以 NC2- 或 NC1- 开头）', 'warn');
    return;
  }
  pushUndo();
  applySnapshot(decoded);
  if (decoded.warnings.length > 0) {
    store.toast(`已导入（v${decoded.version}）：${decoded.warnings[0]}`, 'info');
  } else {
    store.toast(`已导入形象码（v${decoded.version}）`, 'success');
  }
}

async function exportAvatarPhoto(): Promise<void> {
  if (exporting.value) return;
  const srcCanvas = previewRef.value?.captureCanvas();
  if (!srcCanvas) {
    store.toast('3D 预览尚未就绪', 'warn');
    return;
  }
  exporting.value = 'avatar_photo';
  try {
    const out = document.createElement('canvas');
    out.width = 720;
    out.height = 960;
    const ctx = out.getContext('2d')!;
    const bg = ctx.createLinearGradient(0, 0, 0, out.height);
    if (previewLighting.value === 'night') {
      bg.addColorStop(0, '#1b2236');
      bg.addColorStop(1, '#0b0e18');
    } else {
      bg.addColorStop(0, '#31423f');
      bg.addColorStop(1, '#141d1c');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, out.width, out.height);
    // Draw live 3D avatar preserving aspect ratio
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;
    const scale = Math.min((out.width - 40) / Math.max(1, sw), (out.height - 200) / Math.max(1, sh));
    const dw = sw * scale;
    const dh = sh * scale;
    ctx.drawImage(srcCanvas, (out.width - dw) / 2, 34, dw, dh);
    // Footer resident badge
    ctx.fillStyle = 'rgba(251, 247, 236, 0.96)';
    ctx.fillRect(0, out.height - 152, out.width, 152);
    ctx.fillStyle = '#16181c';
    ctx.font = 'bold 34px serif';
    ctx.fillText(store.isLoggedIn ? store.nickname : (signName.value.trim() || '南昌游客'), 36, out.height - 96);
    ctx.fillStyle = '#4e5958';
    ctx.font = '600 18px sans-serif';
    const label = activeUniform.value ? `${activeUniform.value.school_name} · 校服形象` : '网上南昌 · 便装形象';
    ctx.fillText(label, 36, out.height - 58);
    const code = encodeLookCode(store.appearance, store.accessories, store.activeUniformId ?? null);
    ctx.fillStyle = '#7d8380';
    ctx.font = '500 12px monospace';
    ctx.fillText(code.length > 62 ? code.slice(0, 62) + '…' : code, 36, out.height - 28);
    await exportSharePng(out, 'nanchang-avatar-photo.png');
    store.toast('已导出形象照 PNG', 'success');
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '导出失败', 'warn');
  } finally {
    exporting.value = '';
  }
}

function selectTab(id: CustomTab): void {
  activeTab.value = id;
  manualFocus.value = 'auto';
}

function hasAccessory(id: string): boolean {
  return store.accessories.includes(id);
}

function toggleAccessory(id: string): void {
  pushUndo();
  store.updateSave((s) => {
    const next = new Set(s.inventory.accessories ?? ['pack']);
    if (next.has(id)) {
      next.delete(id);
    } else {
      for (const grp of MUTEX_GROUPS) {
        if (grp.includes(id)) grp.forEach((other) => { if (other !== id) next.delete(other); });
      }
      next.add(id);
    }
    s.inventory.accessories = [...next];
  });
}

function setAppearance(key: keyof AvatarAppearance, id: string): void {
  if (appearance.value[key] === id) return;
  pushUndo();
  store.updateSave((s) => {
    s.appearance = { ...normalizeAppearance(s.appearance), [key]: id };
  });
}

let colorTimer = 0;
let colorDragPushed = false;
const pendingColorPatches = new Map<keyof AvatarAppearance, string>();

function flushPendingColor(): void {
  if (colorTimer) {
    clearTimeout(colorTimer);
    colorTimer = 0;
  }
  if (!pendingColorPatches.size) return;
  const patches = [...pendingColorPatches.entries()];
  pendingColorPatches.clear();
  store.updateSave((s) => {
    const next = normalizeAppearance(s.appearance);
    for (const [key, val] of patches) next[key] = val;
    s.appearance = next;
  });
}

function onCustomColor(key: keyof AvatarAppearance, ev: Event): void {
  const raw = (ev.target as HTMLInputElement).value;
  const enc = encodeCustomHex(raw);
  if (!enc) return;
  if (!colorDragPushed) {
    pushUndo();
    colorDragPushed = true;
  }
  // Keep patches per slot so quick edits to two different color slots inside
  // the same 120 ms debounce window are both applied, not just the last one.
  pendingColorPatches.set(key, enc);
  if (colorTimer) return;
  colorTimer = window.setTimeout(flushPendingColor, 120);
}

function onCustomColorDone(): void {
  colorDragPushed = false;
  // Flush immediately on release so closing the panel before the debounce
  // elapses cannot drop the final picked color.
  flushPendingColor();
}

const activeAccColorRows = computed(() => {
  const defs: Array<{ acc: string; key: keyof AvatarAppearance; label: string; fallback: string }> = [
    { acc: 'hat', key: 'hatColor', label: '帽色', fallback: previewPalette.value[0] || '#263a62' },
    { acc: 'beret', key: 'beretColor', label: '贝雷', fallback: previewPalette.value[0] || '#5c3340' },
    { acc: 'hairclip', key: 'hairclipColor', label: '发夹', fallback: '#f4c85a' },
    { acc: 'glasses', key: 'glassesColor', label: '镜框', fallback: '#222630' },
    { acc: 'roundGlasses', key: 'glassesColor', label: '镜框', fallback: '#ebd28a' },
    { acc: 'headphones', key: 'headphonesColor', label: '耳机', fallback: '#222630' },
    { acc: 'mask', key: 'maskColor', label: '口罩', fallback: '#f2f6f8' },
    { acc: 'scarf', key: 'scarfColor', label: '围巾', fallback: '#b83c36' },
    { acc: 'tote', key: 'toteColor', label: '斜挎', fallback: '#eee6d6' },
  ];
  const seenKeys = new Set<string>();
  return defs.filter((d) => {
    if (!hasAccessory(d.acc) || seenKeys.has(d.key)) return false;
    seenKeys.add(d.key);
    return true;
  });
});

function pickerHex(id: string, fallback: string, options: readonly { id: string; color?: string }[]): string {
  return pickerColorHex(id, options, fallback);
}

function resetLook(): void {
  pushUndo();
  store.updateSave((s) => {
    s.inventory.accessories = ['pack'];
    s.appearance = { ...DEFAULT_APPEARANCE };
  });
  store.toast('已恢复默认形象', 'info');
}

function randomLook(): void {
  pushUndo();
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
  const uniforms = uniformList.value;
  const nextUniform = Math.random() < 0.22 || !uniforms.length ? null : pick(uniforms).id;
  const rawAcc = ACCESSORY_OPTIONS.map((a) => a.id).filter(() => Math.random() < 0.26);
  const accSet = new Set<string>();
  for (const id of rawAcc) {
    let conflict = false;
    for (const grp of MUTEX_GROUPS) {
      if (grp.includes(id) && grp.some((other) => accSet.has(other))) conflict = true;
    }
    if (!conflict) accSet.add(id);
  }
  if (!accSet.size) accSet.add('pack');
  store.updateSave((s) => {
    s.inventory.active_uniform = nextUniform;
    s.inventory.accessories = [...accSet];
    s.appearance = {
      skin: pick(SKIN_OPTIONS).id,
      hairStyle: pick(HAIR_STYLE_OPTIONS).id,
      hairColor: pick(HAIR_COLOR_OPTIONS).id,
      hairHighlight: Math.random() < 0.45 ? pick(HAIR_HIGHLIGHT_OPTIONS).id : 'none',
      hairSheen: pick(HAIR_SHEEN_OPTIONS).id,
      browColor: 'auto',
      eyeColor: pick(EYE_COLOR_OPTIONS).id,
      eyeColorR: Math.random() < 0.16 ? pick(EYE_COLOR_R_OPTIONS).id : 'same',
      blush: pick(BLUSH_OPTIONS).id,
      lip: pick(LIP_OPTIONS).id,
      faceMark: Math.random() < 0.3 ? pick(FACE_MARK_OPTIONS).id : 'none',
      expression: pick(EXPRESSION_OPTIONS).id,
      pants: pick(PANTS_OPTIONS).id,
      shirtColor: pick(SHIRT_COLOR_OPTIONS).id,
      vestColor: 'uniform',
      tieColor: 'uniform',
      sockColor: pick(SOCK_COLOR_OPTIONS).id,
      shoeColor: pick(SHOE_COLOR_OPTIONS).id,
      packColor: pick(PACK_COLOR_OPTIONS).id,
      idlePose: pick(IDLE_POSE_OPTIONS).id,
      headShape: pick(HEAD_SHAPE_OPTIONS).id,
      gender: pick(GENDER_OPTIONS).id,
      height: pick(HEIGHT_OPTIONS).id,
    };
  });
  store.toast('已换上一套随机形象', 'success');
}

async function checkinAlumni(): Promise<void> {
  const u = activeUniform.value;
  if (!u || checking.value || activeChecked.value) return;
  checking.value = true;
  try {
    const res = await store.checkinAlumni(u.id);
    if (res.duplicate) store.toast('已经为母校打过卡了', 'info');
    else store.toast(`母校打卡成功：${res.school_name}，洪城币 +${res.reward}`, 'success');
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '打卡失败', 'warn');
  } finally {
    checking.value = false;
  }
}

function buildData(template: ShareTemplate, nickname: string): ShareData | null {
  const c = store.content;
  if (!c) return null;
  return {
    template,
    nickname,
    residentNo: store.residentNo,
    titleName: store.titleName,
    registeredAt: registeredAt.value,
    stamps: store.stamps,
    stampDefs: c.stamps.map((s) => ({ id: s.id, name: s.name, description: s.description, unlocked_in_mvp: s.unlocked_in_mvp })),
    attribution: attributionCardLines(c).join('\n'),
  };
}

async function exportCard(template: ShareTemplate): Promise<void> {
  if (exporting.value) return;
  if (template !== 'share_postcard' && !store.isLoggedIn) {
    store.toast('注册后才能领取并导出居民证', 'warn');
    emit('open-panel', 'auth');
    return;
  }
  let nickname = store.nickname;
  if (template === 'share_postcard') {
    const s = signName.value.trim();
    if (!/^[A-Za-z0-9\u4e00-\u9fa5]{2,8}$/.test(s)) {
      store.toast('署名需为 2 至 8 位中英文数字', 'warn');
      return;
    }
    nickname = s;
  }
  const data = buildData(template, nickname);
  if (!data) return;
  exporting.value = template;
  try {
    const canvas = renderShareCard(data);
    const file = template === 'share_resident_card' ? shareFileName(template, store.residentNo) : 'nanchang-postcard.png';
    await exportSharePng(canvas, file);
    store.track('share_export', { template, since_boot_ms: Math.round(performance.now()) });
    store.toast('分享图已导出 PNG', 'success');
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '导出失败', 'warn');
  } finally {
    exporting.value = '';
  }
}

function pickUniform(id: string | null): void {
  const cur = normalizeAppearance(store.appearance);
  const hadCustom = cur.vestColor !== 'uniform' || cur.tieColor !== 'uniform';
  pushUndo();
  store.updateSave((s) => {
    s.inventory.active_uniform = id;
    s.appearance = { ...normalizeAppearance(s.appearance), vestColor: 'uniform', tieColor: 'uniform' };
  });
  if (hadCustom) {
    store.toast('已切换校服，马甲/领结恢复默认校色（可点撤销还原）', 'info');
  }
}

async function doLogout(): Promise<void> {
  await store.logout();
  emit('close');
}

function onKeydown(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') {
    ev.stopPropagation();
    emit('close');
  }
}

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  flushPendingColor();
});

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
  try {
    const raw = localStorage.getItem(PRESET_KEY);
    if (!raw) return;
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return;
    presets.value = [0, 1, 2].map((i) => {
      const item = arr[i] as Partial<LookSnapshot> | null | undefined;
      if (!item || typeof item !== 'object' || !item.appearance) return null;
      return {
        appearance: normalizeAppearance(item.appearance),
        accessories: Array.isArray(item.accessories) ? item.accessories.filter((x): x is string => typeof x === 'string') : ['pack'],
        uniformId: typeof item.uniformId === 'string' ? item.uniformId : null,
      };
    });
  } catch { /* ignore corrupt storage */ }
});
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card resident-panel">
      <div class="panel-head">
        <div>
          <h2>洪城居民证</h2>
          <div class="sub">{{ store.isLoggedIn ? (store.touchUi ? '已领证' : '已领证 · 按 C 打开') : '游客模式 · 注册后领取居民号' }}</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <template v-if="store.isLoggedIn">
        <div class="kv">
          <span class="k">昵称</span><span><b>{{ store.profile?.resident.nickname }}</b> <span class="chip gold">{{ store.titleName }}</span></span>
          <span class="k">居民号</span><span class="mono" style="font-size: 16px; font-weight: 700">{{ store.residentNo }}</span>
          <span class="k">登录名</span><span>{{ store.profile?.account.username }}</span>
          <span class="k">落地日期</span><span>{{ registeredAt.slice(0, 10) }}</span>
          <span class="k">洪城币</span><span><b>{{ store.balance }}</b></span>
          <span class="k">护照印章</span><span>{{ store.stamps.length }} 枚</span>
          <span class="k">母校打卡</span><span>{{ store.alumniCheckins.length }} 所</span>
        </div>
      </template>
      <template v-else>
        <p class="guest-intro">你正在以游客身份逛南昌。注册后可云存档、领取 15 位居民号、导出居民证，并看到同屏的其他居民。游客进度会在注册时合并。</p>
        <div class="row guest-cta" style="margin: 10px 0">
          <button class="btn gold" @click="emit('open-panel', 'auth')">注册 / 登录领居民证</button>
        </div>
      </template>

      <h3>形象工坊与高校校服（{{ uniformList.length }} 所高校）</h3>
      <div class="tryon-grid">
        <div class="preview-col">
          <AvatarPreview
            ref="previewRef"
            :primary="previewPalette[0] || DEFAULT_PRIMARY"
            :accent="previewPalette[1] || DEFAULT_ACCENT"
            :pattern="previewPattern"
            :accessories="store.accessories"
            :appearance="appearance"
            :focus="previewFocus"
            :lighting="previewLighting"
            :anim="previewAnim"
            :auto-rotate="autoRotate"
          />
          <div class="preview-tools">
            <button type="button" class="mini-tool" :class="{ active: previewLighting === 'day' }" @click="previewLighting = 'day'">昼光</button>
            <button type="button" class="mini-tool" :class="{ active: previewLighting === 'night' }" @click="previewLighting = 'night'">夜景</button>
            <button type="button" class="mini-tool" :class="{ active: previewFocus === 'feet' }" @click="manualFocus = previewFocus === 'feet' ? 'full' : 'feet'">鞋袜</button>
            <button type="button" class="mini-tool" :class="{ active: autoRotate }" @click="autoRotate = !autoRotate">转台</button>
            <button type="button" class="mini-tool" @click="resetLook">重置</button>
          </div>
          <div class="preview-tools">
            <button type="button" class="mini-tool" :class="{ active: previewAnim === 'idle' }" @click="previewAnim = 'idle'">待机</button>
            <button type="button" class="mini-tool" :class="{ active: previewAnim === 'walk' }" @click="previewAnim = 'walk'">行走</button>
            <button type="button" class="mini-tool" :class="{ active: previewAnim === 'run' }" @click="previewAnim = 'run'">奔跑</button>
            <button type="button" class="mini-tool" :disabled="!undoStack.length" @click="undoLook">撤销</button>
            <button type="button" class="mini-tool" :disabled="!redoStack.length" @click="redoLook">重做</button>
          </div>
        </div>

        <div class="tryon-side">
          <div class="tryon-title">
            <b>{{ activeUniform ? activeUniform.school_name : '便装 · 南昌游客' }}</b>
            <span class="chip" :class="activeUniform ? 'jade' : ''">{{ activeUniform ? '校服' : '便装' }}</span>
            <div class="title-actions">
              <button type="button" class="random-btn" @click="showCodeBox = !showCodeBox">形象码</button>
              <button type="button" class="random-btn" @click="randomLook">随机搭配</button>
            </div>
          </div>

          <div v-if="showCodeBox" class="code-box">
            <input v-model="lookCodeInput" class="code-input" placeholder="粘贴 NC2-... 或 NC1-... 形象码导入" maxlength="1400" />
            <button type="button" class="mini-tool" @click="copyLookCode">复制当前</button>
            <button type="button" class="mini-tool active" @click="importLookCode">导入</button>
          </div>

          <div class="custom-tabs" role="tablist">
            <button
              v-for="tab in TABS"
              :key="tab.id"
              type="button"
              role="tab"
              class="tab-btn"
              :class="{ active: activeTab === tab.id }"
              :aria-selected="activeTab === tab.id"
              @click="selectTab(tab.id)"
            >
              {{ tab.label }}
            </button>
          </div>

          <div class="tab-body">
            <!-- 基础 -->
            <template v-if="activeTab === 'base'">
              <div class="look-row">
                <span class="look-label">体型</span>
                <div class="look-chips">
                  <button v-for="o in GENDER_OPTIONS" :key="o.id" type="button" class="look-chip" :class="{ active: appearance.gender === o.id }" :aria-pressed="appearance.gender === o.id" @click="setAppearance('gender', o.id)">{{ o.label }}</button>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">身高</span>
                <div class="look-chips">
                  <button v-for="o in HEIGHT_OPTIONS" :key="o.id" type="button" class="look-chip" :class="{ active: appearance.height === o.id }" :aria-pressed="appearance.height === o.id" @click="setAppearance('height', o.id)">{{ o.label }}</button>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">脸型</span>
                <div class="look-chips">
                  <button v-for="o in HEAD_SHAPE_OPTIONS" :key="o.id" type="button" class="look-chip" :class="{ active: appearance.headShape === o.id }" :aria-pressed="appearance.headShape === o.id" @click="setAppearance('headShape', o.id)">{{ o.label }}</button>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">肤色</span>
                <div class="look-dots">
                  <button v-for="o in SKIN_OPTIONS" :key="o.id" type="button" class="look-dot skin" :class="{ active: appearance.skin === o.id }" :style="{ background: o.color }" :title="o.label" :aria-label="'肤色 ' + o.label" @click="setAppearance('skin', o.id)" />
                </div>
              </div>
            </template>

            <!-- 面部 -->
            <template v-else-if="activeTab === 'face'">
              <div class="look-row">
                <span class="look-label">左瞳</span>
                <div class="look-dots">
                  <button v-for="o in EYE_COLOR_OPTIONS" :key="o.id" type="button" class="look-dot" :class="{ active: appearance.eyeColor === o.id, auto: !o.color }" :style="o.color ? { background: o.color } : undefined" :title="o.label" @click="setAppearance('eyeColor', o.id)">{{ o.color ? '' : '原' }}</button>
                  <label class="look-dot custom-picker" :class="{ active: isCustomHexId(appearance.eyeColor) }" :style="isCustomHexId(appearance.eyeColor) ? { background: decodeCustomHex(appearance.eyeColor) } : undefined" title="自定义左瞳色">
                    <input type="color" :value="pickerHex(appearance.eyeColor, '#3b66b8', EYE_COLOR_OPTIONS)" @input="onCustomColor('eyeColor', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">右瞳</span>
                <div class="look-dots">
                  <button v-for="o in EYE_COLOR_R_OPTIONS" :key="o.id" type="button" class="look-dot" :class="{ active: appearance.eyeColorR === o.id, auto: !o.color }" :style="o.color ? { background: o.color } : undefined" :title="o.label" @click="setAppearance('eyeColorR', o.id)">{{ o.color ? '' : '同' }}</button>
                  <label class="look-dot custom-picker" :class="{ active: isCustomHexId(appearance.eyeColorR) }" :style="isCustomHexId(appearance.eyeColorR) ? { background: decodeCustomHex(appearance.eyeColorR) } : undefined" title="自定义右瞳色">
                    <input type="color" :value="pickerHex(appearance.eyeColorR === 'same' ? appearance.eyeColor : appearance.eyeColorR, '#d4862e', EYE_COLOR_OPTIONS)" @input="onCustomColor('eyeColorR', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">眉色</span>
                <div class="look-dots">
                  <button v-for="o in BROW_COLOR_OPTIONS" :key="o.id" type="button" class="look-dot" :class="{ active: appearance.browColor === o.id, auto: !o.color }" :style="o.color ? { background: o.color } : undefined" :title="o.label" @click="setAppearance('browColor', o.id)">{{ o.color ? '' : '随' }}</button>
                  <label class="look-dot custom-picker" :class="{ active: isCustomHexId(appearance.browColor) }" :style="isCustomHexId(appearance.browColor) ? { background: decodeCustomHex(appearance.browColor) } : undefined" title="自定义眉色">
                    <input type="color" :value="pickerHex(appearance.browColor, '#5c3d2e', BROW_COLOR_OPTIONS)" @input="onCustomColor('browColor', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">腮红</span>
                <div class="look-chips">
                  <button v-for="o in BLUSH_OPTIONS" :key="o.id" type="button" class="look-chip" :class="{ active: appearance.blush === o.id }" @click="setAppearance('blush', o.id)">
                    <span v-if="o.color" class="chip-swatch" :style="{ background: o.color }" />{{ o.label }}
                  </button>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">唇色</span>
                <div class="look-chips">
                  <button v-for="o in LIP_OPTIONS" :key="o.id" type="button" class="look-chip" :class="{ active: appearance.lip === o.id }" @click="setAppearance('lip', o.id)">
                    <span v-if="o.color" class="chip-swatch" :style="{ background: o.color }" />{{ o.label }}
                  </button>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">面饰</span>
                <div class="look-chips">
                  <button v-for="o in FACE_MARK_OPTIONS" :key="o.id" type="button" class="look-chip" :class="{ active: appearance.faceMark === o.id }" @click="setAppearance('faceMark', o.id)">{{ o.label }}</button>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">神态</span>
                <div class="look-chips">
                  <button v-for="o in EXPRESSION_OPTIONS" :key="o.id" type="button" class="look-chip" :class="{ active: appearance.expression === o.id }" @click="setAppearance('expression', o.id)">{{ o.label }}</button>
                </div>
              </div>
            </template>

            <!-- 发型 -->
            <template v-else-if="activeTab === 'hair'">
              <div class="look-row">
                <span class="look-label">主发色</span>
                <div class="look-dots">
                  <button v-for="o in HAIR_COLOR_OPTIONS" :key="o.id" type="button" class="look-dot" :class="{ active: appearance.hairColor === o.id }" :style="{ background: o.color }" :title="o.label" @click="setAppearance('hairColor', o.id)" />
                  <label class="look-dot custom-picker" :class="{ active: isCustomHexId(appearance.hairColor) }" :style="isCustomHexId(appearance.hairColor) ? { background: decodeCustomHex(appearance.hairColor) } : undefined" title="自定义主发色">
                    <input type="color" :value="pickerHex(appearance.hairColor, '#6b4230', HAIR_COLOR_OPTIONS)" @input="onCustomColor('hairColor', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">挑染</span>
                <div class="look-dots">
                  <button v-for="o in HAIR_HIGHLIGHT_OPTIONS" :key="o.id" type="button" class="look-dot" :class="{ active: appearance.hairHighlight === o.id, auto: !o.color }" :style="o.color ? { background: o.color } : undefined" :title="o.label" @click="setAppearance('hairHighlight', o.id)">{{ o.color ? '' : '无' }}</button>
                  <label class="look-dot custom-picker" :class="{ active: isCustomHexId(appearance.hairHighlight) }" :style="isCustomHexId(appearance.hairHighlight) ? { background: decodeCustomHex(appearance.hairHighlight) } : undefined" title="自定义挑染色">
                    <input type="color" :value="pickerHex(appearance.hairHighlight, '#d97b96', HAIR_HIGHLIGHT_OPTIONS)" @input="onCustomColor('hairHighlight', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">光泽</span>
                <div class="look-chips">
                  <button v-for="o in HAIR_SHEEN_OPTIONS" :key="o.id" type="button" class="look-chip" :class="{ active: appearance.hairSheen === o.id }" @click="setAppearance('hairSheen', o.id)">{{ o.label }}</button>
                </div>
              </div>
              <p class="tab-tip">切换「基础」中的体型可体验清爽短发 / 长发飘逸 / 男生短发三套发模；色环支持自由调色。</p>
            </template>

            <!-- 穿搭 -->
            <template v-else-if="activeTab === 'outfit'">
              <div class="look-row">
                <span class="look-label">衬衫</span>
                <div class="look-dots">
                  <button v-for="o in SHIRT_COLOR_OPTIONS" :key="o.id" type="button" class="look-dot square" :class="{ active: appearance.shirtColor === o.id }" :style="{ background: o.color }" :title="o.label" @click="setAppearance('shirtColor', o.id)" />
                  <label class="look-dot square custom-picker" :class="{ active: isCustomHexId(appearance.shirtColor) }" :style="isCustomHexId(appearance.shirtColor) ? { background: decodeCustomHex(appearance.shirtColor) } : undefined" title="自定义衬衫色">
                    <input type="color" :value="pickerHex(appearance.shirtColor, '#f7f7f5', SHIRT_COLOR_OPTIONS)" @input="onCustomColor('shirtColor', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">马甲</span>
                <div class="look-dots">
                  <button v-for="o in VEST_COLOR_OPTIONS" :key="o.id" type="button" class="look-dot square" :class="{ active: appearance.vestColor === o.id, auto: !o.color }" :style="o.color ? { background: o.color } : undefined" :title="o.label" @click="setAppearance('vestColor', o.id)">{{ o.color ? '' : '校' }}</button>
                  <label class="look-dot square custom-picker" :class="{ active: isCustomHexId(appearance.vestColor) }" :style="isCustomHexId(appearance.vestColor) ? { background: decodeCustomHex(appearance.vestColor) } : undefined" title="自定义马甲色">
                    <input type="color" :value="pickerHex(appearance.vestColor, previewPalette[0], VEST_COLOR_OPTIONS)" @input="onCustomColor('vestColor', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">领结</span>
                <div class="look-dots">
                  <button v-for="o in TIE_COLOR_OPTIONS" :key="o.id" type="button" class="look-dot square" :class="{ active: appearance.tieColor === o.id, auto: !o.color }" :style="o.color ? { background: o.color } : undefined" :title="o.label" @click="setAppearance('tieColor', o.id)">{{ o.color ? '' : '校' }}</button>
                  <label class="look-dot square custom-picker" :class="{ active: isCustomHexId(appearance.tieColor) }" :style="isCustomHexId(appearance.tieColor) ? { background: decodeCustomHex(appearance.tieColor) } : undefined" title="自定义领结色">
                    <input type="color" :value="pickerHex(appearance.tieColor, previewPalette[1], TIE_COLOR_OPTIONS)" @input="onCustomColor('tieColor', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">下装</span>
                <div class="look-dots">
                  <button v-for="o in PANTS_OPTIONS" :key="o.id" type="button" class="look-dot square" :class="{ active: appearance.pants === o.id }" :style="{ background: o.color }" :title="o.label" @click="setAppearance('pants', o.id)" />
                  <label class="look-dot square custom-picker" :class="{ active: isCustomHexId(appearance.pants) }" :style="isCustomHexId(appearance.pants) ? { background: decodeCustomHex(appearance.pants) } : undefined" title="自定义下装色">
                    <input type="color" :value="pickerHex(appearance.pants, '#b39c76', PANTS_OPTIONS)" @input="onCustomColor('pants', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div class="look-row" v-if="appearance.gender !== 'boy'">
                <span class="look-label">袜色</span>
                <div class="look-dots">
                  <button v-for="o in SOCK_COLOR_OPTIONS" :key="o.id" type="button" class="look-dot square" :class="{ active: appearance.sockColor === o.id, auto: !o.color }" :style="o.color ? { background: o.color } : undefined" :title="o.label" @click="setAppearance('sockColor', o.id)">{{ o.color ? '' : '原' }}</button>
                  <label class="look-dot square custom-picker" :class="{ active: isCustomHexId(appearance.sockColor) }" :style="isCustomHexId(appearance.sockColor) ? { background: decodeCustomHex(appearance.sockColor) } : undefined" title="自定义袜色">
                    <input type="color" :value="pickerHex(appearance.sockColor, '#ece9e4', SOCK_COLOR_OPTIONS)" @input="onCustomColor('sockColor', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">鞋色</span>
                <div class="look-dots">
                  <button v-for="o in SHOE_COLOR_OPTIONS" :key="o.id" type="button" class="look-dot square" :class="{ active: appearance.shoeColor === o.id, auto: !o.color }" :style="o.color ? { background: o.color } : undefined" :title="o.label" @click="setAppearance('shoeColor', o.id)">{{ o.color ? '' : '原' }}</button>
                  <label class="look-dot square custom-picker" :class="{ active: isCustomHexId(appearance.shoeColor) }" :style="isCustomHexId(appearance.shoeColor) ? { background: decodeCustomHex(appearance.shoeColor) } : undefined" title="自定义鞋色">
                    <input type="color" :value="pickerHex(appearance.shoeColor, '#7c482d', SHOE_COLOR_OPTIONS)" @input="onCustomColor('shoeColor', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
            </template>

            <!-- 配饰姿态 -->
            <template v-else>
              <div class="look-row align-top">
                <span class="look-label" style="padding-top: 4px">配饰</span>
                <div class="tryon-accessories">
                  <button
                    v-for="a in ACCESSORY_OPTIONS"
                    :key="a.id"
                    type="button"
                    class="accessory-btn"
                    :class="{ active: hasAccessory(a.id) }"
                    :aria-pressed="hasAccessory(a.id)"
                    @click="toggleAccessory(a.id)"
                  >
                    {{ a.label }}<span>{{ hasAccessory(a.id) ? '已戴' : '试戴' }}</span>
                  </button>
                </div>
              </div>
              <div class="look-row" v-if="hasAccessory('pack')">
                <span class="look-label">包色</span>
                <div class="look-dots">
                  <button v-for="o in PACK_COLOR_OPTIONS" :key="o.id" type="button" class="look-dot square" :class="{ active: appearance.packColor === o.id }" :style="{ background: o.color }" :title="o.label" @click="setAppearance('packColor', o.id)" />
                  <label class="look-dot square custom-picker" :class="{ active: isCustomHexId(appearance.packColor) }" :style="isCustomHexId(appearance.packColor) ? { background: decodeCustomHex(appearance.packColor) } : undefined" title="自定义包色">
                    <input type="color" :value="pickerHex(appearance.packColor, '#323946', PACK_COLOR_OPTIONS)" @input="onCustomColor('packColor', $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div v-for="row in activeAccColorRows" :key="row.key" class="look-row">
                <span class="look-label">{{ row.label }}</span>
                <div class="look-dots">
                  <button v-for="o in ACCESSORY_COLOR_OPTIONS" :key="o.id" type="button" class="look-dot square" :class="{ active: appearance[row.key] === o.id, auto: !o.color }" :style="o.color ? { background: o.color } : undefined" :title="o.label" @click="setAppearance(row.key, o.id)">{{ o.color ? '' : '原' }}</button>
                  <label class="look-dot square custom-picker" :class="{ active: isCustomHexId(appearance[row.key]) }" :style="isCustomHexId(appearance[row.key]) ? { background: decodeCustomHex(appearance[row.key]) } : undefined" :title="'自定义' + row.label">
                    <input type="color" :value="pickerHex(appearance[row.key], row.fallback, ACCESSORY_COLOR_OPTIONS)" @input="onCustomColor(row.key, $event)" @change="onCustomColorDone" />
                  </label>
                </div>
              </div>
              <div class="look-row">
                <span class="look-label">站姿</span>
                <div class="look-chips">
                  <button v-for="o in IDLE_POSE_OPTIONS" :key="o.id" type="button" class="look-chip" :class="{ active: appearance.idlePose === o.id }" @click="setAppearance('idlePose', o.id)">{{ o.label }}</button>
                </div>
              </div>
            </template>
          </div>

          <div class="preset-bar">
            <span class="look-label">穿搭槽</span>
            <div v-for="i in [0, 1, 2]" :key="i" class="preset-slot">
              <button type="button" class="mini-tool" :disabled="!presets[i]" @click="loadPreset(i)">{{ presets[i] ? `套用 ${i + 1}` : `空位 ${i + 1}` }}</button>
              <button type="button" class="mini-tool save-dot" :title="`保存到槽位 ${i + 1}`" @click="savePreset(i)">存</button>
            </div>
          </div>
          <p class="hint">色环支持任意 HEX 调色；配色与配饰原地实时刷新（无重载闪烁）。</p>
        </div>
      </div>

      <div class="swatches">
        <button class="swatch" :class="{ active: !store.activeUniformId }" @click="pickUniform(null)">便装</button>
        <button v-for="u in uniformList" :key="u.id" class="swatch"
                :class="{ active: store.activeUniformId === u.id, checked: store.alumniCheckins.includes(u.id) }" @click="pickUniform(u.id)">
          <span class="swatch-dot" :style="{ background: u.palette[0] }"></span>{{ u.school_name }}<template v-if="store.alumniCheckins.includes(u.id)"> ✓</template>
        </button>
      </div>
      <div class="alumni-checkin card">
        <div>
          <b>{{ activeUniform ? activeUniform.school_name : '先选一套校服' }}</b>
          <div class="hint">{{ activeUniform ? (activeChecked ? '已为母校打卡，可在校友人气榜为母校加一票。' : '穿上母校校服打卡，首次打卡可领洪城币。') : '在上方选择你的母校校服后即可打卡。' }}</div>
        </div>
        <button v-if="activeUniform" class="btn sm" :class="activeChecked ? 'ghost' : 'gold'" :disabled="activeChecked || checking" @click="checkinAlumni">
          {{ activeChecked ? '已打卡 ✓' : (checking ? '打卡中…' : '母校打卡 +' + checkinReward + ' 洪城币') }}
        </button>
      </div>

      <h3>带走一张图</h3>
      <div class="row wrap">
        <button class="btn gold" :disabled="exporting !== ''" @click="exportAvatarPhoto">导出形象照 PNG</button>
        <button class="btn ghost" :disabled="exporting !== ''" @click="exportCard('share_resident_card')">导出居民证 PNG</button>
        <button class="btn ghost" :disabled="exporting !== ''" @click="exportCard('share_postcard')">导出滕王阁明信片 PNG</button>
      </div>
      <div v-if="!store.isLoggedIn" class="field" style="margin-top: 10px; max-width: 260px">
        <label>明信片署名（2 至 8 位中英文数字）</label>
        <input v-model="signName" maxlength="8" />
      </div>

      <div v-if="store.isLoggedIn" class="row between" style="margin-top: 18px">
        <span class="hint">居民号与登录名是两回事，登录请用登录名。</span>
        <button class="btn ghost sm" @click="doLogout">退出登录</button>
      </div>
      <div v-else class="hint" style="margin-top: 12px">还没有账号？点上面的按钮，注册时自动合并当前游客的印章、任务与洪城币（上限 500）。</div>
    </div>
  </div>
</template>

<style scoped>
.panel.card.resident-panel { width: min(960px, 100%); }
.tryon-grid {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 18px;
  align-items: start;
  margin-bottom: 14px;
  padding: 14px;
  border-radius: 18px;
  background: linear-gradient(180deg, #fbf7ec, #f5efe0);
  border: 1px solid var(--line-soft);
}
.preview-col { display: flex; flex-direction: column; gap: 8px; }
.preview-tools { display: flex; flex-wrap: wrap; gap: 5px; justify-content: center; }
.mini-tool {
  padding: 4px 8px; border-radius: 999px; border: 1px solid var(--line-soft);
  background: var(--card); color: var(--ink2); font-size: 11px; font-weight: 700;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}
.mini-tool:disabled { opacity: .42; cursor: not-allowed; }
.mini-tool.active { background: var(--ink); border-color: var(--ink); color: var(--lime); }
.mini-tool:hover:not(.active):not(:disabled) { border-color: var(--ink); background: #fff; }
.mini-tool.save-dot { padding: 4px 7px; font-size: 10px; color: var(--jade); }

.tryon-side { min-width: 0; display: flex; flex-direction: column; gap: 9px; }
.tryon-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.tryon-title b { font-family: var(--serif); font-size: 18px; font-weight: 900; color: var(--ink); }
.title-actions { margin-left: auto; display: flex; gap: 6px; }
.random-btn {
  padding: 5px 11px; border-radius: 999px; border: 1px solid var(--line);
  background: var(--card); color: var(--ink2); font-size: 11px; font-weight: 700;
  transition: border-color 150ms ease, background-color 150ms ease;
}
.random-btn:hover { border-color: var(--ink); background: #fff; }

.code-box {
  display: flex; gap: 6px; align-items: center;
  padding: 6px 8px; border-radius: 12px;
  background: rgba(255, 255, 255, .78); border: 1px solid var(--line-soft);
}
.code-input {
  flex: 1; min-width: 0; padding: 4px 8px; border-radius: 8px;
  border: 1px solid var(--line-soft); font: 600 11px/1.2 var(--mono); color: var(--ink);
  background: #fff;
}

.custom-tabs {
  display: flex; flex-wrap: wrap; gap: 6px;
  padding-bottom: 8px; border-bottom: 1px dashed var(--line-soft);
}
.tab-btn {
  padding: 6px 13px; border-radius: 999px; border: 1px solid var(--line-soft);
  background: rgba(255, 255, 255, .62); color: var(--ink2);
  font-size: 12px; font-weight: 800; letter-spacing: .02em;
  transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
}
.tab-btn:hover:not(.active) { border-color: var(--ink); background: #fff; }
.tab-btn.active { background: var(--ink); border-color: var(--ink); color: var(--lime); }

.tab-body { display: flex; flex-direction: column; gap: 8px; min-height: 205px; padding: 2px 0; }
.tab-tip { margin: 4px 0 0; font-size: 11.5px; color: var(--muted); line-height: 1.5; }
.tryon-side .hint { margin: 0; font-size: 11px; }

.look-row { display: flex; align-items: center; gap: 10px; min-height: 28px; }
.look-row.align-top { align-items: flex-start; }
.look-label { flex: none; width: 38px; font: 700 10.5px/1 var(--mono); letter-spacing: .04em; color: var(--muted); }
.look-dots { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; }
.look-dot {
  width: 24px; height: 24px; padding: 0; border-radius: 50%;
  border: 2px solid #fffdf8; box-shadow: 0 0 0 1px rgba(22, 24, 28, .18), 0 1px 3px rgba(22, 24, 28, .14);
  display: inline-flex; align-items: center; justify-content: center;
  font: 700 9.5px/1 var(--mono); color: var(--ink2); cursor: pointer;
  transition: transform 140ms var(--ease-out), box-shadow 140ms ease;
}
.look-dot.auto { background: #f2ece0; }
.look-dot.skin { width: 26px; height: 26px; }
.look-dot.square { border-radius: 7px; }
.look-dot.custom-picker {
  position: relative; overflow: hidden;
  background: conic-gradient(#f05b5b, #f2c14e, #45b36b, #3d8bfd, #a864fd, #f05b5b);
}
.look-dot.custom-picker input[type='color'] {
  position: absolute; inset: -4px; width: 34px; height: 34px; opacity: 0; cursor: pointer; border: 0; padding: 0;
}
.look-dot:hover { transform: translateY(-1px); }
.look-dot.active { box-shadow: 0 0 0 2px var(--ink), 0 0 0 4px var(--lime); transform: translateY(-1px); }

.look-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.look-chip {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 5px 10px; border-radius: 999px; border: 1px solid var(--line-soft); background: var(--card);
  color: var(--ink2); font-size: 11.5px; font-weight: 700; white-space: nowrap;
  transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
}
.chip-swatch { width: 10px; height: 10px; border-radius: 50%; border: 1px solid rgba(0, 0, 0, .14); }
.look-chip:hover { border-color: var(--line); background: #fff; }
.look-chip.active { background: var(--ink); border-color: var(--ink); color: var(--lime); }

.tryon-accessories { display: flex; flex-wrap: wrap; gap: 6px; }
.accessory-btn {
  display: inline-flex; align-items: center; gap: 5px; padding: 5px 9px; border-radius: 999px;
  border: 1px solid var(--line); background: var(--card); color: var(--ink2);
  font-size: 11.5px; font-weight: 700; transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
}
.accessory-btn span { font: 700 9px/1 var(--mono); color: var(--faint); }
.accessory-btn.active { background: var(--ink); border-color: var(--ink); color: var(--lime); }
.accessory-btn.active span { color: rgba(242, 193, 78, .78); }
@media (hover: hover) and (pointer: fine) {
  .accessory-btn:not(.active):hover { border-color: var(--ink); background: #fff; }
}

.preset-bar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
  padding-top: 8px; border-top: 1px dashed var(--line-soft);
}
.preset-slot { display: inline-flex; gap: 3px; align-items: center; }

@media (max-width: 720px) {
  .guest-intro { display: none; }
  .guest-cta { margin: 6px 0 !important; }
  .tryon-grid { grid-template-columns: 1fr; gap: 10px; padding: 10px; }
  .preview-col { max-width: 240px; margin: 0 auto; width: 100%; }
  .custom-tabs { flex-wrap: nowrap; overflow-x: auto; gap: 5px; }
  .tab-btn { flex: 1 0 auto; padding: 5px 10px; font-size: 11.5px; text-align: center; }
  .title-actions { margin-left: 0; }
  .look-label { width: 34px; }
}
</style>
