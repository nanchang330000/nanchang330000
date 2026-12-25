<script setup lang="ts">
import { useOverview } from '../composables/useOverview';
import { useFlags } from '../composables/useFlags';
import { fmtShort, initialOf, pct, reasonLabel } from '../composables/useFormat';

const emit = defineEmits<{ (e: 'select', id: string): void }>();
function selectTab(id: string): void { emit('select', id); }

const { overview, overviewUnresolved, overviewActiveInvites, overviewEnabledFlags, overviewErrorTotal } = useOverview();
const { flagLabel } = useFlags();
</script>

<template>
  <section class="view">
    <div class="hero-card">
      <div class="hero-glow"></div>
      <div class="hero-content">
        <span class="hero-kicker">GOOD TO SEE YOU, MAYOR · 今日洪城</span>
        <h2>城主，今天也把洪城照料好。</h2>
        <p>
          当前有 <b>{{ overviewUnresolved }}</b> 条举报待处理，<b>{{ overview.pendingCreator }}</b> 条创作待审核，
          注册邀请码<b>{{ overview.flags.invite_required ? '已开启' : '未开启' }}</b>，
          <b>{{ overviewActiveInvites }}</b> 个可用邀请码正在内测中。
        </p>
        <div class="hero-actions">
          <button class="btn-gold" type="button" @click="selectTab('reports')">查看举报队列</button>
          <button class="btn-ghost-dark" type="button" @click="selectTab('gates')">打开 Gate 指标</button>
        </div>
      </div>
      <div class="hero-mark">昌</div>
    </div>

    <div class="metric-grid">
      <button class="metric-card" type="button" @click="selectTab('reports')">
        <span class="metric-label">待处理举报</span>
        <span class="metric-value">{{ overviewUnresolved }}</span>
        <span class="metric-foot"><i class="dot coral"></i>需要城主裁决</span>
      </button>
      <button class="metric-card" type="button" @click="selectTab('gates')">
        <span class="metric-label">有效注册 · 近 14 天</span>
        <span class="metric-value">{{ overview.gates ? overview.gates.registrations : '—' }}</span>
        <span class="metric-foot"><i class="dot jade"></i>Gate 1 增长口径</span>
      </button>
      <button class="metric-card" type="button" @click="selectTab('gates')">
        <span class="metric-label">首进加载 P50</span>
        <span class="metric-value">{{ overview.gates?.load_ms_p50 ? Math.round(overview.gates.load_ms_p50) + ' ms' : '暂无' }}</span>
        <span class="metric-foot"><i class="dot gold"></i>目标 ≤ 8000 ms</span>
      </button>
      <button class="metric-card" type="button" @click="selectTab('gates')">
        <span class="metric-label">分享率</span>
        <span class="metric-value">{{ overview.gates ? pct(overview.gates.share_rate) : '—' }}</span>
        <span class="metric-foot"><i class="dot blue"></i>目标 ≥ 20%</span>
      </button>
    </div>

    <div class="overview-grid">
      <div class="panel-card">
        <div class="card-head">
          <div><h3>待办 · 最近举报</h3><p>未处理的居民举报会显示在这里</p></div>
          <button class="text-link" type="button" @click="selectTab('reports')">全部举报 →</button>
        </div>
        <div v-if="overview.reports.filter(r => r.status !== 'resolved').length" class="todo-list">
          <div v-for="r in overview.reports.filter(r => r.status !== 'resolved').slice(0, 4)" :key="r.id" class="todo-row">
            <span class="avatar sm coral">{{ initialOf(r.target?.nickname) }}</span>
            <div class="todo-main">
              <b>{{ r.target?.nickname }} <small>被举报 · {{ reasonLabel(r.reason) }}</small></b>
              <span>{{ r.detail || '未填写补充说明' }}</span>
            </div>
            <span class="time-chip">{{ fmtShort(r.created_at) }}</span>
          </div>
        </div>
        <div v-else class="empty-state small">
          <div class="empty-mark">静</div>
          <b>暂无待处理举报</b>
          <span>洪城今天秩序井然。</span>
        </div>
      </div>

      <div class="panel-card">
        <div class="card-head">
          <div><h3>快捷运营</h3><p>常用操作的直达入口</p></div>
        </div>
        <div class="quick-grid">
          <button class="quick-item" type="button" @click="selectTab('announcements')"><span class="quick-icon gold">告</span><span><b>发布公告</b><small>HUD 顶部公告</small></span></button>
          <button class="quick-item" type="button" @click="selectTab('mail')"><span class="quick-icon jade">信</span><span><b>寄出城主邮件</b><small>全体 / 定向 + 洪城币</small></span></button>
          <button class="quick-item" type="button" @click="selectTab('world')"><span class="quick-icon coral">演</span><span><b>世界导演</b><small>烟花 / 全城广播</small></span></button>
          <button class="quick-item" type="button" @click="selectTab('invites')"><span class="quick-icon ink">码</span><span><b>管理邀请码</b><small>内测注册入口</small></span></button>
          <button class="quick-item" type="button" @click="selectTab('seasons')"><span class="quick-icon jade">赛</span><span><b>赛季</b><small>开启校园联赛</small></span></button>
          <button class="quick-item" type="button" @click="selectTab('creator')"><span class="quick-icon gold">创</span><span><b>创作审核</b><small>路线 / 店铺 / 校服</small></span></button>
        </div>
      </div>
    </div>

    <div class="overview-grid">
      <div class="panel-card">
        <div class="card-head">
          <div><h3>城市开关</h3><p>当前生效的特性开关</p></div>
          <button class="text-link" type="button" @click="selectTab('flags')">管理开关 →</button>
        </div>
        <div class="status-grid">
          <div v-for="entry in Object.entries(overview.flags).slice(0, 6)" :key="entry[0]" class="status-row" :class="{ off: !entry[1] }">
            <i></i>
            <span>{{ flagLabel(entry[0]) }}</span>
            <b>{{ entry[1] ? '已开启' : '已关闭' }}</b>
          </div>
        </div>
      </div>
      <div class="panel-card">
        <div class="card-head">
          <div><h3>系统脉搏</h3><p>错误聚合与运行状态</p></div>
          <button class="text-link" type="button" @click="selectTab('errors')">错误上报 →</button>
        </div>
        <div class="pulse-grid">
          <div class="pulse-cell"><span>错误种类</span><b>{{ overview.errors.length }}</b></div>
          <div class="pulse-cell"><span>近 7 天错误次数</span><b>{{ overviewErrorTotal }}</b></div>
          <div class="pulse-cell"><span>启用开关</span><b>{{ overviewEnabledFlags }}</b></div>
          <div class="pulse-cell"><span>进行中赛季</span><b>{{ overview.seasons.find(s => s.active)?.name || '—' }}</b></div>
        </div>
      </div>
    </div>
  </section>
</template>
