<script setup lang="ts">
import { REPORT_STATUSES, useReports } from '../composables/useReports';
import { actionLabel, fmt, initialOf, reasonLabel } from '../composables/useFormat';

const { reports, reportStatus, setReportStatus, openResolve } = useReports();
</script>

<template>
  <section class="view">
    <div class="panel-card">
      <div class="card-head wrap">
        <div class="pill-tabs">
          <button v-for="s in REPORT_STATUSES" :key="s.key" type="button" :class="{ active: reportStatus === s.key }" @click="setReportStatus(s.key)">{{ s.label }}</button>
        </div>
        <span class="count-note">当前显示 <b>{{ reports.length }}</b> 条</span>
      </div>
      <div v-if="reports.length" class="table-wrap">
        <el-table :data="reports" class="soft-table">
          <el-table-column label="被举报居民" min-width="190">
            <template #default="{ row }">
              <div class="user-cell">
                <span class="avatar sm coral">{{ initialOf(row.target?.nickname) }}</span>
                <div><b>{{ row.target?.nickname }}</b><small class="mono">{{ row.target?.resident_no }}</small></div>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="举报人" min-width="170">
            <template #default="{ row }">
              <div class="user-cell small">
                <span class="avatar sm">{{ initialOf(row.reporter?.nickname) }}</span>
                <div><b>{{ row.reporter?.nickname }}</b><small class="mono">{{ row.reporter?.resident_no }}</small></div>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="原因与说明" min-width="240">
            <template #default="{ row }">
              <div class="reason-cell">
                <span class="soft-tag coral">{{ reasonLabel(row.reason) }}</span>
                <span>{{ row.detail || '未填写补充说明' }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="110">
            <template #default="{ row }">
              <span class="status-badge" :class="row.status === 'resolved' ? 'good' : row.status === 'reviewing' ? 'info' : 'warn'">
                {{ row.status === 'resolved' ? '已处理' : row.status === 'reviewing' ? '处理中' : '待处理' }}
              </span>
            </template>
          </el-table-column>
          <el-table-column label="提交时间" width="170">
            <template #default="{ row }"><span class="time-text">{{ fmt(row.created_at) }}</span></template>
          </el-table-column>
          <el-table-column label="操作" width="110" align="right">
            <template #default="{ row }">
              <el-button v-if="row.status !== 'resolved'" size="small" type="primary" @click="openResolve(row)">处理</el-button>
              <span v-else class="action-done">{{ actionLabel(row.action || 'none') }}</span>
            </template>
          </el-table-column>
        </el-table>
      </div>
      <div v-else class="empty-state">
        <div class="empty-mark">宁</div>
        <b>这个筛选下没有举报</b>
        <span>切换状态查看历史举报，或稍后再来看看。</span>
      </div>
    </div>
  </section>
</template>
