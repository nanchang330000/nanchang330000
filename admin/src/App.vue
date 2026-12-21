<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, AdminApiError } from './api';

const loggedIn = ref(false);
const checking = ref(true);
const loginForm = reactive({ username: '', password: '' });
const loginError = ref('');
const loginBusy = ref(false);
const tab = ref('reports');

const reports = ref<any[]>([]);
const reportStatus = ref('open');
const resolveDialog = ref(false);
const resolving = ref<any>(null);
const resolveForm = reactive({ action: 'none', note: '' });

const players = ref<any[]>([]);
const playerQ = ref('');
const detail = ref<any>(null);
const sanctionForm = reactive({ type: 'warn', reason: '', note: '' });

const flags = ref<Record<string, boolean>>({});
const announcements = ref<any[]>([]);
const annForm = reactive({ title: '', body: '', hours: 24 });
const errors = ref<any[]>([]);
const invites = ref<any[]>([]);
const inviteForm = reactive({ code: '', max_uses: 50 });
const gates = ref<any>(null);
const opsSettings = reactive({ economy_multiplier: 1 });
const worldForm = reactive({ kind: 'fireworks', message: '', duration_s: 10 });
const worldCommands = ref<any[]>([]);
const mailForm = reactive({ title: '', body: '', coins: 0, recipient_id: '' });
const mails = ref<any[]>([]);
const seasons = ref<any[]>([]);
const seasonForm = reactive({ name: '', days: 30 });
const creatorStatus = ref('pending');
const creatorSubs = ref<any[]>([]);
const creatorNotes = reactive<Record<string, string>>({});

function errMsg(e: unknown): string {
  return e instanceof AdminApiError ? e.message : (e instanceof Error ? e.message : '操作失败');
}

const FLAG_LABELS: Record<string, string> = {
  presence_enabled: '同屏可见（presence_enabled）',
  fountain_event_enabled: '秋水广场喷泉事件（fountain_event_enabled）',
  flag_ceremony_enabled: '八一广场升旗观礼（flag_ceremony_enabled）',
  invite_required: '注册需要邀请码（invite_required）',
  dignity_mode_enabled: '庄重区模式（dignity_mode_enabled）',
  content_safety_api: '第三方内容安全接口（content_safety_api）',
};

async function loadReports(): Promise<void> {
  try { reports.value = (await adminApi.reports(reportStatus.value)).reports; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadPlayers(): Promise<void> {
  try { players.value = (await adminApi.players(playerQ.value.trim())).players; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadFlags(): Promise<void> {
  try { flags.value = (await adminApi.flags()).flags; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadAnnouncements(): Promise<void> {
  try { announcements.value = (await adminApi.announcements()).announcements; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadErrors(): Promise<void> {
  try { errors.value = (await adminApi.errors()).errors; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadInvites(): Promise<void> {
  try { invites.value = (await adminApi.invites()).invites; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadGates(): Promise<void> {
  try { gates.value = await adminApi.gates(); } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadOps(): Promise<void> {
  try { opsSettings.economy_multiplier = (await adminApi.opsSettings()).economy_multiplier; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadWorld(): Promise<void> {
  try { worldCommands.value = (await adminApi.worldCommands()).commands; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadMails(): Promise<void> {
  try { mails.value = (await adminApi.mails()).mails; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadSeasons(): Promise<void> {
  try { seasons.value = (await adminApi.seasons()).seasons; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function createSeason(): Promise<void> {
  if (!seasonForm.name.trim()) { ElMessage.warning('赛季名称必填'); return; }
  try {
    const ends = new Date(Date.now() + Number(seasonForm.days) * 86400 * 1000).toISOString();
    await adminApi.createSeason({ name: seasonForm.name.trim(), ends_at: ends });
    seasonForm.name = '';
    ElMessage.success('新赛季已开启，旧赛季已自动结束');
    await loadSeasons();
  } catch (e) { ElMessage.error(errMsg(e)); }
}
async function endSeason(s: any): Promise<void> {
  try { await adminApi.endSeason(s.id); ElMessage.success('赛季已结束'); await loadSeasons(); } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadCreator(): Promise<void> {
  try { creatorSubs.value = (await adminApi.creatorSubmissions(creatorStatus.value)).submissions; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function reviewCreator(s: any, approve: boolean): Promise<void> {
  try {
    const note = (creatorNotes[s.id] || '').trim();
    const res = await adminApi.reviewCreator(s.id, approve, note);
    ElMessage.success(approve ? `已通过并奖励作者 ${res.reward} 洪城币` : '已驳回');
    await loadCreator();
  } catch (e) { ElMessage.error(errMsg(e)); }
}
function payloadText(p: any): string {
  if (!p) return '';
  if (Array.isArray(p.stops)) return '站点：' + p.stops.join(' → ');
  if (p.intro) return '介绍：' + p.intro;
  if (Array.isArray(p.palette)) return '配色：' + p.palette.join(' ');
  return JSON.stringify(p);
}
async function saveMultiplier(): Promise<void> {
  try {
    const res = await adminApi.setOpsSettings({ economy_multiplier: Number(opsSettings.economy_multiplier) });
    opsSettings.economy_multiplier = res.economy_multiplier;
    ElMessage.success(`经济倍率已设为 ×${res.economy_multiplier}`);
  } catch (e) { ElMessage.error(errMsg(e)); }
}
async function sendWorldCommand(): Promise<void> {
  if (worldForm.kind === 'banner' && !worldForm.message.trim()) { ElMessage.warning('广播文案必填'); return; }
  try {
    await adminApi.createWorldCommand({ kind: worldForm.kind, message: worldForm.message.trim(), duration_s: Number(worldForm.duration_s) || 10 });
    worldForm.message = '';
    ElMessage.success('世界指令已下发');
    await loadWorld();
  } catch (e) { ElMessage.error(errMsg(e)); }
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

async function refreshTab(): Promise<void> {
  if (tab.value === 'reports') await loadReports();
  else if (tab.value === 'players') await loadPlayers();
  else if (tab.value === 'flags') await loadFlags();
  else if (tab.value === 'announcements') await loadAnnouncements();
  else if (tab.value === 'errors') await loadErrors();
  else if (tab.value === 'invites') await loadInvites();
  else if (tab.value === 'gates') await loadGates();
  else if (tab.value === 'world') { await loadOps(); await loadWorld(); }
  else if (tab.value === 'mail') await loadMails();
  else if (tab.value === 'seasons') await loadSeasons();
  else if (tab.value === 'creator') await loadCreator();
}

async function onTabChange(): Promise<void> { await refreshTab(); }

async function doLogin(): Promise<void> {
  if (loginBusy.value) return;
  loginBusy.value = true;
  loginError.value = '';
  try {
    await adminApi.login(loginForm.username.trim(), loginForm.password);
    loggedIn.value = true;
    loginForm.password = '';
    await refreshTab();
  } catch (e) {
    loginError.value = errMsg(e);
  } finally {
    loginBusy.value = false;
  }
}

async function doLogout(): Promise<void> {
  try { await adminApi.logout(); } catch { /* ignore */ }
  loggedIn.value = false;
  detail.value = null;
}

function openResolve(r: any): void {
  resolving.value = r;
  resolveForm.action = 'none';
  resolveForm.note = '';
  resolveDialog.value = true;
}

async function submitResolve(): Promise<void> {
  if (!resolving.value) return;
  if (!resolveForm.note.trim()) { ElMessage.warning('处理备注必填'); return; }
  try {
    await adminApi.resolveReport(resolving.value.id, resolveForm.action, resolveForm.note.trim());
    ElMessage.success('已处理');
    resolveDialog.value = false;
    await loadReports();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function viewPlayer(p: any): Promise<void> {
  try { detail.value = await adminApi.player(p.id); } catch (e) { ElMessage.error(errMsg(e)); }
}

async function submitSanction(): Promise<void> {
  if (!detail.value) return;
  if (!sanctionForm.reason.trim()) { ElMessage.warning('原因必填'); return; }
  try {
    await adminApi.sanction(detail.value.profile.account.id, { type: sanctionForm.type, reason: sanctionForm.reason.trim(), note: sanctionForm.note.trim() });
    ElMessage.success('处置已生效');
    sanctionForm.reason = '';
    sanctionForm.note = '';
    await viewPlayer({ id: detail.value.profile.account.id });
    await loadPlayers();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function liftSanction(s: any): Promise<void> {
  if (!detail.value) return;
  try {
    await adminApi.lift(detail.value.profile.account.id, s.id);
    ElMessage.success('已解除');
    await viewPlayer({ id: detail.value.profile.account.id });
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function rollbackTo(rev: number): Promise<void> {
  if (!detail.value) return;
  try {
    await adminApi.rollback(detail.value.profile.account.id, rev);
    ElMessage.success(`已回滚到 revision ${rev}，新版本号已递增`);
    await viewPlayer({ id: detail.value.profile.account.id });
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function toggleFlag(key: string, value: boolean): Promise<void> {
  try {
    await adminApi.setFlag(key, value);
    flags.value = { ...flags.value, [key]: value };
    ElMessage.success('已更新，60 秒内对客户端生效');
  } catch (e) { ElMessage.error(errMsg(e)); await loadFlags(); }
}

async function createAnnouncement(): Promise<void> {
  if (!annForm.title.trim() || !annForm.body.trim()) { ElMessage.warning('标题与正文必填'); return; }
  try {
    const ends = new Date(Date.now() + Number(annForm.hours) * 3600 * 1000).toISOString();
    await adminApi.createAnnouncement({ title: annForm.title.trim(), body: annForm.body.trim(), ends_at: ends });
    annForm.title = '';
    annForm.body = '';
    ElMessage.success('公告已发布');
    await loadAnnouncements();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function deactivateAnnouncement(a: any): Promise<void> {
  try {
    await adminApi.updateAnnouncement(a.id, { active: false });
    ElMessage.success('已下线');
    await loadAnnouncements();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function createInvite(): Promise<void> {
  try {
    const res = await adminApi.createInvite({ code: inviteForm.code.trim() || undefined, max_uses: Number(inviteForm.max_uses) || 50 });
    inviteForm.code = '';
    ElMessage.success(`邀请码 ${res.code} 已生成`);
    await loadInvites();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

async function revokeInvite(code: string): Promise<void> {
  try {
    await adminApi.revokeInvite(code);
    ElMessage.success('已作废');
    await loadInvites();
  } catch (e) { ElMessage.error(errMsg(e)); }
}

function pct(v: number | null | undefined): string {
  if (v === null || v === undefined) return '暂无数据';
  return (v * 100).toFixed(1) + '%';
}
function fmt(ts: string | null | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('zh-CN', { hour12: false });
}

onMounted(async () => {
  try {
    await adminApi.flags();
    loggedIn.value = true;
    await refreshTab();
  } catch {
    loggedIn.value = false;
  } finally {
    checking.value = false;
  }
});
</script>

<template>
  <div class="admin-shell">
    <header class="admin-head">
      <div class="head-brand">
        <span class="seal">昌</span>
        <div>
          <div class="brand">网上南昌 · 城主后台</div>
          <div class="sub">NANCHANG ONLINE ADMIN</div>
        </div>
      </div>
      <el-button v-if="loggedIn" size="small" @click="doLogout">退出后台</el-button>
    </header>

    <div v-if="checking" style="padding: 60px; text-align: center">正在检查后台会话…</div>

    <div v-else-if="!loggedIn" class="login-box">
      <h2>管理员登录</h2>
      <p class="sub">居民账号无法登录后台。使用 deploy/.env 中的 ADMIN_USERNAME 与 ADMIN_PASSWORD。</p>
      <form @submit.prevent="doLogin">
        <el-input v-model="loginForm.username" placeholder="管理员账号" style="margin-bottom: 10px" />
        <el-input v-model="loginForm.password" type="password" placeholder="密码" show-password style="margin-bottom: 10px" />
        <div v-if="loginError" class="err">{{ loginError }}</div>
        <el-button type="primary" native-type="submit" :loading="loginBusy" style="width: 100%">登录</el-button>
      </form>
    </div>

    <main v-else class="admin-main">
      <el-tabs v-model="tab" @tab-change="onTabChange">
        <el-tab-pane label="举报队列" name="reports">
          <div class="toolbar">
            <el-radio-group v-model="reportStatus" @change="loadReports">
              <el-radio-button label="open">待处理</el-radio-button>
              <el-radio-button label="reviewing">处理中</el-radio-button>
              <el-radio-button label="resolved">已处理</el-radio-button>
              <el-radio-button label="all">全部</el-radio-button>
            </el-radio-group>
            <el-button size="small" @click="loadReports">刷新</el-button>
          </div>
          <el-table :data="reports" border size="small" empty-text="暂无举报">
            <el-table-column label="时间" width="150"><template #default="{ row }">{{ fmt(row.created_at) }}</template></el-table-column>
            <el-table-column label="举报人" width="150"><template #default="{ row }">{{ row.reporter.nickname }}<br /><span class="mono">{{ row.reporter.resident_no }}</span></template></el-table-column>
            <el-table-column label="被举报人" width="150"><template #default="{ row }">{{ row.target.nickname }}<br /><span class="mono">{{ row.target.resident_no }}</span></template></el-table-column>
            <el-table-column prop="reason" label="原因" width="90" />
            <el-table-column prop="detail" label="说明" min-width="160" />
            <el-table-column prop="status" label="状态" width="90" />
            <el-table-column label="操作" width="110">
              <template #default="{ row }">
                <el-button v-if="row.status !== 'resolved'" size="small" type="danger" @click="openResolve(row)">处理</el-button>
                <span v-else class="sub">{{ row.action }}</span>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="玩家管理" name="players">
          <div class="toolbar">
            <el-input v-model="playerQ" placeholder="居民号 / 昵称 / 用户名" style="width: 260px" clearable @keyup.enter="loadPlayers" />
            <el-button size="small" type="primary" @click="loadPlayers">搜索</el-button>
          </div>
          <el-table :data="players" border size="small" empty-text="没有匹配的玩家">
            <el-table-column prop="resident_no" label="居民号" width="140" />
            <el-table-column prop="nickname" label="昵称" width="140" />
            <el-table-column prop="username" label="登录名" width="130" />
            <el-table-column prop="status" label="状态" width="90" />
            <el-table-column prop="balance" label="洪城币" width="90" />
            <el-table-column label="注册时间" width="150"><template #default="{ row }">{{ fmt(row.created_at) }}</template></el-table-column>
            <el-table-column label="操作" width="90"><template #default="{ row }"><el-button size="small" @click="viewPlayer(row)">查看</el-button></template></el-table-column>
          </el-table>

          <div v-if="detail" class="detail-card">
            <h3>{{ detail.profile.resident.nickname }} · {{ detail.profile.resident.resident_no }}</h3>
            <p class="sub">账号 {{ detail.profile.account.username }} · 状态 {{ detail.profile.account.status }} · 称号 {{ detail.profile.resident.title_id }} · 洪城币 {{ detail.profile.wallet.balance }} · 印章 {{ detail.profile.stamps.length }} 枚 · 任务 {{ detail.profile.quests.join('、') || '无' }}</p>
            <div class="detail-grid">
              <div>
                <h4>处置记录与新增处置</h4>
                <el-table :data="detail.sanctions" border size="small" empty-text="暂无处置">
                  <el-table-column prop="type" label="类型" width="70" />
                  <el-table-column prop="reason" label="原因" min-width="120" />
                  <el-table-column label="时间" width="140"><template #default="{ row }">{{ fmt(row.created_at) }}</template></el-table-column>
                  <el-table-column label="状态" width="80"><template #default="{ row }">{{ row.lifted_at ? '已解除' : '生效中' }}</template></el-table-column>
                  <el-table-column label="操作" width="80"><template #default="{ row }"><el-button v-if="!row.lifted_at" size="small" @click="liftSanction(row)">解除</el-button></template></el-table-column>
                </el-table>
                <div class="inline-form">
                  <el-select v-model="sanctionForm.type" style="width: 100px"><el-option label="警告" value="warn" /><el-option label="禁言" value="mute" /><el-option label="封禁" value="ban" /></el-select>
                  <el-input v-model="sanctionForm.reason" placeholder="原因（必填）" style="width: 160px" />
                  <el-input v-model="sanctionForm.note" placeholder="备注" style="width: 140px" />
                  <el-button size="small" type="danger" @click="submitSanction">执行处置</el-button>
                </div>
              </div>
              <div>
                <h4>存档版本（流水与印章不随回滚变化）</h4>
                <el-table :data="detail.revisions" border size="small" max-height="200">
                  <el-table-column prop="revision" label="revision" width="90" />
                  <el-table-column label="时间" min-width="140"><template #default="{ row }">{{ fmt(row.created_at) }}</template></el-table-column>
                  <el-table-column label="操作" width="90"><template #default="{ row }"><el-button size="small" @click="rollbackTo(row.revision)">回滚</el-button></template></el-table-column>
                </el-table>
                <h4>最近流水</h4>
                <el-table :data="detail.ledger" border size="small" max-height="180">
                  <el-table-column prop="delta" label="变动" width="60" />
                  <el-table-column prop="reason" label="原因" width="130" />
                  <el-table-column prop="balance_after" label="余额" width="70" />
                  <el-table-column label="时间" min-width="130"><template #default="{ row }">{{ fmt(row.created_at) }}</template></el-table-column>
                </el-table>
              </div>
            </div>
          </div>
        </el-tab-pane>

        <el-tab-pane label="特性开关" name="flags">
          <div class="flag-list">
            <div v-for="(val, key) in flags" :key="key" class="flag-row">
              <span>{{ FLAG_LABELS[key] || key }}</span>
              <el-switch :model-value="val" @change="(v: any) => toggleFlag(String(key), !!v)" />
            </div>
          </div>
          <p class="sub" style="margin-top: 12px">修改后客户端在下一次拉取 /api/v1/meta 时生效（60 秒内）。</p>
        </el-tab-pane>

        <el-tab-pane label="公告" name="announcements">
          <div class="inline-form" style="margin-bottom: 12px">
            <el-input v-model="annForm.title" placeholder="标题（≤30 字）" maxlength="30" style="width: 200px" />
            <el-input v-model="annForm.body" placeholder="正文（≤200 字）" maxlength="200" style="width: 320px" />
            <el-input-number v-model="annForm.hours" :min="1" :max="720" style="width: 130px" />
            <span class="sub">小时后结束</span>
            <el-button size="small" type="primary" @click="createAnnouncement">发布公告</el-button>
          </div>
          <el-table :data="announcements" border size="small" empty-text="暂无公告">
            <el-table-column prop="title" label="标题" width="180" />
            <el-table-column prop="body" label="正文" min-width="220" />
            <el-table-column label="结束时间" width="150"><template #default="{ row }">{{ fmt(row.ends_at) }}</template></el-table-column>
            <el-table-column label="状态" width="80"><template #default="{ row }">{{ row.active ? '生效中' : '已下线' }}</template></el-table-column>
            <el-table-column label="操作" width="90"><template #default="{ row }"><el-button v-if="row.active" size="small" @click="deactivateAnnouncement(row)">下线</el-button></template></el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="错误上报" name="errors">
          <el-table :data="errors" border size="small" empty-text="最近 7 天没有错误上报">
            <el-table-column prop="message" label="错误" min-width="220" />
            <el-table-column prop="app_build" label="构建" width="100" />
            <el-table-column prop="count" label="次数" width="70" />
            <el-table-column label="最近发生" width="150"><template #default="{ row }">{{ fmt(row.last_seen) }}</template></el-table-column>
            <el-table-column label="堆栈" min-width="200"><template #default="{ row }"><pre class="stack">{{ row.stack }}</pre></template></el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="邀请码" name="invites">
          <div class="inline-form" style="margin-bottom: 12px">
            <el-input v-model="inviteForm.code" placeholder="自定义邀请码（留空自动生成）" maxlength="24" style="width: 240px" />
            <el-input-number v-model="inviteForm.max_uses" :min="1" :max="10000" style="width: 140px" />
            <span class="sub">最大绑定数</span>
            <el-button size="small" type="primary" @click="createInvite">生成邀请码</el-button>
          </div>
          <el-table :data="invites" border size="small" empty-text="暂无邀请码">
            <el-table-column prop="code" label="邀请码" width="160" />
            <el-table-column label="已用 / 上限" width="120"><template #default="{ row }">{{ row.used_count }} / {{ row.max_uses }}</template></el-table-column>
            <el-table-column label="状态" width="90"><template #default="{ row }">{{ row.active ? '有效' : '已作废' }}</template></el-table-column>
            <el-table-column label="创建时间" width="160"><template #default="{ row }">{{ fmt(row.created_at) }}</template></el-table-column>
            <el-table-column label="操作" width="90"><template #default="{ row }"><el-button v-if="row.active" size="small" @click="revokeInvite(row.code)">作废</el-button></template></el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="世界导演" name="world">
          <h4>全球经济倍率（0.5 至 3.0）</h4>
          <p class="sub">仅作用于任务、印章、小游戏、活动、游船与母校打卡的正向收益；商店购买与游客合并钱包不受影响。</p>
          <div class="inline-form" style="margin-bottom: 18px">
            <el-input-number v-model="opsSettings.economy_multiplier" :min="0.5" :max="3" :step="0.1" :precision="1" style="width: 150px" />
            <span class="sub">× 当前倍率</span>
            <el-button size="small" type="primary" @click="saveMultiplier">保存倍率</el-button>
          </div>
          <h4>世界指令</h4>
          <p class="sub">在线居民通过同屏 WebSocket 立即收到效果；20 秒内重连的居民会补发一次。</p>
          <div class="inline-form" style="margin-bottom: 12px">
            <el-select v-model="worldForm.kind" style="width: 140px">
              <el-option label="赣江烟花" value="fireworks" />
              <el-option label="全城横幅" value="banner" />
            </el-select>
            <el-input v-model="worldForm.message" :placeholder="worldForm.kind === 'fireworks' ? '烟花文案（留空用默认）' : '广播文案（必填）'" maxlength="80" style="width: 300px" />
            <el-input-number v-model="worldForm.duration_s" :min="1" :max="60" style="width: 120px" />
            <span class="sub">秒</span>
            <el-button size="small" type="primary" @click="sendWorldCommand">发送指令</el-button>
          </div>
          <el-table :data="worldCommands" border size="small" empty-text="还没有世界指令">
            <el-table-column prop="kind" label="类型" width="100" />
            <el-table-column prop="message" label="文案" min-width="240" />
            <el-table-column prop="duration_s" label="时长(秒)" width="90" />
            <el-table-column label="下发时间" width="160"><template #default="{ row }">{{ fmt(row.created_at) }}</template></el-table-column>
            <el-table-column label="过期时间" width="160"><template #default="{ row }">{{ fmt(row.expires_at) }}</template></el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="邮件" name="mail">
          <div class="inline-form" style="margin-bottom: 12px">
            <el-input v-model="mailForm.title" placeholder="标题（≤40 字）" maxlength="40" style="width: 190px" />
            <el-input v-model="mailForm.body" placeholder="正文（≤500 字）" maxlength="500" style="width: 300px" />
            <el-input-number v-model="mailForm.coins" :min="0" :max="1000" style="width: 120px" />
            <span class="sub">洪城币附件</span>
            <el-input v-model="mailForm.recipient_id" placeholder="居民号或 UUID（留空全体）" style="width: 220px" />
            <el-button size="small" type="primary" @click="sendMail">寄出邮件</el-button>
          </div>
          <el-table :data="mails" border size="small" empty-text="还没有寄出邮件">
            <el-table-column prop="title" label="标题" width="160" />
            <el-table-column prop="body" label="正文" min-width="240" />
            <el-table-column prop="coins" label="洪城币" width="80" />
            <el-table-column label="收件人" width="150"><template #default="{ row }">{{ row.recipient_id ? (row.recipient_nickname || row.recipient_id) : '全体居民' }}</template></el-table-column>
            <el-table-column prop="claimed_count" label="已领/已读" width="90" />
            <el-table-column label="寄出时间" width="160"><template #default="{ row }">{{ fmt(row.created_at) }}</template></el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="赛季" name="seasons">
          <div class="inline-form" style="margin-bottom: 12px">
            <el-input v-model="seasonForm.name" placeholder="赛季名称（如 2027 春季校园联赛）" maxlength="40" style="width: 280px" />
            <el-input-number v-model="seasonForm.days" :min="1" :max="365" style="width: 130px" />
            <span class="sub">天后结束</span>
            <el-button size="small" type="primary" @click="createSeason">开启新赛季</el-button>
          </div>
          <p class="sub">开启新赛季会结束当前进行中的赛季；玩家收益（任务、印章、小游戏、活动、游船、母校打卡）自动累计为赛季积分。</p>
          <el-table :data="seasons" border size="small" empty-text="暂无赛季">
            <el-table-column prop="name" label="赛季" min-width="200" />
            <el-table-column label="开始" width="160"><template #default="{ row }">{{ fmt(row.starts_at) }}</template></el-table-column>
            <el-table-column label="结束" width="160"><template #default="{ row }">{{ fmt(row.ends_at) }}</template></el-table-column>
            <el-table-column label="状态" width="80"><template #default="{ row }">{{ row.active ? '进行中' : '已结束' }}</template></el-table-column>
            <el-table-column label="操作" width="90"><template #default="{ row }"><el-button v-if="row.active" size="small" @click="endSeason(row)">结束</el-button></template></el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="创作审核" name="creator">
          <div class="toolbar">
            <el-radio-group v-model="creatorStatus" @change="loadCreator">
              <el-radio-button label="pending">待审核</el-radio-button>
              <el-radio-button label="approved">已通过</el-radio-button>
              <el-radio-button label="rejected">已驳回</el-radio-button>
              <el-radio-button label="all">全部</el-radio-button>
            </el-radio-group>
            <el-button size="small" @click="loadCreator">刷新</el-button>
          </div>
          <el-table :data="creatorSubs" border size="small" empty-text="暂无投稿">
            <el-table-column label="类型" width="80"><template #default="{ row }">{{ row.kind }}</template></el-table-column>
            <el-table-column prop="title" label="标题" width="170" />
            <el-table-column label="内容" min-width="220"><template #default="{ row }">{{ payloadText(row.payload) }}</template></el-table-column>
            <el-table-column label="作者" width="150"><template #default="{ row }">{{ row.author.nickname }}<br /><span class="mono">{{ row.author.resident_no }}</span></template></el-table-column>
            <el-table-column prop="status" label="状态" width="80" />
            <el-table-column label="备注 / 操作" width="230">
              <template #default="{ row }">
                <template v-if="row.status === 'pending'">
                  <el-input v-model="creatorNotes[row.id]" placeholder="审核备注（可选）" size="small" style="margin-bottom: 6px" />
                  <el-button size="small" type="primary" @click="reviewCreator(row, true)">通过 +20</el-button>
                  <el-button size="small" @click="reviewCreator(row, false)">驳回</el-button>
                </template>
                <span v-else class="sub">{{ row.review_note || '—' }}</span>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="Gate 指标" name="gates">
          <div class="toolbar"><el-button size="small" @click="loadGates">刷新</el-button><span v-if="gates" class="sub">统计区间 {{ gates.from }} 至 {{ gates.to }}（Asia/Shanghai）</span></div>
          <template v-if="gates">
            <div class="stat-grid">
              <div class="stat"><div class="k">有效注册</div><div class="v">{{ gates.registrations }}</div></div>
              <div class="stat"><div class="k">首进加载 P50</div><div class="v">{{ gates.load_ms_p50 ? Math.round(gates.load_ms_p50) + ' ms' : '暂无' }}</div><div class="sub">目标 ≤ 8000</div></div>
              <div class="stat"><div class="k">首进加载 P90</div><div class="v">{{ gates.load_ms_p90 ? Math.round(gates.load_ms_p90) + ' ms' : '暂无' }}</div><div class="sub">目标 ≤ 15000</div></div>
              <div class="stat"><div class="k">分享率</div><div class="v">{{ pct(gates.share_rate) }}</div><div class="sub">分享者 {{ gates.sharers }} / 启动玩家 {{ gates.boot_players }} · 目标 ≥ 20%</div></div>
              <div class="stat"><div class="k">印章发放</div><div class="v">{{ gates.stamps_granted }}</div></div>
              <div class="stat"><div class="k">过早摊局数</div><div class="v">{{ gates.minigame_rounds }}</div><div class="sub">平均分 {{ gates.minigame_avg_score ? gates.minigame_avg_score.toFixed(1) : '暂无' }}</div></div>
              <div class="stat"><div class="k">喷泉到场</div><div class="v">{{ gates.fountain_attended }}</div></div>
            </div>
            <h4>次日留存（按首次进入日）</h4>
            <el-table :data="gates.retention" border size="small" empty-text="暂无 boot_ready 数据">
              <el-table-column prop="d0" label="D0" width="120" />
              <el-table-column prop="cohort" label="新玩家" width="100" />
              <el-table-column prop="retained_d1" label="次日回来" width="100" />
              <el-table-column label="次日留存"><template #default="{ row }">{{ pct(row.d1_rate) }}</template></el-table-column>
            </el-table>
            <h4>任务完成人数</h4>
            <pre class="stack">{{ JSON.stringify(gates.quest_completions, null, 2) }}</pre>
          </template>
        </el-tab-pane>
      </el-tabs>
    </main>

    <el-dialog v-model="resolveDialog" title="处理举报" width="460px">
      <p v-if="resolving">被举报人：{{ resolving.target.nickname }}（{{ resolving.target.resident_no }}） · 原因：{{ resolving.reason }}</p>
      <p v-if="resolving" class="sub">说明：{{ resolving.detail || '无' }}</p>
      <el-select v-model="resolveForm.action" style="width: 100%; margin-bottom: 10px">
        <el-option label="无违规，不处理" value="none" />
        <el-option label="警告" value="warn" />
        <el-option label="禁言" value="mute" />
        <el-option label="封禁（立即下线并禁止登录）" value="ban" />
      </el-select>
      <el-input v-model="resolveForm.note" type="textarea" :rows="3" placeholder="处理备注（必填）" />
      <template #footer>
        <el-button @click="resolveDialog = false">取消</el-button>
        <el-button type="danger" @click="submitResolve">确认处理</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style>
body {
  margin: 0; color: #16181c;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
  background:
    radial-gradient(900px 420px at 92% -6%, rgba(200, 64, 46, .08), transparent 60%),
    radial-gradient(820px 420px at 0% 104%, rgba(15, 122, 106, .08), transparent 60%),
    #f4f0e6;
  min-height: 100vh;
}
.admin-shell { min-height: 100vh; }
.admin-head {
  display: flex; justify-content: space-between; align-items: center; padding: 16px 32px;
  background: #16181c; color: #f4f0e6; border-bottom: 3px solid #f2c14e;
  box-shadow: 0 6px 24px rgba(22, 24, 28, .22);
}
.head-brand { display: flex; align-items: center; gap: 12px; }
.head-brand .seal {
  width: 38px; height: 38px; border-radius: 11px; display: grid; place-items: center;
  background: #f2c14e; color: #16181c; font-family: "Songti SC", "STSong", serif; font-weight: 900; font-size: 21px;
}
.admin-head .brand { font-family: "Songti SC", "STSong", serif; font-size: 21px; font-weight: 900; letter-spacing: .02em; }
.admin-head .sub { color: #9aa3ae; font-size: 11px; letter-spacing: .14em; font-family: ui-monospace, Menlo, monospace; margin-top: 2px; }
.admin-main { max-width: 1320px; margin: 0 auto; padding: 22px 28px 48px; }
.admin-main .el-tabs {
  background: #fffdf8; border: 1px solid #ddd5c3; border-radius: 16px;
  padding: 10px 18px 20px; box-shadow: 0 10px 28px rgba(22, 24, 28, .07);
}
.admin-main .el-tabs__item { font-weight: 700; }
.admin-main .el-tabs__item.is-active { color: #0f7a6a; }
.admin-main .el-tabs__active-bar { background: #f2c14e; height: 3px; border-radius: 2px; }
.admin-main .el-table th.el-table__cell { background: #f6f1e6 !important; color: #252a31; font-weight: 700; }
.admin-main .el-table { border-radius: 10px; overflow: hidden; }
.admin-main h4 { font-size: 13px; color: #252a31; }
.admin-main .el-button--primary { --el-button-bg-color: #16181c; --el-button-border-color: #16181c; --el-button-hover-bg-color: #252a31; --el-button-hover-border-color: #252a31; }
.login-box {
  max-width: 400px; margin: 72px auto; background: #fffdf8; border: 1px solid #ddd5c3;
  border-radius: 18px; padding: 30px 30px 26px; box-shadow: 0 18px 48px rgba(22, 24, 28, .12);
  position: relative; overflow: hidden;
}
.login-box::before { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 4px; background: linear-gradient(90deg, #c8402e, #f2c14e); }
.login-box h2 { font-family: "Songti SC", "STSong", serif; font-size: 26px; margin: 0 0 4px; }
.login-box .sub { color: #6c6a60; font-size: 12px; margin-bottom: 16px; line-height: 1.6; }
.login-box .err { color: #c8402e; font-size: 12px; margin-bottom: 8px; }
.toolbar { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; flex-wrap: wrap; }
.inline-form { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 10px; }
.sub { color: #6c6a60; font-size: 12px; }
.mono { font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
.flag-list { display: flex; flex-direction: column; gap: 8px; max-width: 580px; }
.flag-row {
  display: flex; justify-content: space-between; align-items: center; background: #fffdf8;
  border: 1px solid #e6dfd0; border-radius: 12px; padding: 11px 15px;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), box-shadow 160ms ease;
}
.flag-row:hover { transform: translateY(-1px); box-shadow: 0 6px 16px rgba(22, 24, 28, .08); }
.detail-card {
  margin-top: 16px; background: #fffdf8; border: 1px solid #ddd5c3; border-radius: 16px;
  padding: 18px; box-shadow: 0 8px 22px rgba(22, 24, 28, .06);
}
.detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.detail-card h4 { margin: 12px 0 6px; font-size: 13px; }
.stack { white-space: pre-wrap; word-break: break-all; font-size: 11px; margin: 0; max-height: 120px; overflow: auto; }
.stat-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 11px; margin-bottom: 16px; }
.stat {
  background: #fffdf8; border: 1px solid #e6dfd0; border-radius: 14px; padding: 13px 15px;
  box-shadow: 0 3px 10px rgba(22, 24, 28, .04);
}
.stat .k { color: #6c6a60; font-size: 12px; font-weight: 600; }
.stat .v { font-size: 27px; font-weight: 800; font-family: ui-monospace, Menlo, monospace; line-height: 1.3; }
.el-dialog { border-radius: 16px !important; }
@media (max-width: 800px) { .detail-grid { grid-template-columns: 1fr; } .admin-head { padding: 14px 18px; } .admin-main { padding: 16px 14px 36px; } }
</style>
