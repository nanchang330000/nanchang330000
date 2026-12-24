<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void; (e: 'open-panel', panel: string): void }>();
const loading = ref(false);
const errorText = ref('');
const claimingId = ref('');

const mails = computed(() => store.mails);
const pending = computed(() => mails.value.filter((m) => !m.claimed).length);

function fmt(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' CST';
}

async function refresh(): Promise<void> {
  loading.value = true;
  errorText.value = '';
  try {
    await store.loadMails();
  } catch (e) {
    errorText.value = e instanceof Error ? e.message : '信件加载失败';
  } finally {
    loading.value = false;
  }
}

async function claim(mail: { id: string; coins: number }): Promise<void> {
  if (claimingId.value) return;
  claimingId.value = mail.id;
  try {
    const res = await store.claimMail(mail.id);
    if (res.duplicate) store.toast('这封邮件已经领取过了', 'info');
    else if (res.reward > 0) store.toast(`已领取 ${res.reward} 洪城币`, 'success');
    else store.toast('已读', 'info');
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '领取失败', 'warn');
  } finally {
    claimingId.value = '';
  }
}

onMounted(() => {
  if (store.isLoggedIn) void refresh();
});
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card narrow">
      <div class="panel-head">
        <div>
          <h2>信箱</h2>
          <div class="sub">城主来信与随信洪城币{{ store.touchUi ? '' : ' · 按 N 打开' }}</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <template v-if="!store.isLoggedIn">
        <div class="lb-empty">
          <b>登录后查收城主来信</b>
          <span class="hint">邮件与洪城币附件会绑定到你的居民账号。</span>
          <button class="btn gold sm" @click="emit('open-panel', 'auth')">注册 / 登录</button>
        </div>
      </template>

      <template v-else>
        <div class="row between wrap" style="margin-bottom: 10px">
          <span class="hint">共 {{ mails.length }} 封 · 待领 {{ pending }} 封</span>
          <button class="btn ghost sm" :disabled="loading" @click="refresh">{{ loading ? '取信中…' : '刷新' }}</button>
        </div>
        <p v-if="errorText" class="error-text">{{ errorText }}</p>

        <div v-if="loading && mails.length === 0" class="hint" style="padding: 18px 0">正在取信…</div>
        <div v-else-if="mails.length === 0" class="lb-empty">
          <b>信箱空空的</b>
          <span class="hint">城主还没寄信来，晚点再来看看。</span>
        </div>
        <div v-else class="mail-list">
          <article v-for="m in mails" :key="m.id" class="mail-item card" :class="{ unread: !m.claimed }">
            <div class="mail-head">
              <b>{{ m.title }}</b>
              <span class="hint mono">{{ fmt(m.created_at) }}</span>
            </div>
            <p class="mail-body">{{ m.body }}</p>
            <div class="mail-foot">
              <span v-if="m.coins > 0" class="chip gold">随信 {{ m.coins }} 洪城币</span>
              <span v-else class="hint">无附件</span>
              <span v-if="m.claimed" class="mail-claimed mono">{{ m.reward ? `已领取 +${m.reward}` : '已读' }}</span>
              <button v-else class="btn sm" :disabled="claimingId === m.id" @click="claim(m)">
                {{ claimingId === m.id ? '处理中…' : (m.coins > 0 ? '领取' : '标为已读') }}
              </button>
            </div>
          </article>
        </div>
      </template>

      <div class="panel-foot">
        <span class="hint">已读与领取状态与账号绑定，重复领取不会重复发放。</span>
        <button class="btn ghost sm" @click="emit('close')">关闭</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mail-list { display: flex; flex-direction: column; gap: 10px; max-height: min(48vh, 420px); overflow-y: auto; padding-right: 2px; }
.mail-item { padding: 13px 14px; border-radius: 12px; box-shadow: none; }
.mail-item.unread { border-color: rgba(242, 193, 78, .58); background: #fffbf0; }
.mail-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.mail-head b { font-family: var(--serif); font-size: 16px; letter-spacing: .02em; color: var(--ink); }
.mail-body { margin: 8px 0 10px; font-size: 13.5px; line-height: 1.75; color: var(--ink2); white-space: pre-wrap; word-break: break-word; }
.mail-foot { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.mail-foot .mail-claimed { margin-left: auto; font-size: 11px; color: var(--jade); }
.mail-foot .btn { margin-left: auto; }
</style>
