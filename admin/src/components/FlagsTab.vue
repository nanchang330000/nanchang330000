<script setup lang="ts">
import { useFlags } from '../composables/useFlags';

const { flagEntries, toggleFlag } = useFlags();
</script>

<template>
  <section class="view">
    <div class="flag-grid">
      <div v-for="f in flagEntries" :key="f.key" class="flag-card panel-card" :class="[f.tone, { on: f.value }]">
        <div class="flag-top">
          <div>
            <span class="flag-tone">{{ f.value ? 'ACTIVE' : 'PAUSED' }}</span>
            <h3>{{ f.title }}</h3>
            <p>{{ f.desc }}</p>
          </div>
          <el-switch :model-value="f.value" @change="(v: boolean | string | number) => toggleFlag(f.key, !!v)" />
        </div>
        <div class="flag-foot"><code>{{ f.key }}</code><span>{{ f.value ? '已开启 · 客户端 60 秒内同步' : '已关闭' }}</span></div>
      </div>
    </div>
    <p class="hint-line">修改后客户端在下一次拉取 <code>/api/v1/meta</code> 时生效（60 秒内）。</p>
  </section>
</template>
