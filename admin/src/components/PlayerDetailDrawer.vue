<script setup lang="ts">
import { usePlayers } from '../composables/usePlayers';
import { SANCTION_LABEL, dayText, fmt, initialOf, netAsset, questLabel, titleLabel } from '../composables/useFormat';

const { detail, playerDrawerOpen, sanctionForm, totalLedger, submitSanction, liftSanction, rollbackTo } = usePlayers();
</script>

<template>
  <el-drawer v-model="playerDrawerOpen" :with-header="false" size="720px" class="player-drawer" append-to-body>
    <div v-if="detail" class="drawer-body">
      <div class="drawer-head">
        <div class="user-hero">
          <span class="avatar lg">{{ initialOf(detail.profile.resident.nickname) }}</span>
          <div>
            <span class="drawer-kicker">RESIDENT PROFILE · 居民档案</span>
            <h2>{{ detail.profile.resident.nickname }}</h2>
            <p class="mono">{{ detail.profile.resident.resident_no }} · @{{ detail.profile.account.username }}</p>
          </div>
        </div>
        <div class="drawer-head-actions">
          <span class="status-badge" :class="detail.profile.account.status === 'active' ? 'good' : 'bad'">{{ detail.profile.account.status === 'active' ? '正常' : '已封禁' }}</span>
          <button class="icon-close" type="button" @click="playerDrawerOpen = false">×</button>
        </div>
      </div>

      <div class="drawer-stats">
        <div><span>洪城币</span><b>{{ detail.profile.wallet.balance }}</b></div>
        <div><span>印章</span><b>{{ detail.profile.stamps.length }} / 6</b></div>
        <div><span>称号</span><b>{{ titleLabel(detail.profile.resident.title_id) }}</b></div>
        <div><span>任务</span><b>{{ detail.profile.quests.length }} 项</b></div>
        <div><span>注册</span><b>{{ dayText(detail.profile.account.created_at) }}</b></div>
      </div>
      <p class="drawer-quests">已完成任务：{{ detail.profile.quests.length ? detail.profile.quests.map(questLabel).join('、') : '暂无' }}</p>

      <section class="drawer-section">
        <div class="section-title"><h3>处置记录与新增处置</h3><span>{{ detail.sanctions.length }} 条记录</span></div>
        <div v-if="detail.sanctions.length" class="sanction-list">
          <div v-for="s in detail.sanctions" :key="s.id" class="sanction-row">
            <span class="soft-tag" :class="s.type === 'ban' ? 'coral' : 'gold'">{{ SANCTION_LABEL[s.type] || s.type }}</span>
            <div><b>{{ s.reason }}</b><small>{{ s.note || '无备注' }} · {{ fmt(s.created_at) }}</small></div>
            <span v-if="s.lifted_at" class="status-badge muted">已解除</span>
            <el-button v-else size="small" @click="liftSanction(s)">解除</el-button>
          </div>
        </div>
        <div v-else class="empty-inline">暂无处置记录</div>
        <div class="sanction-form">
          <el-select v-model="sanctionForm.type" style="width: 110px"><el-option label="警告" value="warn" /><el-option label="禁言" value="mute" /><el-option label="封禁" value="ban" /></el-select>
          <el-input v-model="sanctionForm.reason" placeholder="原因（必填）" style="width: 170px" />
          <el-input v-model="sanctionForm.note" placeholder="备注" style="width: 150px" />
          <el-button size="small" type="danger" @click="submitSanction">执行处置</el-button>
        </div>
      </section>

      <div class="drawer-two">
        <section class="drawer-section">
          <div class="section-title"><h3>存档版本</h3><span>流水与印章不随回滚变化</span></div>
          <div v-if="detail.revisions.length" class="revision-list">
            <div v-for="r in detail.revisions" :key="r.revision" class="revision-row">
              <div><b class="mono">revision {{ r.revision }}</b><small>{{ fmt(r.created_at) }}</small></div>
              <el-button size="small" @click="rollbackTo(r.revision)">回滚</el-button>
            </div>
          </div>
          <div v-else class="empty-inline">暂无版本</div>
        </section>
        <section class="drawer-section">
          <div class="section-title"><h3>最近流水</h3><span>{{ totalLedger }} 条</span></div>
          <div v-if="detail.ledger.length" class="ledger-list">
            <div v-for="(l, idx) in detail.ledger.slice(0, 8)" :key="idx" class="ledger-row">
              <b class="mono" :class="l.delta >= 0 ? 'plus' : 'minus'">{{ netAsset(l.delta) }}</b>
              <div><span>{{ l.reason }}</span><small>{{ fmt(l.created_at) }}</small></div>
              <span class="mono muted">余 {{ l.balance_after }}</span>
            </div>
          </div>
          <div v-else class="empty-inline">暂无流水</div>
        </section>
      </div>
    </div>
  </el-drawer>
</template>
