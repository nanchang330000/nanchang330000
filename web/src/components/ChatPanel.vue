<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useSessionStore } from '../stores/session';
import type { ChatScope } from '../game/presence';

const props = defineProps<{ connected: boolean }>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'open-panel', panel: string): void;
  (e: 'send', scope: ChatScope, body: string): void;
}>();

const store = useSessionStore();
const activeScope = ref<ChatScope>('city');
const draft = ref('');
const listEl = ref<HTMLElement | null>(null);
const pendingSend = ref<{ scope: ChatScope; normalized: string; baseline: number } | null>(null);
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

const selfId = computed(() => store.profile?.account.id ?? '');
const chatEnabled = computed(() => store.flags.chat_enabled !== false);
const messages = computed(() => store.chatMessages.filter((m) => m.scope === activeScope.value));

function fmt(at: number): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const cst = new Date(d.getTime() + 8 * 3600 * 1000);
  return cst.toISOString().slice(11, 16);
}

function isMine(from: string): boolean {
  return !!selfId.value && from === selfId.value;
}

function scrollToBottom(): void {
  void nextTick(() => {
    if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight;
  });
}

function switchScope(scope: ChatScope): void {
  activeScope.value = scope;
  store.clearChatError();
  scrollToBottom();
}

function normalizeBody(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function clearPendingTimer(): void {
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
}

function ownMatchCount(scope: ChatScope, normalized: string): number {
  if (!selfId.value) return 0;
  return store.chatMessages.filter((m) => m.from === selfId.value && m.scope === scope && normalizeBody(m.body) === normalized).length;
}

function resolvePendingSend(): void {
  const pending = pendingSend.value;
  if (!pending) return;
  if (ownMatchCount(pending.scope, pending.normalized) > pending.baseline) {
    if (normalizeBody(draft.value) === pending.normalized) draft.value = '';
    pendingSend.value = null;
    clearPendingTimer();
  }
}

function submit(): void {
  const trimmed = draft.value.trim();
  if (!trimmed || !store.isLoggedIn || !props.connected || !chatEnabled.value) return;
  const normalized = normalizeBody(trimmed);
  pendingSend.value = { scope: activeScope.value, normalized, baseline: ownMatchCount(activeScope.value, normalized) };
  clearPendingTimer();
  pendingTimer = setTimeout(() => {
    pendingSend.value = null;
    pendingTimer = null;
  }, 8000);
  emit('send', activeScope.value, trimmed);
  store.clearChatError();
  scrollToBottom();
}

watch(() => store.chatMessages.length, () => {
  resolvePendingSend();
  scrollToBottom();
});
watch(() => store.chatError?.at, () => {
  if (store.chatError) {
    pendingSend.value = null;
    clearPendingTimer();
  }
});
onMounted(() => scrollToBottom());
onBeforeUnmount(clearPendingTimer);
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card narrow chat-panel">
      <div class="panel-head">
        <div>
          <h2>城市频道</h2>
          <div class="sub">全城 · 附近 150 米 · 每条最多 80 字</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <template v-if="!store.isLoggedIn">
        <div class="lb-empty">
          <b>登录后才能发言</b>
          <span class="hint">全城与附近频道绑定到居民账号。</span>
          <button class="btn gold sm" @click="emit('open-panel', 'auth')">注册 / 登录</button>
        </div>
      </template>

      <template v-else>
        <div class="chat-tabs" role="tablist" aria-label="聊天频道">
          <button
            class="chat-tab"
            type="button"
            role="tab"
            :class="{ active: activeScope === 'city' }"
            :aria-selected="activeScope === 'city'"
            @click="switchScope('city')"
          >全城</button>
          <button
            class="chat-tab"
            type="button"
            role="tab"
            :class="{ active: activeScope === 'nearby' }"
            :aria-selected="activeScope === 'nearby'"
            @click="switchScope('nearby')"
          >附近</button>
          <span class="hint chat-scope-hint">{{ activeScope === 'city' ? '全城居民都能看到' : '附近 150 米内的居民' }}</span>
        </div>

        <div v-if="store.chatError" class="chat-error" role="alert">
          <span>{{ store.chatError.message || '消息发送失败' }}</span>
          <button class="chat-error-close" type="button" aria-label="关闭提示" @click="store.clearChatError()">×</button>
        </div>

        <div v-if="!chatEnabled" class="chat-error" role="status">
          <span>聊天功能已暂时关闭，当前全线禁聊</span>
        </div>
        <div v-else-if="!connected" class="chat-offline">实时连接未就绪，请稍后再试</div>

        <div ref="listEl" class="chat-box">
          <div v-if="messages.length === 0" class="chat-empty">{{ activeScope === 'city' ? '全城频道还没有消息，先说一句吧。' : '附近 150 米内还没有人说话。' }}</div>
          <div v-for="m in messages" :key="m.id" class="chat-msg" :class="{ mine: isMine(m.from) }">
            <p>{{ m.body }}</p>
            <span class="mono">{{ isMine(m.from) ? '我' : m.nickname }} · {{ fmt(m.at) }}</span>
          </div>
        </div>

        <form class="chat-form" @submit.prevent="submit">
          <input
            v-model="draft"
            maxlength="80"
            :disabled="!connected || !chatEnabled"
            :placeholder="!chatEnabled ? '聊天功能已暂时关闭' : (connected ? (activeScope === 'city' ? '对全城居民说点什么（最多 80 字）' : '对附近 150 米内的居民说点什么（最多 80 字）') : '实时连接未就绪')"
          />
          <button class="btn gold sm" type="submit" :disabled="!connected || !chatEnabled || !draft.trim()">发送</button>
        </form>
      </template>

      <div class="panel-foot">
        <span class="hint">1.5 秒内最多 1 条，每分钟最多 10 条；消息不存档。</span>
        <button class="btn ghost sm" @click="emit('close')">关闭</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.chat-panel { max-width: 520px; }
.chat-tabs { display: flex; align-items: center; gap: 6px; margin-bottom: 10px; }
.chat-tab {
  padding: 6px 14px; border-radius: 999px; border: 1px solid var(--line);
  background: var(--surface); color: var(--ink2); font-weight: 700; font-size: 12.5px;
  transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease;
}
.chat-tab:hover { background: var(--card-soft); color: var(--ink); }
.chat-tab.active { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.chat-scope-hint { margin-left: auto; font-size: 11px; color: var(--muted); }
.chat-error {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  margin-bottom: 8px; padding: 8px 11px; border-radius: 10px;
  background: var(--coral-soft); border: 1px solid var(--coral); color: var(--coral-ink);
  font-size: 12.5px; font-weight: 700;
}
.chat-error-close {
  border: 0; background: transparent; color: inherit; font-size: 16px; line-height: 1; padding: 0 2px; cursor: pointer;
}
.chat-offline { margin-bottom: 8px; font-size: 12px; color: var(--muted); }
.chat-box {
  height: 260px; overflow-y: auto; padding: 10px; border-radius: 12px;
  border: 1px solid var(--line); background: var(--card-soft); display: flex; flex-direction: column; gap: 8px;
}
.chat-empty { margin: auto; font-size: 12.5px; color: var(--muted); }
.chat-msg { max-width: 82%; align-self: flex-start; }
.chat-msg.mine { align-self: flex-end; }
.chat-msg p {
  margin: 0; padding: 8px 11px; border-radius: 12px 12px 12px 4px;
  background: var(--card); border: 1px solid var(--line); font-size: 13.5px; line-height: 1.55; white-space: pre-wrap; word-break: break-word;
}
.chat-msg.mine p { background: var(--jade); border-color: var(--jade); color: #fffdf8; border-radius: 12px 12px 4px 12px; }
.chat-msg span { display: block; margin-top: 2px; font-size: 10px; color: var(--muted); }
.chat-msg.mine span { text-align: right; }
.chat-form { display: flex; gap: 8px; margin-top: 10px; }
.chat-form input {
  flex: 1; min-width: 0; height: 38px; padding: 0 12px; border-radius: var(--r-sm);
  border: 1px solid var(--line); background: var(--surface); font-size: 13.5px;
}
.chat-form input:disabled { opacity: 0.65; }
@media (max-width: 520px) {
  .chat-scope-hint { display: none; }
}
</style>
