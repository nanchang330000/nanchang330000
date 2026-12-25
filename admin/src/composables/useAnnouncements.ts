import { reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type Announcement } from '../api';
import { errMsg } from './useFormat';

const announcements = ref<Announcement[]>([]);
const annForm = reactive({ title: '', body: '', hours: 24 });

async function loadAnnouncements(): Promise<void> {
  try { announcements.value = (await adminApi.announcements()).announcements; } catch (e) { ElMessage.error(errMsg(e)); }
}

async function createAnnouncement(): Promise<void> {
  if (!annForm.title.trim() || !annForm.body.trim()) { ElMessage.warning('标题与正文必填'); return; }
  try {
    const ends = new Date(Date.now() + Number(annForm.hours) * 3600 * 1000).toISOString();
    await adminApi.createAnnouncement({ title: annForm.title.trim(), body: annForm.body.trim(), ends_at: ends });
    annForm.title = '';
    annForm.body = '';
    ElMessage.success('公告已发布');
    await loadAnnouncements();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function deactivateAnnouncement(a: Announcement): Promise<void> {
  try {
    await adminApi.updateAnnouncement(a.id, { active: false });
    ElMessage.success('已下线');
    await loadAnnouncements();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

/** 公告页状态与动作 */
export function useAnnouncements() {
  return { announcements, annForm, loadAnnouncements, createAnnouncement, deactivateAnnouncement };
}
