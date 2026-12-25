<script setup lang="ts">
import { NAV_GROUPS } from '../composables/useNav';
import { useOverview } from '../composables/useOverview';

defineProps<{ tab: string }>();

const emit = defineEmits<{
  (e: 'select', id: string): void;
  (e: 'logout'): void;
}>();

function selectTab(id: string): void { emit('select', id); }
function doLogout(): void { emit('logout'); }

const { overview, overviewUnresolved } = useOverview();
</script>

<template>
  <aside class="sidebar">
    <button class="side-brand" type="button" @click="selectTab('overview')">
      <span class="side-seal">昌</span>
      <span class="side-brand-text"><strong>网上南昌</strong><small>城主后台 · ADMIN</small></span>
    </button>

    <nav class="side-nav" role="tablist" aria-label="后台功能">
      <template v-for="group in NAV_GROUPS" :key="group.label">
        <div class="nav-group">{{ group.label }}</div>
        <button
          v-for="item in group.items"
          :key="item.id"
          type="button"
          role="tab"
          :aria-selected="tab === item.id"
          class="nav-item"
          :class="{ active: tab === item.id }"
          @click="selectTab(item.id)"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="item.icon" /></svg>
          <span class="nav-label">{{ item.label }}</span>
          <span v-if="item.id === 'reports' && overviewUnresolved" class="nav-badge warn">{{ overviewUnresolved }}</span>
          <span v-else-if="item.id === 'creator' && overview.pendingCreator" class="nav-badge">{{ overview.pendingCreator }}</span>
        </button>
      </template>
    </nav>

    <div class="side-foot">
      <div class="admin-chip">
        <span class="avatar">城</span>
        <div><b>城主</b><small>admin · 在线</small></div>
      </div>
      <button class="logout-btn" type="button" @click="doLogout">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 5H5v14h5M15 8l4 4-4 4M9 12h10" /></svg>
        退出
      </button>
    </div>
  </aside>
</template>
