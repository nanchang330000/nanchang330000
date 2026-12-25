import { reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type Mail } from '../api';
import { errMsg } from './useFormat';

const mailForm = reactive({ title: '', body: '', coins: 0, recipient_id: '' });
const mails = ref<Mail[]>([]);

async function loadMails(): Promise<void> {
  try { mails.value = (await adminApi.mails()).mails; } catch (e) { ElMessage.error(errMsg(e)); }
}

async function sendMail(): Promise<void> {
  if (!mailForm.title.trim() || !mailForm.body.trim()) { ElMessage.warning('邮件标题与正文必填'); return; }
  try {
    await adminApi.createMail({ title: mailForm.title.trim(), body: mailForm.body.trim(), coins: Number(mailForm.coins) || 0, recipient_id: mailForm.recipient_id.trim() || undefined });
    mailForm.title = ''; mailForm.body = ''; mailForm.coins = 0; mailForm.recipient_id = '';
    ElMessage.success('邮件已寄出');
    await loadMails();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

/** 邮件页状态与动作 */
export function useMails() {
  return { mailForm, mails, loadMails, sendMail };
}
