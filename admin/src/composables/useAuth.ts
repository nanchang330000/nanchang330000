import { reactive, ref } from 'vue';

const loggedIn = ref(false);
const checking = ref(true);
const loginForm = reactive({ username: '', password: '' });
const loginError = ref('');
const loginBusy = ref(false);

/** 后台登录态与登录表单（全应用单例） */
export function useAuth() {
  return { loggedIn, checking, loginForm, loginError, loginBusy };
}
