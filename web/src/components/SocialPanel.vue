<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { api } from '../api/client';
import type { SocialFriend, SocialMessage, SocialOverview } from '../game/contentTypes';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void; (e: 'open-panel', panel: string): void }>();

const overview = ref<SocialOverview | null>(null);
const loading = ref(false);
const errorText = ref('');
const addNo = ref('');
const adding = ref(false);

const chatFriend = ref<SocialFriend | null>(null);
const messages = ref<SocialMessage[]>([]);
const draft = ref('');
const sending = ref(false);
const chatLoading = ref(false);
const chatBox = ref<HTMLElement | null>(null);
const invitingId = ref('');
let pollTimer: number | undefined;

const friends = computed(() => overview.value?.friends ?? []);
const incoming = computed(() => overview.value?.incoming ?? []);
const outgoing = computed(() => overview.value?.outgoing ?? []);

function errText(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message : fallback;
}

function fmt(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const cst = new Date(d.getTime() + 8 * 3600 * 1000);
  return cst.toISOString().slice(11, 16);
}

async function refreshOverview(silent = false): Promise<void> {
  if (!silent) { loading.value = true; errorText.value = ''; }
  try {
    overview.value = await api.socialOverview();
  } catch (e) {
    if (!silent) errorText.value = errText(e, '社交信息加载失败');
  } finally {
    loading.value = false;
  }
}

async function addFriend(): Promise<void> {
  const rno = addNo.value.trim();
  if (!rno || adding.value) return;
  adding.value = true;
  errorText.value = '';
  try {
    const res = await api.sendFriendRequest(rno);
    addNo.value = '';
    store.toast(res.status === 'accepted' ? '已互为好友' : '好友申请已发送', 'success');
    await refreshOverview();
  } catch (e) {
    errorText.value = errText(e, '添加好友失败');
  } finally {
    adding.value = false;
  }
}

async function respondRequest(id: string, accept: boolean): Promise<void> {
  try {
    await api.respondFriendRequest(id, accept);
    store.toast(accept ? '已添加好友' : '已婉拒申请', 'info');
    await refreshOverview();
  } catch (e) {
    store.toast(errText(e, '操作失败'), 'warn');
  }
}

async function removeFriend(f: SocialFriend): Promise<void> {
  try {
    await api.deleteFriend(f.id);
    if (chatFriend.value?.id === f.id) closeChat();
    store.toast(`已解除与 ${f.nickname} 的好友关系`, 'info');
    await refreshOverview();
  } catch (e) {
    store.toast(errText(e, '解除失败'), 'warn');
  }
}

async function inviteRide(f: SocialFriend): Promise<void> {
  if (invitingId.value) return;
  invitingId.value = f.id;
  try {
    await api.inviteRide(f.id);
    store.toast(`已邀请 ${f.nickname} 同乘，等待对方回应`, 'info');
  } catch (e) {
    store.toast(errText(e, '邀请失败'), 'warn');
  } finally {
    invitingId.value = '';
  }
}

async function scrollChat(): Promise<void> {
  await nextTick();
  if (chatBox.value) chatBox.value.scrollTop = chatBox.value.scrollHeight;
}

async function openChat(f: SocialFriend): Promise<void> {
  chatFriend.value = f;
  messages.value = [];
  chatLoading.value = true;
  try {
    const res = await api.socialMessages(f.id);
    // Ignore stale responses if the user switched/closed chats while loading.
    if (chatFriend.value?.id !== f.id) return;
    messages.value = res.messages;
    await scrollChat();
  } catch (e) {
    if (chatFriend.value?.id === f.id) store.toast(errText(e, '聊天记录加载失败'), 'warn');
  } finally {
    if (chatFriend.value?.id === f.id) chatLoading.value = false;
  }
  await refreshOverview(true);
}

function closeChat(): void {
  chatFriend.value = null;
  messages.value = [];
  draft.value = '';
}

async function pollChat(): Promise<void> {
  const friendId = chatFriend.value?.id;
  if (!friendId || document.hidden) return;
  try {
    const res = await api.socialMessages(friendId);
    if (chatFriend.value?.id !== friendId) return; // switched or closed while polling
    const changed = res.messages.length !== messages.value.length || res.messages.some((m, i) => m.id !== messages.value[i]?.id);
    if (changed) {
      messages.value = res.messages;
      await scrollChat();
    }
  } catch { /* keep last messages */ }
}

async function sendMessage(): Promise<void> {
  const body = draft.value.trim();
  const friend = chatFriend.value;
  if (!body || !friend || sending.value || store.flags.chat_enabled === false) return;
  sending.value = true;
  try {
    const msg = await api.sendSocialMessage(friend.id, body);
    if (chatFriend.value?.id === friend.id) {
      // A poll may already have fetched this message; dedupe by id before appending.
      if (!messages.value.some((m) => m.id === msg.id)) messages.value = [...messages.value, msg];
      if (draft.value.trim() === body) draft.value = '';
      await scrollChat();
    }
  } catch (e) {
    store.toast(errText(e, '发送失败'), 'warn');
  } finally {
    sending.value = false;
  }
}

onMounted(() => {
  if (!store.isLoggedIn) return;
  void refreshOverview();
  pollTimer = window.setInterval(() => {
    if (document.hidden) return;
    void refreshOverview(true);
    void pollChat();
  }, 6000);
});

onBeforeUnmount(() => {
  if (pollTimer) clearInterval(pollTimer);
});
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card narrow social-panel">
      <div class="panel-head">
        <div>
          <h2>街坊社交</h2>
          <div class="sub">好友 · 私信 · 同乘 · 频道{{ store.touchUi ? '' : ' · 按 F 打开' }}</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <template v-if="!store.isLoggedIn">
        <div class="lb-empty">
          <b>登录后才能添加好友</b>
          <span class="hint">好友、私信与同乘绑定到居民账号。</span>
          <button class="btn gold sm" @click="emit('open-panel', 'auth')">注册 / 登录</button>
        </div>
      </template>

      <template v-else-if="chatFriend">
        <div class="chat-head">
          <button class="btn ghost sm" @click="closeChat()">← 返回好友</button>
          <div class="chat-title">
            <b>{{ chatFriend.nickname }}</b>
            <span class="mono">{{ chatFriend.resident_no }}</span>
            <span v-if="chatFriend.online" class="online-dot">在线</span>
          </div>
        </div>
        <div ref="chatBox" class="chat-box">
          <div v-if="chatLoading && messages.length === 0" class="hint" style="text-align: center">正在载入私信…</div>
          <div v-else-if="messages.length === 0" class="chat-empty">还没有聊过，打个招呼吧。</div>
          <div v-for="m in messages" :key="m.id" class="chat-msg" :class="{ mine: m.mine }">
            <p>{{ m.body }}</p>
            <span class="mono">{{ fmt(m.created_at) }}</span>
          </div>
        </div>
        <div v-if="store.flags.chat_enabled === false" class="hint" style="margin-top: 8px; color: var(--coral-ink); font-weight: 700">聊天功能已暂时关闭，当前全线禁聊</div>
        <form class="chat-form" @submit.prevent="sendMessage">
          <input v-model="draft" maxlength="300" :placeholder="store.flags.chat_enabled === false ? '聊天功能已暂时关闭' : '写一句私信（最多 300 字）'" :disabled="sending || store.flags.chat_enabled === false" />
          <button class="btn gold sm" type="submit" :disabled="sending || store.flags.chat_enabled === false || !draft.trim()">{{ sending ? '发送中…' : '发送' }}</button>
        </form>
      </template>

      <template v-else>
        <p v-if="errorText" class="error-text">{{ errorText }}</p>

        <div class="add-friend row">
          <input v-model="addNo" class="social-input" placeholder="输入 15 位居民号添加好友" maxlength="15" @keyup.enter="addFriend" />
          <button class="btn sm" type="button" :disabled="adding || !addNo.trim()" @click="addFriend">{{ adding ? '查找中…' : '加好友' }}</button>
          <button class="btn ghost sm" type="button" :disabled="loading" @click="refreshOverview()">刷新</button>
        </div>

        <div class="channel-entry">
          <div class="channel-who">
            <b>城市频道</b>
            <span class="hint">全城广播 · 附近 150 米实时聊天</span>
          </div>
          <button class="btn gold sm" type="button" @click="emit('open-panel', 'chat')">进入频道</button>
        </div>

        <template v-if="incoming.length">
          <h3 class="social-h">收到的好友申请</h3>
          <div class="social-list">
            <div v-for="r in incoming" :key="r.id" class="social-row card">
              <div class="social-who">
                <b>{{ r.from?.nickname }}</b>
                <span class="mono muted">{{ r.from?.resident_no }}</span>
              </div>
              <div class="row">
                <button class="btn sm" @click="respondRequest(r.id, true)">接受</button>
                <button class="btn ghost sm" @click="respondRequest(r.id, false)">婉拒</button>
              </div>
            </div>
          </div>
        </template>

        <h3 class="social-h">我的好友 · {{ friends.length }} 位</h3>
        <div v-if="loading && !overview" class="hint" style="padding: 18px 0">正在拉取好友列表…</div>
        <div v-else-if="friends.length === 0" class="lb-empty">
          <b>还没有好友</b>
          <span class="hint">向同伴要一个居民号，输入上方就能发出好友申请。</span>
        </div>
        <div v-else class="social-list">
          <div v-for="f in friends" :key="f.id" class="social-row card">
            <div class="social-who">
              <b>{{ f.nickname }}<i v-if="f.online" class="online-dot">在线</i></b>
              <span class="mono muted">{{ f.resident_no }} · {{ f.school_name }}</span>
              <small v-if="f.last_message" class="social-last">{{ f.last_message }}</small>
            </div>
            <div class="row social-actions">
              <button class="btn ghost sm" @click="openChat(f)">私信<span v-if="f.unread" class="unread">{{ f.unread }}</span></button>
              <button class="btn gold sm" :disabled="invitingId === f.id" @click="inviteRide(f)">{{ invitingId === f.id ? '邀请中…' : '邀同乘' }}</button>
              <button class="btn ghost sm" @click="removeFriend(f)">解除</button>
            </div>
          </div>
        </div>

        <template v-if="outgoing.length">
          <h3 class="social-h">等待对方回应</h3>
          <div class="row wrap">
            <span v-for="r in outgoing" :key="r.id" class="chip">已申请 {{ r.to?.nickname }}（{{ r.to?.resident_no }}）</span>
          </div>
        </template>
      </template>

      <div class="panel-foot">
        <span class="hint">同乘邀请 2 分钟内有效；接受后会跟到对方身边，可随时结束。</span>
        <button class="btn ghost sm" @click="emit('close')">关闭</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.social-panel { max-width: 560px; }
.add-friend { margin-bottom: 4px; }
.social-input {
  flex: 1; min-width: 0; height: 36px; padding: 0 11px; border-radius: var(--r-sm);
  border: 1px solid var(--line); background: var(--surface); font-size: 13px;
}
.social-h { margin: 14px 0 6px; font-size: 12.5px; letter-spacing: .05em; color: var(--ink2); }
.social-list { display: flex; flex-direction: column; gap: 8px; max-height: 300px; overflow-y: auto; padding-right: 2px; }
.social-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border-radius: 12px; box-shadow: none; }
.channel-entry {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  margin: 4px 0 12px; padding: 10px 12px; border-radius: 12px;
  border: 1px solid var(--line); background: var(--card-soft);
}
.channel-who { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.channel-who b { font-size: 14px; }
.channel-who .hint { font-size: 11.5px; }
.social-who { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.social-who b { font-size: 14px; display: flex; align-items: center; gap: 7px; }
.social-who .mono { font-size: 11px; color: var(--muted); }
.social-last { color: var(--muted); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 230px; }
.social-actions { flex: none; gap: 5px; }
.online-dot { display: inline-flex; align-items: center; gap: 4px; font-size: 10px; font-weight: 700; color: var(--jade); }
.online-dot::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--jade); }
.unread {
  display: inline-grid; place-items: center; min-width: 16px; height: 16px; margin-left: 5px;
  border-radius: 99px; background: var(--coral); color: #fff; font-size: 10px; padding: 0 4px;
}
.chat-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
.chat-title { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.chat-title b { font-family: var(--serif); font-size: 17px; }
.chat-title .mono { font-size: 11px; color: var(--muted); }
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
@media (max-width: 520px) {
  .social-row { flex-direction: column; align-items: stretch; }
  .social-actions { justify-content: flex-end; flex-wrap: wrap; }
  .social-last { max-width: 100%; }
}
</style>
