<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{
  lastCheckedAt?: number;
}>(), {
  lastCheckedAt: 0,
});

const checkedText = computed(() => {
  if (!props.lastCheckedAt) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date(props.lastCheckedAt));
});

function reload(): void {
  window.location.reload();
}
</script>

<template>
  <div class="fade-screen maint-screen" role="alert" aria-live="assertive">
    <i class="maint-sun" aria-hidden="true"></i>
    <i class="maint-grain" aria-hidden="true"></i>
    <section class="maint-card">
      <div class="maint-brand">
        <span class="maint-seal" aria-hidden="true">昌</span>
        <span class="maint-brand-text">
          <strong>网上南昌</strong>
          <small>NANCHANG ONLINE</small>
        </span>
      </div>
      <p class="maint-kicker"><i aria-hidden="true"></i>CITY MAINTENANCE · 城市维护</p>
      <h1 class="maint-title">城市维护中<small>UNDER MAINTENANCE</small></h1>
      <p class="maint-lead">城市正在维护，请稍后刷新。</p>
      <p class="maint-hint">本页每分钟自动检测一次，维护结束后会自动刷新进入城市，也可以现在手动刷新重试。</p>
      <div class="maint-actions">
        <button class="maint-retry" type="button" @click="reload">
          刷新重试
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
        <span v-if="checkedText" class="maint-checked">最近检测 {{ checkedText }}</span>
      </div>
      <p class="maint-foot">豫章故郡 · 洪都新府 · 维护期间城市数据均已妥善保存</p>
    </section>
  </div>
</template>

<style scoped>
.maint-screen {
  padding: 24px 16px;
  overflow: hidden;
  text-align: left;
  background:
    radial-gradient(760px 500px at 78% 16%, rgba(246, 201, 92, .48), transparent 66%),
    radial-gradient(900px 560px at 4% 100%, rgba(15, 122, 106, .10), transparent 62%),
    linear-gradient(180deg, #f8efdc 0%, #f4ecdb 52%, #ebe2cf 100%);
  animation: maint-in 380ms ease both;
}
@keyframes maint-in { from { opacity: 0; } to { opacity: 1; } }

.maint-sun {
  position: absolute; right: 9%; top: 7%; width: clamp(160px, 21vw, 300px); aspect-ratio: 1; border-radius: 50%;
  background: radial-gradient(circle at 42% 40%, #ffeab6 0%, #f7c95c 52%, rgba(242, 193, 78, 0) 72%);
  box-shadow: 0 0 120px 34px rgba(246, 201, 92, .3);
  opacity: .8; pointer-events: none;
}
.maint-grain {
  position: absolute; inset: 0; pointer-events: none;
  background:
    repeating-linear-gradient(0deg, rgba(22, 24, 28, .022) 0 1px, transparent 1px 4px),
    radial-gradient(ellipse at 50% 42%, transparent 54%, rgba(22, 24, 28, .06) 100%);
}

.maint-card {
  position: relative; z-index: 2; width: min(560px, 100%);
  padding: clamp(26px, 4vw, 40px);
  border-radius: 24px; background: rgba(255, 253, 248, .9);
  border: 1px solid rgba(22, 24, 28, .1);
  box-shadow: 0 24px 64px rgba(70, 52, 24, .16), 0 2px 6px rgba(70, 52, 24, .06), inset 0 1px 0 rgba(255, 255, 255, .8);
  backdrop-filter: blur(10px);
}
.maint-brand { display: inline-flex; align-items: center; gap: 11px; }
.maint-seal {
  width: 38px; height: 38px; border-radius: 11px; display: grid; place-items: center;
  background: var(--ink); color: var(--lime); font: 900 19px/1 var(--serif);
  box-shadow: 0 6px 16px rgba(22, 24, 28, .16);
}
.maint-brand-text { display: flex; flex-direction: column; line-height: 1.1; }
.maint-brand-text strong { font: 900 17px/1.1 var(--serif); letter-spacing: .14em; color: var(--ink); white-space: nowrap; }
.maint-brand-text small { margin-top: 4px; font: 700 9.5px/1 var(--mono); letter-spacing: .22em; color: var(--muted); }

.maint-kicker {
  display: inline-flex; align-items: center; gap: 8px; margin: 26px 0 12px;
  font: 700 11px/1 var(--mono); letter-spacing: .18em; color: var(--jade);
}
.maint-kicker i { width: 7px; height: 7px; border-radius: 50%; background: var(--coral); box-shadow: 0 0 0 3px rgba(200, 64, 46, .15); }
.maint-title {
  margin: 0; font-family: var(--serif); font-weight: 900;
  font-size: clamp(36px, 4.8vw, 58px); line-height: 1.1; letter-spacing: .04em; color: var(--ink);
}
.maint-title small {
  display: block; margin-top: 10px; font: 700 10px/1 var(--mono);
  letter-spacing: .3em; color: var(--coral);
}
.maint-lead { margin: 16px 0 0; font-size: 15px; line-height: 1.8; color: var(--ink2); font-weight: 600; }
.maint-hint { margin: 6px 0 0; font-size: 12.5px; line-height: 1.7; color: var(--muted); }

.maint-actions { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; margin-top: 22px; }
.maint-retry {
  display: inline-flex; align-items: center; gap: 9px; min-height: 44px; padding: 11px 22px;
  border-radius: 12px; border: 1px solid var(--ink); background: var(--ink); color: var(--paper);
  font: 700 14px/1 var(--sans); letter-spacing: .04em;
  box-shadow: 0 10px 24px rgba(22, 24, 28, .18);
  transition: transform 140ms var(--ease-out), background-color 160ms ease;
}
.maint-retry:hover { background: #2a2f36; }
.maint-retry:active { transform: scale(.97); }
.maint-retry svg { width: 16px; height: 16px; }
.maint-checked { font: 700 11px/1 var(--mono); letter-spacing: .06em; color: var(--faint); }

.maint-foot {
  margin: 22px 0 0; padding-top: 14px; border-top: 1px dashed rgba(22, 24, 28, .12);
  font: 700 10px/1.6 var(--mono); letter-spacing: .1em; color: var(--faint);
}

@media (max-width: 720px) {
  .maint-card { padding: 22px 18px; border-radius: 20px; }
  .maint-seal { width: 34px; height: 34px; border-radius: 10px; font-size: 17px; }
  .maint-brand-text strong { font-size: 15px; }
  .maint-brand-text small { font-size: 8.5px; letter-spacing: .16em; }
  .maint-title { font-size: clamp(30px, 9vw, 40px); }
  .maint-lead { font-size: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  .maint-screen { animation: none; }
  .maint-retry { transition: none; }
}
</style>
