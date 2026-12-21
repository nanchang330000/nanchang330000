<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { LoadStep } from '../stores/session';

const props = withDefaults(defineProps<{ variant?: 'loading' | 'booting' | 'error'; error?: string; step?: LoadStep }>(), {
  variant: 'loading',
  error: '',
  step: 'meta',
});

interface LoadStage {
  id: string;
  label: string;
  detail: string;
  target: number;
}

const stages: LoadStage[] = [
  { id: 'meta', label: '城市档案', detail: '正在读取城市档案与公告', target: 14 },
  { id: 'world', label: '一江两岸', detail: '正在下载世界清单与街区内容', target: 38 },
  { id: 'save', label: '居民档案', detail: '正在恢复居民档案与本地存档', target: 64 },
  { id: 'tiles', label: '核心瓦片', detail: '载入核心区瓦片 · 建筑 · 地标', target: 92 },
];
const STEP_INDEX: Record<LoadStep, number> = { meta: 0, world: 1, save: 2, ready: 3 };

const tips = [
  '拌粉要配一罐瓦罐汤，才算在南昌过了早。',
  '滕王阁因《滕王阁序》名满天下，是南昌的城市名片。',
  '秋水广场的喷泉每晚 19:30 开场，周末还有烟花。',
  '南昌之星就立在赣江边，坐上去能看一江两岸。',
  '八一大桥横跨赣江，桥上还立着两只石狮。',
  '十五所高校的校服，都能在居民证里换着穿。',
];

const RING_R = 92;
const RING_C = 2 * Math.PI * RING_R;

const isError = computed(() => props.variant === 'error');
const isBooting = computed(() => props.variant === 'booting');
const activeStage = computed(() => (isBooting.value ? stages.length - 1 : STEP_INDEX[props.step] ?? 0));

const stateLabel = computed(() => {
  if (isError.value) return '连接中断 · OFFLINE';
  if (isBooting.value) return '铺展中 · BUILDING';
  return '入城中 · ENTERING';
});
const eyebrow = computed(() => {
  if (isError.value) return 'CONNECTION LOST · 入城受阻';
  if (isBooting.value) return 'BUILDING THE CITY · 铺展街巷';
  return 'ENTERING THE CITY · 一江两岸';
});
const heading = computed(() => {
  if (isError.value) return '未能进入城市';
  if (isBooting.value) return '正在铺开赣江两岸';
  return '正在进入洪城';
});
const headingEn = computed(() => {
  if (isError.value) return 'FAILED TO ENTER';
  if (isBooting.value) return 'OPENING THE RIVER BANKS';
  return 'NANCHANG ONLINE';
});
const currentDetail = computed(() => {
  if (isBooting.value) return stages[stages.length - 1].detail;
  return stages[activeStage.value].detail;
});
const errorText = computed(() => props.error || '初始化未完成');

const targetProgress = computed(() => {
  if (isError.value) return 0;
  const idx = isBooting.value ? stages.length - 1 : activeStage.value;
  return stages[idx].target;
});

const shown = ref(0);
const displayPercent = computed(() => Math.max(0, Math.min(99, Math.round(shown.value))));
const ringOffset = computed(() => {
  if (isError.value) return RING_C * 0.76;
  return RING_C * (1 - Math.max(0, Math.min(100, shown.value)) / 100);
});
const tipsVisible = computed(() => !isError.value);
const reduceMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const tipIndex = ref(0);
let tipTimer: number | undefined;
let raf = 0;
let lastT = 0;

function tick(t: number): void {
  if (!lastT) lastT = t;
  const dt = Math.min(0.12, (t - lastT) / 1000);
  lastT = t;
  const goal = targetProgress.value;
  if (shown.value < goal) {
    const ease = (goal - shown.value) * Math.min(1, dt * (isBooting.value ? 2.2 : 6));
    const creep = dt * (isBooting.value ? 1.6 : 2.4);
    shown.value = Math.min(goal, shown.value + ease + creep);
  } else if (shown.value > goal) {
    shown.value = Math.min(shown.value, goal + 0.01);
  }
  raf = requestAnimationFrame(tick);
}

watch(targetProgress, (goal) => {
  if (reduceMotion && !isError.value) shown.value = goal;
});

onMounted(() => {
  // booting 紧接在 save 阶段之后，从 64% 续上，避免进度环倒退
  const start = reduceMotion ? targetProgress.value : Math.min(isBooting.value ? stages[2].target : 6, targetProgress.value);
  shown.value = start;
  if (!reduceMotion) raf = requestAnimationFrame(tick);
  if (tipsVisible.value) {
    tipTimer = window.setInterval(() => {
      tipIndex.value = (tipIndex.value + 1) % tips.length;
    }, 3600);
  }
});

onBeforeUnmount(() => {
  if (raf) cancelAnimationFrame(raf);
  if (tipTimer) clearInterval(tipTimer);
});

// 夜色地图上的地标标注：坐标对应 SVG viewBox 1440×900
const pins = [
  { name: '滕王阁', x: 932, y: 396, anchor: 'start' as const, d: '0s' },
  { name: '八一广场', x: 1046, y: 498, anchor: 'start' as const, d: '.7s' },
  { name: '绳金塔', x: 1014, y: 640, anchor: 'start' as const, d: '1.4s' },
  { name: '绿地双子塔', x: 520, y: 300, anchor: 'start' as const, d: '2.1s' },
  { name: '秋水广场', x: 624, y: 520, anchor: 'start' as const, d: '2.8s' },
  { name: '南昌之星', x: 572, y: 636, anchor: 'start' as const, d: '3.5s' },
];

function reload(): void {
  window.location.reload();
}
</script>

<template>
  <div class="fade-screen game-splash" :class="'gs-' + variant" role="status" aria-live="polite">
    <div class="gs-map" aria-hidden="true">
      <svg class="gs-map-svg" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="gs-river" x1="0" y1="0" x2="0" y2="900" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#1a5d72" />
            <stop offset="45%" stop-color="#1f7a8f" />
            <stop offset="100%" stop-color="#15495e" />
          </linearGradient>
          <linearGradient id="gs-river-hi" x1="0" y1="0" x2="0" y2="900" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#2c94a8" stop-opacity=".55" />
            <stop offset="50%" stop-color="#3aa5b6" stop-opacity=".3" />
            <stop offset="100%" stop-color="#1b6378" stop-opacity=".12" />
          </linearGradient>
          <radialGradient id="gs-glow">
            <stop offset="0%" stop-color="#f6c95c" stop-opacity=".55" />
            <stop offset="100%" stop-color="#f6c95c" stop-opacity="0" />
          </radialGradient>
          <pattern id="gs-blocks" width="104" height="76" patternUnits="userSpaceOnUse" patternTransform="rotate(-8)">
            <path d="M0 0H104M0 76H104M0 0V76M52 0V76" fill="none" stroke="#f4f0e6" stroke-opacity=".085" stroke-width="1" />
          </pattern>
        </defs>

        <!-- 街区肌理 -->
        <rect width="1440" height="900" fill="url(#gs-blocks)" />

        <!-- 湖面与公园 -->
        <g fill="#1b7a68" opacity=".16">
          <ellipse cx="1120" cy="170" rx="96" ry="48" />
          <ellipse cx="1210" cy="770" rx="120" ry="54" />
          <ellipse cx="420" cy="760" rx="78" ry="38" />
          <ellipse cx="360" cy="180" rx="64" ry="34" />
        </g>

        <!-- 主干道 -->
        <g fill="none" stroke="#f2c14e" stroke-opacity=".2" stroke-width="2" stroke-linecap="round">
          <path d="M 470 -20 C 560 180, 600 340, 560 520 C 530 650, 520 770, 560 920" />
          <path d="M 900 -20 C 960 190, 950 400, 890 570 C 860 700, 880 820, 910 920" />
          <path d="M 240 560 C 420 520, 540 480, 700 500 C 880 520, 1040 560, 1320 520" />
          <path d="M 300 250 C 500 300, 640 280, 820 300 C 1000 320, 1180 290, 1380 330" />
          <path d="M 980 40 C 1040 240, 1100 420, 1060 600 C 1030 740, 1080 820, 1140 900" />
        </g>

        <!-- 赣江 -->
        <g fill="none">
          <path d="M 640 -40 C 700 130, 830 240, 790 420 C 755 580, 620 650, 680 810 C 700 860, 735 895, 760 940" stroke="#7fd2e2" stroke-opacity=".2" stroke-width="184" />
          <path d="M 640 -40 C 700 130, 830 240, 790 420 C 755 580, 620 650, 680 810 C 700 860, 735 895, 760 940" stroke="url(#gs-river)" stroke-width="176" />
          <path d="M 640 -40 C 700 130, 830 240, 790 420 C 755 580, 620 650, 680 810 C 700 860, 735 895, 760 940" stroke="url(#gs-river-hi)" stroke-width="104" />
          <path class="gs-flow" d="M 640 -40 C 700 130, 830 240, 790 420 C 755 580, 620 650, 680 810 C 700 860, 735 895, 760 940" stroke="#d8f3f7" stroke-opacity=".4" stroke-width="1.6" stroke-dasharray="30 54" stroke-linecap="round" />
          <path class="gs-flow-b" d="M 640 -40 C 700 130, 830 240, 790 420 C 755 580, 620 650, 680 810 C 700 860, 735 895, 760 940" stroke="#f2c14e" stroke-opacity=".45" stroke-width="1.4" stroke-dasharray="8 130" stroke-linecap="round" />
        </g>

        <!-- 跨江大桥 -->
        <g fill="none" stroke="#f2c14e" stroke-linecap="round">
          <path d="M 680 342 L 934 320" stroke-opacity=".62" stroke-width="2.6" />
          <path d="M 650 512 L 886 494" stroke-opacity=".45" stroke-width="2.2" />
          <path d="M 548 678 L 792 656" stroke-opacity=".45" stroke-width="2.2" />
          <path d="M 560 818 L 798 798" stroke-opacity=".38" stroke-width="2" />
        </g>
        <text class="gs-label gs-label-dim" x="944" y="318">八一大桥</text>

        <!-- 南昌站 -->
        <g transform="translate(1162 636)">
          <rect x="-7" y="-7" width="14" height="14" rx="2" fill="none" stroke="#f4f0e6" stroke-opacity=".55" stroke-width="1.4" />
          <circle r="2.4" fill="#f2c14e" />
          <text class="gs-label gs-label-dim" x="14" y="4">南昌站</text>
        </g>

        <!-- 地标灯点 -->
        <g v-for="pin in pins" :key="pin.name" class="gs-pin" :transform="`translate(${pin.x} ${pin.y})`" :style="{ '--d': pin.d }">
          <circle r="20" fill="url(#gs-glow)" opacity=".8" />
          <circle class="gs-ring-ping" r="7" fill="none" stroke="#f2c14e" stroke-width="1.4" />
          <circle class="gs-dot" r="3" fill="#ffd77a" />
          <text class="gs-label" :x="pin.anchor === 'start' ? 14 : -14" y="4" :text-anchor="pin.anchor">{{ pin.name }}</text>
        </g>

        <!-- 测绘准星 -->
        <g class="gs-reticle" transform="translate(1296 286)" fill="none" stroke="#f4f0e6" stroke-opacity=".22">
          <circle r="26" stroke-width="1" />
          <circle r="2.6" fill="#f2c14e" fill-opacity=".7" stroke="none" />
          <path d="M-36 0H-14M14 0H36M0 -36V-14M0 14V36" stroke-width="1" />
        </g>
      </svg>
      <div class="gs-scan"></div>
      <div class="gs-map-shade"></div>
    </div>

    <header class="gs-top">
      <div class="gs-brand">
        <span class="gs-seal" aria-hidden="true">昌</span>
        <span class="gs-brand-text">
          <strong>网上南昌</strong>
          <small>NANCHANG ONLINE</small>
        </span>
      </div>
      <div class="gs-state" :class="'is-' + variant">
        <i aria-hidden="true"></i>
        <span>{{ stateLabel }}</span>
      </div>
    </header>

    <main class="gs-main">
      <div class="gs-copy">
        <p class="gs-eyebrow">{{ eyebrow }}</p>
        <h1 class="gs-title">{{ heading }}<small>{{ headingEn }}</small></h1>

        <div class="gs-loader" :class="{ 'is-error': isError }">
          <svg class="gs-ring" viewBox="0 0 220 220" aria-hidden="true">
            <defs>
              <linearGradient id="gs-ring-grad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#35b6a2" />
                <stop offset="55%" stop-color="#f2c14e" />
                <stop offset="100%" stop-color="#ffe29a" />
              </linearGradient>
            </defs>
            <circle class="gs-ring-ticks" cx="110" cy="110" r="104" />
            <circle class="gs-ring-orbit" cx="110" cy="110" r="104" />
            <circle class="gs-ring-track" cx="110" cy="110" r="92" />
            <circle
              class="gs-ring-fill"
              cx="110"
              cy="110"
              r="92"
              :stroke-dasharray="RING_C"
              :stroke-dashoffset="ringOffset"
              transform="rotate(-90 110 110)"
            />
          </svg>
          <div class="gs-ring-center" aria-hidden="true">
            <template v-if="isError">
              <svg class="gs-ring-alert" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="9" /><path d="M12 7.5v5M12 16.2h.01" />
              </svg>
              <span class="gs-ring-label">连接中断</span>
            </template>
            <template v-else>
              <span class="gs-ring-seal">昌</span>
              <span class="gs-percent"><b>{{ displayPercent }}</b><small>%</small></span>
              <span class="gs-ring-label">LOADING · 载入中</span>
            </template>
          </div>
        </div>

        <template v-if="isError">
          <div class="gs-error-box">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 2.1 17.4A2 2 0 0 0 3.8 20.5h16.4a2 2 0 0 0 1.7-3.1L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            </svg>
            <div>
              <b>错误详情</b>
              <span>{{ errorText }}</span>
            </div>
          </div>
          <p class="gs-hint">请确认服务已启动，然后刷新页面重试。</p>
          <button class="gs-retry" type="button" @click="reload">
            刷新重试
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
        </template>

        <template v-else>
          <div class="gs-status-row">
            <span class="gs-status">{{ currentDetail }}</span>
            <span class="gs-code">CORE · 11 × 09</span>
          </div>
          <div class="gs-bar" role="progressbar" aria-label="载入进度" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="displayPercent">
            <i :style="{ width: displayPercent + '%' }"></i>
          </div>
          <ol class="gs-stages" aria-label="加载阶段">
            <li v-for="(s, i) in stages" :key="s.id" :class="{ done: i < activeStage, active: i === activeStage }">
              <i class="gs-stage-dot" aria-hidden="true"></i>
              <span class="gs-stage-name">{{ s.label }}</span>
              <small>{{ i < activeStage ? '完成' : i === activeStage ? '载入中' : '等待' }}</small>
            </li>
          </ol>
          <p class="gs-tip" aria-hidden="true">
            <b>小贴士</b>
            <span>{{ tips[tipIndex] }}</span>
          </p>
        </template>
      </div>
    </main>

    <footer class="gs-foot" aria-hidden="true">
      <span>28.68°N · 115.86°E · 江西南昌</span>
      <span>OSM 8.8 × 7.2 km · 9,082 栋建筑 · 12 处地标</span>
    </footer>
  </div>
</template>
