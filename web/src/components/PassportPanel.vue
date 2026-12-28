<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import { attributionCardLines } from '../game/attribution';
import { exportSharePng, renderShareCard, shareFileName, type ShareData } from '../share/cards';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void; (e: 'open-panel', panel: string): void }>();
const mvpStamps = computed(() => (store.content?.stamps ?? []).filter((s) => s.unlocked_in_mvp));
const ownedCount = computed(() => mvpStamps.value.filter((s) => store.stamps.includes(s.id)).length);
const passBusy = ref('');
const passError = ref('');
const exporting = ref(false);
const passes = computed(() => store.passData?.passes ?? []);

async function loadPasses(): Promise<void> {
  passError.value = '';
  try { await store.loadPasses(); } catch (e) { passError.value = e instanceof Error ? e.message : '套票加载失败'; }
}

async function buyPass(id: string): Promise<void> {
  if (passBusy.value) return;
  passBusy.value = 'buy:' + id;
  passError.value = '';
  try {
    const res = await store.purchasePass(id);
    store.toast(res.duplicate ? '这套票已经拥有过了' : `套票已入手，获得 ${res.coupons_added.length} 张商户券`, res.duplicate ? 'info' : 'success');
  } catch (e) {
    passError.value = e instanceof Error ? e.message : '购买失败';
  } finally { passBusy.value = ''; }
}

async function redeemCoupon(id: string): Promise<void> {
  if (passBusy.value) return;
  passBusy.value = 'coupon:' + id;
  passError.value = '';
  try {
    const res = await store.claimCoupon(id);
    store.toast(`商户券已兑换 +${res.reward} 洪城币`, 'success');
  } catch (e) {
    passError.value = e instanceof Error ? e.message : '兑换失败';
  } finally { passBusy.value = ''; }
}

onMounted(() => { void loadPasses(); });

function stampNote(id: string): string {
  const s = store.content?.stamps.find((x) => x.id === id);
  if (!s) return '';
  if (!s.unlocked_in_mvp) return '公测开放';
  return store.stamps.includes(id) ? s.description : '未盖章 · ' + s.description;
}

async function exportPassport(): Promise<void> {
  if (exporting.value) return;
  if (!store.isLoggedIn) {
    store.toast('注册后才能导出十桥护照', 'warn');
    emit('open-panel', 'auth');
    return;
  }
  exporting.value = true;
  try {
    const c = store.content!;
    const data: ShareData = {
      template: 'share_passport_page',
      nickname: store.nickname,
      residentNo: store.residentNo,
      titleName: store.titleName,
      registeredAt: store.profile?.resident.created_at ?? '',
      stamps: store.stamps,
      stampDefs: c.stamps.map((s) => ({ id: s.id, name: s.name, description: s.description, unlocked_in_mvp: s.unlocked_in_mvp })),
      attribution: attributionCardLines(c).join('\n'),
    };
    const canvas = renderShareCard(data);
    await exportSharePng(canvas, shareFileName('share_passport_page', store.residentNo));
    store.track('share_export', { template: 'share_passport_page', since_boot_ms: Math.round(performance.now()) });
    store.toast('护照盖章页已导出 PNG', 'success');
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '导出失败，请稍后再试', 'warn');
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card wide">
      <div class="panel-head">
        <div>
          <h2>十桥护照</h2>
          <div class="sub">已盖印章 {{ ownedCount }} / 6 · 走过一座桥，留下一个章{{ store.touchUi ? '' : ' · 按 P 打开' }}</div>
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
        <button class="btn gold" :disabled="exporting" @click="exportPassport">{{ exporting ? '导出中…' : '导出护照盖章页 PNG' }}</button>
      </div>

      <h3 class="pass-h">文旅套票与商户券</h3>
      <p class="hint" style="margin-top: 0">用洪城币购买数字文旅套票，随票附赠商户券；每张券可在对应商户兑换一次洪城币补贴。无真实支付。</p>
      <p v-if="passError" class="error-text">{{ passError }}</p>
      <div v-if="!store.isLoggedIn" class="hint" style="padding: 10px 0 4px">
        登录后可以购买套票与兑换商户券。
        <button class="btn ghost sm" style="margin-left: 8px" @click="emit('open-panel', 'auth')">注册 / 登录</button>
      </div>
      <div v-else-if="passes.length === 0" class="hint" style="padding: 10px 0 4px">正在拉取套票…</div>
      <div v-else class="pass-grid">
        <div v-for="tp in passes" :key="tp.id" class="pass-card card" :class="{ owned: tp.owned }">
          <div class="pass-head">
            <b>{{ tp.name }}</b>
            <span class="chip gold">{{ tp.price }} 洪城币</span>
          </div>
          <p class="pass-intro">{{ tp.intro }}</p>
          <ul class="pass-coupons">
            <li v-for="cp in tp.coupons" :key="cp.id">
              <div>
                <b>{{ cp.name }}</b>
                <small>{{ cp.merchant }} · 可兑 {{ cp.reward }} 洪城币</small>
              </div>
              <span v-if="cp.claimed" class="pass-state done">已兑换</span>
              <button v-else-if="cp.owned" class="btn gold sm" :disabled="passBusy === 'coupon:' + cp.id" @click="redeemCoupon(cp.id)">{{ passBusy === 'coupon:' + cp.id ? '兑换中…' : '兑换' }}</button>
              <span v-else class="pass-state">购票后获得</span>
            </li>
          </ul>
          <div class="pass-foot">
            <span v-if="tp.owned" class="pass-state done">已拥有</span>
            <button v-else class="btn" :disabled="passBusy === 'buy:' + tp.id" @click="buyPass(tp.id)">{{ passBusy === 'buy:' + tp.id ? '购买中…' : '购买套票' }}</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pass-h { margin: 22px 0 6px; font-size: 15px; }
.pass-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 10px; }
.pass-card { padding: 14px; border-radius: 14px; box-shadow: none; }
.pass-card.owned { border-color: rgba(15, 122, 106, .45); background: #fbfffc; }
.pass-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pass-head b { font-family: var(--serif); font-size: 17px; }
.pass-intro { margin: 6px 0 8px; font-size: 12.5px; line-height: 1.6; color: var(--muted); }
.pass-coupons { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.pass-coupons li { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 9px; border-radius: 10px; background: var(--card-soft); border: 1px solid var(--line-soft); }
.pass-coupons b { display: block; font-size: 12.5px; }
.pass-coupons small { color: var(--muted); font-size: 11px; }
.pass-state { font-size: 11px; color: var(--faint); white-space: nowrap; }
.pass-state.done { color: var(--jade); font-weight: 700; }
.pass-foot { display: flex; justify-content: flex-end; margin-top: 10px; }
@media (max-width: 720px) { .pass-grid { grid-template-columns: 1fr; } }
</style>
