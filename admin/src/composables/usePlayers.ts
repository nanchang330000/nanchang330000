import { computed, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type AdminPlayer, type PlayerDetail, type PlayerSanction } from '../api';
import { errMsg } from './useFormat';

const players = ref<AdminPlayer[]>([]);
const playerQ = ref('');
const detail = ref<PlayerDetail | null>(null);
const playerDrawerOpen = ref(false);
const sanctionForm = reactive({ type: 'warn', reason: '', note: '' });

const totalLedger = computed(() => (detail.value?.ledger ?? []).length);

async function loadPlayers(): Promise<void> {
  try { players.value = (await adminApi.players(playerQ.value.trim())).players; } catch (e) { ElMessage.error(errMsg(e)); }
}

async function viewPlayer(p: { id: string }): Promise<void> {
  try {
    detail.value = await adminApi.player(p.id);
    playerDrawerOpen.value = true;
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function submitSanction(): Promise<void> {
  if (!detail.value) return;
  if (!sanctionForm.reason.trim()) { ElMessage.warning('原因必填'); return; }
  try {
    await adminApi.sanction(detail.value.profile.account.id, { type: sanctionForm.type, reason: sanctionForm.reason.trim(), note: sanctionForm.note.trim() });
    ElMessage.success('处置已生效');
    sanctionForm.reason = '';
    sanctionForm.note = '';
    await viewPlayer({ id: detail.value.profile.account.id });
    await loadPlayers();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function liftSanction(s: PlayerSanction): Promise<void> {
  if (!detail.value) return;
  try {
    await adminApi.lift(detail.value.profile.account.id, s.id);
    ElMessage.success('已解除');
    await viewPlayer({ id: detail.value.profile.account.id });
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function rollbackTo(rev: number): Promise<void> {
  if (!detail.value) return;
  try {
    await adminApi.rollback(detail.value.profile.account.id, rev);
    ElMessage.success(`已回滚到 revision ${rev}，新版本号已递增`);
    await viewPlayer({ id: detail.value.profile.account.id });
  } catch (e) { ElMessage.error(errMsg(e)); }
}

/** 玩家管理页与居民档案抽屉状态 */
export function usePlayers() {
  return {
    players,
    playerQ,
    detail,
    playerDrawerOpen,
    sanctionForm,
    totalLedger,
    loadPlayers,
    viewPlayer,
    submitSanction,
    liftSanction,
    rollbackTo,
  };
}
