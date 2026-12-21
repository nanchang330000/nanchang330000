<script setup lang="ts">
import { computed } from 'vue';
import { useSessionStore } from '../stores/session';
import { exportSharePng, renderShareCard, shareFileName, type ShareData } from '../share/cards';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void; (e: 'open-panel', panel: string): void }>();
const mvpStamps = computed(() => (store.content?.stamps ?? []).filter((s) => s.unlocked_in_mvp));
const ownedCount = computed(() => mvpStamps.value.filter((s) => store.stamps.includes(s.id)).length);

function stampNote(id: string): string {
  const s = store.content?.stamps.find((x) => x.id === id);
  if (!s) return '';
  if (!s.unlocked_in_mvp) return '公测开放';
  return store.stamps.includes(id) ? s.description : '未盖章 · ' + s.description;
}

async function exportPassport(): Promise<void> {
  if (!store.isLoggedIn) {
    store.toast('注册后才能导出十桥护照', 'warn');
    emit('open-panel', 'auth');
    return;
  }
  const c = store.content!;
  const data: ShareData = {
    template: 'share_passport_page',
    nickname: store.nickname,
    residentNo: store.residentNo,
    titleName: store.titleName,
    registeredAt: store.profile?.resident.created_at ?? '',
    stamps: store.stamps,
    stampDefs: c.stamps.map((s) => ({ id: s.id, name: s.name, description: s.description, unlocked_in_mvp: s.unlocked_in_mvp })),
    attribution: c.attribution.osm,
  };
  const canvas = renderShareCard(data);
  await exportSharePng(canvas, shareFileName('share_passport_page', store.residentNo));
  store.track('share_export', { template: 'share_passport_page', since_boot_ms: Math.round(performance.now()) });
  store.toast('护照盖章页已导出 PNG', 'success');
}
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card wide">
      <div class="panel-head">
        <div>
          <h2>十桥护照</h2>
          <div class="sub">已盖印章 {{ ownedCount }} / 6 · 走过一座桥，留下一个章 · 按 P 打开</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>
      <div class="stamp-grid">
        <div v-for="(s, i) in store.content?.stamps ?? []" :key="s.id" class="stamp"
             :class="{ owned: store.stamps.includes(s.id), locked: !store.stamps.includes(s.id), alt: i % 2 === 1 }">
          <div class="seal">{{ store.stamps.includes(s.id) ? s.name.slice(0, 1) : (s.unlocked_in_mvp ? '章' : '锁') }}</div>
          <div class="name">{{ s.name }}</div>
          <div class="note">{{ stampNote(s.id) }}</div>
        </div>
      </div>
      <div class="row between" style="margin-top: 16px">
        <span class="hint">集齐 6 枚首版印章自动获得“新南昌人”称号。</span>
        <button class="btn gold" @click="exportPassport">导出护照盖章页 PNG</button>
      </div>
    </div>
  </div>
</template>
