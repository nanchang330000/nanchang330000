import { computed, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi } from '../api';
import { errMsg } from './useFormat';

const flags = ref<Record<string, boolean>>({});

const FLAG_META: Record<string, { title: string; desc: string; tone: string }> = {
  presence_enabled: { title: '同屏可见', desc: '居民在同一线路互相可见，每线 300 人，最多 8 条线。', tone: 'jade' },
  fountain_event_enabled: { title: '秋水广场喷泉', desc: '每日 19:30 喷泉事件、到场奖励与语音预告。', tone: 'jade' },
  flag_ceremony_enabled: { title: '八一广场升旗观礼', desc: '周末 08:00 升旗仪式，庄重区观礼模式。', tone: 'gold' },
  fireworks_enabled: { title: '周末与节庆烟花', desc: '周六 20:30 秋水广场周末烟花，以及八一、国庆、跨年的节庆烟花与到场奖励。', tone: 'gold' },
  invite_required: { title: '注册需要邀请码', desc: '内测阶段开启后，新居民注册必须填写有效邀请码。', tone: 'coral' },
  dignity_mode_enabled: { title: '庄重区模式', desc: '纪念馆与广场只做观礼、史料与讲解，不摆放载具。', tone: 'ink' },
  content_safety_api: { title: '第三方内容安全', desc: '昵称与文本内容走外部内容安全接口（预留）。', tone: 'ink' },
  maintenance_mode: { title: '维护模式', desc: '开启后玩家 API 与联机入口返回维护提示，后台仍可使用。', tone: 'coral' },
  chat_enabled: { title: '全线聊天', desc: '关闭后全城频道、附近 150 米频道与好友私信将全部禁用。', tone: 'jade' },
};

const flagEntries = computed(() => Object.entries(flags.value).map(([key, value]) => ({
  key, value, ...(FLAG_META[key] ?? { title: key, desc: '', tone: 'ink' }),
})));

function flagLabel(key: string): string { return FLAG_META[key]?.title ?? key; }

export async function loadFlags(): Promise<void> {
  try { flags.value = (await adminApi.flags()).flags; } catch (e) { ElMessage.error(errMsg(e)); }
}

async function toggleFlag(key: string, value: boolean): Promise<void> {
  try {
    await adminApi.setFlag(key, value);
    flags.value = { ...flags.value, [key]: value };
    ElMessage.success('已更新，60 秒内对客户端生效');
  } catch (e) { ElMessage.error(errMsg(e)); await loadFlags(); }
}

/** 特性开关页状态与动作（邀请码横幅、内容安全页共用同一份开关数据） */
export function useFlags() {
  return { flags, flagEntries, flagLabel, loadFlags, toggleFlag };
}
