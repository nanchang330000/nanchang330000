<script setup lang="ts">
import { useAnnouncements } from '../composables/useAnnouncements';
import { fmt } from '../composables/useFormat';

const { announcements, annForm, createAnnouncement, deactivateAnnouncement } = useAnnouncements();
</script>

<template>
  <section class="view split-grid">
    <div class="panel-card">
      <div class="card-head"><div><h3>发布新公告</h3><p>会显示在所有在线居民的 HUD 顶部</p></div></div>
      <div class="form-stack">
        <div class="field"><label>标题 <small>≤ 30 字</small></label><el-input v-model="annForm.title" placeholder="标题（≤30 字）" maxlength="30" show-word-limit /></div>
        <div class="field"><label>正文 <small>≤ 200 字</small></label><el-input v-model="annForm.body" type="textarea" :rows="4" placeholder="正文（≤200 字）" maxlength="200" show-word-limit /></div>
        <div class="field"><label>展示时长</label>
          <div class="inline-control"><el-input-number v-model="annForm.hours" :min="1" :max="720" /><span class="hint-inline">小时后自动结束</span></div>
        </div>
        <button class="btn-primary" type="button" @click="createAnnouncement">发布公告</button>
      </div>
    </div>
    <div class="panel-card">
      <div class="card-head"><div><h3>公告记录</h3><p>共 {{ announcements.length }} 条</p></div></div>
      <div v-if="announcements.length" class="stack-list">
        <div v-for="a in announcements" :key="a.id" class="record-card" :class="{ faded: !a.active }">
          <div class="record-head">
            <b>{{ a.title }}</b>
            <span class="status-badge" :class="a.active ? 'good' : 'muted'">{{ a.active ? '生效中' : '已下线' }}</span>
          </div>
          <p>{{ a.body }}</p>
          <div class="record-foot">
            <span>结束于 {{ fmt(a.ends_at) }}</span>
            <el-button v-if="a.active" size="small" @click="deactivateAnnouncement(a)">下线</el-button>
          </div>
        </div>
      </div>
      <div v-else class="empty-state small"><div class="empty-mark">告</div><b>还没有公告</b><span>在左侧发布第一条站内公告。</span></div>
    </div>
  </section>
</template>
