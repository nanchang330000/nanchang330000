<script setup lang="ts">
import { computed } from 'vue';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void; (e: 'guide', id: string): void; (e: 'open-panel', panel: string): void }>();
const quests = computed(() => [...(store.content?.quests ?? [])].sort((a, b) => a.order - b.order));
const doneCount = computed(() => quests.value.filter((q) => store.quests.includes(q.id)).length);
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card narrow">
      <div class="panel-head">
        <div>
          <h2>新手任务</h2>
          <div class="sub">已完成 {{ doneCount }} / {{ quests.length }} · 按 J 打开</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>
      <div class="list">
        <div v-for="q in quests" :key="q.id" class="list-item" :class="{ done: store.quests.includes(q.id) }">
          <div>
            <div style="font-weight: 800">{{ store.quests.includes(q.id) ? '✓ ' : '' }}{{ q.title }}</div>
            <div class="muted" style="font-size: 12px">{{ q.description }}</div>
          </div>
          <span class="row" style="gap: 6px; flex: none">
            <span class="chip gold">+{{ q.reward }} 洪城币</span>
            <button v-if="!store.quests.includes(q.id)" class="btn ghost sm" @click="emit('guide', q.id)">{{ q.id === 'q_downstairs' ? '提示' : '带路' }}</button>
          </span>
        </div>
      </div>
      <div class="row between wrap" style="margin-top: 12px; gap: 8px">
        <span class="hint" style="flex: 1; min-width: 200px">点「带路」会在街面升起金色光柱并在小地图标记目标；靠近过早摊、地铁站、滕王阁、夜钓台与绳金塔灯谜台按 E 体验。</span>
        <button class="btn ghost sm" @click="emit('open-panel', 'itinerary')">查看南昌一日线</button>
      </div>
    </div>
  </div>
</template>
