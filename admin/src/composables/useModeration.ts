import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type RecentChatMessage } from '../api';
import { errMsg } from './useFormat';
import { loadFlags } from './useFlags';

const moderationWordsText = ref('');
const moderationWordCount = ref(0);
const savingModerationWords = ref(false);
const recentChat = ref<RecentChatMessage[]>([]);
const recentChatMax = ref(200);

async function loadModerationWords(): Promise<void> {
  const res = await adminApi.moderationWords();
  moderationWordsText.value = res.words.join('\n');
  moderationWordCount.value = res.words.length;
}

async function loadRecentChat(): Promise<void> {
  const res = await adminApi.recentChat(100);
  recentChat.value = res.messages;
  recentChatMax.value = res.max;
}

async function loadModeration(): Promise<void> {
  const results = await Promise.allSettled([loadModerationWords(), loadRecentChat(), loadFlags()]);
  for (const r of results) {
    if (r.status === 'rejected') ElMessage.error(errMsg(r.reason));
  }
}

async function saveModerationWords(): Promise<void> {
  if (savingModerationWords.value) return;
  const words = moderationWordsText.value.split(/\r?\n/).map((w) => w.trim()).filter((w) => w.length > 0);
  if (!words.length) { ElMessage.warning('至少保留 1 个敏感词'); return; }
  if (words.length > 200) { ElMessage.warning('敏感词最多 200 个'); return; }
  savingModerationWords.value = true;
  try {
    const res = await adminApi.saveModerationWords(words);
    moderationWordsText.value = res.words.join('\n');
    moderationWordCount.value = res.words.length;
    ElMessage.success(`敏感词库已热更新（${res.words.length} 个）`);
  } catch (e) {
    ElMessage.error(errMsg(e));
  } finally {
    savingModerationWords.value = false;
  }
}

async function muteFromChat(msg: RecentChatMessage, hours: number): Promise<void> {
  try {
    await adminApi.sanction(msg.from, {
      type: 'mute',
      reason: '聊天巡查禁言',
      note: String(msg.body || '').slice(0, 50),
      expires_at: new Date(Date.now() + hours * 3600 * 1000).toISOString(),
    });
    ElMessage.success(`已禁言 ${msg.nickname || '该居民'} ${hours} 小时`);
    await loadRecentChat();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

/** 内容安全页（敏感词库 + 聊天巡查）状态与动作 */
export function useModeration() {
  return {
    moderationWordsText,
    moderationWordCount,
    savingModerationWords,
    recentChat,
    recentChatMax,
    loadModerationWords,
    loadRecentChat,
    loadModeration,
    saveModerationWords,
    muteFromChat,
  };
}
