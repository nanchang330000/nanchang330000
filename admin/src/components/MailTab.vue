<script setup lang="ts">
import { useMails } from '../composables/useMails';
import { fmt } from '../composables/useFormat';

const { mailForm, mails, sendMail } = useMails();
</script>

<template>
  <section class="view split-grid wide-left">
    <div class="panel-card">
      <div class="card-head"><div><h3>写一封城主来信</h3><p>可附洪城币，居民在 HUD 信箱中领取</p></div></div>
      <div class="form-stack">
        <div class="field"><label>标题 <small>≤ 40 字</small></label><el-input v-model="mailForm.title" placeholder="标题（≤40 字）" maxlength="40" show-word-limit /></div>
        <div class="field"><label>正文 <small>≤ 500 字</small></label><el-input v-model="mailForm.body" type="textarea" :rows="5" placeholder="正文（≤500 字）" maxlength="500" show-word-limit /></div>
        <div class="form-row">
          <div class="field" style="width: 150px; flex: none"><label>洪城币附件</label><el-input-number v-model="mailForm.coins" :min="0" :max="1000" style="width: 100%" /></div>
          <div class="field grow"><label>收件居民 <small>留空发给全体</small></label><el-input v-model="mailForm.recipient_id" placeholder="居民号或 UUID（留空全体）" /></div>
        </div>
        <button class="btn-primary" type="button" @click="sendMail">寄出邮件</button>
      </div>
    </div>
    <div class="panel-card">
      <div class="card-head"><div><h3>已寄出邮件</h3><p>共 {{ mails.length }} 封</p></div></div>
      <div v-if="mails.length" class="stack-list mail-list">
        <div v-for="m in mails" :key="m.id" class="record-card">
          <div class="record-head"><b>{{ m.title }}</b><span class="soft-tag" :class="m.coins > 0 ? 'gold' : 'muted'">{{ m.coins > 0 ? '随信 ' + m.coins + ' 洪城币' : '无附件' }}</span></div>
          <p>{{ m.body }}</p>
          <div class="record-foot">
            <span>收件：{{ m.recipient_id ? (m.recipient_nickname || m.recipient_id) : '全体居民' }}</span>
            <span>已领/已读 {{ m.claimed_count }}</span>
            <span>{{ fmt(m.created_at) }}</span>
          </div>
        </div>
      </div>
      <div v-else class="empty-state small"><div class="empty-mark">信</div><b>还没有寄出邮件</b><span>在左侧写下第一封城主来信。</span></div>
    </div>
  </section>
</template>
