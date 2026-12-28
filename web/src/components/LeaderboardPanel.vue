<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useSessionStore } from '../stores/session';

const emit = defineEmits<{ (e: 'close'): void; (e: 'open-panel', panel: string): void }>();
const store = useSessionStore();
type TabId = 'bridges' | 'breakfast' | 'fishing' | 'riddle' | 'alumni' | 'league';
type BoardTab = 'bridges' | 'breakfast' | 'fishing' | 'riddle' | 'alumni';
const tab = ref<TabId>('bridges');
const fishingRange = ref<'all' | 'week'>('all');
const loading = ref(false);
const errorText = ref('');

const tabs: { id: TabId; label: string }[] = [
  { id: 'bridges', label: '十桥打卡榜' },
  { id: 'breakfast', label: '拌粉速度榜' },
  { id: 'fishing', label: '赣江夜钓榜' },
  { id: 'riddle', label: '灯谜榜' },
  { id: 'alumni', label: '校友人气榜' },
  { id: 'league', label: '校园联赛' },
];

const data = computed(() => store.leaderboards);
const league = computed(() => store.league);
const board = computed(() => {
  if (!data.value || tab.value === 'league') return null;
  if (tab.value === 'fishing' && fishingRange.value === 'week') {
    return data.value.fishing_weekly ?? data.value.fishing ?? null;
  }
  return data.value[tab.value as BoardTab];
});
const me = computed(() => board.value?.me ?? null);
const meRanked = computed(() => !!me.value && me.value.rank > 0);

interface BoardRow {
  rank: number;
  value: number;
  nickname: string;
  school_name: string;
  palette: string[];
  uniform_id?: string | null;
  resident_no?: string;
}

const rows = computed<BoardRow[]>(() => {
  const entries = board.value?.entries ?? [];
  return entries.map((entry) => {
    if (tab.value === 'alumni') {
      const alumni = entry as { rank: number; value: number; school_name: string; palette: string[]; uniform_id?: string };
      return {
        rank: alumni.rank, value: alumni.value, nickname: '', school_name: alumni.school_name,
        palette: alumni.palette ?? [], uniform_id: alumni.uniform_id,
      };
    }
    const resident = entry as { rank: number; value: number; nickname: string; school_name: string; uniform_id?: string | null; resident_no?: string };
    return {
      rank: resident.rank, value: resident.value, nickname: resident.nickname,
      school_name: resident.school_name, palette: [], uniform_id: resident.uniform_id,
      resident_no: resident.resident_no,
    };
  });
});

async function selectTab(id: TabId): Promise<void> {
  tab.value = id;
  if (id !== 'league' || league.value) return;
  loading.value = true;
  errorText.value = '';
  try {
    await store.loadLeague();
  } catch (e) {
    errorText.value = e instanceof Error ? e.message : '赛季加载失败';
  } finally {
    loading.value = false;
  }
}

function fmtSeason(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

async function refresh(): Promise<void> {
  loading.value = true;
  errorText.value = '';
  try {
    await store.loadLeaderboards();
  } catch (e) {
    errorText.value = e instanceof Error ? e.message : '榜单加载失败';
  } finally {
    loading.value = false;
  }
}

function unitText(value: number): string {
  if (tab.value === 'bridges') return `${value} / ${data.value?.bridges.total_stamps ?? 0} 枚`;
  if (tab.value === 'breakfast' || tab.value === 'fishing' || tab.value === 'riddle') return `${value} 分`;
  return `${value} 位居民`;
}

function isMine(e: BoardRow): boolean {
  if (!store.isLoggedIn || !meRanked.value || !me.value) return false;
  if (tab.value === 'alumni') return !!e.uniform_id && e.uniform_id === me.value.uniform_id;
  if (e.resident_no && store.profile?.resident.resident_no) {
    return e.resident_no === store.profile.resident.resident_no;
  }
  return e.rank === me.value.rank;
}

function updatedAt(): string {
  if (!data.value) return '';
  const d = new Date(data.value.generated_at);
  if (Number.isNaN(d.getTime())) return '';
  const cst = new Date(d.getTime() + 8 * 3600 * 1000);
  return cst.toISOString().slice(11, 16);
}

onMounted(refresh);
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card">
      <div class="panel-head">
        <div>
          <h2>南昌榜单</h2>
          <div class="sub">十桥打卡 · 拌粉速度 · 赣江夜钓 · 绳金塔灯谜 · 校友人气 · 校园联赛{{ store.touchUi ? '' : ' · 按 L 打开' }}</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div class="row between wrap" style="margin-bottom: 10px">
        <div class="row wrap lb-tabs-row">
          <div class="tabs" style="margin-bottom: 0">
            <button v-for="t in tabs" :key="t.id" :class="{ active: tab === t.id }" @click="selectTab(t.id)">{{ t.label }}</button>
          </div>
          <div v-if="tab === 'fishing'" class="tabs" style="margin-bottom: 0">
            <button :class="{ active: fishingRange === 'all' }" @click="fishingRange = 'all'">总榜</button>
            <button :class="{ active: fishingRange === 'week' }" @click="fishingRange = 'week'">本周</button>
          </div>
        </div>
        <div class="row">
          <span v-if="updatedAt()" class="hint mono">更新于 {{ updatedAt() }} CST</span>
          <button class="btn ghost sm" :disabled="loading" @click="refresh">{{ loading ? '刷新中…' : '刷新' }}</button>
        </div>
      </div>

      <p v-if="tab !== 'league'" class="hint" style="margin-top: 0">
        <template v-if="tab === 'bridges'">按已盖的过江通道印章数排名；同数时先集齐者在前。首版开放 4 枚，公测补齐十桥。</template>
        <template v-else-if="tab === 'breakfast'">按过早摊小游戏单局最高分排名；同分时更早取得成绩者在前。</template>
        <template v-else-if="tab === 'fishing'">按赣江夜钓小游戏单局最高分排名；同分时更早取得成绩者在前。<template v-if="fishingRange === 'week'">当前为本周周榜（周一 00:00 起）。</template></template>
        <template v-else-if="tab === 'riddle'">按绳金塔灯谜会小游戏单局最高分排名；同分时更早取得成绩者在前。</template>
        <template v-else>按当前选择的校服统计各校居民人数；在居民证里切换校服即可为母校加一票。</template>
      </p>

      <p v-if="errorText" class="error-text">{{ errorText }}</p>

      <div v-if="tab === 'league'" class="league-wrap">
        <div v-if="!league && loading" class="hint" style="padding: 18px 0">正在拉取赛季…</div>
        <template v-else-if="league">
          <div v-if="!league.season" class="lb-empty">
            <b>当前没有进行中的赛季</b>
            <span class="hint">等城主开启新赛季后再来看看。</span>
          </div>
          <template v-else>
            <div class="league-season card">
              <div><span class="lb-me-label">当前赛季</span><b>{{ league.season.name }}</b></div>
              <span class="hint mono">{{ fmtSeason(league.season.starts_at) }} — {{ fmtSeason(league.season.ends_at) }}</span>
            </div>
            <p class="hint" style="margin: 8px 0 10px">赛季积分来自任务、印章、小游戏、活动、游船与母校打卡的基础收益；同校居民积分合计为校园战队榜。</p>
            <div v-if="league.me" class="lb-me card ranked">
              <span class="lb-me-label">我的赛季</span>
              <b class="mono">第 {{ league.me.rank }} 名 · {{ league.me.points }} 分</b>
              <span class="mono muted">{{ league.me.school_name }}{{ league.me.team_rank ? ` · 母校战队第 ${ league.me.team_rank } 名` : '' }}</span>
            </div>
            <div v-else-if="store.isLoggedIn" class="lb-me card">
              <span class="lb-me-label">我的赛季</span>
              <span class="hint">本赛季还没有积分，去完成一个任务或玩一局小游戏就能上榜。</span>
            </div>
            <div v-else class="lb-me card">
              <span class="lb-me-label">游客</span>
              <span class="hint">登录后可以查看自己的赛季积分与母校战队名次。</span>
              <button class="btn ghost sm" style="margin-left: auto" @click="emit('open-panel', 'auth')">注册 / 登录</button>
            </div>

            <h3 class="league-h">校园战队榜 · {{ league.total_players }} 人参赛</h3>
            <div v-if="league.teams.length === 0" class="lb-empty">
              <b>还没有战队积分</b>
              <span class="hint">在居民证里选一套校服，再赚取任意赛季积分即可为母校战队开张。</span>
            </div>
            <div v-else class="lb-list">
              <div v-for="t in league.teams" :key="t.uniform_id || 'none'" class="lb-row" :class="{ top: t.rank <= 3 }">
                <span class="lb-rank mono" :class="'r' + Math.min(t.rank, 4)">{{ t.rank }}</span>
                <span class="lb-swatches"><i v-for="(c, ci) in t.palette" :key="ci" :style="{ background: c }" /></span>
                <span class="lb-name"><b>{{ t.school_name }}</b><small>{{ t.members }} 位居民</small></span>
                <span class="lb-value mono">{{ t.points }} 分</span>
              </div>
            </div>

            <h3 class="league-h">个人积分榜</h3>
            <div v-if="league.players.length === 0" class="hint">暂无个人上榜。</div>
            <div v-else class="lb-list">
              <div v-for="p in league.players.slice(0, 20)" :key="p.resident_id" class="lb-row" :class="{ top: p.rank <= 3 }">
                <span class="lb-rank mono" :class="'r' + Math.min(p.rank, 4)">{{ p.rank }}</span>
                <span class="lb-name"><b>{{ p.nickname }}</b><small>{{ p.school_name }}</small></span>
                <span class="lb-value mono">{{ p.points }} 分</span>
              </div>
            </div>
          </template>
        </template>
      </div>

      <div v-if="tab !== 'league' && data && board" class="lb-me card" :class="{ ranked: meRanked }">
        <template v-if="store.isLoggedIn">
          <span class="lb-me-label">我的排名</span>
          <template v-if="meRanked">
            <b class="mono">第 {{ me?.rank }} 名</b>
            <span class="mono muted">{{ tab === 'alumni' ? (me?.school_name || '未选择校服') + ' · ' + unitText(me?.value ?? 0) : unitText(me?.value ?? 0) }}</span>
          </template>
          <template v-else>
            <b>尚未上榜</b>
            <span class="hint">
              {{ tab === 'bridges' ? '骑车或驾车通过任意一座过江通道即可盖章。' : tab === 'breakfast' ? '去万寿宫、蛤蟆街或大士院的过早摊玩一局。' : tab === 'fishing' ? '去赣江边的三处夜钓台抛一竿。' : tab === 'riddle' ? '去绳金塔南侧广场的灯谜台猜一局。' : '打开居民证选择一套校服。' }}
            </span>
          </template>
        </template>
        <template v-else>
          <span class="lb-me-label">游客</span>
          <span class="hint">登录后可以看到自己的名次。</span>
          <button class="btn ghost sm" style="margin-left: auto" @click="emit('open-panel', 'auth')">注册 / 登录</button>
        </template>
      </div>

      <div v-if="tab !== 'league' && !data && loading" class="hint" style="padding: 18px 0">正在拉取榜单…</div>
      <div v-else-if="tab !== 'league' && data && board && board.entries.length === 0" class="lb-empty">
        <b>还没有人上榜</b>
        <span class="hint">
          {{ tab === 'bridges' ? '去八一大桥、南昌大桥、朝阳大桥或红谷隧道盖下第一枚章。' : tab === 'breakfast' ? '去过早摊做一碗拌粉，抢下榜首。' : tab === 'fishing' ? '去赣江夜钓台守一竿，抢下榜首。' : tab === 'riddle' ? '去绳金塔灯谜台猜五道洪城灯谜，抢下榜首。' : '在居民证里选择校服，成为母校的第一位在榜校友。' }}
        </span>
      </div>
      <div v-else-if="tab !== 'league' && data && board" class="lb-list">
        <div v-for="(e, idx) in rows" :key="tab + '-' + idx"
             class="lb-row" :class="{ top: e.rank <= 3, mine: isMine(e) }">
          <span class="lb-rank mono" :class="'r' + Math.min(e.rank, 4)">{{ e.rank }}</span>
          <template v-if="tab === 'alumni'">
            <span class="lb-swatches">
              <i v-for="(c, ci) in e.palette" :key="ci" :style="{ background: c }" />
            </span>
            <span class="lb-name"><b>{{ e.school_name }}</b></span>
          </template>
          <template v-else>
            <span class="lb-name">
              <b>{{ e.nickname }}</b>
              <small v-if="e.school_name">{{ e.school_name }}</small>
            </span>
          </template>
          <span class="lb-value mono">{{ unitText(e.value) }}</span>
        </div>
      </div>

      <div class="row between" style="margin-top: 14px">
        <span class="hint">榜单只展示昵称、母校与成绩，不展示账号信息。</span>
        <button class="btn ghost sm" @click="emit('close')">关闭</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.league-season { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 12px 14px; border-radius: 12px; }
.league-season b { display: block; font-family: var(--serif); font-size: 19px; margin-top: 2px; }
.league-h { margin: 14px 0 6px; font-size: 13px; letter-spacing: .04em; color: var(--ink2); }
@media (max-width: 720px) {
  .panel-head > div { min-width: 0; }
  .lb-tabs-row { flex: 1 1 100%; min-width: 0; }
  .lb-tabs-row .tabs { flex: 1 1 auto; min-width: 0; width: 100%; }
  .lb-tabs-row .tabs button { flex: none; }
}
</style>
