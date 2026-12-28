<script setup lang="ts">
import { computed, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import { ApiError } from '../api/client';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void }>();
const tab = ref<'register' | 'login'>('register');
const username = ref('');
const password = ref('');
const nickname = ref('');
const inviteCode = ref('');
const inviteRequired = computed(() => !!store.meta?.flags.invite_required);
const error = ref('');
const busy = ref(false);

async function submit(): Promise<void> {
  if (busy.value) return;
  error.value = '';
  busy.value = true;
  try {
    if (tab.value === 'register') {
      await store.register({ username: username.value.trim(), password: password.value, nickname: nickname.value.trim(), inviteCode: inviteCode.value.trim() });
    } else {
      await store.login(username.value.trim(), password.value);
    }
    emit('close');
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : (e instanceof Error ? e.message : '操作失败');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card narrow">
      <div class="panel-head">
        <div>
          <h2>{{ tab === 'register' ? '领取洪城居民证' : '欢迎回到南昌' }}</h2>
          <div class="sub">游客进度在注册时自动合并</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>
      <div class="tabs">
        <button :class="{ active: tab === 'register' }" @click="tab = 'register'; error = ''">注册</button>
        <button :class="{ active: tab === 'login' }" @click="tab = 'login'; error = ''">登录</button>
      </div>
      <form @submit.prevent="submit">
        <div class="field">
          <label>用户名（3 至 16 位中英文、数字或下划线）</label>
          <input v-model="username" autocomplete="username" maxlength="16" required />
        </div>
        <div v-if="tab === 'register'" class="field">
          <label>昵称（3 至 16 位中英文或数字，注册后不可改）</label>
          <input v-model="nickname" maxlength="16" required />
        </div>
        <div class="field">
          <label>密码（至少 8 位，含字母与数字）</label>
          <input v-model="password" type="password" :autocomplete="tab === 'register' ? 'new-password' : 'current-password'" required />
        </div>
        <div v-if="tab === 'register' && inviteRequired" class="field">
          <label>邀请码（内测需要）</label>
          <input v-model="inviteCode" maxlength="24" />
        </div>
        <div v-if="error" class="error-text" style="margin-bottom: 8px">{{ error }}</div>
        <div class="row between">
          <span class="hint">{{ tab === 'register' ? '登录名与 15 位居民号是两回事。' : '忘记密码？内测阶段请联系城主。' }}</span>
          <button class="btn gold" type="submit" :disabled="busy">{{ busy ? '请稍候…' : (tab === 'register' ? '注册并领证' : '登录') }}</button>
        </div>
      </form>
      <p class="hint" style="margin-top: 12px">注册即表示同意《隐私说明》：我们只收集用户名、昵称、密码哈希与必要的访问日志，不收集手机号与真实姓名。</p>
    </div>
  </div>
</template>
