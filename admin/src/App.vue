<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { adminApi } from './api';
import AdminSidebar from './components/AdminSidebar.vue';
import AnnouncementsTab from './components/AnnouncementsTab.vue';
import CreatorTab from './components/CreatorTab.vue';
import ErrorsTab from './components/ErrorsTab.vue';
import FlagsTab from './components/FlagsTab.vue';
import GatesTab from './components/GatesTab.vue';
import InvitesTab from './components/InvitesTab.vue';
import LoginScreen from './components/LoginScreen.vue';
import MailTab from './components/MailTab.vue';
import ModerationTab from './components/ModerationTab.vue';
import OverviewTab from './components/OverviewTab.vue';
import PlayerDetailDrawer from './components/PlayerDetailDrawer.vue';
import PlayersTab from './components/PlayersTab.vue';
import ReportsTab from './components/ReportsTab.vue';
import ResolveReportDialog from './components/ResolveReportDialog.vue';
import SeasonsTab from './components/SeasonsTab.vue';
import WorldTab from './components/WorldTab.vue';
import { NAV_ITEMS } from './composables/useNav';
import { useAuth } from './composables/useAuth';
import { errMsg } from './composables/useFormat';
import { useOverview } from './composables/useOverview';
import { useReports } from './composables/useReports';
import { usePlayers } from './composables/usePlayers';
import { useFlags } from './composables/useFlags';
import { useAnnouncements } from './composables/useAnnouncements';
import { useErrors } from './composables/useErrors';
import { useInvites } from './composables/useInvites';
import { useGates } from './composables/useGates';
import { useWorld } from './composables/useWorld';
import { useMails } from './composables/useMails';
import { useSeasons } from './composables/useSeasons';
import { useCreator } from './composables/useCreator';
import { useModeration } from './composables/useModeration';

const { loggedIn, checking, loginForm, loginError, loginBusy } = useAuth();
const { loadOverview } = useOverview();
const { loadReports } = useReports();
const { loadPlayers, detail, playerDrawerOpen } = usePlayers();
const { loadFlags } = useFlags();
const { loadAnnouncements } = useAnnouncements();
const { loadErrors } = useErrors();
const { loadInvites } = useInvites();
const { loadGates } = useGates();
const { loadOps, loadWorld } = useWorld();
const { loadMails } = useMails();
const { loadSeasons } = useSeasons();
const { loadCreator } = useCreator();
const { loadModeration } = useModeration();

const tab = ref('overview');
const pageLoading = ref(false);

const currentPage = computed(() => NAV_ITEMS.find((x) => x.id === tab.value) ?? NAV_ITEMS[0]);
const todayText = computed(() => {
  const d = new Date();
  const date = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(d);
  const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }).format(d);
  return `${date} · ${time} CST`;
});

const TAB_LOADERS: Record<string, () => Promise<void>> = {
  overview: loadOverview,
  reports: loadReports,
  players: loadPlayers,
  flags: loadFlags,
  announcements: loadAnnouncements,
  errors: loadErrors,
  invites: async () => { await Promise.all([loadInvites(), loadFlags()]); },
  gates: loadGates,
  world: async () => { await Promise.all([loadOps(), loadWorld()]); },
  mail: loadMails,
  seasons: loadSeasons,
  creator: loadCreator,
  moderation: loadModeration,
};

async function refreshTab(): Promise<void> {
  pageLoading.value = true;
  try {
    const loader = TAB_LOADERS[tab.value];
    if (loader) await loader();
  } finally {
    pageLoading.value = false;
  }
}

async function selectTab(id: string): Promise<void> {
  if (tab.value === id) return;
  tab.value = id;
  playerDrawerOpen.value = false;
  await refreshTab();
}

async function doLogin(): Promise<void> {
  if (loginBusy.value) return;
  loginBusy.value = true;
  loginError.value = '';
  try {
    await adminApi.login(loginForm.username.trim(), loginForm.password);
    loggedIn.value = true;
    loginForm.password = '';
    tab.value = 'overview';
    await refreshTab();
  } catch (e) {
    loginError.value = errMsg(e);
  } finally {
    loginBusy.value = false;
  }
}

async function doLogout(): Promise<void> {
  try { await adminApi.logout(); } catch { /* ignore */ }
  loggedIn.value = false;
  detail.value = null;
  playerDrawerOpen.value = false;
}

onMounted(async () => {
  try {
    await adminApi.flags();
    loggedIn.value = true;
    await refreshTab();
  } catch {
    loggedIn.value = false;
  } finally {
    checking.value = false;
  }
});
</script>

<template>
  <div v-if="checking" class="boot-screen">
    <div class="boot-seal">昌</div>
    <div class="boot-title">正在核对城主会话</div>
    <div class="boot-sub">NANCHANG ONLINE · ADMIN</div>
  </div>

  <LoginScreen v-else-if="!loggedIn" @submit="doLogin" />

  <div v-else class="admin-layout">
    <AdminSidebar :tab="tab" @select="selectTab" @logout="doLogout" />

    <div class="workspace">
      <header class="topbar">
        <div class="crumb">
          <span>网上南昌</span><i>/</i><span>城主后台</span><i>/</i><b>{{ currentPage.label }}</b>
        </div>
        <div class="top-actions">
          <span class="live-pill"><i></i> 修改即时生效</span>
          <button class="ghost-btn" type="button" :class="{ spinning: pageLoading }" @click="refreshTab()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6" /></svg>
            刷新
          </button>
        </div>
      </header>

      <main class="page">
        <div class="page-head">
          <div>
            <div class="page-kicker">{{ currentPage.kicker }}</div>
            <h1>{{ currentPage.label }}</h1>
            <p>{{ currentPage.desc }}</p>
          </div>
          <div class="page-date">{{ todayText }}</div>
        </div>

        <!-- ============ 运营总览 ============ -->
        <OverviewTab v-if="tab === 'overview'" @select="selectTab" />
        <!-- ============ 举报队列 ============ -->
        <ReportsTab v-else-if="tab === 'reports'" />
        <!-- ============ 玩家管理 ============ -->
        <PlayersTab v-else-if="tab === 'players'" />
        <!-- ============ 特性开关 ============ -->
        <FlagsTab v-else-if="tab === 'flags'" />
        <!-- ============ 公告 ============ -->
        <AnnouncementsTab v-else-if="tab === 'announcements'" />
        <!-- ============ 错误上报 ============ -->
        <ErrorsTab v-else-if="tab === 'errors'" />
        <!-- ============ 邀请码 ============ -->
        <InvitesTab v-else-if="tab === 'invites'" @select="selectTab" />
        <!-- ============ 世界导演 ============ -->
        <WorldTab v-else-if="tab === 'world'" />
        <!-- ============ 邮件 ============ -->
        <MailTab v-else-if="tab === 'mail'" />
        <!-- ============ 赛季 ============ -->
        <SeasonsTab v-else-if="tab === 'seasons'" />
        <!-- ============ 创作审核 ============ -->
        <CreatorTab v-else-if="tab === 'creator'" />
        <!-- ============ 内容安全 ============ -->
        <ModerationTab v-else-if="tab === 'moderation'" :loading="pageLoading" />
        <!-- ============ Gate 指标 ============ -->
        <GatesTab v-else-if="tab === 'gates'" />
      </main>
    </div>

    <!-- Player detail drawer -->
    <PlayerDetailDrawer />

    <ResolveReportDialog />
  </div>
</template>
