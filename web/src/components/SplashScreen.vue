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
  { id: 'meta', label: '城市档案', detail: '读取城市档案与城主公告', target: 16 },
  { id: 'world', label: '一江两岸', detail: '下载街区内容与世界清单', target: 40 },
  { id: 'save', label: '居民档案', detail: '恢复居民证、存档与游客身份', target: 68 },
  { id: 'tiles', label: '核心瓦片', detail: '载入核心区瓦片 · 建筑 · 地标', target: 94 },
];
const STEP_INDEX: Record<LoadStep, number> = { meta: 0, world: 1, save: 2, ready: 3 };

const tips = [
  '拌粉要配一罐瓦罐汤，才算在南昌过了早。',
  '滕王阁因《滕王阁序》名满天下，是南昌的城市名片。',
  '秋水广场的喷泉每晚 19:30 开场，周末还有烟花。',
  '南昌之星就立在赣江边，坐上去能看一江两岸。',
  '八一大桥横跨赣江，桥上还立着两只石狮。',
  '十五所高校的校服，都能在居民证里换着穿。',
  '站在楼下按 E 就能回到江景公寓，推门看看窗外的赣江。',
];

const isError = computed(() => props.variant === 'error');
const isBooting = computed(() => props.variant === 'booting');
const activeStage = computed(() => (isBooting.value ? stages.length - 1 : STEP_INDEX[props.step] ?? 0));

const stateLabel = computed(() => {
  if (isError.value) return '连接中断 · OFFLINE';
  if (isBooting.value) return '铺开街巷 · BUILDING';
  return '正在入城 · ENTERING';
});
const heading = computed(() => {
  if (isError.value) return '未能进入南昌';
  if (isBooting.value) return '正在铺开街巷';
  return '正在进入南昌';
});
const headingEn = computed(() => {
  if (isError.value) return 'FAILED TO ENTER';
  if (isBooting.value) return 'RAISING THE CITY';
  return 'ENTERING NANCHANG';
});
const leadText = computed(() => {
  if (isError.value) return '城门的链接没有接上，城市暂时停在门外。检查网络后再试一次。';
  if (isBooting.value) return '城市骨架已经就位，正在点亮街巷、地标与第一批灯火。';
  return '一江两岸，8.8 × 7.2 公里真实街区。正在把瓦片、建筑与生活搬进浏览器。';
});
const currentLabel = computed(() => {
  if (isBooting.value) return '点亮街巷与灯火';
  return stages[activeStage.value].label;
});
const currentDetail = computed(() => {
  if (isBooting.value) return '铺开核心区瓦片、建筑、地标与行道树';
  return stages[activeStage.value].detail;
});
const errorText = computed(() => props.error || '初始化未完成');

const targetProgress = computed(() => {
  if (isError.value) return 0;
  const idx = isBooting.value ? stages.length - 1 : activeStage.value;
  return stages[idx].target;
});

function stageStatus(i: number): string {
  if (i < activeStage.value) return '完成';
  if (i === activeStage.value) return isBooting.value ? '铺展中' : '进行中';
  return '等待';
}

const shown = ref(0);
const displayPercent = computed(() => Math.max(0, Math.min(99, Math.round(shown.value))));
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
    const ease = (goal - shown.value) * Math.min(1, dt * (isBooting.value ? 2.4 : 6));
    const creep = dt * (isBooting.value ? 1.5 : 2.2);
    shown.value = Math.min(goal, shown.value + ease + creep);
  }
  raf = requestAnimationFrame(tick);
}

watch(targetProgress, (goal) => {
  if (reduceMotion && !isError.value) shown.value = goal;
});

onMounted(() => {
  // 从 loading 的居民档案阶段续上，进入 booting 后进度条不倒退
  const start = reduceMotion ? targetProgress.value : Math.min(isBooting.value ? stages[2].target : 5, targetProgress.value);
  shown.value = start;
  if (!reduceMotion) raf = requestAnimationFrame(tick);
  if (tipsVisible.value) {
    tipTimer = window.setInterval(() => {
      tipIndex.value = (tipIndex.value + 1) % tips.length;
    }, 4200);
  }
});

onBeforeUnmount(() => {
  if (raf) cancelAnimationFrame(raf);
  if (tipTimer) clearInterval(tipTimer);
});

function reload(): void {
  window.location.reload();
}
</script>

<template>
  <div class="fade-screen game-splash ls-splash" :class="'ls-' + variant" role="status" aria-live="polite">
    <div class="ls-bg" aria-hidden="true">
      <i class="ls-sun"></i>
      <i class="ls-cloud ls-cloud-a"></i>
      <i class="ls-cloud ls-cloud-b"></i>
      <svg class="ls-scene" viewBox="0 -140 1440 860" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id="ls-far" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#74858c" stop-opacity=".34" />
            <stop offset="100%" stop-color="#a8ac9f" stop-opacity=".08" />
          </linearGradient>
          <linearGradient id="ls-mid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#4a5b63" stop-opacity=".55" />
            <stop offset="100%" stop-color="#7c857e" stop-opacity=".18" />
          </linearGradient>
          <linearGradient id="ls-near" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#232b30" stop-opacity=".88" />
            <stop offset="100%" stop-color="#3d474a" stop-opacity=".58" />
          </linearGradient>
          <linearGradient id="ls-twin" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#3c535e" stop-opacity=".88" />
            <stop offset="100%" stop-color="#9d8863" stop-opacity=".62" />
          </linearGradient>
          <linearGradient id="ls-river" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#c6dfea" />
            <stop offset="45%" stop-color="#9dc7db" />
            <stop offset="100%" stop-color="#dfece7" />
          </linearGradient>
          <linearGradient id="ls-roof" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#2f937f" />
            <stop offset="100%" stop-color="#14635a" />
          </linearGradient>
          <linearGradient id="ls-dusk" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#f6c95c" stop-opacity="0" />
            <stop offset="58%" stop-color="#f6c95c" stop-opacity=".05" />
            <stop offset="74%" stop-color="#f2b04e" stop-opacity=".22" />
            <stop offset="88%" stop-color="#f6c95c" stop-opacity=".05" />
            <stop offset="100%" stop-color="#f6c95c" stop-opacity="0" />
          </linearGradient>
          <pattern id="ls-windows" width="14" height="16" patternUnits="userSpaceOnUse">
            <rect x="3" y="4" width="3.4" height="5.4" rx=".6" fill="#f2c14e" opacity=".85" />
          </pattern>
          <pattern id="ls-windows-soft" width="16" height="18" patternUnits="userSpaceOnUse">
            <rect x="4" y="5" width="3" height="5" rx=".5" fill="#ffe7ae" opacity=".55" />
          </pattern>
        </defs>

        <!-- 落霞余晖 -->
        <rect x="0" y="250" width="1440" height="300" fill="url(#ls-dusk)" />

        <!-- 远山 -->
        <path d="M0 500 C 150 452, 260 472, 380 486 C 520 502, 640 466, 780 482 C 920 498, 1060 460, 1200 478 C 1320 494, 1390 480, 1440 486 L1440 580 L0 580 Z" fill="#0f7a6a" opacity=".07" />
        <path d="M0 512 C 200 480, 380 494, 560 486 C 760 476, 920 496, 1100 482 C 1260 472, 1360 488, 1440 484 L1440 580 L0 580 Z" fill="#0f7a6a" opacity=".05" />

        <!-- 远景楼群 -->
        <g fill="url(#ls-far)">
          <rect x="640" y="424" width="30" height="132" />
          <rect x="676" y="446" width="20" height="110" />
          <rect x="702" y="410" width="28" height="146" />
          <rect x="736" y="438" width="34" height="118" />
          <rect x="894" y="420" width="26" height="136" />
          <rect x="926" y="444" width="22" height="112" />
          <rect x="954" y="398" width="30" height="158" />
          <rect x="990" y="432" width="26" height="124" />
          <rect x="1180" y="430" width="26" height="126" />
          <rect x="1212" y="408" width="22" height="148" />
          <rect x="1240" y="438" width="30" height="118" />
          <rect x="1348" y="420" width="24" height="136" />
          <rect x="1378" y="442" width="28" height="114" />
        </g>

        <!-- 中景楼群 -->
        <g fill="url(#ls-mid)">
          <rect x="560" y="462" width="44" height="94" />
          <rect x="612" y="432" width="34" height="124" />
          <rect x="654" y="456" width="40" height="100" />
          <rect x="700" y="476" width="50" height="80" />
          <rect x="932" y="452" width="42" height="104" />
          <rect x="982" y="428" width="34" height="128" />
          <rect x="1024" y="460" width="46" height="96" />
          <rect x="1178" y="448" width="38" height="108" />
          <rect x="1224" y="470" width="44" height="86" />
          <rect x="1330" y="452" width="36" height="104" />
          <rect x="1374" y="468" width="42" height="88" />
        </g>
        <g fill="url(#ls-windows-soft)" opacity=".8">
          <rect x="612" y="446" width="34" height="96" />
          <rect x="982" y="442" width="34" height="100" />
          <rect x="1178" y="460" width="38" height="84" />
          <rect x="1330" y="464" width="36" height="82" />
        </g>

        <!-- 绿地 303 双子塔 -->
        <g>
          <rect x="1048" y="318" width="40" height="238" fill="url(#ls-twin)" rx="2" />
          <rect x="1108" y="304" width="40" height="252" fill="url(#ls-twin)" rx="2" />
          <rect x="1058" y="296" width="20" height="22" fill="#425a66" opacity=".8" />
          <rect x="1118" y="280" width="20" height="24" fill="#425a66" opacity=".8" />
          <path d="M1068 296V262M1128 280V244" stroke="#425a66" stroke-width="3" stroke-linecap="round" opacity=".8" />
          <rect x="1052" y="330" width="32" height="216" fill="url(#ls-windows)" opacity=".9" />
          <rect x="1112" y="316" width="32" height="230" fill="url(#ls-windows)" opacity=".9" />
          <rect x="1048" y="318" width="3" height="238" fill="#ffe7ae" opacity=".55" />
          <rect x="1108" y="304" width="3" height="252" fill="#ffe7ae" opacity=".55" />
        </g>

        <!-- 滕王阁 -->
        <g transform="translate(700 556)">
          <rect x="-112" y="-12" width="224" height="12" fill="#b9ad97" opacity=".7" />
          <rect x="-86" y="-20" width="172" height="8" fill="#cfc4ae" />
          <rect x="-72" y="-74" width="144" height="54" fill="#f1e6d2" />
          <!-- 底层红柱与栏板 -->
          <g fill="#b6382a">
            <rect x="-70" y="-74" width="6" height="54" />
            <rect x="-42" y="-74" width="6" height="54" />
            <rect x="-14" y="-74" width="6" height="54" />
            <rect x="14" y="-74" width="6" height="54" />
            <rect x="42" y="-74" width="6" height="54" />
            <rect x="64" y="-74" width="6" height="54" />
          </g>
          <rect x="-66" y="-54" width="132" height="4" fill="#fffdf8" opacity=".75" />
          <!-- 重檐屋顶 -->
          <path d="M-104 -74 Q-70 -86 -58 -108 L58 -108 Q70 -86 104 -74 L84 -68 L-84 -68 Z" fill="url(#ls-roof)" />
          <rect x="-50" y="-128" width="100" height="22" fill="#f1e6d2" />
          <path d="M-82 -128 Q-52 -140 -42 -160 L42 -160 Q52 -140 82 -128 L64 -122 L-64 -122 Z" fill="url(#ls-roof)" />
          <rect x="-34" y="-178" width="68" height="20" fill="#f1e6d2" />
          <path d="M-60 -178 Q-36 -190 -24 -208 L24 -208 Q36 -190 60 -178 L44 -173 L-44 -173 Z" fill="url(#ls-roof)" />
          <rect x="-2" y="-226" width="4" height="20" fill="#c8402e" />
          <circle cx="0" cy="-228" r="3" fill="#f2c14e" />
        </g>

        <!-- 南昌之星 -->
        <g>
          <path d="M1238 560 L1288 400 M1328 560 L1288 400" stroke="#3d4b52" stroke-width="4" opacity=".62" />
          <g class="ls-wheel">
            <circle cx="1288" cy="398" r="92" fill="none" stroke="#3d4b52" stroke-width="4" opacity=".68" />
            <circle cx="1288" cy="398" r="78" fill="none" stroke="#3d4b52" stroke-width="2" opacity=".45" />
            <g stroke="#3d4b52" stroke-width="2" opacity=".48">
              <path d="M1288 306V490M1196 398H1380M1223 333L1353 463M1223 463L1353 333M1251 314L1325 482M1251 482L1325 314" />
            </g>
            <g>
              <circle cx="1288" cy="306" r="4.6" fill="#c8402e" />
              <circle cx="1333" cy="308" r="4.6" fill="#f2c14e" />
              <circle cx="1369" cy="332" r="4.6" fill="#0f7a6a" />
              <circle cx="1380" cy="372" r="4.6" fill="#fffdf8" />
              <circle cx="1380" cy="414" r="4.6" fill="#2f62c9" />
              <circle cx="1369" cy="458" r="4.6" fill="#c8402e" />
              <circle cx="1332" cy="482" r="4.6" fill="#f2c14e" />
              <circle cx="1288" cy="490" r="4.6" fill="#0f7a6a" />
              <circle cx="1243" cy="482" r="4.6" fill="#fffdf8" />
              <circle cx="1207" cy="458" r="4.6" fill="#2f62c9" />
              <circle cx="1196" cy="414" r="4.6" fill="#c8402e" />
              <circle cx="1207" cy="372" r="4.6" fill="#f2c14e" />
              <circle cx="1243" cy="332" r="4.6" fill="#0f7a6a" />
              <circle cx="1250" cy="314" r="4.6" fill="#fffdf8" />
              <circle cx="1325" cy="314" r="4.6" fill="#c8402e" />
              <circle cx="1353" cy="463" r="4.6" fill="#f2c14e" />
            </g>
          </g>
          <circle cx="1288" cy="398" r="9" fill="#f4f0e6" stroke="#3d4b52" stroke-width="3" />
        </g>

        <!-- 赣江与倒影 -->
        <rect x="0" y="556" width="1440" height="164" fill="url(#ls-river)" />
        <path d="M0 560 C 220 552, 420 564, 640 558 C 880 552, 1080 566, 1440 558 L1440 580 L0 580 Z" fill="#f4f0e6" opacity=".5" />
        <g class="ls-waves" fill="none" stroke="#fffdf8" stroke-linecap="round">
          <path class="ls-wave" d="M60 606 C 190 596, 320 616, 450 606 S 700 596, 820 606" stroke-width="3" opacity=".55" />
          <path class="ls-wave ls-wave-b" d="M520 642 C 660 632, 780 652, 920 642 S 1160 632, 1290 642" stroke-width="2.6" opacity=".42" />
          <path class="ls-wave ls-wave-c" d="M180 678 C 330 668, 480 688, 640 678 S 900 668, 1060 678" stroke-width="2.4" opacity=".35" />
        </g>
        <g class="ls-shine" stroke="#ffe7ae" stroke-linecap="round" opacity=".55">
          <path d="M1010 596H1120" stroke-width="4" />
          <path d="M1040 612H1170" stroke-width="3" />
          <path d="M1070 628H1150" stroke-width="3" />
          <path d="M1020 646H1110" stroke-width="2.4" />
        </g>

        <!-- 八一大桥 -->
        <g opacity=".82">
          <path d="M-20 590 H760" stroke="#3d4b52" stroke-width="6" />
          <path d="M-20 582 H760" stroke="#f2c14e" stroke-width="2" opacity=".8" />
          <path d="M80 590V632M240 590V632M400 590V632M560 590V632M720 590V632" stroke="#3d4b52" stroke-width="5" opacity=".55" />
          <g fill="#c8402e">
            <circle cx="120" cy="574" r="4" />
            <circle cx="280" cy="574" r="4" />
            <circle cx="440" cy="574" r="4" />
            <circle cx="600" cy="574" r="4" />
          </g>
          <path d="M40 590 L160 548 L280 590 M320 590 L440 548 L560 590" fill="none" stroke="#3d4b52" stroke-width="3" opacity=".5" />
        </g>

        <!-- 游船 -->
        <g class="ls-boat">
          <path d="M944 650 H1042 L1028 668 H960 Z" fill="#fffdf8" stroke="#3d4b52" stroke-width="2.4" />
          <rect x="972" y="634" width="42" height="16" rx="3" fill="#c8402e" />
          <rect x="978" y="638" width="10" height="7" rx="1" fill="#ffe7ae" />
          <rect x="994" y="638" width="10" height="7" rx="1" fill="#ffe7ae" />
          <path d="M1014 636V618" stroke="#3d4b52" stroke-width="2" />
          <path d="M1014 620 L1032 624 L1014 629 Z" fill="#f2c14e" />
        </g>

        <!-- 飞鸟 -->
        <g class="ls-birds" fill="none" stroke="#3d4b52" stroke-width="2" stroke-linecap="round" opacity=".4">
          <path d="M936 286 q10 -9 20 0 q10 -9 20 0" />
          <path d="M1000 260 q8 -7 16 0 q8 -7 16 0" />
          <path d="M1420 330 q8 -7 16 0 q8 -7 16 0" />
        </g>

        <!-- 场景标注 -->
        <g class="ls-scene-labels">
          <text x="700" y="350" text-anchor="middle">滕王阁</text>
          <text x="1098" y="242" text-anchor="middle">绿地双子塔</text>
          <text x="1288" y="520" text-anchor="middle">南昌之星</text>
          <text x="420" y="566" text-anchor="middle">八一大桥</text>
        </g>
      </svg>
      <i class="ls-shade"></i>
      <i class="ls-grain"></i>
    </div>

    <header class="ls-top">
      <div class="ls-brand">
        <span class="ls-seal" aria-hidden="true">昌</span>
        <span class="ls-brand-text">
          <strong>网上南昌</strong>
          <small>NANCHANG ONLINE</small>
        </span>
      </div>
      <div class="ls-top-right">
        <span class="ls-coord">28.68°N · 115.86°E</span>
        <span class="ls-state" :class="'is-' + variant"><i aria-hidden="true"></i>{{ stateLabel }}</span>
      </div>
    </header>

    <main class="ls-main">
      <div class="ls-copy">
        <p class="ls-kicker"><i aria-hidden="true"></i>豫章故郡 · 洪都新府</p>
        <h1 class="ls-title">{{ heading }}<small>{{ headingEn }}</small></h1>
        <p class="ls-lead">{{ leadText }}</p>

        <template v-if="isError">
          <div class="ls-error-card" role="alert">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 2.1 17.4A2 2 0 0 0 3.8 20.5h16.4a2 2 0 0 0 1.7-3.1L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            </svg>
            <div>
              <b>错误详情</b>
              <span>{{ errorText }}</span>
            </div>
          </div>
          <div class="ls-error-actions">
            <button class="ls-retry" type="button" @click="reload">
              刷新重试
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </button>
            <a class="ls-home-link" href="https://nanchang330000.com/">返回首页</a>
          </div>
        </template>

        <section v-else class="ls-panel" aria-label="加载进度">
          <div class="ls-panel-head">
            <div class="ls-percent"><b>{{ displayPercent }}</b><small>%</small></div>
            <div class="ls-status">
              <strong>{{ currentLabel }}</strong>
              <span>{{ currentDetail }}</span>
            </div>
            <span class="ls-core">CORE · 11 × 09</span>
          </div>
          <div class="ls-track" role="progressbar" aria-label="载入进度" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="displayPercent">
            <i :style="{ width: displayPercent + '%' }"></i>
          </div>
          <ol class="ls-stages" aria-label="加载阶段">
            <li v-for="(s, i) in stages" :key="s.id" :class="{ done: i < activeStage, active: i === activeStage }">
              <i class="ls-stage-dot" aria-hidden="true"></i>
              <div>
                <b>{{ s.label }}</b>
                <small>{{ stageStatus(i) }}</small>
              </div>
            </li>
          </ol>
          <div class="ls-tip" aria-hidden="true">
            <b>小贴士</b>
            <span>{{ tips[tipIndex] }}</span>
          </div>
        </section>
      </div>
    </main>

    <footer class="ls-foot" aria-hidden="true">
      <span>8.8 × 7.2 km 核心区 · 9,068 栋建筑 · 12 处地标 · 60 个生活坐标</span>
      <span>把一座 667 万人的城市，做进浏览器</span>
    </footer>
  </div>
</template>
