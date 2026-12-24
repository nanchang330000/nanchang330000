<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import { playVoice } from '../game/audio';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void; (e: 'open-panel', panel: string): void }>();
const previewId = ref(store.content?.voices[0]?.id ?? '');
const previewStatus = ref('');

async function previewVoice(): Promise<void> {
  const v = store.content?.voices.find((x) => x.id === previewId.value);
  if (!v) return;
  if (!local.voice) { previewStatus.value = '语音已关闭'; return; }
  previewStatus.value = '播放中…';
  const played = await playVoice(v.audio_url, true);
  previewStatus.value = played ? `正在播放：${v.subtitle}` : '播放失败，仅显示字幕';
}
const local = reactive({
  quality: store.saveState?.settings.quality ?? 'auto',
  timeOfDay: store.saveState?.settings.timeOfDay ?? 'day',
  music: store.saveState?.settings.music !== false,
  ambient: store.saveState?.settings.ambient !== false,
  voice: store.saveState?.settings.voice !== false,
});

function apply(): void {
  store.updateSave((s) => {
    s.settings = {
      ...s.settings,
      quality: local.quality,
      timeOfDay: local.timeOfDay,
      music: local.music,
      ambient: local.ambient,
      voice: local.voice,
    };
  });
}
const keys = [
  ['W A S D', '移动 / 驾驶'], ['鼠标', '视角与转向'], ['Shift', '跑 / 加速'], ['Space', '跳跃 / 手刹'],
  ['E', '交互：上下车、进站、盖章、登楼'], ['V', '呼叫或收起载具'], ['X', '骑行时开关车灯'], ['R', '骑行时按车铃 / 喇叭'], ['K', '切换第一 / 第三人称视角'], ['U', '一键航拍洪城巡游'], ['O', '切换白天 / 黄昏 / 夜晚'], ['M', '地图'], ['J', '任务'], ['B', '洪城手记'],
  ['P', '护照'], ['L', '排行榜'], ['N', '信箱'], ['F', '街坊社交'], ['T', '近郊与共创'], ['C', '居民证'], ['H', '隐藏界面（拍照）'], ['Esc', '暂停与设置'],
];
const touchKeys = [
  ['左下摇杆', '移动 / 骑行（推到底加速）'],
  ['右侧滑动', '转视角；双指捏合缩放'],
  ['双击屏幕', '视角回正'],
  ['右下按钮', '叫车 / 查看 / 跨上 / 跳跃'],
  ['骑行时', '加速 / 刹停 / 车灯 / 车铃或喇叭 / 下车'],
  ['交互提示', '点屏幕下方提示条或右下主按钮'],
  ['底部停靠栏', '地图 / 任务 / 车库 / 更多（手记、护照、排行、社交等）'],
];
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card">
      <div class="panel-head">
        <div>
          <h2>暂停与设置</h2>
          <div class="sub">网上南昌 · NANCHANG ONLINE{{ store.touchUi ? '' : ' · 按 Esc 关闭' }}</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>
      <div class="row wrap settings-jumps" style="margin-bottom: 12px">
        <button class="btn ghost sm" @click="emit('open-panel', 'shop')">车库与公寓</button>
        <button class="btn ghost sm" @click="emit('open-panel', 'quests')">任务</button>
        <button class="btn ghost sm" @click="emit('open-panel', 'journal')">洪城手记</button>
        <button class="btn ghost sm" @click="emit('open-panel', 'itinerary')">南昌一日线</button>
        <button class="btn ghost sm" @click="emit('open-panel', 'passport')">十桥护照</button>
        <button class="btn ghost sm" @click="emit('open-panel', 'leaderboard')">排行榜</button>
        <button class="btn ghost sm" @click="emit('open-panel', 'mail')">信箱</button>
        <button class="btn ghost sm" @click="emit('open-panel', 'social')">街坊社交</button>
        <button class="btn ghost sm" @click="emit('open-panel', 'creator')">近郊与共创</button>
        <button class="btn ghost sm" @click="emit('open-panel', 'calendar')">城市日历</button>
        <button class="btn ghost sm" @click="emit('open-panel', 'resident')">居民证</button>
      </div>
      <h3>设置</h3>
      <div class="row wrap">
        <div class="field" style="min-width: 150px">
          <label>画质</label>
          <select v-model="local.quality" @change="apply">
            <option value="auto">自动</option>
            <option value="high">高</option>
            <option value="medium">中</option>
            <option value="low">低</option>
          </select>
        </div>
        <div class="field" style="min-width: 150px">
          <label>时段</label>
          <select v-model="local.timeOfDay" @change="apply">
            <option value="day">白天</option>
            <option value="dusk">黄昏</option>
            <option value="night">夜晚</option>
          </select>
        </div>
        <label class="check"><input v-model="local.music" type="checkbox" @change="apply" /><span>音乐</span></label>
        <label class="check"><input v-model="local.ambient" type="checkbox" @change="apply" /><span>环境声</span></label>
        <label class="check"><input v-model="local.voice" type="checkbox" @change="apply" /><span>方言语音</span></label>
      </div>
      <p class="hint" style="margin-top: 8px">音乐为程序化江南五声音阶古筝感旋律，环境声为江风、鸟鸣与远处车流；首次点击或{{ store.touchUi ? '触摸' : '按键' }}后开始播放。</p>
      <h3>语音试听（{{ store.content?.voices.length ?? 0 }} 条）</h3>
      <div class="voice-preview">
        <div class="voice-preview-controls">
          <select v-model="previewId" class="voice-select">
            <option v-for="v in store.content?.voices ?? []" :key="v.id" :value="v.id">{{ v.subtitle }}</option>
          </select>
          <button class="btn ghost sm" @click="previewVoice">播放</button>
        </div>
        <span v-if="previewStatus" class="hint">{{ previewStatus }}</span>
      </div>
      <template v-if="store.touchUi">
        <h3>触屏操作</h3>
        <div class="keys-grid settings-keys-touch">
          <div v-for="k in touchKeys" :key="k[0]" class="key-item">
            <span class="mono">{{ k[0] }}</span><span>{{ k[1] }}</span>
          </div>
        </div>
      </template>
      <template v-else>
        <h3>键位（{{ keys.length }} 组）</h3>
        <div class="keys-grid">
          <div v-for="k in keys" :key="k[0]" class="key-item">
            <span class="mono">{{ k[0] }}</span><span>{{ k[1] }}</span>
          </div>
        </div>
      </template>
      <h3>关于</h3>
      <p class="hint">
        {{ store.content?.attribution.osm }}<br />
        {{ store.content?.attribution.disclaimer }}<br />
        <span class="about-meta">
          <span class="about-seg">世界版本 {{ store.manifest?.world_version }}</span>
          <span class="about-sep" aria-hidden="true">·</span>
          <span class="about-seg">内容版本 {{ store.content?.content_version }}</span>
          <span class="about-sep" aria-hidden="true">·</span>
          <span class="about-seg">构建 {{ store.meta?.app_build }}</span>
        </span>
      </p>
      <div class="row between" style="margin-top: 14px">
        <button class="btn ghost sm" @click="emit('close')">继续逛南昌</button>
        <button class="btn" @click="emit('open-panel', 'auth')">{{ store.isLoggedIn ? '切换账号' : '注册 / 登录' }}</button>
      </div>
    </div>
  </div>
</template>
