<script setup lang="ts">
import { usePlayers } from '../composables/usePlayers';
import { fmt, initialOf } from '../composables/useFormat';

const { players, playerQ, loadPlayers, viewPlayer } = usePlayers();
</script>

<template>
  <section class="view">
    <div class="panel-card">
      <div class="search-row">
        <el-input v-model="playerQ" placeholder="居民号 / 昵称 / 用户名" clearable class="search-input" @keyup.enter="loadPlayers">
          <template #prefix>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="16" height="16"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          </template>
        </el-input>
        <el-button type="primary" @click="loadPlayers">搜索玩家</el-button>
        <span class="count-note">显示最近 <b>{{ players.length }}</b> 位</span>
      </div>
      <div v-if="players.length" class="table-wrap">
        <el-table :data="players" class="soft-table" @row-click="viewPlayer">
          <el-table-column label="居民" min-width="210">
            <template #default="{ row }">
              <div class="user-cell">
                <span class="avatar sm jade">{{ initialOf(row.nickname) }}</span>
                <div><b>{{ row.nickname }}</b><small class="mono">@{{ row.username }}</small></div>
              </div>
            </template>
          </el-table-column>
          <el-table-column prop="resident_no" label="居民号" width="160">
            <template #default="{ row }"><span class="mono muted">{{ row.resident_no }}</span></template>
          </el-table-column>
          <el-table-column label="状态" width="100">
            <template #default="{ row }">
              <span class="status-badge" :class="row.status === 'active' ? 'good' : 'bad'">{{ row.status === 'active' ? '正常' : '已封禁' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="洪城币" width="110" align="right">
            <template #default="{ row }"><span class="mono strong">{{ row.balance }}</span></template>
          </el-table-column>
          <el-table-column label="注册时间" width="160">
            <template #default="{ row }"><span class="time-text">{{ fmt(row.created_at) }}</span></template>
          </el-table-column>
          <el-table-column label="" width="110" align="right">
            <template #default="{ row }"><el-button size="small" @click.stop="viewPlayer(row)">查看档案</el-button></template>
          </el-table-column>
        </el-table>
      </div>
      <div v-else class="empty-state">
        <div class="empty-mark">空</div>
        <b>没有匹配的居民</b>
        <span>换个居民号、昵称或用户名再试试。</span>
      </div>
    </div>
  </section>
</template>
