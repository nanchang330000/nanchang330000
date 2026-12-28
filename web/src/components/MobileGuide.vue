<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useSessionStore } from '../stores/session';
import { attributionLabel } from '../game/attribution';
import MiniMap from './MiniMap.vue';
import { stationDisplayName } from '../game/mapModel';

const emit = defineEmits<{ (e: 'continue'): void; (e: 'open-panel', panel: string): void }>();
const store = useSessionStore();
const viewportW = ref(typeof window !== 'undefined' ? window.innerWidth : 390);
const mapSize = computed(() => Math.max(240, Math.min(380, viewportW.value - 64)));
const category = ref('landmark');
const selectedId = ref<string | null>(null);

interface GuidePOI { id: string; name: string; kind: string; kindLabel: string; text: string; pos: { x: number; z: number } }

const cats = [
  { id: 'landmark', label: '地标' },
  { id: 'street', label: '街区' },
  { id: 'food', label: '美食' },
  { id: 'metro', label: '地铁' },
  { id: 'market', label: '夜市' },
  { id: 'cruise', label: '游船' },
  { id: 'fishing', label: '夜钓' },
  { id: 'riddle', label: '灯谜' },
  { id: 'bridge', label: '过江通道' },
];

const home = computed(() => store.content?.apartments[0]?.spawn ?? { x: 0, z: 0 });

const allPois = computed<GuidePOI[]>(() => {
  const c = store.content;
  if (!c) return [];
  const list: GuidePOI[] = [];
  for (const l of c.landmarks) list.push({ id: l.id, name: l.name, kind: 'landmark', kindLabel: '地标', text: l.poi_text, pos: l.pos });
  for (const s of c.streets) list.push({ id: s.id, name: s.name, kind: 'street', kindLabel: '街区', text: s.intro, pos: s.pos });
  for (const f of c.foods) list.push({ id: f.id, name: f.name, kind: 'food', kindLabel: '美食', text: f.intro, pos: f.pos });
  for (const st of c.metro.stations) list.push({ id: st.id, name: stationDisplayName(st.name), kind: 'metro', kindLabel: '地铁', text: st.intro, pos: st.pos });
  for (const m of c.night_markets ?? []) list.push({ id: m.id, name: m.name, kind: 'market', kindLabel: '夜市', text: m.intro, pos: m.pos });
  for (const cr of c.cruises ?? []) {
    for (const d of cr.docks) list.push({ id: d.id, name: d.name, kind: 'cruise', kindLabel: '游船', text: `${cr.name} · ${cr.intro}`, pos: d.pos });
  }
  for (const sp of c.fishing_spots ?? []) list.push({ id: sp.id, name: sp.name, kind: 'fishing', kindLabel: '夜钓', text: sp.intro, pos: sp.pos });
  for (const rs of c.riddle_spots ?? []) list.push({ id: rs.id, name: rs.name, kind: 'riddle', kindLabel: '灯谜', text: rs.intro, pos: rs.pos });
  for (const b of c.crossings) list.push({
    id: b.id, name: b.name, kind: 'bridge', kindLabel: '过江通道', text: '经过即可盖印章（已开放的首版通道）',
    pos: { x: (b.trigger.x1 + b.trigger.x2) / 2, z: (b.trigger.z1 + b.trigger.z2) / 2 },
  });
  return list;
});

const pois = computed(() => allPois.value.filter((p) => p.kind === category.value));
const selected = computed(() => allPois.value.find((p) => p.id === selectedId.value) ?? null);

function distText(p: { pos: { x: number; z: number } }): string {
  const d = Math.hypot(p.pos.x - home.value.x, p.pos.z - home.value.z);
  return d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
}

watch(category, () => {
  selectedId.value = pois.value[0]?.id ?? null;
}, { immediate: true });

function onResize(): void { viewportW.value = window.innerWidth; }
onMounted(() => window.addEventListener('resize', onResize));
onBeforeUnmount(() => window.removeEventListener('resize', onResize));
</script>

<template>
  <div class="mobile-guide">
    <header class="mg-head">
      <div class="brand-lockup">
        <span class="brand-seal">昌</span>
        <div>
          <div class="brand-cn">网上南昌</div>
          <div class="brand-en">NANCHANG ONLINE</div>
        </div>
      </div>
      <button class="mg-account" type="button" @click="emit('open-panel', store.isLoggedIn ? 'resident' : 'auth')">{{ store.isLoggedIn ? '居民证' : '注册 / 登录' }}</button>
    </header>
    <div class="mg-hero">
      <h1>一座可以进去过日子的南昌</h1>
      <p>不用先注册，游客也能直接进 3D 城市逛。</p>
    </div>

    <section class="mg-enter" aria-label="进入游戏">
      <div class="mg-enter-head">
        <span class="chip gold">游客可直接进入</span>
        <span class="mg-enter-meta">3D 逛城 · 无需注册</span>
      </div>
      <h2>直接进南昌逛一逛</h2>
      <p>手机触控摇杆移动，划屏转视角。想保存居民证、印章和探索进度，进入后再注册也可以。</p>
      <button class="mg-enter-btn" type="button" @click="emit('continue')">
        <span>进入游戏</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
      </button>
    </section>

    <section class="card mg-map-card">
      <div v-if="store.manifest && store.content" class="mg-map-wrap">
        <MiniMap :manifest="store.manifest" :content="store.content"
                 :player="{ x: home.x, z: home.z, yaw: 0 }" :waypoint="selected?.pos ?? null" :size="mapSize" />
        <span class="compass">N</span>
      </div>
      <div v-if="selected" class="mg-selected">
        <div class="row between">
          <span class="chip">{{ selected.kindLabel }}</span>
          <span class="hint mono">距公寓 {{ distText(selected) }}</span>
        </div>
        <h2>{{ selected.name }}</h2>
        <p>{{ selected.text }}</p>
      </div>
    </section>

    <section class="mg-quick">
      <button class="btn ghost" @click="emit('open-panel', 'passport')">十桥护照</button>
      <button class="btn ghost" @click="emit('open-panel', 'leaderboard')">排行榜</button>
      <button class="btn ghost" @click="emit('open-panel', 'itinerary')">一日线</button>
      <button class="btn ghost" @click="emit('open-panel', 'journal')">洪城手记</button>
    </section>

    <section class="card mg-resident">
      <template v-if="store.isLoggedIn">
        <div class="row between">
          <b>{{ store.nickname }}</b>
          <span class="chip jade">{{ store.titleName }}</span>
        </div>
        <div class="kv" style="margin-top: 8px">
          <span class="k">居民号</span><span class="mono">{{ store.residentNo }}</span>
          <span class="k">印章</span><span>{{ store.stamps.length }} / 6 枚</span>
          <span class="k">洪城币</span><span class="mono">{{ store.balance }} HCC</span>
        </div>
      </template>
      <template v-else>
        <div class="mg-guest">
          <span class="mg-guest-seal">游</span>
          <div>
            <b>游客模式就能玩</b>
            <p class="hint">注册只用于保存居民证、印章和进度，可以晚点再说。</p>
          </div>
        </div>
        <button class="btn sm ghost" @click="emit('open-panel', 'auth')">注册 / 登录（可选）</button>
      </template>
    </section>

    <section class="mg-pois">
      <div class="tabs">
        <button v-for="c in cats" :key="c.id" :class="{ active: category === c.id }" @click="category = c.id">{{ c.label }}</button>
      </div>
      <div class="list">
        <button v-for="p in pois" :key="p.id" class="list-item" :class="{ done: p.id === selectedId }" @click="selectedId = p.id">
          <span class="mg-poi-main">
            <b>{{ p.name }}</b>
            <small>{{ p.text }}</small>
          </span>
          <span class="mono mg-poi-dist">{{ distText(p) }}</span>
        </button>
      </div>
    </section>

    <p class="hint mg-attr">{{ attributionLabel(store.content) }}</p>
  </div>
</template>
