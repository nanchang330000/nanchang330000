<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '../api/client';
import type { CreatorSubmissionView, SuburbanRouteView } from '../game/contentTypes';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'open-panel', panel: string): void;
  (e: 'waypoint', target: { x: number; z: number; name: string }): void;
}>();

type TabId = 'routes' | 'feed' | 'submit';
const tab = ref<TabId>('routes');

const routes = ref<SuburbanRouteView[]>([]);
const routesLoading = ref(false);
const activeRoute = ref<string>('');
const answerChoice = ref(-1);
const visiting = ref('');
const routeError = ref('');

const feed = ref<CreatorSubmissionView[]>([]);
const feedLoading = ref(false);
const mine = ref<CreatorSubmissionView[]>([]);
const submitError = ref('');
const submitting = ref(false);
const form = reactive({ kind: 'route', title: '', detail: '' });

const KIND_LABEL: Record<string, string> = { route: '路线', shop: '店铺', uniform: '校服' };

async function loadRoutes(): Promise<void> {
  routesLoading.value = true;
  routeError.value = '';
  try {
    routes.value = (await api.suburbanRoutes()).routes;
  } catch (e) {
    routeError.value = e instanceof Error ? e.message : '专线加载失败';
  } finally {
    routesLoading.value = false;
  }
}

async function loadFeed(): Promise<void> {
  feedLoading.value = true;
  try {
    feed.value = (await api.creatorFeed()).submissions;
  } catch {
    feed.value = [];
  } finally {
    feedLoading.value = false;
  }
}

async function loadMine(): Promise<void> {
  if (!store.isLoggedIn) { mine.value = []; return; }
  try {
    mine.value = (await api.creatorMine()).submissions;
  } catch {
    mine.value = [];
  }
}

function startRoute(r: SuburbanRouteView): void {
  if (!store.isLoggedIn) {
    store.toast('登录后才能乘车答题领取奖励', 'info');
    emit('open-panel', 'auth');
    return;
  }
  if (r.visited) {
    store.toast(`已去过${r.destination}，可以再来看看讲解`, 'info');
  }
  activeRoute.value = activeRoute.value === r.id ? '' : r.id;
  answerChoice.value = -1;
}

async function submitRoute(r: SuburbanRouteView): Promise<void> {
  if (answerChoice.value < 0 || visiting.value) return;
  visiting.value = r.id;
  routeError.value = '';
  try {
    const res = await api.visitSuburban(r.id, answerChoice.value);
    store.applyWallet(res.wallet.balance);
    if (!res.correct) {
      store.toast('答错了，再想想再登车', 'warn');
      return;
    }
    if (res.first_visit) store.toast(`已抵达${r.destination}，首次专线奖励 +${res.reward} 洪城币`, 'success');
    else store.toast(`再次抵达${r.destination}`, 'info');
    activeRoute.value = '';
    await loadRoutes();
  } catch (e) {
    routeError.value = e instanceof Error ? e.message : '提交失败';
  } finally {
    visiting.value = '';
  }
}

function payloadText(p: Record<string, unknown>): string {
  if (Array.isArray(p.stops)) return '站点：' + p.stops.join(' → ');
  if (typeof p.intro === 'string') return p.intro;
  if (Array.isArray(p.palette)) return '配色：' + p.palette.join(' ');
  return JSON.stringify(p);
}

function resolveRouteTarget(sub: CreatorSubmissionView): { x: number; z: number; name: string } | null {
  if (sub.kind !== 'route' || !Array.isArray(sub.payload.stops) || !store.content) return null;
  const stops = sub.payload.stops.map((s) => String(s).trim()).filter(Boolean);
  const c = store.content;
  const candidates: { name: string; x: number; z: number }[] = [
    ...c.landmarks.map((l) => ({ name: l.name, x: l.pos.x, z: l.pos.z })),
    ...c.streets.map((s) => ({ name: s.name, x: s.pos.x, z: s.pos.z })),
    ...c.foods.map((f) => ({ name: f.name, x: f.pos.x, z: f.pos.z })),
    ...c.metro.stations.map((s) => ({ name: s.name, x: s.pos.x, z: s.pos.z })),
    ...c.night_markets.map((m) => ({ name: m.name, x: m.pos.x, z: m.pos.z })),
    ...(c.fishing_spots ?? []).map((f) => ({ name: f.name, x: f.pos.x, z: f.pos.z })),
    ...(c.riddle_spots ?? []).map((r) => ({ name: r.name, x: r.pos.x, z: r.pos.z })),
  ];
  for (const raw of stops) {
    const hit = candidates.find((p) => p.name.includes(raw) || raw.includes(p.name));
    if (hit) return { x: hit.x, z: hit.z, name: `${sub.title} · ${hit.name}` };
  }
  return null;
}

function navigateRoute(sub: CreatorSubmissionView): void {
  const target = resolveRouteTarget(sub);
  if (!target) {
    store.toast('未匹配到城内已知地标站点', 'info');
    return;
  }
  emit('waypoint', target);
  emit('close');
  store.toast(`已开启带路：${target.name}`, 'success');
}

function buildPayload(): Record<string, unknown> | null {
  const detail = form.detail.trim();
  if (form.kind === 'route') {
    const stops = detail.split(/\n|→|->|、|,/).map((s) => s.trim()).filter(Boolean);
    if (stops.length < 2) { submitError.value = '路线至少需要 2 个站点，用换行或 → 分隔'; return null; }
    return { stops };
  }
  if (form.kind === 'shop') {
    if (!detail) { submitError.value = '请填写店铺介绍'; return null; }
    return { intro: detail };
  }
  const palette = detail.split(/[\s,，]+/).map((s) => s.trim()).filter(Boolean);
  if (palette.length < 2) { submitError.value = '校服配色至少需要 2 个色值，用逗号分隔'; return null; }
  return { palette };
}

async function submitCreation(): Promise<void> {
  submitError.value = '';
  if (!store.isLoggedIn) { emit('open-panel', 'auth'); return; }
  if (form.title.trim().length < 2) { submitError.value = '标题至少 2 个字'; return; }
  const payload = buildPayload();
  if (!payload) return;
  submitting.value = true;
  try {
    await api.creatorSubmit(form.kind, form.title.trim(), payload);
    form.title = '';
    form.detail = '';
    store.toast('投稿已提交，等待城主审核', 'success');
    await loadMine();
  } catch (e) {
    submitError.value = e instanceof Error ? e.message : '投稿失败';
  } finally {
    submitting.value = false;
  }
}

const detailPlaceholder = computed(() => {
  if (form.kind === 'route') return '按顺序写站点，用换行或 → 分隔，例如：滕王阁 → 万寿宫 → 绳金塔';
  if (form.kind === 'shop') return '介绍这家店的位置、招牌与推荐理由（最多 200 字）';
  return '配色色值用逗号分隔，例如：#0f7a6a, #f2c14e, #f4f0e6';
});

onMounted(() => {
  void loadRoutes();
  void loadFeed();
  void loadMine();
});
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card">
      <div class="panel-head">
        <div>
          <h2>近郊与共创</h2>
          <div class="sub">近郊专线 · 社区作品 · 创作者投稿{{ store.touchUi ? '' : ' · 按 T 打开' }}</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div class="tabs" style="margin-bottom: 12px">
        <button :class="{ active: tab === 'routes' }" @click="tab = 'routes'">近郊专线</button>
        <button :class="{ active: tab === 'feed' }" @click="tab = 'feed'">社区作品</button>
        <button :class="{ active: tab === 'submit' }" @click="tab = 'submit'">我要投稿</button>
      </div>

      <template v-if="tab === 'routes'">
        <p class="hint" style="margin-top: 0">近郊定点传送专线：听一段讲解，答对一题即可首次抵达领取洪城币奖励。</p>
        <p v-if="routeError" class="error-text">{{ routeError }}</p>
        <div v-if="routesLoading && routes.length === 0" class="hint" style="padding: 16px 0">正在安排专线…</div>
        <div v-else class="creator-grid">
          <article v-for="r in routes" :key="r.id" class="creator-card card" :class="{ visited: r.visited }">
            <div class="cc-head">
              <b>{{ r.name }}</b>
              <span class="chip gold">+{{ r.reward }} 洪城币</span>
            </div>
            <div class="cc-meta">{{ r.destination }} · {{ r.eta }}</div>
            <p class="cc-intro">{{ r.intro }}</p>
            <div class="cc-foot">
              <span v-if="r.visited" class="cc-visited">已抵达</span>
              <button v-else class="btn sm" @click="startRoute(r)">{{ activeRoute === r.id ? '收起' : (store.isLoggedIn ? '答题登车' : '登录后登车') }}</button>
              <button v-if="r.visited" class="btn ghost sm" @click="startRoute(r)">再看讲解</button>
            </div>
            <div v-if="activeRoute === r.id" class="quiz-box">
              <p class="quiz-q">{{ r.question.prompt }}</p>
              <label v-for="(opt, idx) in r.question.options" :key="idx" class="quiz-opt" :class="{ on: answerChoice === idx }">
                <input v-model="answerChoice" type="radio" :name="'quiz-' + r.id" :value="idx" />
                <span>{{ opt }}</span>
              </label>
              <button class="btn gold sm" style="margin-top: 8px" :disabled="answerChoice < 0 || visiting === r.id" @click="submitRoute(r)">
                {{ visiting === r.id ? '发车中…' : '检票出发' }}
              </button>
            </div>
          </article>
        </div>
      </template>

      <template v-else-if="tab === 'feed'">
        <div class="row between" style="margin-bottom: 8px">
          <span class="hint">官方审核通过后展示的居民路线、店铺与校服模板。</span>
          <button class="btn ghost sm" @click="loadFeed">刷新</button>
        </div>
        <div v-if="feedLoading && feed.length === 0" class="hint" style="padding: 16px 0">正在拉取社区作品…</div>
        <div v-else-if="feed.length === 0" class="lb-empty"><b>还没有公开作品</b><span class="hint">去「我要投稿」提交第一条路线或店铺吧。</span></div>
        <div v-else class="creator-grid">
          <article v-for="s in feed" :key="s.id" class="creator-card card">
            <div class="cc-head">
              <b>{{ s.title }}</b>
              <span class="chip">{{ KIND_LABEL[s.kind] || s.kind }}</span>
            </div>
            <p class="cc-intro">{{ payloadText(s.payload) }}</p>
            <div class="row between" style="align-items: center; gap: 8px; flex-wrap: wrap">
              <div class="cc-meta">作者 {{ s.author?.nickname }}</div>
              <button v-if="resolveRouteTarget(s)" class="btn jade sm" @click="navigateRoute(s)">设为带路</button>
            </div>
          </article>
        </div>
      </template>

      <template v-else>
        <template v-if="!store.isLoggedIn">
          <div class="lb-empty">
            <b>登录后就能投稿</b>
            <span class="hint">居民可以提交路线、店铺或校服模板，城主审核通过后公开展示并获得 20 洪城币。</span>
            <button class="btn gold sm" @click="emit('open-panel', 'auth')">注册 / 登录</button>
          </div>
        </template>
        <template v-else>
          <div class="creator-form">
            <div class="field">
              <label>投稿类型</label>
              <select v-model="form.kind">
                <option value="route">路线（2 至 8 个站点）</option>
                <option value="shop">店铺（介绍与推荐）</option>
                <option value="uniform">校服模板（2 至 4 个配色）</option>
              </select>
            </div>
            <div class="field">
              <label>标题（2 至 40 字）</label>
              <input v-model="form.title" maxlength="40" placeholder="给作品起个名字" />
            </div>
            <div class="field">
              <label>内容</label>
              <textarea v-model="form.detail" :placeholder="detailPlaceholder" maxlength="1500" />
            </div>
            <p v-if="submitError" class="error-text">{{ submitError }}</p>
            <div class="row between">
              <span class="hint">审核通过奖励 20 洪城币；请勿提交违规或侵权内容。</span>
              <button class="btn gold sm" :disabled="submitting" @click="submitCreation">{{ submitting ? '提交中…' : '提交审核' }}</button>
            </div>
          </div>

          <h3 class="mine-h">我的投稿</h3>
          <div v-if="mine.length === 0" class="hint">还没有投稿记录。</div>
          <div v-else class="mine-list">
            <div v-for="s in mine" :key="s.id" class="mine-row card">
              <div>
                <b>{{ s.title }}</b>
                <span class="chip" style="margin-left: 6px">{{ KIND_LABEL[s.kind] || s.kind }}</span>
                <small class="hint" style="display: block">{{ payloadText(s.payload) }}</small>
                <small v-if="s.review_note" class="hint" style="display: block">审核备注：{{ s.review_note }}</small>
              </div>
              <span class="mine-status" :class="s.status">{{ s.status === 'approved' ? '已通过' : s.status === 'rejected' ? '已驳回' : '待审核' }}</span>
            </div>
          </div>
        </template>
      </template>

      <div class="panel-foot">
        <span class="hint">近郊专线当前为定点传送与讲解；社区作品经城主审核后发布。</span>
        <button class="btn ghost sm" @click="emit('close')">关闭</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.creator-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; max-height: min(48vh, 420px); overflow-y: auto; padding-right: 2px; }
.creator-card { padding: 13px 14px; border-radius: 14px; box-shadow: none; }
.creator-card.visited { border-color: rgba(15, 122, 106, .4); background: #fbfffc; }
.cc-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.cc-head b { font-family: var(--serif); font-size: 16px; }
.cc-meta { margin-top: 3px; font: 600 11px/1.5 var(--mono); color: var(--muted); }
.cc-intro { margin: 7px 0 9px; font-size: 13px; line-height: 1.65; color: var(--ink2); }
.cc-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
.cc-visited { margin-right: auto; color: var(--jade); font-size: 12px; font-weight: 700; }
.quiz-box { margin-top: 10px; padding: 10px; border-radius: 10px; background: var(--card-soft); border: 1px solid var(--line-soft); }
.quiz-q { margin: 0 0 6px; font-size: 12.5px; font-weight: 700; }
.quiz-opt { display: flex; align-items: center; gap: 6px; padding: 4px 0; font-size: 12.5px; cursor: pointer; }
.quiz-opt.on { color: var(--jade-ink); font-weight: 700; }
.creator-form { display: flex; flex-direction: column; gap: 9px; }
.creator-form textarea { min-height: 84px; resize: vertical; }
.mine-h { margin: 16px 0 6px; font-size: 14px; }
.mine-list { display: flex; flex-direction: column; gap: 8px; max-height: 220px; overflow-y: auto; }
.mine-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 10px 12px; border-radius: 12px; box-shadow: none; }
.mine-status { flex: none; font-size: 11px; font-weight: 700; color: var(--muted); }
.mine-status.approved { color: var(--jade); }
.mine-status.rejected { color: var(--coral); }
@media (max-width: 720px) { .creator-grid { grid-template-columns: 1fr; } }
</style>
