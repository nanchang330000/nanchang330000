import { reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type WorldCommand } from '../api';
import { errMsg } from './useFormat';

const opsSettings = reactive({ economy_multiplier: 1 });
const worldForm = reactive({ kind: 'fireworks', message: '', duration_s: 10 });
const worldCommands = ref<WorldCommand[]>([]);

async function loadOps(): Promise<void> {
  try { opsSettings.economy_multiplier = (await adminApi.opsSettings()).economy_multiplier; } catch (e) { ElMessage.error(errMsg(e)); }
}

async function loadWorld(): Promise<void> {
  try { worldCommands.value = (await adminApi.worldCommands()).commands; } catch (e) { ElMessage.error(errMsg(e)); }
}

async function saveMultiplier(): Promise<void> {
  try {
    const res = await adminApi.setOpsSettings({ economy_multiplier: Number(opsSettings.economy_multiplier) });
    opsSettings.economy_multiplier = res.economy_multiplier;
    ElMessage.success(`经济倍率已设为 ×${res.economy_multiplier}`);
  } catch (e) { ElMessage.error(errMsg(e)); }
}

function setMultiplierPreset(v: number): void { opsSettings.economy_multiplier = v; }

async function sendWorldCommand(): Promise<void> {
  if (worldForm.kind === 'banner' && !worldForm.message.trim()) { ElMessage.warning('广播文案必填'); return; }
  try {
    await adminApi.createWorldCommand({ kind: worldForm.kind, message: worldForm.message.trim(), duration_s: Number(worldForm.duration_s) || 10 });
    worldForm.message = '';
    ElMessage.success('世界指令已下发');
    await loadWorld();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

/** 世界导演页（经济倍率 + 世界指令）状态与动作 */
export function useWorld() {
  return {
    opsSettings,
    worldForm,
    worldCommands,
    loadOps,
    loadWorld,
    saveMultiplier,
    setMultiplierPreset,
    sendWorldCommand,
  };
}
