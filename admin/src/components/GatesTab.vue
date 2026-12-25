<script setup lang="ts">
import { useGates } from '../composables/useGates';
import { metricStatus, pct, rateStatus } from '../composables/useFormat';

const { gates, questEntries, funnelSteps } = useGates();
</script>

<template>
  <section class="view">
    <template v-if="gates">
      <div class="gate-range">统计区间 <b>{{ gates.from }}</b> 至 <b>{{ gates.to }}</b>（Asia/Shanghai）</div>
      <div class="gate-grid">
        <div class="gate-card panel-card">
          <span class="gate-label">有效注册</span>
          <b class="gate-value">{{ gates.registrations }}</b>
          <span class="gate-target"><i class="dot jade"></i>近 14 天完成注册</span>
        </div>
        <div class="gate-card panel-card">
          <span class="gate-label">首进加载 P50</span>
          <b class="gate-value">{{ gates.load_ms_p50 ? Math.round(gates.load_ms_p50) + ' ms' : '暂无' }}</b>
          <span class="gate-target" :class="metricStatus(gates.load_ms_p50, 8000)"><i class="dot"></i>目标 ≤ 8000 ms</span>
        </div>
        <div class="gate-card panel-card">
          <span class="gate-label">首进加载 P90</span>
          <b class="gate-value">{{ gates.load_ms_p90 ? Math.round(gates.load_ms_p90) + ' ms' : '暂无' }}</b>
          <span class="gate-target" :class="metricStatus(gates.load_ms_p90, 15000)"><i class="dot"></i>目标 ≤ 15000 ms</span>
        </div>
        <div class="gate-card panel-card share">
          <span class="gate-label">分享率</span>
          <b class="gate-value">{{ pct(gates.share_rate) }}</b>
          <div class="share-bar"><i :style="{ width: Math.min(100, Math.round((gates.share_rate || 0) * 100)) + '%' }"></i><em style="left: 20%"></em></div>
          <span class="gate-target" :class="rateStatus(gates.share_rate, 0.2)"><i class="dot"></i>目标 ≥ 20% · {{ gates.sharers }} / {{ gates.boot_players }}</span>
        </div>
        <div class="gate-card panel-card">
          <span class="gate-label">印章发放</span>
          <b class="gate-value">{{ gates.stamps_granted }}</b>
          <span class="gate-target"><i class="dot gold"></i>周期内全部发放次数</span>
        </div>
        <div class="gate-card panel-card">
          <span class="gate-label">过早摊局数</span>
          <b class="gate-value">{{ gates.minigame_rounds }}</b>
          <span class="gate-target"><i class="dot blue"></i>平均分 {{ gates.minigame_avg_score ? gates.minigame_avg_score.toFixed(1) : '暂无' }}</span>
        </div>
        <div class="gate-card panel-card">
          <span class="gate-label">喷泉到场</span>
          <b class="gate-value">{{ gates.fountain_attended }}</b>
          <span class="gate-target"><i class="dot jade"></i>每日 19:30 秋水广场</span>
        </div>
      </div>

      <div class="panel-card funnel-card">
        <div class="card-head"><div><h3>新手转化漏斗</h3><p>统计区间内注册新号 · 首购 P50 {{ gates.funnel?.first_purchase_minutes_p50 != null ? Math.round(gates.funnel.first_purchase_minutes_p50) + ' 分钟' : '暂无' }}（目标 ≤ 30 分钟）</p></div></div>
        <div v-if="funnelSteps.length && gates.funnel?.registered" class="quest-bars">
          <div v-for="step in funnelSteps" :key="step.label" class="quest-row">
            <div class="quest-top"><span>{{ step.label }}</span><b class="mono">{{ step.count }} 人 · {{ pct(step.rate) }}</b></div>
            <div class="quest-track"><i :style="{ width: Math.max(4, Math.round(step.rate * 100)) + '%' }"></i></div>
          </div>
        </div>
        <div v-else class="empty-state small"><div class="empty-mark">漏</div><b>暂无注册转化数据</b><span>有新的有效注册后，这里会显示五段转化率。</span></div>
      </div>

      <div class="overview-grid">
        <div class="panel-card">
          <div class="card-head"><div><h3>次日留存</h3><p>按首次进入日分组</p></div></div>
          <div v-if="gates.retention.length" class="table-wrap">
            <el-table :data="gates.retention" class="soft-table">
              <el-table-column prop="d0" label="首次进入日" width="130" />
              <el-table-column prop="cohort" label="新玩家" width="100" />
              <el-table-column prop="retained_d1" label="次日回来" width="100" />
              <el-table-column label="次日留存"><template #default="{ row }"><span class="mono strong">{{ pct(row.d1_rate) }}</span></template></el-table-column>
            </el-table>
          </div>
          <div v-else class="empty-state small"><div class="empty-mark">留</div><b>暂无 boot_ready 数据</b><span>收到客户端启动埋点后会出现在这里。</span></div>
        </div>
        <div class="panel-card">
          <div class="card-head"><div><h3>任务完成人数</h3><p>按任务统计去重居民数</p></div></div>
          <div v-if="questEntries.length" class="quest-bars">
            <div v-for="q in questEntries" :key="q.id" class="quest-row">
              <div class="quest-top"><span>{{ q.label }}</span><b class="mono">{{ q.count }} 人</b></div>
              <div class="quest-track"><i :style="{ width: Math.max(4, q.pct) + '%' }"></i></div>
            </div>
          </div>
          <div v-else class="empty-state small"><div class="empty-mark">任</div><b>暂无任务数据</b><span>玩家完成任务后会出现在这里。</span></div>
        </div>
      </div>
    </template>
    <div v-else class="panel-card"><div class="empty-state"><div class="empty-mark">···</div><b>正在加载 Gate 指标</b><span>请稍候…</span></div></div>
  </section>
</template>
