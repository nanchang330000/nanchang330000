<script setup lang="ts">
import { useAuth } from '../composables/useAuth';

const emit = defineEmits<{ (e: 'submit'): void }>();
function submit(): void { emit('submit'); }

const { loginForm, loginError, loginBusy } = useAuth();
</script>

<template>
  <div class="login-screen">
    <section class="login-art" aria-hidden="true">
      <div class="art-grid"></div>
      <svg class="art-river" viewBox="0 0 900 1000" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="ad-river" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#1a5d72" stop-opacity=".55" />
            <stop offset="55%" stop-color="#1f7a8f" stop-opacity=".36" />
            <stop offset="100%" stop-color="#15495e" stop-opacity=".16" />
          </linearGradient>
          <radialGradient id="ad-glow">
            <stop offset="0%" stop-color="#f6c95c" stop-opacity=".52" />
            <stop offset="100%" stop-color="#f6c95c" stop-opacity="0" />
          </radialGradient>
        </defs>
        <path d="M680 -40 C 520 180, 470 350, 550 560 C 620 740, 520 880, 360 1040" fill="none" stroke="url(#ad-river)" stroke-width="170" />
        <g class="art-waves" fill="none" stroke-linecap="round">
          <path d="M680 -40 C 520 180, 470 350, 550 560 C 620 740, 520 880, 360 1040" stroke="#a7e3ee" stroke-width="1.5" stroke-dasharray="28 46" opacity=".3" />
          <path d="M680 -40 C 520 180, 470 350, 550 560 C 620 740, 520 880, 360 1040" stroke="#f2c14e" stroke-width="1.5" stroke-dasharray="8 140" opacity=".5" />
        </g>
        <g stroke="#f2c14e" stroke-opacity=".14" stroke-width="1.4" fill="none">
          <path d="M160 760 C 350 700, 520 740, 720 690 S 900 660, 1020 700" />
          <path d="M120 440 C 300 500, 500 460, 700 520 S 900 560, 1040 520" />
          <path d="M240 120 C 420 180, 600 140, 780 200" />
        </g>
        <g>
          <circle cx="760" cy="260" r="190" fill="url(#ad-glow)" />
          <g transform="translate(180 620)"><circle r="20" fill="url(#ad-glow)" /><circle r="4" fill="#ffd77a" /></g>
          <g transform="translate(690 420)"><circle r="20" fill="url(#ad-glow)" /><circle r="4" fill="#ffd77a" /></g>
          <g transform="translate(410 250)"><circle r="20" fill="url(#ad-glow)" /><circle r="4" fill="#ffd77a" /></g>
          <g transform="translate(780 760)"><circle r="20" fill="url(#ad-glow)" /><circle r="4" fill="#ffd77a" /></g>
        </g>
        <g class="art-skyline" fill="none" stroke="#f4f0e6" stroke-opacity=".18" stroke-width="2" stroke-linejoin="round">
          <path d="M0 900 H900" />
          <path d="M70 900V800H108V900M126 900V760H168V900M190 900V820H214V900" />
          <path d="M640 900V770H682V900M700 900V720H744V900M762 900V800H806V900" />
          <circle cx="320" cy="790" r="70" opacity=".6" />
          <circle cx="320" cy="790" r="48" opacity=".4" />
          <path d="M320 720V860M250 790H390M270 740 370 840M370 740 270 840" opacity=".55" />
          <path d="M430 900V840H560V900M446 840V812H544V840M460 812 495 770 530 812M478 770V740" opacity=".8" />
        </g>
      </svg>
      <div class="art-top">
        <span class="art-seal">昌</span>
        <span class="art-brand"><b>网上南昌 · 城主后台</b><small>NANCHANG ONLINE · ADMIN</small></span>
      </div>
      <div class="art-copy">
        <span class="art-kicker">COMMAND CENTER</span>
        <h1>把一座城，<br />交给会照料它的人。</h1>
        <p>举报、公告、活动、赛季与经济——一江两岸的日常，都在这里。</p>
        <div class="art-chips">
          <span>9,082 栋建筑</span><span>12 处地标</span><span>一江两岸</span>
        </div>
      </div>
      <div class="art-foot">
        <span>28.68°N · 115.86°E · 江西南昌</span>
        <span>第一版本 V1.0</span>
      </div>
    </section>

    <section class="login-panel">
      <form class="login-card" @submit.prevent="submit">
        <div class="login-brand">
          <span class="mini-seal">昌</span>
          <div><b>网上南昌</b><small>城主后台 · ADMIN</small></div>
        </div>
        <h2>城主登录</h2>
        <p class="login-desc">居民账号无法登录后台。请使用服务器部署环境中的管理员账号与密码。</p>
        <div class="field">
          <label>管理员账号</label>
          <el-input v-model="loginForm.username" placeholder="管理员账号" size="large" autocomplete="username" />
        </div>
        <div class="field">
          <label>密码</label>
          <el-input v-model="loginForm.password" type="password" placeholder="密码" show-password size="large" autocomplete="current-password" />
        </div>
        <div v-if="loginError" class="login-error">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></svg>
          {{ loginError }}
        </div>
        <el-button type="primary" native-type="submit" :loading="loginBusy" class="login-submit">登录</el-button>
        <p class="login-note">会话 Cookie 8 小时有效 · 所有写操作写入审计日志</p>
      </form>
    </section>
  </div>
</template>
