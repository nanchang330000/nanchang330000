<script setup lang="ts">
import { computed, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import { exportSharePng, renderShareCard, shareFileName, type ShareData, type ShareTemplate } from '../share/cards';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void; (e: 'open-panel', panel: string): void }>();
const signName = ref('南昌游客');
const exporting = ref('');

const uniformList = computed(() => store.content?.uniforms ?? []);
const registeredAt = computed(() => store.profile?.resident.created_at ?? new Date().toISOString());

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
    <div class="panel card">
      <div class="panel-head">
        <div>
          <h2>洪城居民证</h2>
          <div class="sub">{{ store.isLoggedIn ? '已领证 · 按 C 打开' : '游客模式 · 注册后领取居民号' }}</div>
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
        </div>
      </template>
      <template v-else>
        <p>你正在以游客身份逛南昌。注册后可云存档、领取 15 位居民号、导出居民证，并看到同屏的其他居民。游客进度会在注册时合并。</p>
        <div class="row" style="margin: 12px 0">
          <button class="btn coral" @click="emit('open-panel', 'auth')">注册 / 登录领居民证</button>
        </div>
      </template>

      <h3>校服外观</h3>
      <div class="swatches">
        <button class="swatch" :class="{ active: !store.activeUniformId }" @click="pickUniform(null)">便装</button>
        <button v-for="u in uniformList" :key="u.id" class="swatch" :class="{ active: store.activeUniformId === u.id }" @click="pickUniform(u.id)">
          <span :style="{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: u.palette[0], marginRight: '5px' }"></span>{{ u.school_name }}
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
