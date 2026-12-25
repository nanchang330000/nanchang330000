import { computed, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type InviteCode } from '../api';
import { errMsg } from './useFormat';

const invites = ref<InviteCode[]>([]);
const inviteForm = reactive({ code: '', max_uses: 50 });
const copiedCode = ref('');

const pendingInviteCount = computed(() => invites.value.filter((i) => i.active && i.used_count < i.max_uses).length);

async function loadInvites(): Promise<void> {
  try { invites.value = (await adminApi.invites()).invites; } catch (e) { ElMessage.error(errMsg(e)); }
}

async function createInvite(): Promise<void> {
  try {
    const res = await adminApi.createInvite({ code: inviteForm.code.trim() || undefined, max_uses: Number(inviteForm.max_uses) || 50 });
    inviteForm.code = '';
    ElMessage.success(`邀请码 ${res.code} 已生成`);
    await loadInvites();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function revokeInvite(code: string): Promise<void> {
  try {
    await adminApi.revokeInvite(code);
    ElMessage.success('已作废');
    await loadInvites();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function copyInvite(code: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    copiedCode.value = code;
    ElMessage.success('邀请码已复制');
    setTimeout(() => { if (copiedCode.value === code) copiedCode.value = ''; }, 1800);
  } catch {
    ElMessage.info('复制失败，请手动选中邀请码');
  }
}

/** 邀请码页状态与动作 */
export function useInvites() {
  return { invites, inviteForm, copiedCode, pendingInviteCount, loadInvites, createInvite, revokeInvite, copyInvite };
}
