<script setup lang="ts">
import { useModeration } from '../composables/useModeration';
import { useFlags } from '../composables/useFlags';
import { chatScopeLabel, fmtCstTime, initialOf, shortId } from '../composables/useFormat';

defineProps<{ loading: boolean }>();

const { flags, toggleFlag } = useFlags();
const {
  moderationWordsText,
  moderationWordCount,
  savingModerationWords,
  recentChat,
  recentChatMax,
  loadRecentChat,
  saveModerationWords,
  muteFromChat,
} = useModeration();
</script>

<template>
  <section class="view">
    <div class="panel-card" style="margin-bottom: 14px">
      <div class="card-head" style="margin-bottom: 0">
        <div>
          <h3>全线聊天开关</h3>
          <p>关闭后全城频道、附近 150 米频道与好友私信将立即全部禁聊（服务端实时拦截，客户端 60 秒内同步状态）。</p>
        </div>
        <div style="display: flex; align-items: center; gap: 10px">
          <span class="soft-tag" :class="flags.chat_enabled !== false ? 'jade' : 'coral'">
            {{ flags.chat_enabled !== false ? '已开启' : '全线禁聊' }}
          </span>
          <el-switch :model-value="flags.chat_enabled !== false" @change="(v: boolean | string | number) => toggleFlag('chat_enabled', !!v)" />
        </div>
      </div>
    </div>
    <div class="split-grid wide-left">
      <div class="panel-card">
        <div class="card-head">
          <div><h3>敏感词库</h3><p>当前生效 <b>{{ moderationWordCount }}</b> 个 · 保存后立即热更新，无需重启</p></div>
        </div>
        <div class="form-stack">
          <div class="field">
            <label>敏感词 <small>每行一个，保存时自动去重并转为小写</small></label>
            <el-input v-model="moderationWordsText" type="textarea" :rows="12" placeholder="每行输入一个敏感词" />
          </div>
          <p class="hint-line">1–200 词，每词最多 30 字；聊天、私信、昵称与举报说明会按当前词库实时校验。</p>
          <button class="btn-primary" type="button" :disabled="savingModerationWords" @click="saveModerationWords">
            {{ savingModerationWords ? '正在保存…' : '保存并热更新' }}
          </button>
        </div>
      </div>

      <div class="panel-card">
        <div class="card-head">
          <div><h3>聊天巡查</h3><p>最近广播的频道消息（最多 {{ recentChatMax }} 条，最新在前）</p></div>
          <el-button size="small" :loading="loading" @click="loadRecentChat">刷新</el-button>
        </div>
        <div v-if="recentChat.length" class="table-wrap">
          <el-table :data="recentChat" class="soft-table">
            <el-table-column label="时间" width="96">
              <template #default="{ row }"><span class="time-text mono">{{ fmtCstTime(row.at) }}</span></template>
            </el-table-column>
            <el-table-column label="频道" width="76">
              <template #default="{ row }">
                <span class="soft-tag" :class="row.scope === 'city' ? 'jade' : 'gold'">{{ chatScopeLabel(row.scope) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="居民" min-width="150">
              <template #default="{ row }">
                <div class="user-cell small">
                  <span class="avatar sm">{{ initialOf(row.nickname) }}</span>
                  <div><b>{{ row.nickname }}</b><small class="mono">{{ shortId(row.from) }}</small></div>
                </div>
              </template>
            </el-table-column>
            <el-table-column prop="body" label="内容" min-width="200" />
            <el-table-column label="操作" width="190" align="right">
              <template #default="{ row }">
                <el-button size="small" type="warning" @click="muteFromChat(row, 1)">禁言 1 小时</el-button>
                <el-button size="small" type="danger" @click="muteFromChat(row, 24)">禁言 24 小时</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
        <div v-else class="empty-state">
          <div class="empty-mark">聊</div>
          <b>暂无频道消息</b>
          <span>居民在城市频道或附近频道发言后会出现在这里。</span>
        </div>
      </div>
    </div>
  </section>
</template>
