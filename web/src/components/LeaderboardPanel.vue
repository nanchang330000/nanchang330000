<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useSessionStore } from '../stores/session';

const emit = defineEmits<{ (e: 'close'): void; (e: 'open-panel', panel: string): void }>();
const store = useSessionStore();
type TabId = 'bridges' | 'breakfast' | 'alumni';
const tab = ref<TabId>('bridges');
const loading = ref(false);
const errorText = ref('');

const tabs: { id: TabId; label: string }[] = [
  { id: 'bridges', label: '十桥打卡榜' },
  { id: 'breakfast', label: '拌粉速度榜' },
  { id: 'alumni', label: '校友人气榜' },
];

const data = computed(() => store.leaderboards);
const board = computed(() => (data.value ? data.value[tab.value] : null));
const me = computed(() => board.value?.me ?? null);
const meRanked = computed(() => !!me.value && me.value.rank > 0);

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
  if (tab.value === 'breakfast') return `${value} 分`;
  return `${value} 位居民`;
}

function isMine(e: { rank: number; uniform_id?: string | null }): boolean {
  if (!store.isLoggedIn || !meRanked.value || !me.value) return false;
  if (tab.value === 'alumni') return !!e.uniform_id && e.uniform_id === me.value.uniform_id;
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
          <h2>南昌三榜</h2>
          <div class="sub">十桥打卡 · 拌粉速度 · 校友人气 · 按 L 打开</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <div class="row between wrap" style="margin-bottom: 10px">
        <div class="tabs" style="margin-bottom: 0">
          <button v-for="t in tabs" :key="t.id" :class="{ active: tab === t.id }" @click="tab = t.id">{{ t.label }}</button>
        </div>
        <div class="row">
          <span v-if="updatedAt()" class="hint mono">更新于 {{ updatedAt() }} CST</span>
          <button class="btn ghost sm" :disabled="loading" @click="refresh">{{ loading ? '刷新中…' : '刷新' }}</button>
        </div>
      </div>

      <p class="hint" style="margin-top: 0">
        <template v-if="tab === 'bridges'">按已盖的过江通道印章数排名；同数时先集齐者在前。首版开放 4 枚，公测补齐十桥。</template>
        <template v-else-if="tab === 'breakfast'">按过早摊小游戏单局最高分排名；同分时更早取得成绩者在前。</template>
        <template v-else>按当前选择的校服统计各校居民人数；在居民证里切换校服即可为母校加一票。</template>
      </p>

      <p v-if="errorText" class="error-text">{{ errorText }}</p>

      <div v-if="data && board" class="lb-me card" :class="{ ranked: meRanked }">
        <template v-if="store.isLoggedIn">
          <span class="lb-me-label">我的排名</span>
          <template v-if="meRanked">
            <b class="mono">第 {{ me?.rank }} 名</b>
            <span class="mono muted">{{ tab === 'alumni' ? (me?.school_name || '未选择校服') + ' · ' + unitText(me?.value ?? 0) : unitText(me?.value ?? 0) }}</span>
          </template>
          <template v-else>
            <b>尚未上榜</b>
            <span class="hint">
              {{ tab === 'bridges' ? '骑车或驾车通过任意一座过江通道即可盖章。' : tab === 'breakfast' ? '去万寿宫、蛤蟆街或大士院的过早摊玩一局。' : '打开居民证选择一套校服。' }}
            </span>
          </template>
        </template>
        <template v-else>
          <span class="lb-me-label">游客</span>
          <span class="hint">登录后可以看到自己的名次。</span>
          <button class="btn ghost sm" style="margin-left: auto" @click="emit('open-panel', 'auth')">注册 / 登录</button>
        </template>
      </div>

      <div v-if="!data && loading" class="hint" style="padding: 18px 0">正在拉取榜单…</div>
      <div v-else-if="data && board && board.entries.length === 0" class="lb-empty">
        <b>还没有人上榜</b>
        <span class="hint">
          {{ tab === 'bridges' ? '去八一大桥、南昌大桥、朝阳大桥或红谷隧道盖下第一枚章。' : tab === 'breakfast' ? '去过早摊做一碗拌粉，抢下榜首。' : '在居民证里选择校服，成为母校的第一位在榜校友。' }}
        </span>
      </div>
      <div v-else-if="data && board" class="lb-list">
        <div v-for="(e, idx) in board.entries" :key="tab + '-' + idx"
             class="lb-row" :class="{ top: e.rank <= 3, mine: isMine(e as any) }">
          <span class="lb-rank mono" :class="'r' + Math.min(e.rank, 4)">{{ e.rank }}</span>
          <template v-if="tab === 'alumni'">
            <span class="lb-swatches">
              <i v-for="(c, ci) in (e as any).palette" :key="ci" :style="{ background: c }" />
            </span>
            <span class="lb-name"><b>{{ (e as any).school_name }}</b></span>
          </template>
          <template v-else>
            <span class="lb-name">
              <b>{{ (e as any).nickname }}</b>
              <small v-if="(e as any).school_name">{{ (e as any).school_name }}</small>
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
