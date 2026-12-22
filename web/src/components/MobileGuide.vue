<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useSessionStore } from '../stores/session';
import MiniMap from './MiniMap.vue';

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
  for (const st of c.metro.stations) list.push({ id: st.id, name: st.name + '站', kind: 'metro', kindLabel: '地铁', text: st.intro, pos: st.pos });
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
      <span class="chip gold">手机 2D 导览</span>
    </header>
    <p class="mg-lead">一座可以进去过日子的南昌。手机上先用 2D 地图认认路，到了电脑再进 3D 城市慢慢逛。</p>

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
      <button class="btn gold" @click="emit('open-panel', 'resident')">{{ store.isLoggedIn ? '居民证' : '注册 / 登录' }}</button>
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
        <b>游客模式</b>
        <p class="hint" style="margin: 4px 0 8px">在手机上也能注册领取 15 位居民号，随时查看居民证与十桥护照。</p>
        <button class="btn sm" @click="emit('open-panel', 'auth')">注册 / 登录领居民证</button>
      </template>
    </section>

    <section class="mg-pois">
      <div class="tabs">
        <button v-for="c in cats" :key="c.id" :class="{ active: category === c.id }" @click="category = c.id">{{ c.label }}</button>
      </div>
      <div class="list">
        <button v-for="p in pois" :key="p.id" class="list-item" :class="{ done: p.id === selectedId }" @click="selectedId = p.id">
          <span style="text-align: left">
            <b>{{ p.name }}</b>
            <small class="muted" style="display: block; font-size: 12px; line-height: 1.45">{{ p.text }}</small>
          </span>
          <span class="mono muted" style="flex: none">{{ distText(p) }}</span>
        </button>
      </div>
    </section>

    <section class="card mg-desktop">
      <h3>想在 3D 城市里走一走？</h3>
      <p class="hint">3D 城市按键盘鼠标设计，建议在电脑浏览器打开获得完整体验。也可以在手机上继续加载 3D 场景，但操作与帧率可能不理想。</p>
      <button class="btn ghost sm" @click="emit('continue')">仍要继续 3D</button>
    </section>
    <p class="hint mg-attr">{{ store.content?.attribution.osm }}<br />{{ store.content?.attribution.disclaimer }}</p>
  </div>
</template>
