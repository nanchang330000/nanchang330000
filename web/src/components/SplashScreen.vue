<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{ variant?: 'loading' | 'booting' | 'error'; error?: string }>(), {
  variant: 'loading',
  error: '',
});

const isError = computed(() => props.variant === 'error');
const tagline = computed(() => {
  if (props.variant === 'error') return props.error || '加载未完成';
  if (props.variant === 'booting') return '正在铺开赣江两岸的街巷与江风…';
  return '一座可以进去过日子的南昌。30 分钟认得出它，3 小时走得完一条生活线，30 天后还记得那碗拌粉。';
});
const statusText = computed(() => {
  if (props.variant === 'booting') return '载入核心区瓦片 · 建筑 · 地标';
  return '正在加载一江两岸…';
});

function reload(): void {
  window.location.reload();
}
</script>

<template>
  <div class="fade-screen splash" :class="'splash-' + variant" role="status" aria-live="polite">
    <div class="splash-scene" aria-hidden="true">
      <svg class="splash-scene-svg" viewBox="0 0 1440 420" preserveAspectRatio="xMidYMax slice">
        <defs>
          <radialGradient id="sp-sun" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#f6c95c" />
            <stop offset="55%" stop-color="#f2b04e" stop-opacity=".75" />
            <stop offset="100%" stop-color="#e8834e" stop-opacity="0" />
          </radialGradient>
          <linearGradient id="sp-river" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#c3dce9" />
            <stop offset="45%" stop-color="#9fc7dd" />
            <stop offset="100%" stop-color="#e8f0ea" />
          </linearGradient>
          <linearGradient id="sp-haze" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f4f0e6" stop-opacity="0" />
            <stop offset="100%" stop-color="#f4f0e6" stop-opacity=".62" />
          </linearGradient>
        </defs>

        <!-- 落霞 -->
        <circle cx="1060" cy="138" r="158" fill="url(#sp-sun)" opacity=".9" />
        <circle cx="1060" cy="138" r="58" fill="#efa54b" opacity=".72" />

        <!-- 孤鹜 -->
        <g class="sp-birds" fill="none" stroke="#3a3f45" stroke-width="2.4" stroke-linecap="round" opacity=".62">
          <path d="M900 118 q10 -10 20 0 q10 -10 20 0" />
          <path d="M952 92 q7 -7 14 0 q7 -7 14 0" opacity=".8" />
          <path d="M866 152 q6 -6 12 0 q6 -6 12 0" opacity=".6" />
        </g>

        <!-- 远山 -->
        <path d="M0 322 C 140 274, 240 294, 360 308 C 500 324, 620 288, 760 304 C 900 320, 1040 282, 1180 300 C 1300 316, 1380 302, 1440 308 L1440 420 L0 420 Z" fill="#0f7a6a" opacity=".07" />

        <!-- 远景楼群 -->
        <g fill="#252a31" opacity=".11">
          <rect x="40" y="262" width="30" height="60" /><rect x="76" y="240" width="22" height="82" />
          <rect x="300" y="250" width="34" height="72" /><rect x="338" y="228" width="24" height="94" />
          <rect x="520" y="238" width="34" height="84" /><rect x="560" y="214" width="26" height="108" />
          <rect x="596" y="248" width="40" height="74" /><rect x="650" y="226" width="24" height="96" />
          <rect x="740" y="252" width="38" height="70" /><rect x="790" y="236" width="22" height="86" />
          <rect x="1088" y="244" width="34" height="78" /><rect x="1128" y="222" width="20" height="100" />
          <rect x="1186" y="248" width="36" height="74" /><rect x="1240" y="232" width="24" height="90" />
          <rect x="1300" y="254" width="42" height="68" /><rect x="1360" y="238" width="26" height="84" />
        </g>

        <!-- 南昌之星 -->
        <g stroke="#252a31" fill="none" opacity=".62">
          <g class="sp-wheel">
            <circle cx="210" cy="228" r="64" stroke-width="3" />
            <circle cx="210" cy="228" r="51" stroke-width="1.1" opacity=".55" />
            <path d="M274 228H146M265.4 260 154.6 196M242 283.4 178 172.6M210 292V164M178 283.4 242 172.6M154.6 260 265.4 196" stroke-width="1.5" />
            <g fill="#f2c14e" stroke="none">
              <circle cx="274" cy="228" r="4" /><circle cx="265.4" cy="260" r="4" /><circle cx="242" cy="283.4" r="4" />
              <circle cx="210" cy="292" r="4" /><circle cx="178" cy="283.4" r="4" /><circle cx="154.6" cy="260" r="4" />
              <circle cx="146" cy="228" r="4" /><circle cx="154.6" cy="196" r="4" /><circle cx="178" cy="172.6" r="4" />
              <circle cx="210" cy="164" r="4" /><circle cx="242" cy="172.6" r="4" /><circle cx="265.4" cy="196" r="4" />
            </g>
          </g>
          <path d="M210 228 176 322M210 228 244 322M186 286H234" stroke-width="3" />
        </g>

        <!-- 滕王阁 -->
        <g class="sp-pavilion" fill="#252a31" opacity=".84">
          <rect x="366" y="306" width="156" height="16" rx="2" />
          <rect x="382" y="292" width="124" height="14" />
          <rect x="394" y="258" width="100" height="34" />
          <path d="M380 258 Q 444 244 508 258 L 522 247 Q 478 236 444 241 Q 410 236 366 247 Z" />
          <rect x="404" y="222" width="80" height="30" />
          <path d="M392 222 Q 444 211 496 222 L 508 212 Q 474 203 444 207 Q 414 203 380 212 Z" />
          <rect x="414" y="190" width="60" height="26" />
          <path d="M402 190 Q 444 181 486 190 L 496 180 Q 468 173 444 177 Q 420 173 392 180 Z" />
          <path d="M416 178 Q 444 146 472 178 Z" />
          <rect x="442" y="136" width="4" height="20" rx="2" />
          <g fill="#f2c14e" opacity=".9">
            <rect x="408" y="268" width="7" height="11" rx="1" /><rect x="428" y="268" width="7" height="11" rx="1" />
            <rect x="448" y="268" width="7" height="11" rx="1" /><rect x="468" y="268" width="7" height="11" rx="1" />
            <rect x="420" y="232" width="6" height="9" rx="1" /><rect x="440" y="232" width="6" height="9" rx="1" />
            <rect x="460" y="232" width="6" height="9" rx="1" />
          </g>
        </g>

        <!-- 绳金塔 -->
        <g class="sp-pagoda" fill="#252a31" opacity=".6">
          <rect x="699" y="146" width="2.4" height="34" />
          <path d="M684 180 L716 180 L710 186 L690 186 Z" /><rect x="688" y="186" width="24" height="16" />
          <path d="M686 202 L714 202 L708 208 L692 208 Z" /><rect x="691" y="208" width="18" height="16" />
          <path d="M688 224 L712 224 L706 230 L694 230 Z" /><rect x="693" y="230" width="14" height="16" />
          <path d="M690 246 L710 246 L705 252 L695 252 Z" /><rect x="695" y="252" width="10" height="16" />
          <path d="M692 268 L708 268 L704 274 L696 274 Z" /><rect x="696" y="274" width="8" height="48" />
        </g>

        <!-- 八一大桥 -->
        <g class="sp-bridge" stroke="#252a31" fill="none" opacity=".58">
          <path d="M760 300H1190" stroke-width="4" stroke-linecap="round" />
          <path d="M900 300 912 204 924 300M904 252H920" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M1030 300 1042 204 1054 300M1034 252H1050" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M912 208 846 300M912 208 866 300M912 208 886 300M912 208 944 300M912 208 966 300M912 208 990 300" stroke-width="1.3" opacity=".75" />
          <path d="M1042 208 974 300M1042 208 996 300M1042 208 1016 300M1042 208 1074 300M1042 208 1096 300M1042 208 1120 300" stroke-width="1.3" opacity=".75" />
        </g>

        <!-- 近景楼群与绿地双子塔 -->
        <g fill="#252a31" opacity=".2">
          <rect x="0" y="270" width="44" height="52" /><rect x="50" y="288" width="30" height="34" />
          <rect x="88" y="256" width="36" height="66" /><rect x="132" y="276" width="24" height="46" />
          <rect x="292" y="280" width="40" height="42" /><rect x="336" y="264" width="24" height="58" />
          <rect x="530" y="276" width="34" height="46" /><rect x="568" y="290" width="44" height="32" />
          <rect x="620" y="268" width="22" height="54" /><rect x="728" y="280" width="40" height="42" />
          <rect x="776" y="292" width="30" height="30" /><rect x="1092" y="288" width="44" height="34" />
          <rect x="1190" y="274" width="34" height="48" /><rect x="1228" y="292" width="26" height="30" />
          <rect x="1262" y="260" width="40" height="62" /><rect x="1308" y="284" width="30" height="38" />
          <rect x="1344" y="268" width="44" height="54" /><rect x="1396" y="286" width="44" height="36" />
          <path d="M1136 322V172l16 -14v164Z" /><path d="M1158 322V166l16 10v146Z" />
        </g>

        <!-- 赣江 -->
        <path d="M0 318 C 180 306, 300 330, 460 322 C 640 314, 760 332, 940 322 C 1120 312, 1280 328, 1440 318 L1440 420 L0 420 Z" fill="url(#sp-river)" />
        <g fill="#f2c14e" opacity=".42">
          <rect x="1010" y="336" width="100" height="3" rx="1.5" />
          <rect x="1024" y="348" width="72" height="3" rx="1.5" opacity=".8" />
          <rect x="1036" y="360" width="48" height="2.6" rx="1.3" opacity=".65" />
        </g>
        <g class="sp-waves" fill="none" stroke-linecap="round">
          <path class="w1" d="M-60 344 C 140 334, 260 356, 440 346 C 620 336, 760 358, 940 346 C 1120 334, 1280 354, 1500 344" stroke="#0f7a6a" stroke-width="2.4" opacity=".45" />
          <path class="w2" d="M-60 368 C 160 358, 300 380, 480 370 C 660 360, 800 382, 980 370 C 1160 358, 1320 378, 1500 368" stroke="#f2c14e" stroke-width="2.4" opacity=".62" />
          <path class="w3" d="M-60 392 C 180 384, 340 402, 520 394 C 700 386, 860 404, 1040 394 C 1220 384, 1360 400, 1500 392" stroke="#c8402e" stroke-width="2" opacity=".34" />
          <path class="w-shine" d="M-60 368 C 160 358, 300 380, 480 370 C 660 360, 800 382, 980 370 C 1160 358, 1320 378, 1500 368" stroke="#fffdf8" stroke-width="2.6" opacity=".8" stroke-dasharray="70 720" />
        </g>
        <!-- 江上小船 -->
        <g transform="translate(984 346)">
          <g class="sp-boat">
            <path d="M0 12 L64 12 L54 24 L10 24 Z" fill="#252a31" opacity=".82" />
            <rect x="20" y="0" width="26" height="12" fill="#f4f0e6" stroke="#252a31" stroke-width="2" />
            <rect x="16" y="-4" width="34" height="4" rx="1" fill="#c8402e" />
            <path d="M46 -4V-20" stroke="#252a31" stroke-width="2" />
            <path d="M46 -20 58 -15 46 -11 Z" fill="#f2c14e" />
            <path d="M-30 18 q10 -4 20 0" fill="none" stroke="#fffdf8" stroke-width="2" stroke-linecap="round" opacity=".7" />
          </g>
        </g>
        <rect x="0" y="330" width="1440" height="90" fill="url(#sp-haze)" />
      </svg>
    </div>

    <div class="splash-verse" aria-hidden="true">豫章故郡 · 洪都新府<span>昌</span></div>

    <div class="splash-inner">
      <div class="splash-kicker"><i></i> 网上南昌 · NANCHANG ONLINE</div>
      <div class="splash-seal">昌</div>
      <template v-if="isError">
        <h1>加载未完成<small>LOAD FAILED</small></h1>
        <p class="splash-tagline">{{ tagline }}</p>
        <p class="splash-status">请确认本地服务已启动，然后刷新页面重试。</p>
        <button class="btn gold splash-retry" type="button" @click="reload">刷新重试</button>
      </template>
      <template v-else>
        <h1>网上南昌<small>NANCHANG ONLINE</small></h1>
        <p v-if="variant === 'loading'" class="splash-tagline">一座可以进去过日子的南昌。<br />30 分钟认得出它，3 小时走得完一条生活线，30 天后还记得那碗拌粉。</p>
        <p v-else class="splash-tagline">{{ tagline }}</p>
        <svg class="splash-river" viewBox="0 0 520 64" aria-hidden="true">
          <path d="M10 22 C 90 6, 160 38, 250 22 S 410 8, 510 24" stroke="#0f7a6a" stroke-width="2.6" opacity=".7" />
          <path d="M10 38 C 110 22, 180 54, 270 38 S 420 24, 510 40" stroke="#f2c14e" stroke-width="2.6" />
          <path d="M10 52 C 120 38, 190 66, 290 52 S 430 40, 510 54" stroke="#c8402e" stroke-width="2.2" opacity=".5" />
        </svg>
        <div class="splash-bar"><i></i></div>
        <p class="splash-status">{{ statusText }}</p>
        <div class="splash-meta">
          <span>真实 OSM 街区</span><span>一江两岸</span><span>12 处地标</span><span>游船 · 夜市 · 烟花</span>
        </div>
      </template>
    </div>

    <div class="splash-foot" aria-hidden="true">
      <span>赣江 · 滕王阁 · 八一大桥 · 南昌之星</span>
      <span>28.68°N · 115.86°E</span>
    </div>
  </div>
</template>
