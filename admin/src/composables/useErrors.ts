import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type ClientErrorGroup } from '../api';
import { errMsg } from './useFormat';

const errors = ref<ClientErrorGroup[]>([]);

async function loadErrors(): Promise<void> {
  try { errors.value = (await adminApi.errors()).errors; } catch (e) { ElMessage.error(errMsg(e)); }
}

/** 错误上报页状态与动作 */
export function useErrors() {
  return { errors, loadErrors };
}
