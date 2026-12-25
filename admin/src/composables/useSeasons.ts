import { computed, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type Season } from '../api';
import { errMsg } from './useFormat';

const seasons = ref<Season[]>([]);
const seasonForm = reactive({ name: '', days: 30 });

const activeSeason = computed(() => seasons.value.find((s) => s.active) ?? null);

async function loadSeasons(): Promise<void> {
  try { seasons.value = (await adminApi.seasons()).seasons; } catch (e) { ElMessage.error(errMsg(e)); }
}

async function createSeason(): Promise<void> {
  if (!seasonForm.name.trim()) { ElMessage.warning('赛季名称必填'); return; }
  try {
    const ends = new Date(Date.now() + Number(seasonForm.days) * 86400 * 1000).toISOString();
    await adminApi.createSeason({ name: seasonForm.name.trim(), ends_at: ends });
    seasonForm.name = '';
    ElMessage.success('新赛季已开启，旧赛季已自动结束');
    await loadSeasons();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function endSeason(s: Season): Promise<void> {
  try { await adminApi.endSeason(s.id); ElMessage.success('赛季已结束'); await loadSeasons(); } catch (e) { ElMessage.error(errMsg(e)); }
}

/** 赛季页状态与动作 */
export function useSeasons() {
  return { seasons, seasonForm, activeSeason, loadSeasons, createSeason, endSeason };
}
