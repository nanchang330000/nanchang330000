import { computed, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type GateMetrics } from '../api';
import { errMsg, questLabel } from './useFormat';

const gates = ref<GateMetrics | null>(null);

const questEntries = computed(() => {
  const raw: Record<string, number> = gates.value?.quest_completions ?? {};
  const rows = Object.entries(raw).map(([id, count]) => ({ id, label: questLabel(id), count: Number(count) || 0 }));
  const max = Math.max(1, ...rows.map((r) => r.count));
  return rows.sort((a, b) => b.count - a.count).map((r) => ({ ...r, pct: Math.round((r.count / max) * 100) }));
});

const funnelSteps = computed(() => {
  const f = gates.value?.funnel;
  if (!f) return [];
  return [
    { label: '注册成功', count: Number(f.registered) || 0, rate: f.registered ? 1 : 0 },
    { label: '完成首任务', count: Number(f.first_quest) || 0, rate: Number(f.quest_rate) || 0 },
    { label: '完成首玩法', count: Number(f.first_play) || 0, rate: Number(f.play_rate) || 0 },
    { label: '首次购买', count: Number(f.first_purchase) || 0, rate: Number(f.purchase_rate) || 0 },
    { label: '次日回访', count: Number(f.d1_returned) || 0, rate: Number(f.d1_rate) || 0 },
  ];
});

async function loadGates(): Promise<void> {
  try { gates.value = await adminApi.gates(); } catch (e) { ElMessage.error(errMsg(e)); }
}

/** Gate 指标页状态与派生数据 */
export function useGates() {
  return { gates, questEntries, funnelSteps, loadGates };
}
