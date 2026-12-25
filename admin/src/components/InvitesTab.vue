<script setup lang="ts">
import { useInvites } from '../composables/useInvites';
import { useFlags } from '../composables/useFlags';
import { fmt, inviteExpired, inviteUsage } from '../composables/useFormat';

const emit = defineEmits<{ (e: 'select', id: string): void }>();
function selectTab(id: string): void { emit('select', id); }

const { invites, inviteForm, copiedCode, pendingInviteCount, createInvite, revokeInvite, copyInvite } = useInvites();
const { flags } = useFlags();
</script>

<template>
  <section class="view">
    <div class="flag-banner panel-card" :class="{ on: flags.invite_required }">
      <div class="flag-banner-dot"></div>
      <div>
        <b>内测邀请码注册：{{ flags.invite_required ? '已开启' : '未开启' }}</b>
        <span>{{ flags.invite_required ? '当前新居民必须填写有效邀请码才能注册。' : '当前注册无需邀请码，所有居民可直接注册。' }}</span>
      </div>
      <button class="text-link" type="button" @click="selectTab('flags')">去特性开关 →</button>
    </div>
    <div class="split-grid">
      <div class="panel-card">
        <div class="card-head"><div><h3>生成邀请码</h3><p>用于内测阶段邀请新居民</p></div></div>
        <div class="form-stack">
          <div class="field"><label>自定义邀请码 <small>留空自动生成</small></label><el-input v-model="inviteForm.code" placeholder="自定义邀请码（留空自动生成）" maxlength="24" /></div>
          <div class="field"><label>最大绑定数</label><el-input-number v-model="inviteForm.max_uses" :min="1" :max="10000" /><span class="hint-inline">个账号可用</span></div>
          <button class="btn-primary" type="button" @click="createInvite">生成邀请码</button>
        </div>
      </div>
      <div class="panel-card">
        <div class="card-head"><div><h3>邀请码列表</h3><p>可用 {{ pendingInviteCount }} 个 · 共 {{ invites.length }} 个</p></div></div>
        <div v-if="invites.length" class="invite-list">
          <div v-for="i in invites" :key="i.code" class="invite-card" :class="{ expired: inviteExpired(i) }">
            <div class="invite-code-row">
              <code>{{ i.code }}</code>
              <button class="copy-btn" type="button" @click="copyInvite(i.code)">{{ copiedCode === i.code ? '已复制' : '复制' }}</button>
              <span class="status-badge" :class="inviteExpired(i) ? 'muted' : 'good'">{{ inviteExpired(i) ? '已失效' : '有效' }}</span>
            </div>
            <div class="invite-progress"><i :style="{ width: inviteUsage(i) + '%' }"></i></div>
            <div class="invite-meta">
              <span>已用 <b>{{ i.used_count }}</b> / {{ i.max_uses }}</span>
              <span>创建于 {{ fmt(i.created_at) }}</span>
              <el-button v-if="i.active" size="small" @click="revokeInvite(i.code)">作废</el-button>
            </div>
          </div>
        </div>
        <div v-else class="empty-state small"><div class="empty-mark">码</div><b>暂无邀请码</b><span>在左侧生成第一个内测邀请码。</span></div>
      </div>
    </div>
  </section>
</template>
