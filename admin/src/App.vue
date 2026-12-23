<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, AdminApiError } from './api';

type NavItem = { id: string; label: string; kicker: string; desc: string; icon: string };
type NavGroup = { label: string; items: NavItem[] };

const ICON = {
  overview: 'M4 13h6V4H4v9Zm10 7h6V4h-6v16ZM4 20h6v-4H4v4Zm10-6h6v3h-6v-3Z',
  reports: 'M6 3h12a1 1 0 0 1 1 1v16l-3-2-4 2-4-2-3 2V4a1 1 0 0 1 1-1Zm3 5h6M9 12h6',
  users: 'M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20M9.5 10.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM17 11a3 3 0 1 0 0-6M21 20v-1.3a3.4 3.4 0 0 0-2.4-3.2',
  creator: 'M12 3.5 14.6 9l6 .9-4.3 4.2 1 6-5.3-2.8-5.3 2.8 1-6L3.4 9.9l6-.9L12 3.5Z',
  announcements: 'M4 10v4a1 1 0 0 0 1 1h2l4 4V5L7 9H5a1 1 0 0 0-1 1Zm11-2.5a6 6 0 0 1 0 9M18 5a10 10 0 0 1 0 14',
  mail: 'M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm-.5 1.5L12 13l8.5-5.5',
  world: 'M4 6h16v12H4zM8 3v3M16 3v3M8 18v3M16 18v3M8 10h8M8 14h5',
  seasons: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Zm10 1h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3',
  invites: 'M15 7a4 4 0 1 1-3.9 5H4v3h2v2h3v-2h2.1A4 4 0 1 1 15 7Z',
  flags: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6',
  errors: 'M12 4 2.8 19.5A1.5 1.5 0 0 0 4.1 22h15.8a1.5 1.5 0 0 0 1.3-2.5L12 4Zm0 6.5v4M12 17.5h.01',
  gates: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  moderation: 'M12 3 4 6v5c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V6l-8-3Zm-3 9 2.2 2.2L15.5 10',
};
const NAV_GROUPS: NavGroup[] = [
  { label: '工作台', items: [
    { id: 'overview', label: '运营总览', kicker: 'OVERVIEW', desc: '一眼掌握洪城今日待办、关键指标与系统状态。', icon: ICON.overview },
  ] },
  { label: '社区治理', items: [
    { id: 'reports', label: '举报队列', kicker: 'REPORTS', desc: '处理居民举报，警告、禁言或封禁违规账号。', icon: ICON.reports },
    { id: 'players', label: '玩家管理', kicker: 'PLAYERS', desc: '检索居民档案，查看处置、流水与存档版本。', icon: ICON.users },
    { id: 'creator', label: '创作审核', kicker: 'CREATOR REVIEW', desc: '审核居民投稿的路线、店铺与校服模板。', icon: ICON.creator },
    { id: 'moderation', label: '内容安全', kicker: 'MODERATION', desc: '维护敏感词库并热更新，巡查全城与附近频道消息。', icon: ICON.moderation },
  ] },
  { label: '城市运营', items: [
    { id: 'announcements', label: '公告', kicker: 'ANNOUNCEMENTS', desc: '发布站内公告，在客户端 HUD 顶部展示。', icon: ICON.announcements },
    { id: 'mail', label: '邮件', kicker: 'MAIL', desc: '向指定居民或全体寄出城主来信与洪城币。', icon: ICON.mail },
    { id: 'world', label: '世界导演', kicker: 'WORLD DIRECTOR', desc: '调节经济倍率，实时下发全城烟花与广播。', icon: ICON.world },
    { id: 'seasons', label: '赛季', kicker: 'SEASONS', desc: '开启或结束校园联赛赛季，查看历史赛季。', icon: ICON.seasons },
  ] },
  { label: '增长与配置', items: [
    { id: 'invites', label: '邀请码', kicker: 'INVITES', desc: '管理内测邀请码与使用额度，控制注册入口。', icon: ICON.invites },
    { id: 'flags', label: '特性开关', kicker: 'FEATURE FLAGS', desc: '开启或关闭玩法模块，客户端 60 秒内生效。', icon: ICON.flags },
  ] },
  { label: '系统', items: [
    { id: 'errors', label: '错误上报', kicker: 'CLIENT ERRORS', desc: '查看最近 7 天客户端错误聚合与堆栈。', icon: ICON.errors },
    { id: 'gates', label: 'Gate 指标', kicker: 'GATE METRICS', desc: '按日聚合 Gate 1 与 Gate 2 的关键验证指标。', icon: ICON.gates },
  ] },
];
const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

const loggedIn = ref(false);
const checking = ref(true);
const loginForm = reactive({ username: '', password: '' });
const loginError = ref('');
const loginBusy = ref(false);
const tab = ref('overview');
const pageLoading = ref(false);

const currentPage = computed(() => NAV_ITEMS.find((x) => x.id === tab.value) ?? NAV_ITEMS[0]);
const todayText = computed(() => {
  const d = new Date();
  const date = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(d);
  const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }).format(d);
  return `${date} · ${time} CST`;
});

const reports = ref<any[]>([]);
const reportStatus = ref('open');
const resolveDialog = ref(false);
const resolving = ref<any>(null);
const resolveForm = reactive({ action: 'none', note: '' });

const players = ref<any[]>([]);
const playerQ = ref('');
const detail = ref<any>(null);
const playerDrawerOpen = ref(false);
const sanctionForm = reactive({ type: 'warn', reason: '', note: '' });

const flags = ref<Record<string, boolean>>({});
const announcements = ref<any[]>([]);
const annForm = reactive({ title: '', body: '', hours: 24 });
const errors = ref<any[]>([]);
const invites = ref<any[]>([]);
const inviteForm = reactive({ code: '', max_uses: 50 });
const copiedCode = ref('');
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
const moderationWordsText = ref('');
const moderationWordCount = ref(0);
const savingModerationWords = ref(false);
const recentChat = ref<any[]>([]);
const recentChatMax = ref(200);

const overview = reactive({
  loaded: false,
  reports: [] as any[],
  flags: {} as Record<string, boolean>,
  invites: [] as any[],
  errors: [] as any[],
  gates: null as any,
  pendingCreator: 0,
  seasons: [] as any[],
});

function errMsg(e: unknown): string {
  return e instanceof AdminApiError ? e.message : (e instanceof Error ? e.message : '操作失败');
}

const FLAG_META: Record<string, { title: string; desc: string; tone: string }> = {
  presence_enabled: { title: '同屏可见', desc: '居民在同一线路互相可见，每线 300 人，最多 8 条线。', tone: 'jade' },
  fountain_event_enabled: { title: '秋水广场喷泉', desc: '每日 19:30 喷泉事件、到场奖励与语音预告。', tone: 'jade' },
  flag_ceremony_enabled: { title: '八一广场升旗观礼', desc: '周末 08:00 升旗仪式，庄重区观礼模式。', tone: 'gold' },
  invite_required: { title: '注册需要邀请码', desc: '内测阶段开启后，新居民注册必须填写有效邀请码。', tone: 'coral' },
  dignity_mode_enabled: { title: '庄重区模式', desc: '纪念馆与广场只做观礼、史料与讲解，不摆放载具。', tone: 'ink' },
  content_safety_api: { title: '第三方内容安全', desc: '昵称与文本内容走外部内容安全接口（预留）。', tone: 'ink' },
  maintenance_mode: { title: '维护模式', desc: '开启后玩家 API 与联机入口返回维护提示，后台仍可使用。', tone: 'coral' },
  chat_enabled: { title: '全线聊天', desc: '关闭后全城频道、附近 150 米频道与好友私信将全部禁用。', tone: 'jade' },
};
const flagEntries = computed(() => Object.entries(flags.value).map(([key, value]) => ({
  key, value, ...(FLAG_META[key] ?? { title: key, desc: '', tone: 'ink' }),
})));

const overviewUnresolved = computed(() => overview.reports.filter((r) => r.status !== 'resolved').length);
const overviewActiveInvites = computed(() => overview.invites.filter((i) => i.active && i.used_count < i.max_uses).length);
const overviewEnabledFlags = computed(() => Object.values(overview.flags).filter(Boolean).length);
const overviewErrorTotal = computed(() => overview.errors.reduce((sum, e) => sum + Number(e.count || 0), 0));
const activeSeason = computed(() => seasons.value.find((s) => s.active) ?? null);
const pendingInviteCount = computed(() => invites.value.filter((i) => i.active && i.used_count < i.max_uses).length);
const totalLedger = computed(() => (detail.value?.ledger ?? []).length);

const QUEST_LABELS: Record<string, string> = {
  q_downstairs: '下楼取车', q_breakfast: '拌粉初体验', q_metro: '地铁过江', q_first_stamp: '第一枚印章',
};
const questEntries = computed(() => {
  const raw = gates.value?.quest_completions ?? {};
  const rows = Object.entries(raw).map(([id, count]) => ({ id, label: QUEST_LABELS[id] ?? id, count: Number(count) || 0 }));
  const max = Math.max(1, ...rows.map((r) => r.count));
  return rows.sort((a, b) => b.count - a.count).map((r) => ({ ...r, pct: Math.round((r.count / max) * 100) }));
});
const funnelSteps = computed(() => {
  const f = gates.value?.funnel;
  if (!f) return [];
  return [
    { label: '注册成功', count: Number(f.registered) || 0, rate: f.registered ? 1 : 0 },
    { label: '完成首任务', count: Number(f.first_quest) || 0, rate: Number(f.quest_rate) || 0 },
    { label: '完成首玩法', count: Number(f.first_play) || 0, rate: Number(f.play_rate) || 0 },
    { label: '首次购买', count: Number(f.first_purchase) || 0, rate: Number(f.purchase_rate) || 0 },
    { label: '次日回访', count: Number(f.d1_returned) || 0, rate: Number(f.d1_rate) || 0 },
  ];
});

const REPORT_STATUSES = [
  { key: 'open', label: '待处理' },
  { key: 'reviewing', label: '处理中' },
  { key: 'resolved', label: '已处理' },
  { key: 'all', label: '全部' },
];
const CREATOR_STATUSES = [
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已驳回' },
  { key: 'all', label: '全部' },
];
const REPORT_REASON: Record<string, string> = { nickname: '不当昵称', behavior: '不当行为', other: '其他' };
const REPORT_ACTION: Record<string, string> = { none: '不处理', warn: '警告', mute: '禁言', ban: '封禁' };
const CREATOR_KIND: Record<string, { label: string; tone: string }> = {
  route: { label: '路线', tone: 'jade' }, shop: { label: '店铺', tone: 'gold' }, uniform: { label: '校服', tone: 'coral' },
};
const CREATOR_STATE: Record<string, string> = { pending: '待审核', approved: '已通过', rejected: '已驳回' };
const SANCTION_LABEL: Record<string, string> = { warn: '警告', mute: '禁言', ban: '封禁' };
const TITLE_LABEL: Record<string, string> = { title_new_resident: '新居民', title_new_nanchang: '新南昌人' };

function initialOf(name: string | null | undefined): string {
  const s = (name || '?').trim();
  return s.slice(0, 1).toUpperCase();
}
function reasonLabel(v: string): string { return REPORT_REASON[v] ?? v; }
function actionLabel(v: string): string { return REPORT_ACTION[v] ?? v; }
function creatorKind(k: string): { label: string; tone: string } { return CREATOR_KIND[k] ?? { label: k, tone: 'ink' }; }
function creatorState(s: string): string { return CREATOR_STATE[s] ?? s; }
function creatorIsPending(s: string): boolean { return s === 'pending'; }
function flagLabel(key: string): string { return FLAG_META[key]?.title ?? key; }
function titleLabel(id: string | null | undefined): string { return TITLE_LABEL[id || ''] ?? (id || '—'); }
function questLabel(id: string): string { return QUEST_LABELS[id] ?? id; }
function netAsset(v: number | string): string {
  const n = Number(v || 0);
  return n > 0 ? `+${n}` : `${n}`;
}

async function loadOverview(): Promise<void> {
  const results = await Promise.allSettled([
    adminApi.reports('all'), adminApi.flags(), adminApi.invites(), adminApi.errors(),
    adminApi.gates(), adminApi.creatorSubmissions('pending'), adminApi.seasons(),
  ]);
  const [r, f, i, e, g, c, s] = results;
  if (r.status === 'fulfilled') overview.reports = r.value.reports;
  if (f.status === 'fulfilled') overview.flags = f.value.flags;
  if (i.status === 'fulfilled') overview.invites = i.value.invites;
  if (e.status === 'fulfilled') overview.errors = e.value.errors;
  if (g.status === 'fulfilled') overview.gates = g.value;
  if (c.status === 'fulfilled') overview.pendingCreator = c.value.submissions.length;
  if (s.status === 'fulfilled') overview.seasons = s.value.seasons;
  overview.loaded = true;
}

async function loadReports(): Promise<void> {
  try { reports.value = (await adminApi.reports(reportStatus.value)).reports; } catch (e) { ElMessage.error(errMsg(e)); }
}
async function setReportStatus(status: string): Promise<void> {
  reportStatus.value = status;
  await loadReports();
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
async function setCreatorStatus(status: string): Promise<void> {
  creatorStatus.value = status;
  await loadCreator();
}
async function reviewCreator(s: any, approve: boolean): Promise<void> {
  try {
    const note = (creatorNotes[s.id] || '').trim();
    const res = await adminApi.reviewCreator(s.id, approve, note);
    ElMessage.success(approve ? `已通过并奖励作者 ${res.reward} 洪城币` : '已驳回');
    await loadCreator();
  } catch (e) { ElMessage.error(errMsg(e)); }
}
async function loadModerationWords(): Promise<void> {
  const res = await adminApi.moderationWords();
  moderationWordsText.value = res.words.join('\n');
  moderationWordCount.value = res.words.length;
}
async function loadRecentChat(): Promise<void> {
  const res = await adminApi.recentChat(100);
  recentChat.value = res.messages;
  recentChatMax.value = res.max;
}
async function loadModeration(): Promise<void> {
  const results = await Promise.allSettled([loadModerationWords(), loadRecentChat(), loadFlags()]);
  for (const r of results) {
    if (r.status === 'rejected') ElMessage.error(errMsg(r.reason));
  }
}
async function saveModerationWords(): Promise<void> {
  if (savingModerationWords.value) return;
  const words = moderationWordsText.value.split(/\r?\n/).map((w) => w.trim()).filter((w) => w.length > 0);
  if (!words.length) { ElMessage.warning('至少保留 1 个敏感词'); return; }
  if (words.length > 200) { ElMessage.warning('敏感词最多 200 个'); return; }
  savingModerationWords.value = true;
  try {
    const res = await adminApi.saveModerationWords(words);
    moderationWordsText.value = res.words.join('\n');
    moderationWordCount.value = res.words.length;
    ElMessage.success(`敏感词库已热更新（${res.words.length} 个）`);
  } catch (e) {
    ElMessage.error(errMsg(e));
  } finally {
    savingModerationWords.value = false;
  }
}
async function muteFromChat(msg: any, hours: number): Promise<void> {
  try {
    await adminApi.sanction(msg.from, {
      type: 'mute',
      reason: '聊天巡查禁言',
      note: String(msg.body || '').slice(0, 50),
      expires_at: new Date(Date.now() + hours * 3600 * 1000).toISOString(),
    });
    ElMessage.success(`已禁言 ${msg.nickname || '该居民'} ${hours} 小时`);
    await loadRecentChat();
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
function setMultiplierPreset(v: number): void { opsSettings.economy_multiplier = v; }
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
  pageLoading.value = true;
  try {
    if (tab.value === 'overview') await loadOverview();
    else if (tab.value === 'reports') await loadReports();
    else if (tab.value === 'players') await loadPlayers();
    else if (tab.value === 'flags') await loadFlags();
    else if (tab.value === 'announcements') await loadAnnouncements();
    else if (tab.value === 'errors') await loadErrors();
    else if (tab.value === 'invites') { await Promise.all([loadInvites(), loadFlags()]); }
    else if (tab.value === 'gates') await loadGates();
    else if (tab.value === 'world') { await Promise.all([loadOps(), loadWorld()]); }
    else if (tab.value === 'mail') await loadMails();
    else if (tab.value === 'seasons') await loadSeasons();
    else if (tab.value === 'creator') await loadCreator();
    else if (tab.value === 'moderation') await loadModeration();
  } finally {
    pageLoading.value = false;
  }
}

async function selectTab(id: string): Promise<void> {
  if (tab.value === id) return;
  tab.value = id;
  playerDrawerOpen.value = false;
  await refreshTab();
}

async function doLogin(): Promise<void> {
  if (loginBusy.value) return;
  loginBusy.value = true;
  loginError.value = '';
  try {
    await adminApi.login(loginForm.username.trim(), loginForm.password);
    loggedIn.value = true;
    loginForm.password = '';
    tab.value = 'overview';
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
  playerDrawerOpen.value = false;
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
  try {
    detail.value = await adminApi.player(p.id);
    playerDrawerOpen.value = true;
  } catch (e) { ElMessage.error(errMsg(e)); }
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

async function copyInvite(code: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    copiedCode.value = code;
    ElMessage.success('邀请码已复制');
    setTimeout(() => { if (copiedCode.value === code) copiedCode.value = ''; }, 1800);
  } catch {
    ElMessage.info('复制失败，请手动选中邀请码');
  }
}

function pct(v: number | null | undefined): string {
  if (v === null || v === undefined) return '暂无数据';
  return (v * 100).toFixed(1) + '%';
}
function fmt(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('zh-CN', { hour12: false });
}
function fmtShort(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}
function dayText(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}
function metricStatus(v: number | null | undefined, target: number): 'good' | 'warn' | 'none' {
  if (v === null || v === undefined) return 'none';
  return v <= target ? 'good' : 'warn';
}
function rateStatus(v: number | null | undefined, target: number): 'good' | 'warn' | 'none' {
  if (v === null || v === undefined) return 'none';
  return v >= target ? 'good' : 'warn';
}
function inviteUsage(i: any): number {
  if (!i.max_uses) return 0;
  return Math.min(100, Math.round((Number(i.used_count || 0) / Number(i.max_uses)) * 100));
}
function inviteExpired(i: any): boolean {
  return !i.active || i.used_count >= i.max_uses;
}
function fmtCstTime(at: number | null | undefined): string {
  if (!at) return '—';
  const d = new Date(Number(at) + 8 * 3600 * 1000);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().slice(11, 19);
}
function shortId(id: string | null | undefined): string {
  return (id || '').slice(0, 8) || '—';
}
function chatScopeLabel(scope: string): string {
  return scope === 'city' ? '全城' : '附近';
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
  <div v-if="checking" class="boot-screen">
    <div class="boot-seal">昌</div>
    <div class="boot-title">正在核对城主会话</div>
    <div class="boot-sub">NANCHANG ONLINE · ADMIN</div>
  </div>

  <div v-else-if="!loggedIn" class="login-screen">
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
      <form class="login-card" @submit.prevent="doLogin">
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

  <div v-else class="admin-layout">
    <aside class="sidebar">
      <button class="side-brand" type="button" @click="selectTab('overview')">
        <span class="side-seal">昌</span>
        <span class="side-brand-text"><strong>网上南昌</strong><small>城主后台 · ADMIN</small></span>
      </button>

      <nav class="side-nav" role="tablist" aria-label="后台功能">
        <template v-for="group in NAV_GROUPS" :key="group.label">
          <div class="nav-group">{{ group.label }}</div>
          <button
            v-for="item in group.items"
            :key="item.id"
            type="button"
            role="tab"
            :aria-selected="tab === item.id"
            class="nav-item"
            :class="{ active: tab === item.id }"
            @click="selectTab(item.id)"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="item.icon" /></svg>
            <span class="nav-label">{{ item.label }}</span>
            <span v-if="item.id === 'reports' && overviewUnresolved" class="nav-badge warn">{{ overviewUnresolved }}</span>
            <span v-else-if="item.id === 'creator' && overview.pendingCreator" class="nav-badge">{{ overview.pendingCreator }}</span>
          </button>
        </template>
      </nav>

      <div class="side-foot">
        <div class="admin-chip">
          <span class="avatar">城</span>
          <div><b>城主</b><small>admin · 在线</small></div>
        </div>
        <button class="logout-btn" type="button" @click="doLogout">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 5H5v14h5M15 8l4 4-4 4M9 12h10" /></svg>
          退出
        </button>
      </div>
    </aside>

    <div class="workspace">
      <header class="topbar">
        <div class="crumb">
          <span>网上南昌</span><i>/</i><span>城主后台</span><i>/</i><b>{{ currentPage.label }}</b>
        </div>
        <div class="top-actions">
          <span class="live-pill"><i></i> 修改即时生效</span>
          <button class="ghost-btn" type="button" :class="{ spinning: pageLoading }" @click="refreshTab()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6" /></svg>
            刷新
          </button>
        </div>
      </header>

      <main class="page">
        <div class="page-head">
          <div>
            <div class="page-kicker">{{ currentPage.kicker }}</div>
            <h1>{{ currentPage.label }}</h1>
            <p>{{ currentPage.desc }}</p>
          </div>
          <div class="page-date">{{ todayText }}</div>
        </div>

        <!-- ============ 运营总览 ============ -->
        <section v-if="tab === 'overview'" class="view">
          <div class="hero-card">
            <div class="hero-glow"></div>
            <div class="hero-content">
              <span class="hero-kicker">GOOD TO SEE YOU, MAYOR · 今日洪城</span>
              <h2>城主，今天也把洪城照料好。</h2>
              <p>
                当前有 <b>{{ overviewUnresolved }}</b> 条举报待处理，<b>{{ overview.pendingCreator }}</b> 条创作待审核，
                注册邀请码<b>{{ overview.flags.invite_required ? '已开启' : '未开启' }}</b>，
                <b>{{ overviewActiveInvites }}</b> 个可用邀请码正在内测中。
              </p>
              <div class="hero-actions">
                <button class="btn-gold" type="button" @click="selectTab('reports')">查看举报队列</button>
                <button class="btn-ghost-dark" type="button" @click="selectTab('gates')">打开 Gate 指标</button>
              </div>
            </div>
            <div class="hero-mark">昌</div>
          </div>

          <div class="metric-grid">
            <button class="metric-card" type="button" @click="selectTab('reports')">
              <span class="metric-label">待处理举报</span>
              <span class="metric-value">{{ overviewUnresolved }}</span>
              <span class="metric-foot"><i class="dot coral"></i>需要城主裁决</span>
            </button>
            <button class="metric-card" type="button" @click="selectTab('gates')">
              <span class="metric-label">有效注册 · 近 14 天</span>
              <span class="metric-value">{{ overview.gates ? overview.gates.registrations : '—' }}</span>
              <span class="metric-foot"><i class="dot jade"></i>Gate 1 增长口径</span>
            </button>
            <button class="metric-card" type="button" @click="selectTab('gates')">
              <span class="metric-label">首进加载 P50</span>
              <span class="metric-value">{{ overview.gates?.load_ms_p50 ? Math.round(overview.gates.load_ms_p50) + ' ms' : '暂无' }}</span>
              <span class="metric-foot"><i class="dot gold"></i>目标 ≤ 8000 ms</span>
            </button>
            <button class="metric-card" type="button" @click="selectTab('gates')">
              <span class="metric-label">分享率</span>
              <span class="metric-value">{{ overview.gates ? pct(overview.gates.share_rate) : '—' }}</span>
              <span class="metric-foot"><i class="dot blue"></i>目标 ≥ 20%</span>
            </button>
          </div>

          <div class="overview-grid">
            <div class="panel-card">
              <div class="card-head">
                <div><h3>待办 · 最近举报</h3><p>未处理的居民举报会显示在这里</p></div>
                <button class="text-link" type="button" @click="selectTab('reports')">全部举报 →</button>
              </div>
              <div v-if="overview.reports.filter(r => r.status !== 'resolved').length" class="todo-list">
                <div v-for="r in overview.reports.filter(r => r.status !== 'resolved').slice(0, 4)" :key="r.id" class="todo-row">
                  <span class="avatar sm coral">{{ initialOf(r.target?.nickname) }}</span>
                  <div class="todo-main">
                    <b>{{ r.target?.nickname }} <small>被举报 · {{ reasonLabel(r.reason) }}</small></b>
                    <span>{{ r.detail || '未填写补充说明' }}</span>
                  </div>
                  <span class="time-chip">{{ fmtShort(r.created_at) }}</span>
                </div>
              </div>
              <div v-else class="empty-state small">
                <div class="empty-mark">静</div>
                <b>暂无待处理举报</b>
                <span>洪城今天秩序井然。</span>
              </div>
            </div>

            <div class="panel-card">
              <div class="card-head">
                <div><h3>快捷运营</h3><p>常用操作的直达入口</p></div>
              </div>
              <div class="quick-grid">
                <button class="quick-item" type="button" @click="selectTab('announcements')"><span class="quick-icon gold">告</span><span><b>发布公告</b><small>HUD 顶部公告</small></span></button>
                <button class="quick-item" type="button" @click="selectTab('mail')"><span class="quick-icon jade">信</span><span><b>寄出城主邮件</b><small>全体 / 定向 + 洪城币</small></span></button>
                <button class="quick-item" type="button" @click="selectTab('world')"><span class="quick-icon coral">演</span><span><b>世界导演</b><small>烟花 / 全城广播</small></span></button>
                <button class="quick-item" type="button" @click="selectTab('invites')"><span class="quick-icon ink">码</span><span><b>管理邀请码</b><small>内测注册入口</small></span></button>
                <button class="quick-item" type="button" @click="selectTab('seasons')"><span class="quick-icon jade">赛</span><span><b>赛季</b><small>开启校园联赛</small></span></button>
                <button class="quick-item" type="button" @click="selectTab('creator')"><span class="quick-icon gold">创</span><span><b>创作审核</b><small>路线 / 店铺 / 校服</small></span></button>
              </div>
            </div>
          </div>

          <div class="overview-grid">
            <div class="panel-card">
              <div class="card-head">
                <div><h3>城市开关</h3><p>当前生效的特性开关</p></div>
                <button class="text-link" type="button" @click="selectTab('flags')">管理开关 →</button>
              </div>
              <div class="status-grid">
                <div v-for="entry in Object.entries(overview.flags).slice(0, 6)" :key="entry[0]" class="status-row" :class="{ off: !entry[1] }">
                  <i></i>
                  <span>{{ flagLabel(entry[0]) }}</span>
                  <b>{{ entry[1] ? '已开启' : '已关闭' }}</b>
                </div>
              </div>
            </div>
            <div class="panel-card">
              <div class="card-head">
                <div><h3>系统脉搏</h3><p>错误聚合与运行状态</p></div>
                <button class="text-link" type="button" @click="selectTab('errors')">错误上报 →</button>
              </div>
              <div class="pulse-grid">
                <div class="pulse-cell"><span>错误种类</span><b>{{ overview.errors.length }}</b></div>
                <div class="pulse-cell"><span>近 7 天错误次数</span><b>{{ overviewErrorTotal }}</b></div>
                <div class="pulse-cell"><span>启用开关</span><b>{{ overviewEnabledFlags }}</b></div>
                <div class="pulse-cell"><span>进行中赛季</span><b>{{ overview.seasons.find(s => s.active)?.name || '—' }}</b></div>
              </div>
            </div>
          </div>
        </section>

        <!-- ============ 举报队列 ============ -->
        <section v-else-if="tab === 'reports'" class="view">
          <div class="panel-card">
            <div class="card-head wrap">
              <div class="pill-tabs">
                <button v-for="s in REPORT_STATUSES" :key="s.key" type="button" :class="{ active: reportStatus === s.key }" @click="setReportStatus(s.key)">{{ s.label }}</button>
              </div>
              <span class="count-note">当前显示 <b>{{ reports.length }}</b> 条</span>
            </div>
            <div v-if="reports.length" class="table-wrap">
              <el-table :data="reports" class="soft-table">
                <el-table-column label="被举报居民" min-width="190">
                  <template #default="{ row }">
                    <div class="user-cell">
                      <span class="avatar sm coral">{{ initialOf(row.target?.nickname) }}</span>
                      <div><b>{{ row.target?.nickname }}</b><small class="mono">{{ row.target?.resident_no }}</small></div>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column label="举报人" min-width="170">
                  <template #default="{ row }">
                    <div class="user-cell small">
                      <span class="avatar sm">{{ initialOf(row.reporter?.nickname) }}</span>
                      <div><b>{{ row.reporter?.nickname }}</b><small class="mono">{{ row.reporter?.resident_no }}</small></div>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column label="原因与说明" min-width="240">
                  <template #default="{ row }">
                    <div class="reason-cell">
                      <span class="soft-tag coral">{{ reasonLabel(row.reason) }}</span>
                      <span>{{ row.detail || '未填写补充说明' }}</span>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column label="状态" width="110">
                  <template #default="{ row }">
                    <span class="status-badge" :class="row.status === 'resolved' ? 'good' : row.status === 'reviewing' ? 'info' : 'warn'">
                      {{ row.status === 'resolved' ? '已处理' : row.status === 'reviewing' ? '处理中' : '待处理' }}
                    </span>
                  </template>
                </el-table-column>
                <el-table-column label="提交时间" width="170">
                  <template #default="{ row }"><span class="time-text">{{ fmt(row.created_at) }}</span></template>
                </el-table-column>
                <el-table-column label="操作" width="110" align="right">
                  <template #default="{ row }">
                    <el-button v-if="row.status !== 'resolved'" size="small" type="primary" @click="openResolve(row)">处理</el-button>
                    <span v-else class="action-done">{{ actionLabel(row.action || 'none') }}</span>
                  </template>
                </el-table-column>
              </el-table>
            </div>
            <div v-else class="empty-state">
              <div class="empty-mark">宁</div>
              <b>这个筛选下没有举报</b>
              <span>切换状态查看历史举报，或稍后再来看看。</span>
            </div>
          </div>
        </section>

        <!-- ============ 玩家管理 ============ -->
        <section v-else-if="tab === 'players'" class="view">
          <div class="panel-card">
            <div class="search-row">
              <el-input v-model="playerQ" placeholder="居民号 / 昵称 / 用户名" clearable class="search-input" @keyup.enter="loadPlayers">
                <template #prefix>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="16" height="16"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                </template>
              </el-input>
              <el-button type="primary" @click="loadPlayers">搜索玩家</el-button>
              <span class="count-note">显示最近 <b>{{ players.length }}</b> 位</span>
            </div>
            <div v-if="players.length" class="table-wrap">
              <el-table :data="players" class="soft-table" @row-click="viewPlayer">
                <el-table-column label="居民" min-width="210">
                  <template #default="{ row }">
                    <div class="user-cell">
                      <span class="avatar sm jade">{{ initialOf(row.nickname) }}</span>
                      <div><b>{{ row.nickname }}</b><small class="mono">@{{ row.username }}</small></div>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column prop="resident_no" label="居民号" width="160">
                  <template #default="{ row }"><span class="mono muted">{{ row.resident_no }}</span></template>
                </el-table-column>
                <el-table-column label="状态" width="100">
                  <template #default="{ row }">
                    <span class="status-badge" :class="row.status === 'active' ? 'good' : 'bad'">{{ row.status === 'active' ? '正常' : '已封禁' }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="洪城币" width="110" align="right">
                  <template #default="{ row }"><span class="mono strong">{{ row.balance }}</span></template>
                </el-table-column>
                <el-table-column label="注册时间" width="160">
                  <template #default="{ row }"><span class="time-text">{{ fmt(row.created_at) }}</span></template>
                </el-table-column>
                <el-table-column label="" width="110" align="right">
                  <template #default="{ row }"><el-button size="small" @click.stop="viewPlayer(row)">查看档案</el-button></template>
                </el-table-column>
              </el-table>
            </div>
            <div v-else class="empty-state">
              <div class="empty-mark">空</div>
              <b>没有匹配的居民</b>
              <span>换个居民号、昵称或用户名再试试。</span>
            </div>
          </div>
        </section>

        <!-- ============ 特性开关 ============ -->
        <section v-else-if="tab === 'flags'" class="view">
          <div class="flag-grid">
            <div v-for="f in flagEntries" :key="f.key" class="flag-card panel-card" :class="[f.tone, { on: f.value }]">
              <div class="flag-top">
                <div>
                  <span class="flag-tone">{{ f.value ? 'ACTIVE' : 'PAUSED' }}</span>
                  <h3>{{ f.title }}</h3>
                  <p>{{ f.desc }}</p>
                </div>
                <el-switch :model-value="f.value" @change="(v: any) => toggleFlag(f.key, !!v)" />
              </div>
              <div class="flag-foot"><code>{{ f.key }}</code><span>{{ f.value ? '已开启 · 客户端 60 秒内同步' : '已关闭' }}</span></div>
            </div>
          </div>
          <p class="hint-line">修改后客户端在下一次拉取 <code>/api/v1/meta</code> 时生效（60 秒内）。</p>
        </section>

        <!-- ============ 公告 ============ -->
        <section v-else-if="tab === 'announcements'" class="view split-grid">
          <div class="panel-card">
            <div class="card-head"><div><h3>发布新公告</h3><p>会显示在所有在线居民的 HUD 顶部</p></div></div>
            <div class="form-stack">
              <div class="field"><label>标题 <small>≤ 30 字</small></label><el-input v-model="annForm.title" placeholder="标题（≤30 字）" maxlength="30" show-word-limit /></div>
              <div class="field"><label>正文 <small>≤ 200 字</small></label><el-input v-model="annForm.body" type="textarea" :rows="4" placeholder="正文（≤200 字）" maxlength="200" show-word-limit /></div>
              <div class="field"><label>展示时长</label>
                <div class="inline-control"><el-input-number v-model="annForm.hours" :min="1" :max="720" /><span class="hint-inline">小时后自动结束</span></div>
              </div>
              <button class="btn-primary" type="button" @click="createAnnouncement">发布公告</button>
            </div>
          </div>
          <div class="panel-card">
            <div class="card-head"><div><h3>公告记录</h3><p>共 {{ announcements.length }} 条</p></div></div>
            <div v-if="announcements.length" class="stack-list">
              <div v-for="a in announcements" :key="a.id" class="record-card" :class="{ faded: !a.active }">
                <div class="record-head">
                  <b>{{ a.title }}</b>
                  <span class="status-badge" :class="a.active ? 'good' : 'muted'">{{ a.active ? '生效中' : '已下线' }}</span>
                </div>
                <p>{{ a.body }}</p>
                <div class="record-foot">
                  <span>结束于 {{ fmt(a.ends_at) }}</span>
                  <el-button v-if="a.active" size="small" @click="deactivateAnnouncement(a)">下线</el-button>
                </div>
              </div>
            </div>
            <div v-else class="empty-state small"><div class="empty-mark">告</div><b>还没有公告</b><span>在左侧发布第一条站内公告。</span></div>
          </div>
        </section>

        <!-- ============ 错误上报 ============ -->
        <section v-else-if="tab === 'errors'" class="view">
          <div v-if="errors.length" class="error-list">
            <div v-for="(e, idx) in errors" :key="idx" class="error-card panel-card">
              <div class="error-main">
                <div class="error-head">
                  <span class="soft-tag coral">错误</span>
                  <b>{{ e.message }}</b>
                </div>
                <div class="error-meta">
                  <span>构建 <code>{{ e.app_build || '—' }}</code></span>
                  <span>出现 <b>{{ e.count }}</b> 次</span>
                  <span>最近 {{ fmt(e.last_seen) }}</span>
                </div>
                <details class="stack-details"><summary>查看堆栈</summary><pre>{{ e.stack || '无堆栈信息' }}</pre></details>
              </div>
            </div>
          </div>
          <div v-else class="panel-card"><div class="empty-state"><div class="empty-mark">稳</div><b>最近 7 天没有错误上报</b><span>客户端运行平稳。</span></div></div>
        </section>

        <!-- ============ 邀请码 ============ -->
        <section v-else-if="tab === 'invites'" class="view">
          <div class="flag-banner panel-card" :class="{ on: flags.invite_required }">
            <div class="flag-banner-dot"></div>
            <div>
              <b>内测邀请码注册：{{ flags.invite_required ? '已开启' : '未开启' }}</b>
              <span>{{ flags.invite_required ? '当前新居民必须填写有效邀请码才能注册。' : '当前注册无需邀请码，所有居民可直接注册。' }}</span>
            </div>
            <button class="text-link" type="button" @click="selectTab('flags')">去特性开关 →</button>
          </div>
          <div class="split-grid">
            <div class="panel-card">
              <div class="card-head"><div><h3>生成邀请码</h3><p>用于内测阶段邀请新居民</p></div></div>
              <div class="form-stack">
                <div class="field"><label>自定义邀请码 <small>留空自动生成</small></label><el-input v-model="inviteForm.code" placeholder="自定义邀请码（留空自动生成）" maxlength="24" /></div>
                <div class="field"><label>最大绑定数</label><el-input-number v-model="inviteForm.max_uses" :min="1" :max="10000" /><span class="hint-inline">个账号可用</span></div>
                <button class="btn-primary" type="button" @click="createInvite">生成邀请码</button>
              </div>
            </div>
            <div class="panel-card">
              <div class="card-head"><div><h3>邀请码列表</h3><p>可用 {{ pendingInviteCount }} 个 · 共 {{ invites.length }} 个</p></div></div>
              <div v-if="invites.length" class="invite-list">
                <div v-for="i in invites" :key="i.code" class="invite-card" :class="{ expired: inviteExpired(i) }">
                  <div class="invite-code-row">
                    <code>{{ i.code }}</code>
                    <button class="copy-btn" type="button" @click="copyInvite(i.code)">{{ copiedCode === i.code ? '已复制' : '复制' }}</button>
                    <span class="status-badge" :class="inviteExpired(i) ? 'muted' : 'good'">{{ inviteExpired(i) ? '已失效' : '有效' }}</span>
                  </div>
                  <div class="invite-progress"><i :style="{ width: inviteUsage(i) + '%' }"></i></div>
                  <div class="invite-meta">
                    <span>已用 <b>{{ i.used_count }}</b> / {{ i.max_uses }}</span>
                    <span>创建于 {{ fmt(i.created_at) }}</span>
                    <el-button v-if="i.active" size="small" @click="revokeInvite(i.code)">作废</el-button>
                  </div>
                </div>
              </div>
              <div v-else class="empty-state small"><div class="empty-mark">码</div><b>暂无邀请码</b><span>在左侧生成第一个内测邀请码。</span></div>
            </div>
          </div>
        </section>

        <!-- ============ 世界导演 ============ -->
        <section v-else-if="tab === 'world'" class="view">
          <div class="split-grid">
            <div class="panel-card">
              <div class="card-head"><div><h3>全球经济倍率</h3><p>只放大玩法正向收益，不影响购买与钱包合并</p></div></div>
              <div class="multiplier-display">
                <span>当前倍率</span>
                <b>×{{ Number(opsSettings.economy_multiplier).toFixed(1) }}</b>
              </div>
              <div class="preset-row">
                <button v-for="v in [0.5, 0.8, 1, 1.2, 1.5, 2, 3]" :key="v" type="button" class="preset-btn" :class="{ active: Number(opsSettings.economy_multiplier) === v }" @click="setMultiplierPreset(v)">×{{ v }}</button>
              </div>
              <div class="multiplier-input">
                <el-input-number v-model="opsSettings.economy_multiplier" :min="0.5" :max="3" :step="0.1" :precision="1" style="width: 150px" />
                <button class="btn-primary" type="button" @click="saveMultiplier">保存倍率</button>
              </div>
              <p class="hint-line">作用于任务、印章、小游戏、活动、游船、母校打卡、近郊与创作奖励。</p>
            </div>

            <div class="panel-card">
              <div class="card-head"><div><h3>世界指令</h3><p>通过同屏 WebSocket 立即下发，20 秒内重连补发</p></div></div>
              <div class="kind-picker">
                <button type="button" :class="{ active: worldForm.kind === 'fireworks' }" @click="worldForm.kind = 'fireworks'">
                  <span class="kind-mark coral">烟</span><b>赣江烟花</b><small>在秋水广场赣江上空绽放</small>
                </button>
                <button type="button" :class="{ active: worldForm.kind === 'banner' }" @click="worldForm.kind = 'banner'">
                  <span class="kind-mark jade">广</span><b>全城横幅</b><small>在线居民 HUD 弹出提示</small>
                </button>
              </div>
              <div class="form-stack">
                <div class="field"><label>指令文案 <small>{{ worldForm.kind === 'fireworks' ? '留空使用默认文案' : '必填' }}</small></label><el-input v-model="worldForm.message" :placeholder="worldForm.kind === 'fireworks' ? '烟花文案（留空用默认）' : '广播文案（必填）'" maxlength="80" /></div>
                <div class="field"><label>持续时长</label><div class="inline-control"><el-input-number v-model="worldForm.duration_s" :min="1" :max="60" /><span class="hint-inline">秒</span></div></div>
                <button class="btn-primary" type="button" @click="sendWorldCommand">发送指令</button>
              </div>
            </div>
          </div>
          <div class="panel-card" style="margin-top: 18px">
            <div class="card-head"><div><h3>最近指令</h3><p>共 {{ worldCommands.length }} 条</p></div></div>
            <div v-if="worldCommands.length" class="table-wrap">
              <el-table :data="worldCommands" class="soft-table">
                <el-table-column label="类型" width="120"><template #default="{ row }"><span class="soft-tag" :class="row.kind === 'fireworks' ? 'coral' : 'jade'">{{ row.kind === 'fireworks' ? '赣江烟花' : '全城横幅' }}</span></template></el-table-column>
                <el-table-column prop="message" label="文案" min-width="260" />
                <el-table-column label="时长" width="90"><template #default="{ row }">{{ row.duration_s }} 秒</template></el-table-column>
                <el-table-column label="下发时间" width="170"><template #default="{ row }"><span class="time-text">{{ fmt(row.created_at) }}</span></template></el-table-column>
                <el-table-column label="过期时间" width="170"><template #default="{ row }"><span class="time-text">{{ fmt(row.expires_at) }}</span></template></el-table-column>
              </el-table>
            </div>
            <div v-else class="empty-state small"><div class="empty-mark">演</div><b>还没有世界指令</b><span>发一场烟花或全城广播试试看。</span></div>
          </div>
        </section>

        <!-- ============ 邮件 ============ -->
        <section v-else-if="tab === 'mail'" class="view split-grid wide-left">
          <div class="panel-card">
            <div class="card-head"><div><h3>写一封城主来信</h3><p>可附洪城币，居民在 HUD 信箱中领取</p></div></div>
            <div class="form-stack">
              <div class="field"><label>标题 <small>≤ 40 字</small></label><el-input v-model="mailForm.title" placeholder="标题（≤40 字）" maxlength="40" show-word-limit /></div>
              <div class="field"><label>正文 <small>≤ 500 字</small></label><el-input v-model="mailForm.body" type="textarea" :rows="5" placeholder="正文（≤500 字）" maxlength="500" show-word-limit /></div>
              <div class="form-row">
                <div class="field" style="width: 150px; flex: none"><label>洪城币附件</label><el-input-number v-model="mailForm.coins" :min="0" :max="1000" style="width: 100%" /></div>
                <div class="field grow"><label>收件居民 <small>留空发给全体</small></label><el-input v-model="mailForm.recipient_id" placeholder="居民号或 UUID（留空全体）" /></div>
              </div>
              <button class="btn-primary" type="button" @click="sendMail">寄出邮件</button>
            </div>
          </div>
          <div class="panel-card">
            <div class="card-head"><div><h3>已寄出邮件</h3><p>共 {{ mails.length }} 封</p></div></div>
            <div v-if="mails.length" class="stack-list mail-list">
              <div v-for="m in mails" :key="m.id" class="record-card">
                <div class="record-head"><b>{{ m.title }}</b><span class="soft-tag" :class="m.coins > 0 ? 'gold' : 'muted'">{{ m.coins > 0 ? '随信 ' + m.coins + ' 洪城币' : '无附件' }}</span></div>
                <p>{{ m.body }}</p>
                <div class="record-foot">
                  <span>收件：{{ m.recipient_id ? (m.recipient_nickname || m.recipient_id) : '全体居民' }}</span>
                  <span>已领/已读 {{ m.claimed_count }}</span>
                  <span>{{ fmt(m.created_at) }}</span>
                </div>
              </div>
            </div>
            <div v-else class="empty-state small"><div class="empty-mark">信</div><b>还没有寄出邮件</b><span>在左侧写下第一封城主来信。</span></div>
          </div>
        </section>

        <!-- ============ 赛季 ============ -->
        <section v-else-if="tab === 'seasons'" class="view">
          <div v-if="activeSeason" class="season-hero panel-card">
            <div>
              <span class="season-kicker">CURRENT SEASON · 进行中</span>
              <h2>{{ activeSeason.name }}</h2>
              <p>{{ fmt(activeSeason.starts_at) }} — {{ fmt(activeSeason.ends_at) }}</p>
            </div>
            <div class="season-badge">赛</div>
            <el-button v-if="activeSeason.active" type="danger" plain @click="endSeason(activeSeason)">结束当前赛季</el-button>
          </div>
          <div class="split-grid">
            <div class="panel-card">
              <div class="card-head"><div><h3>开启新赛季</h3><p>会自动结束当前赛季，开启全新积分周期</p></div></div>
              <div class="form-stack">
                <div class="field"><label>赛季名称 <small>2 至 40 字</small></label><el-input v-model="seasonForm.name" placeholder="赛季名称（如 2027 春季校园联赛）" maxlength="40" /></div>
                <div class="field"><label>持续天数</label><div class="inline-control"><el-input-number v-model="seasonForm.days" :min="1" :max="365" /><span class="hint-inline">天后自动结束</span></div></div>
                <button class="btn-primary" type="button" @click="createSeason">开启新赛季</button>
              </div>
            </div>
            <div class="panel-card">
              <div class="card-head"><div><h3>历史赛季</h3><p>共 {{ seasons.length }} 个赛季</p></div></div>
              <div v-if="seasons.length" class="season-list">
                <div v-for="s in seasons" :key="s.id" class="season-row" :class="{ active: s.active }">
                  <span class="status-badge" :class="s.active ? 'good' : 'muted'">{{ s.active ? '进行中' : '已结束' }}</span>
                  <div><b>{{ s.name }}</b><small>{{ fmt(s.starts_at) }} — {{ fmt(s.ends_at) }}</small></div>
                </div>
              </div>
              <div v-else class="empty-state small"><div class="empty-mark">赛</div><b>暂无赛季</b><span>在左侧开启第一个赛季。</span></div>
            </div>
          </div>
        </section>

        <!-- ============ 创作审核 ============ -->
        <section v-else-if="tab === 'creator'" class="view">
          <div class="panel-card">
            <div class="card-head wrap">
              <div class="pill-tabs">
                <button v-for="s in CREATOR_STATUSES" :key="s.key" type="button" :class="{ active: creatorStatus === s.key }" @click="setCreatorStatus(s.key)">{{ s.label }}</button>
              </div>
              <span class="count-note">当前显示 <b>{{ creatorSubs.length }}</b> 条</span>
            </div>
            <div v-if="creatorSubs.length" class="creator-list">
              <div v-for="s in creatorSubs" :key="s.id" class="creator-card">
                <div class="creator-head">
                  <div class="creator-title">
                    <span class="soft-tag" :class="creatorKind(s.kind).tone">{{ creatorKind(s.kind).label }}</span>
                    <b>{{ s.title }}</b>
                    <span class="status-badge" :class="s.status === 'approved' ? 'good' : s.status === 'rejected' ? 'bad' : 'warn'">{{ creatorState(s.status) }}</span>
                  </div>
                  <span class="time-text">{{ fmt(s.created_at) }}</span>
                </div>
                <p class="creator-payload">{{ payloadText(s.payload) }}</p>
                <div class="creator-foot">
                  <div class="user-cell small">
                    <span class="avatar sm">{{ initialOf(s.author?.nickname) }}</span>
                    <div><b>{{ s.author?.nickname }}</b><small class="mono">{{ s.author?.resident_no }}</small></div>
                  </div>
                  <div v-if="creatorIsPending(s.status)" class="review-actions">
                    <el-input v-model="creatorNotes[s.id]" placeholder="审核备注（可选）" size="small" style="width: 200px" />
                    <el-button size="small" type="primary" @click="reviewCreator(s, true)">通过 +20</el-button>
                    <el-button size="small" @click="reviewCreator(s, false)">驳回</el-button>
                  </div>
                  <span v-else-if="s.review_note" class="review-note">审核备注：{{ s.review_note }}</span>
                </div>
              </div>
            </div>
            <div v-else class="empty-state"><div class="empty-mark">创</div><b>没有对应的投稿</b><span>切换状态筛选查看其他投稿。</span></div>
          </div>
        </section>

        <!-- ============ 内容安全 ============ -->
        <section v-else-if="tab === 'moderation'" class="view">
          <div class="panel-card" style="margin-bottom: 14px">
            <div class="card-head" style="margin-bottom: 0">
              <div>
                <h3>全线聊天开关</h3>
                <p>关闭后全城频道、附近 150 米频道与好友私信将立即全部禁聊（服务端实时拦截，客户端 60 秒内同步状态）。</p>
              </div>
              <div style="display: flex; align-items: center; gap: 10px">
                <span class="soft-tag" :class="flags.chat_enabled !== false ? 'jade' : 'coral'">
                  {{ flags.chat_enabled !== false ? '已开启' : '全线禁聊' }}
                </span>
                <el-switch :model-value="flags.chat_enabled !== false" @change="(v: any) => toggleFlag('chat_enabled', !!v)" />
              </div>
            </div>
          </div>
          <div class="split-grid wide-left">
            <div class="panel-card">
              <div class="card-head">
                <div><h3>敏感词库</h3><p>当前生效 <b>{{ moderationWordCount }}</b> 个 · 保存后立即热更新，无需重启</p></div>
              </div>
              <div class="form-stack">
                <div class="field">
                  <label>敏感词 <small>每行一个，保存时自动去重并转为小写</small></label>
                  <el-input v-model="moderationWordsText" type="textarea" :rows="12" placeholder="每行输入一个敏感词" />
                </div>
                <p class="hint-line">1–200 词，每词最多 30 字；聊天、私信、昵称与举报说明会按当前词库实时校验。</p>
                <button class="btn-primary" type="button" :disabled="savingModerationWords" @click="saveModerationWords">
                  {{ savingModerationWords ? '正在保存…' : '保存并热更新' }}
                </button>
              </div>
            </div>

            <div class="panel-card">
              <div class="card-head">
                <div><h3>聊天巡查</h3><p>最近广播的频道消息（最多 {{ recentChatMax }} 条，最新在前）</p></div>
                <el-button size="small" :loading="pageLoading" @click="loadRecentChat">刷新</el-button>
              </div>
              <div v-if="recentChat.length" class="table-wrap">
                <el-table :data="recentChat" class="soft-table">
                  <el-table-column label="时间" width="96">
                    <template #default="{ row }"><span class="time-text mono">{{ fmtCstTime(row.at) }}</span></template>
                  </el-table-column>
                  <el-table-column label="频道" width="76">
                    <template #default="{ row }">
                      <span class="soft-tag" :class="row.scope === 'city' ? 'jade' : 'gold'">{{ chatScopeLabel(row.scope) }}</span>
                    </template>
                  </el-table-column>
                  <el-table-column label="居民" min-width="150">
                    <template #default="{ row }">
                      <div class="user-cell small">
                        <span class="avatar sm">{{ initialOf(row.nickname) }}</span>
                        <div><b>{{ row.nickname }}</b><small class="mono">{{ shortId(row.from) }}</small></div>
                      </div>
                    </template>
                  </el-table-column>
                  <el-table-column prop="body" label="内容" min-width="200" />
                  <el-table-column label="操作" width="190" align="right">
                    <template #default="{ row }">
                      <el-button size="small" type="warning" @click="muteFromChat(row, 1)">禁言 1 小时</el-button>
                      <el-button size="small" type="danger" @click="muteFromChat(row, 24)">禁言 24 小时</el-button>
                    </template>
                  </el-table-column>
                </el-table>
              </div>
              <div v-else class="empty-state">
                <div class="empty-mark">聊</div>
                <b>暂无频道消息</b>
                <span>居民在城市频道或附近频道发言后会出现在这里。</span>
              </div>
            </div>
          </div>
        </section>

        <!-- ============ Gate 指标 ============ -->
        <section v-else-if="tab === 'gates'" class="view">
          <template v-if="gates">
            <div class="gate-range">统计区间 <b>{{ gates.from }}</b> 至 <b>{{ gates.to }}</b>（Asia/Shanghai）</div>
            <div class="gate-grid">
              <div class="gate-card panel-card">
                <span class="gate-label">有效注册</span>
                <b class="gate-value">{{ gates.registrations }}</b>
                <span class="gate-target"><i class="dot jade"></i>近 14 天完成注册</span>
              </div>
              <div class="gate-card panel-card">
                <span class="gate-label">首进加载 P50</span>
                <b class="gate-value">{{ gates.load_ms_p50 ? Math.round(gates.load_ms_p50) + ' ms' : '暂无' }}</b>
                <span class="gate-target" :class="metricStatus(gates.load_ms_p50, 8000)"><i class="dot"></i>目标 ≤ 8000 ms</span>
              </div>
              <div class="gate-card panel-card">
                <span class="gate-label">首进加载 P90</span>
                <b class="gate-value">{{ gates.load_ms_p90 ? Math.round(gates.load_ms_p90) + ' ms' : '暂无' }}</b>
                <span class="gate-target" :class="metricStatus(gates.load_ms_p90, 15000)"><i class="dot"></i>目标 ≤ 15000 ms</span>
              </div>
              <div class="gate-card panel-card share">
                <span class="gate-label">分享率</span>
                <b class="gate-value">{{ pct(gates.share_rate) }}</b>
                <div class="share-bar"><i :style="{ width: Math.min(100, Math.round((gates.share_rate || 0) * 100)) + '%' }"></i><em style="left: 20%"></em></div>
                <span class="gate-target" :class="rateStatus(gates.share_rate, 0.2)"><i class="dot"></i>目标 ≥ 20% · {{ gates.sharers }} / {{ gates.boot_players }}</span>
              </div>
              <div class="gate-card panel-card">
                <span class="gate-label">印章发放</span>
                <b class="gate-value">{{ gates.stamps_granted }}</b>
                <span class="gate-target"><i class="dot gold"></i>周期内全部发放次数</span>
              </div>
              <div class="gate-card panel-card">
                <span class="gate-label">过早摊局数</span>
                <b class="gate-value">{{ gates.minigame_rounds }}</b>
                <span class="gate-target"><i class="dot blue"></i>平均分 {{ gates.minigame_avg_score ? gates.minigame_avg_score.toFixed(1) : '暂无' }}</span>
              </div>
              <div class="gate-card panel-card">
                <span class="gate-label">喷泉到场</span>
                <b class="gate-value">{{ gates.fountain_attended }}</b>
                <span class="gate-target"><i class="dot jade"></i>每日 19:30 秋水广场</span>
              </div>
            </div>

            <div class="panel-card funnel-card">
              <div class="card-head"><div><h3>新手转化漏斗</h3><p>统计区间内注册新号 · 首购 P50 {{ gates.funnel?.first_purchase_minutes_p50 != null ? Math.round(gates.funnel.first_purchase_minutes_p50) + ' 分钟' : '暂无' }}（目标 ≤ 30 分钟）</p></div></div>
              <div v-if="funnelSteps.length && gates.funnel?.registered" class="quest-bars">
                <div v-for="step in funnelSteps" :key="step.label" class="quest-row">
                  <div class="quest-top"><span>{{ step.label }}</span><b class="mono">{{ step.count }} 人 · {{ pct(step.rate) }}</b></div>
                  <div class="quest-track"><i :style="{ width: Math.max(4, Math.round(step.rate * 100)) + '%' }"></i></div>
                </div>
              </div>
              <div v-else class="empty-state small"><div class="empty-mark">漏</div><b>暂无注册转化数据</b><span>有新的有效注册后，这里会显示五段转化率。</span></div>
            </div>

            <div class="overview-grid">
              <div class="panel-card">
                <div class="card-head"><div><h3>次日留存</h3><p>按首次进入日分组</p></div></div>
                <div v-if="gates.retention.length" class="table-wrap">
                  <el-table :data="gates.retention" class="soft-table">
                    <el-table-column prop="d0" label="首次进入日" width="130" />
                    <el-table-column prop="cohort" label="新玩家" width="100" />
                    <el-table-column prop="retained_d1" label="次日回来" width="100" />
                    <el-table-column label="次日留存"><template #default="{ row }"><span class="mono strong">{{ pct(row.d1_rate) }}</span></template></el-table-column>
                  </el-table>
                </div>
                <div v-else class="empty-state small"><div class="empty-mark">留</div><b>暂无 boot_ready 数据</b><span>收到客户端启动埋点后会出现在这里。</span></div>
              </div>
              <div class="panel-card">
                <div class="card-head"><div><h3>任务完成人数</h3><p>按任务统计去重居民数</p></div></div>
                <div v-if="questEntries.length" class="quest-bars">
                  <div v-for="q in questEntries" :key="q.id" class="quest-row">
                    <div class="quest-top"><span>{{ q.label }}</span><b class="mono">{{ q.count }} 人</b></div>
                    <div class="quest-track"><i :style="{ width: Math.max(4, q.pct) + '%' }"></i></div>
                  </div>
                </div>
                <div v-else class="empty-state small"><div class="empty-mark">任</div><b>暂无任务数据</b><span>玩家完成任务后会出现在这里。</span></div>
              </div>
            </div>
          </template>
          <div v-else class="panel-card"><div class="empty-state"><div class="empty-mark">···</div><b>正在加载 Gate 指标</b><span>请稍候…</span></div></div>
        </section>
      </main>
    </div>

    <!-- Player detail drawer -->
    <el-drawer v-model="playerDrawerOpen" :with-header="false" size="720px" class="player-drawer" append-to-body>
      <div v-if="detail" class="drawer-body">
        <div class="drawer-head">
          <div class="user-hero">
            <span class="avatar lg">{{ initialOf(detail.profile.resident.nickname) }}</span>
            <div>
              <span class="drawer-kicker">RESIDENT PROFILE · 居民档案</span>
              <h2>{{ detail.profile.resident.nickname }}</h2>
              <p class="mono">{{ detail.profile.resident.resident_no }} · @{{ detail.profile.account.username }}</p>
            </div>
          </div>
          <div class="drawer-head-actions">
            <span class="status-badge" :class="detail.profile.account.status === 'active' ? 'good' : 'bad'">{{ detail.profile.account.status === 'active' ? '正常' : '已封禁' }}</span>
            <button class="icon-close" type="button" @click="playerDrawerOpen = false">×</button>
          </div>
        </div>

        <div class="drawer-stats">
          <div><span>洪城币</span><b>{{ detail.profile.wallet.balance }}</b></div>
          <div><span>印章</span><b>{{ detail.profile.stamps.length }} / 6</b></div>
          <div><span>称号</span><b>{{ titleLabel(detail.profile.resident.title_id) }}</b></div>
          <div><span>任务</span><b>{{ detail.profile.quests.length }} 项</b></div>
          <div><span>注册</span><b>{{ dayText(detail.profile.account.created_at) }}</b></div>
        </div>
        <p class="drawer-quests">已完成任务：{{ detail.profile.quests.length ? detail.profile.quests.map(questLabel).join('、') : '暂无' }}</p>

        <section class="drawer-section">
          <div class="section-title"><h3>处置记录与新增处置</h3><span>{{ detail.sanctions.length }} 条记录</span></div>
          <div v-if="detail.sanctions.length" class="sanction-list">
            <div v-for="s in detail.sanctions" :key="s.id" class="sanction-row">
              <span class="soft-tag" :class="s.type === 'ban' ? 'coral' : 'gold'">{{ SANCTION_LABEL[s.type] || s.type }}</span>
              <div><b>{{ s.reason }}</b><small>{{ s.note || '无备注' }} · {{ fmt(s.created_at) }}</small></div>
              <span v-if="s.lifted_at" class="status-badge muted">已解除</span>
              <el-button v-else size="small" @click="liftSanction(s)">解除</el-button>
            </div>
          </div>
          <div v-else class="empty-inline">暂无处置记录</div>
          <div class="sanction-form">
            <el-select v-model="sanctionForm.type" style="width: 110px"><el-option label="警告" value="warn" /><el-option label="禁言" value="mute" /><el-option label="封禁" value="ban" /></el-select>
            <el-input v-model="sanctionForm.reason" placeholder="原因（必填）" style="width: 170px" />
            <el-input v-model="sanctionForm.note" placeholder="备注" style="width: 150px" />
            <el-button size="small" type="danger" @click="submitSanction">执行处置</el-button>
          </div>
        </section>

        <div class="drawer-two">
          <section class="drawer-section">
            <div class="section-title"><h3>存档版本</h3><span>流水与印章不随回滚变化</span></div>
            <div v-if="detail.revisions.length" class="revision-list">
              <div v-for="r in detail.revisions" :key="r.revision" class="revision-row">
                <div><b class="mono">revision {{ r.revision }}</b><small>{{ fmt(r.created_at) }}</small></div>
                <el-button size="small" @click="rollbackTo(r.revision)">回滚</el-button>
              </div>
            </div>
            <div v-else class="empty-inline">暂无版本</div>
          </section>
          <section class="drawer-section">
            <div class="section-title"><h3>最近流水</h3><span>{{ totalLedger }} 条</span></div>
            <div v-if="detail.ledger.length" class="ledger-list">
              <div v-for="(l, idx) in detail.ledger.slice(0, 8)" :key="idx" class="ledger-row">
                <b class="mono" :class="l.delta >= 0 ? 'plus' : 'minus'">{{ netAsset(l.delta) }}</b>
                <div><span>{{ l.reason }}</span><small>{{ fmt(l.created_at) }}</small></div>
                <span class="mono muted">余 {{ l.balance_after }}</span>
              </div>
            </div>
            <div v-else class="empty-inline">暂无流水</div>
          </section>
        </div>
      </div>
    </el-drawer>

    <el-dialog v-model="resolveDialog" width="520px" class="resolve-dialog" title="">
      <template #header>
        <div class="dialog-head">
          <span class="dialog-mark">判</span>
          <div><h3>处理举报</h3><p v-if="resolving">{{ resolving.target.nickname }} · {{ resolving.target.resident_no }}</p></div>
        </div>
      </template>
      <div v-if="resolving" class="resolve-body">
        <div class="resolve-summary">
          <div><span>被举报人</span><b>{{ resolving.target.nickname }}</b></div>
          <div><span>举报原因</span><b>{{ reasonLabel(resolving.reason) }}</b></div>
          <div class="wide"><span>举报说明</span><b>{{ resolving.detail || '无补充说明' }}</b></div>
        </div>
        <div class="field">
          <label>处置动作</label>
          <el-select v-model="resolveForm.action" style="width: 100%">
            <el-option label="无违规，不处理" value="none" />
            <el-option label="警告" value="warn" />
            <el-option label="禁言" value="mute" />
            <el-option label="封禁（立即下线并禁止登录）" value="ban" />
          </el-select>
        </div>
        <div class="field">
          <label>处理备注（必填）</label>
          <el-input v-model="resolveForm.note" type="textarea" :rows="3" placeholder="处理备注（必填）" />
        </div>
      </div>
      <template #footer>
        <el-button @click="resolveDialog = false">取消</el-button>
        <el-button type="danger" @click="submitResolve">确认处理</el-button>
      </template>
    </el-dialog>
  </div>
</template>
