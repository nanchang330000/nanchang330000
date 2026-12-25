<script setup lang="ts">
import { useReports } from '../composables/useReports';
import { reasonLabel } from '../composables/useFormat';

const { resolveDialog, resolving, resolveForm, submitResolve } = useReports();
</script>

<template>
  <el-dialog v-model="resolveDialog" width="520px" class="resolve-dialog" title="">
    <template #header>
      <div class="dialog-head">
        <span class="dialog-mark">判</span>
        <div><h3>处理举报</h3><p v-if="resolving">{{ resolving.target.nickname }} · {{ resolving.target.resident_no }}</p></div>
      </div>
    </template>
    <div v-if="resolving" class="resolve-body">
      <div class="resolve-summary">
        <div><span>被举报人</span><b>{{ resolving.target.nickname }}</b></div>
        <div><span>举报原因</span><b>{{ reasonLabel(resolving.reason) }}</b></div>
        <div class="wide"><span>举报说明</span><b>{{ resolving.detail || '无补充说明' }}</b></div>
      </div>
      <div class="field">
        <label>处置动作</label>
        <el-select v-model="resolveForm.action" style="width: 100%">
          <el-option label="无违规，不处理" value="none" />
          <el-option label="警告" value="warn" />
          <el-option label="禁言" value="mute" />
          <el-option label="封禁（立即下线并禁止登录）" value="ban" />
        </el-select>
      </div>
      <div class="field">
        <label>处理备注（必填）</label>
        <el-input v-model="resolveForm.note" type="textarea" :rows="3" placeholder="处理备注（必填）" />
      </div>
    </div>
    <template #footer>
      <el-button @click="resolveDialog = false">取消</el-button>
      <el-button type="danger" @click="submitResolve">确认处理</el-button>
    </template>
  </el-dialog>
</template>
