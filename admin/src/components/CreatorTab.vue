<script setup lang="ts">
import { CREATOR_STATUSES, useCreator } from '../composables/useCreator';
import { creatorIsPending, creatorKind, creatorState, fmt, initialOf, payloadText } from '../composables/useFormat';

const { creatorStatus, creatorSubs, creatorNotes, setCreatorStatus, reviewCreator } = useCreator();
</script>

<template>
  <section class="view">
    <div class="panel-card">
      <div class="card-head wrap">
        <div class="pill-tabs">
          <button v-for="s in CREATOR_STATUSES" :key="s.key" type="button" :class="{ active: creatorStatus === s.key }" @click="setCreatorStatus(s.key)">{{ s.label }}</button>
        </div>
        <span class="count-note">当前显示 <b>{{ creatorSubs.length }}</b> 条</span>
      </div>
      <div v-if="creatorSubs.length" class="creator-list">
        <div v-for="s in creatorSubs" :key="s.id" class="creator-card">
          <div class="creator-head">
            <div class="creator-title">
              <span class="soft-tag" :class="creatorKind(s.kind).tone">{{ creatorKind(s.kind).label }}</span>
              <b>{{ s.title }}</b>
              <span class="status-badge" :class="s.status === 'approved' ? 'good' : s.status === 'rejected' ? 'bad' : 'warn'">{{ creatorState(s.status) }}</span>
            </div>
            <span class="time-text">{{ fmt(s.created_at) }}</span>
          </div>
          <p class="creator-payload">{{ payloadText(s.payload) }}</p>
          <div class="creator-foot">
            <div class="user-cell small">
              <span class="avatar sm">{{ initialOf(s.author?.nickname) }}</span>
              <div><b>{{ s.author?.nickname }}</b><small class="mono">{{ s.author?.resident_no }}</small></div>
            </div>
            <div v-if="creatorIsPending(s.status)" class="review-actions">
              <el-input v-model="creatorNotes[s.id]" placeholder="审核备注（可选）" size="small" style="width: 200px" />
              <el-button size="small" type="primary" @click="reviewCreator(s, true)">通过 +20</el-button>
              <el-button size="small" @click="reviewCreator(s, false)">驳回</el-button>
            </div>
            <span v-else-if="s.review_note" class="review-note">审核备注：{{ s.review_note }}</span>
          </div>
        </div>
      </div>
      <div v-else class="empty-state"><div class="empty-mark">创</div><b>没有对应的投稿</b><span>切换状态筛选查看其他投稿。</span></div>
    </div>
  </section>
</template>
