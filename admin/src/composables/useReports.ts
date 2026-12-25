import { reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type AdminReport } from '../api';
import { errMsg } from './useFormat';

const reports = ref<AdminReport[]>([]);
const reportStatus = ref('open');
const resolveDialog = ref(false);
const resolving = ref<AdminReport | null>(null);
const resolveForm = reactive({ action: 'none', note: '' });

export const REPORT_STATUSES = [
  { key: 'open', label: '待处理' },
  { key: 'reviewing', label: '处理中' },
  { key: 'resolved', label: '已处理' },
  { key: 'all', label: '全部' },
];

async function loadReports(): Promise<void> {
  try { reports.value = (await adminApi.reports(reportStatus.value)).reports; } catch (e) { ElMessage.error(errMsg(e)); }
}

async function setReportStatus(status: string): Promise<void> {
  reportStatus.value = status;
  await loadReports();
}

function openResolve(r: AdminReport): void {
  resolving.value = r;
  resolveForm.action = 'none';
  resolveForm.note = '';
  resolveDialog.value = true;
}

async function submitResolve(): Promise<void> {
  if (!resolving.value) return;
  if (!resolveForm.note.trim()) { ElMessage.warning('处理备注必填'); return; }
  try {
    await adminApi.resolveReport(resolving.value.id, resolveForm.action, resolveForm.note.trim());
    ElMessage.success('已处理');
    resolveDialog.value = false;
    await loadReports();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

/** 举报队列页状态与动作 */
export function useReports() {
  return {
    reports,
    reportStatus,
    resolveDialog,
    resolving,
    resolveForm,
    REPORT_STATUSES,
    loadReports,
    setReportStatus,
    openResolve,
    submitResolve,
  };
}
