<script setup lang="ts">
import { useErrors } from '../composables/useErrors';
import { fmt } from '../composables/useFormat';

const { errors } = useErrors();
</script>

<template>
  <section class="view">
    <div v-if="errors.length" class="error-list">
      <div v-for="(e, idx) in errors" :key="idx" class="error-card panel-card">
        <div class="error-main">
          <div class="error-head">
            <span class="soft-tag coral">错误</span>
            <b>{{ e.message }}</b>
          </div>
          <div class="error-meta">
            <span>构建 <code>{{ e.app_build || '—' }}</code></span>
            <span>出现 <b>{{ e.count }}</b> 次</span>
            <span>最近 {{ fmt(e.last_seen) }}</span>
          </div>
          <details class="stack-details"><summary>查看堆栈</summary><pre>{{ e.stack || '无堆栈信息' }}</pre></details>
        </div>
      </div>
    </div>
    <div v-else class="panel-card"><div class="empty-state"><div class="empty-mark">稳</div><b>最近 7 天没有错误上报</b><span>客户端运行平稳。</span></div></div>
  </section>
</template>
