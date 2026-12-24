<script setup lang="ts">
import { computed, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import { DEFAULT_ACCENT, DEFAULT_PRIMARY } from '../game/avatar';
import {
  GENDER_OPTIONS, HAIR_COLOR_OPTIONS, HAIR_STYLE_OPTIONS, HEAD_SHAPE_OPTIONS, HEIGHT_OPTIONS,
  PANTS_OPTIONS, SKIN_OPTIONS, normalizeAppearance, type AvatarAppearance,
} from '../game/appearance';
import AvatarPreview from './AvatarPreview.vue';
import { exportSharePng, renderShareCard, shareFileName, type ShareData, type ShareTemplate } from '../share/cards';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void; (e: 'open-panel', panel: string): void }>();
const signName = ref('南昌游客');
const exporting = ref('');
const checking = ref(false);

const uniformList = computed(() => store.content?.uniforms ?? []);
const activeUniform = computed(() => uniformList.value.find((u) => u.id === store.activeUniformId) ?? null);
const activeChecked = computed(() => !!activeUniform.value && store.alumniCheckins.includes(activeUniform.value.id));
const checkinReward = computed(() => store.content?.economy.alumni_checkin_reward ?? 0);
const registeredAt = computed(() => store.profile?.resident.created_at ?? new Date().toISOString());

const ACCESSORY_OPTIONS = [
  { id: 'hat', label: '棒球帽' },
  { id: 'glasses', label: '墨镜' },
  { id: 'pack', label: '双肩包' },
  { id: 'mask', label: '口罩' },
  { id: 'headphones', label: '耳机' },
  { id: 'scarf', label: '围巾' },
];
const previewPalette = computed(() => activeUniform.value?.palette ?? [DEFAULT_PRIMARY, DEFAULT_ACCENT]);
const previewPattern = computed(() => activeUniform.value?.pattern ?? 'band');
const appearance = computed(() => store.appearance);

function hasAccessory(id: string): boolean {
  return store.accessories.includes(id);
}

function toggleAccessory(id: string): void {
  store.updateSave((s) => {
    const next = new Set(s.inventory.accessories ?? ['pack']);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    s.inventory.accessories = [...next];
  });
}

function setAppearance(key: keyof AvatarAppearance, id: string): void {
  store.updateSave((s) => {
    s.appearance = { ...normalizeAppearance(s.appearance), [key]: id };
  });
}

function randomLook(): void {
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
  const uniforms = uniformList.value;
  const nextUniform = Math.random() < 0.22 || !uniforms.length ? null : pick(uniforms).id;
  const accessories = ACCESSORY_OPTIONS.map((a) => a.id).filter(() => Math.random() < 0.34);
  if (!accessories.length) accessories.push('pack');
  store.updateSave((s) => {
    s.inventory.active_uniform = nextUniform;
    s.inventory.accessories = accessories;
    s.appearance = {
      skin: pick(SKIN_OPTIONS).id,
      hairStyle: pick(HAIR_STYLE_OPTIONS).id,
      hairColor: pick(HAIR_COLOR_OPTIONS).id,
      pants: pick(PANTS_OPTIONS).id,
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
    attribution: c.attribution.osm,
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
  store.updateSave((s) => { s.inventory.active_uniform = id; });
}

async function doLogout(): Promise<void> {
  await store.logout();
  emit('close');
}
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
        <p>你正在以游客身份逛南昌。注册后可云存档、领取 15 位居民号、导出居民证，并看到同屏的其他居民。游客进度会在注册时合并。</p>
        <div class="row" style="margin: 12px 0">
          <button class="btn gold" @click="emit('open-panel', 'auth')">注册 / 登录领居民证</button>
        </div>
      </template>

      <h3>校服与形象（{{ uniformList.length }} 所高校）</h3>
      <div class="tryon-grid">
        <AvatarPreview
          :primary="previewPalette[0] || DEFAULT_PRIMARY"
          :accent="previewPalette[1] || DEFAULT_ACCENT"
          :pattern="previewPattern"
          :accessories="store.accessories"
          :appearance="appearance"
        />
        <div class="tryon-side">
          <div class="tryon-title">
            <b>{{ activeUniform ? activeUniform.school_name : '便装 · 南昌游客' }}</b>
            <span class="chip" :class="activeUniform ? 'jade' : ''">{{ activeUniform ? '校服' : '便装' }}</span>
            <button type="button" class="random-btn" @click="randomLook">随机搭配</button>
          </div>
          <div class="look-row">
            <span class="look-label">肤色</span>
            <div class="look-dots">
              <button v-for="o in SKIN_OPTIONS" :key="o.id" type="button" class="look-dot skin" :class="{ active: appearance.skin === o.id }" :style="{ background: o.color }" :title="o.label" :aria-label="'肤色 ' + o.label" @click="setAppearance('skin', o.id)" />
            </div>
          </div>
          <div class="look-row">
            <span class="look-label">发型</span>
            <div class="look-chips">
              <button v-for="o in HAIR_STYLE_OPTIONS" :key="o.id" type="button" class="look-chip" :class="{ active: appearance.hairStyle === o.id }" :aria-pressed="appearance.hairStyle === o.id" @click="setAppearance('hairStyle', o.id)">{{ o.label }}</button>
            </div>
          </div>
          <div class="look-row">
            <span class="look-label">发色</span>
            <div class="look-dots">
              <button v-for="o in HAIR_COLOR_OPTIONS" :key="o.id" type="button" class="look-dot" :class="{ active: appearance.hairColor === o.id }" :style="{ background: o.color }" :title="o.label" :aria-label="'发色 ' + o.label" @click="setAppearance('hairColor', o.id)" />
            </div>
          </div>
          <div class="look-row">
            <span class="look-label">头型</span>
            <div class="look-chips">
              <button v-for="o in HEAD_SHAPE_OPTIONS" :key="o.id" type="button" class="look-chip" :class="{ active: appearance.headShape === o.id }" :aria-pressed="appearance.headShape === o.id" @click="setAppearance('headShape', o.id)">{{ o.label }}</button>
            </div>
          </div>
          <div class="look-row">
            <span class="look-label">性别</span>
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
            <span class="look-label">裤装</span>
            <div class="look-dots">
              <button v-for="o in PANTS_OPTIONS" :key="o.id" type="button" class="look-dot square" :class="{ active: appearance.pants === o.id }" :style="{ background: o.color }" :title="o.label" :aria-label="'裤装 ' + o.label" @click="setAppearance('pants', o.id)" />
            </div>
          </div>
          <div class="look-row">
            <span class="look-label">配饰</span>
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
                {{ a.label }}<span>{{ hasAccessory(a.id) ? '已佩戴' : '试戴' }}</span>
              </button>
            </div>
          </div>
          <p class="hint">选校服、换发型与配饰会立即生效，并同步到城市里的角色与存档。</p>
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
        <button class="btn gold" :disabled="exporting !== ''" @click="exportCard('share_resident_card')">导出居民证 PNG</button>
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
.panel.card.resident-panel { width: min(920px, 100%); }
.tryon-grid {
  display: grid;
  grid-template-columns: 208px minmax(0, 1fr);
  gap: 16px;
  align-items: stretch;
  margin-bottom: 14px;
  padding: 12px;
  border-radius: 18px;
  background: linear-gradient(180deg, #fbf7ec, #f5efe0);
  border: 1px solid var(--line-soft);
}
.tryon-side { min-width: 0; display: flex; flex-direction: column; gap: 5px; justify-content: center; }
.tryon-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.tryon-title b { font-family: var(--serif); font-size: 18px; font-weight: 900; color: var(--ink); }
.random-btn {
  margin-left: auto; padding: 5px 10px; border-radius: 999px; border: 1px solid var(--line);
  background: var(--card); color: var(--ink2); font-size: 11px; font-weight: 700;
  transition: border-color 150ms ease, background-color 150ms ease;
}
.random-btn:hover { border-color: var(--ink); background: #fff; }
.tryon-side .hint { margin: 2px 0 0; font-size: 11.5px; }
.look-row { display: flex; align-items: center; gap: 9px; min-height: 26px; }
.look-label { flex: none; width: 30px; font: 700 10.5px/1 var(--mono); letter-spacing: .06em; color: var(--muted); }
.look-dots { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; }
.look-dot {
  width: 24px; height: 24px; padding: 0; border-radius: 50%;
  border: 2px solid #fffdf8; box-shadow: 0 0 0 1px rgba(22, 24, 28, .18), 0 1px 3px rgba(22, 24, 28, .14);
  transition: transform 140ms var(--ease-out), box-shadow 140ms ease;
}
.look-dot.skin { width: 26px; height: 26px; }
.look-dot.square { border-radius: 7px; }
.look-dot:hover { transform: translateY(-1px); }
.look-dot.active { box-shadow: 0 0 0 2px var(--ink), 0 0 0 4px var(--lime); transform: translateY(-1px); }
.look-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.look-chip {
  padding: 4px 8px; border-radius: 999px; border: 1px solid var(--line-soft); background: var(--card);
  color: var(--ink2); font-size: 11px; font-weight: 700; white-space: nowrap;
  transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
}
.look-chip:hover { border-color: var(--line); background: #fff; }
.look-chip.active { background: var(--ink); border-color: var(--ink); color: var(--lime); }
.tryon-accessories { display: flex; flex-wrap: wrap; gap: 5px; }
.accessory-btn {
  display: inline-flex; align-items: center; gap: 5px; padding: 5px 8px; border-radius: 999px;
  border: 1px solid var(--line); background: var(--card); color: var(--ink2);
  font-size: 11px; font-weight: 700; transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
}
.accessory-btn span { font: 700 9px/1 var(--mono); color: var(--faint); }
.accessory-btn.active { background: var(--ink); border-color: var(--ink); color: var(--lime); }
.accessory-btn.active span { color: rgba(242, 193, 78, .72); }
@media (hover: hover) and (pointer: fine) {
  .accessory-btn:not(.active):hover { border-color: var(--ink); background: #fff; }
}
@media (max-width: 640px) {
  .tryon-grid { grid-template-columns: 1fr; gap: 12px; }
  .tryon-grid > :first-child { max-width: 220px; margin: 0 auto; }
  .look-label { width: 28px; }
}
</style>
