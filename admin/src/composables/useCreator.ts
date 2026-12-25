import { reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type CreatorSubmission } from '../api';
import { errMsg } from './useFormat';

const creatorStatus = ref('pending');
const creatorSubs = ref<CreatorSubmission[]>([]);
const creatorNotes = reactive<Record<string, string>>({});

export const CREATOR_STATUSES = [
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已驳回' },
  { key: 'all', label: '全部' },
];

async function loadCreator(): Promise<void> {
  try { creatorSubs.value = (await adminApi.creatorSubmissions(creatorStatus.value)).submissions; } catch (e) { ElMessage.error(errMsg(e)); }
}

async function setCreatorStatus(status: string): Promise<void> {
  creatorStatus.value = status;
  await loadCreator();
}

async function reviewCreator(s: CreatorSubmission, approve: boolean): Promise<void> {
  try {
    const note = (creatorNotes[s.id] || '').trim();
    const res = await adminApi.reviewCreator(s.id, approve, note);
    ElMessage.success(approve ? `已通过并奖励作者 ${res.reward} 洪城币` : '已驳回');
    await loadCreator();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

/** 创作审核页状态与动作 */
export function useCreator() {
  return { creatorStatus, creatorSubs, creatorNotes, CREATOR_STATUSES, loadCreator, setCreatorStatus, reviewCreator };
}
