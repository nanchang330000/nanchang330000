<script setup lang="ts">
import { computed, ref } from 'vue';
import MiniMap from './MiniMap.vue';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
defineProps<{ player: { x: number; z: number; yaw: number }; waypoint?: { x: number; z: number } | null }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'waypoint', target: { x: number; z: number; name: string }): void }>();
const filter = ref('all');

const items = computed(() => {
  const c = store.content;
  if (!c) return [];
  const list: { id: string; name: string; kind: string; text: string; pos: { x: number; z: number } }[] = [];
  if (filter.value === 'all' || filter.value === 'landmark') {
    c.landmarks.forEach((l) => list.push({ id: l.id, name: l.name, kind: '地标', text: l.poi_text, pos: l.pos }));
  }
  if (filter.value === 'all' || filter.value === 'street') {
    c.streets.forEach((l) => list.push({ id: l.id, name: l.name, kind: '街区', text: l.intro, pos: l.pos }));
  }
  if (filter.value === 'all' || filter.value === 'food') {
    c.foods.forEach((l) => list.push({ id: l.id, name: l.name, kind: '美食', text: l.intro, pos: l.pos }));
  }
  if (filter.value === 'all' || filter.value === 'metro') {
    c.metro.stations.forEach((l) => list.push({ id: l.id, name: l.name + '站', kind: '地铁', text: l.intro, pos: l.pos }));
  }
  if (filter.value === 'all' || filter.value === 'bridge') {
    c.crossings.forEach((l) => list.push({ id: l.id, name: l.name, kind: '过江通道', text: '经过即可盖印章（已开放的首版通道）', pos: { x: (l.trigger.x1 + l.trigger.x2) / 2, z: l.trigger.z1 } }));
  }
  if (filter.value === 'all' || filter.value === 'market') {
    (c.night_markets ?? []).forEach((m) => list.push({ id: m.id, name: m.name, kind: '夜市', text: m.intro, pos: m.pos }));
  }
  if (filter.value === 'all' || filter.value === 'cruise') {
    (c.cruises ?? []).forEach((cr) => cr.docks.forEach((d) => list.push({ id: d.id, name: d.name, kind: '游船', text: cr.name + ' · ' + cr.intro, pos: d.pos })));
  }
  const p = { x: 0, z: 0 };
  void p;
  return list;
});
const tabs = [
  { id: 'all', label: '全部' }, { id: 'landmark', label: '地标' }, { id: 'street', label: '街区' },
  { id: 'food', label: '美食' }, { id: 'metro', label: '地铁' }, { id: 'market', label: '夜市' }, { id: 'cruise', label: '游船' }, { id: 'bridge', label: '过江通道' },
];
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card wide">
      <div class="panel-head">
        <div>
          <h2>南昌探索地图</h2>
          <div class="sub">约 8.8 × 7.2 公里核心区 · 点「导航」设为带路目标 · 按 Esc 关闭</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>
      <div class="tabs">
        <button v-for="t in tabs" :key="t.id" :class="{ active: filter === t.id }" @click="filter = t.id">{{ t.label }}</button>
      </div>
      <div v-if="store.manifest && store.content" style="max-width: 640px; margin: 0 auto">
        <MiniMap :manifest="store.manifest" :content="store.content" :player="player" :waypoint="waypoint" :size="640" />
      </div>
      <div class="poi-list">
        <div v-for="it in items" :key="it.id" class="poi-row">
          <span><span class="chip">{{ it.kind }}</span>&nbsp; <b>{{ it.name }}</b> · {{ it.text }}</span>
          <span class="row" style="gap: 8px; flex: none">
            <span class="mono muted">{{ Math.round(it.pos.x) }}, {{ Math.round(it.pos.z) }}</span>
            <button class="btn ghost sm" @click="emit('waypoint', { x: it.pos.x, z: it.pos.z, name: it.name })">导航</button>
          </span>
        </div>
      </div>
    </div>
  </div>
</template>
