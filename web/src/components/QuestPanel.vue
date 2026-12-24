<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api } from '../api/client';
import type { DailyCommission, DailyData } from '../game/contentTypes';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void; (e: 'guide', id: string): void; (e: 'open-panel', panel: string): void }>();
const quests = computed(() => [...(store.content?.quests ?? [])].sort((a, b) => a.order - b.order));
const doneCount = computed(() => quests.value.filter((q) => store.quests.includes(q.id)).length);

const daily = ref<DailyData | null>(null);
const dailyLoading = ref(false);
const checkingIn = ref(false);
const claimingId = ref('');

async function loadDaily(): Promise<void> {
  if (!store.isLoggedIn) { daily.value = null; return; }
  dailyLoading.value = true;
  try {
    daily.value = await api.daily();
  } catch {
    // Keep panel usable even if daily endpoint is momentarily unavailable.
  } finally {
    dailyLoading.value = false;
  }
}

async function doCheckin(): Promise<void> {
  if (checkingIn.value || !store.isLoggedIn) return;
  checkingIn.value = true;
  try {
    const res = await api.dailyCheckin();
    store.applyWallet(res.wallet.balance);
    if (res.duplicate) store.toast('今日已签到', 'info');
    else store.toast(`签到成功！连续 ${res.streak} 天，+${res.reward} 洪城币`, 'success');
    await loadDaily();
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '签到失败', 'warn');
  } finally {
    checkingIn.value = false;
  }
}

async function claimCommission(c: DailyCommission): Promise<void> {
  if (!c.completed || c.claimed || claimingId.value) return;
  claimingId.value = c.id;
  try {
    const res = await api.claimDailyCommission(c.id);
    store.applyWallet(res.wallet.balance);
    store.toast(`领取委托「${c.title}」+${res.reward} 洪城币`, 'success');
    await loadDaily();
  } catch (e) {
    store.toast(e instanceof Error ? e.message : '领取失败', 'warn');
  } finally {
    claimingId.value = '';
  }
}

onMounted(() => { void loadDaily(); });
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card narrow">
      <div class="panel-head">
        <div>
          <h2>任务与委托</h2>
          <div class="sub">新手 {{ doneCount }} / {{ quests.length }} · 每日签到与委托{{ store.touchUi ? '' : ' · 按 J 打开' }}</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>

      <h3>今日签到 &amp; 每日委托</h3>
      <div v-if="!store.isLoggedIn" class="list-item" style="margin-bottom: 12px">
        <div>
          <div style="font-weight: 800">登录后领取每日签到与委托奖励</div>
          <div class="muted" style="font-size: 12px">连续签到最高 +35 洪城币/天，3 个委托再领 +50 洪城币。</div>
        </div>
        <button class="btn gold sm" @click="emit('open-panel', 'auth')">登录</button>
      </div>
      <template v-else>
        <div v-if="dailyLoading && !daily" class="hint" style="padding: 8px 0">正在读取今日进度…</div>
        <template v-else-if="daily">
          <div class="list-item" :class="{ done: daily.checkin.checked_in }" style="margin-bottom: 8px">
            <div>
              <div style="font-weight: 800">
                {{ daily.checkin.checked_in ? '✓ 今日已签到' : '今日签到' }}
                <span class="chip" style="margin-left: 6px">连续 {{ daily.checkin.streak }} 天</span>
              </div>
              <div class="muted" style="font-size: 12px">累计签到 {{ daily.checkin.total_days }} 天 · {{ daily.day }}</div>
            </div>
            <button
              class="btn sm"
              :class="daily.checkin.checked_in ? 'ghost' : 'gold'"
              :disabled="daily.checkin.checked_in || checkingIn"
              @click="doCheckin"
            >{{ daily.checkin.checked_in ? '已领' : `签到 +${daily.checkin.next_reward}` }}</button>
          </div>
          <div class="list" style="margin-bottom: 14px">
            <div v-for="c in daily.commissions" :key="c.id" class="list-item" :class="{ done: c.claimed }">
              <div>
                <div style="font-weight: 800">{{ c.claimed ? '✓ ' : '' }}{{ c.title }}</div>
                <div class="muted" style="font-size: 12px">{{ c.desc }}（{{ c.progress }} / {{ c.target }}）</div>
              </div>
              <span class="row" style="gap: 6px; flex: none">
                <span class="chip gold">+{{ c.reward }}</span>
                <button
                  v-if="c.completed && !c.claimed"
                  class="btn jade sm"
                  :disabled="claimingId === c.id"
                  @click="claimCommission(c)"
                >{{ claimingId === c.id ? '领取中…' : '领取' }}</button>
                <span v-else-if="c.claimed" class="muted" style="font-size: 12px">已领</span>
              </span>
            </div>
          </div>
        </template>
      </template>

      <h3>新手任务（{{ doneCount }} / {{ quests.length }}）</h3>
      <div class="list">
        <div v-for="q in quests" :key="q.id" class="list-item" :class="{ done: store.quests.includes(q.id) }">
          <div>
            <div style="font-weight: 800">{{ store.quests.includes(q.id) ? '✓ ' : '' }}{{ q.title }}</div>
            <div class="muted" style="font-size: 12px">{{ q.description }}</div>
          </div>
          <span class="row" style="gap: 6px; flex: none">
            <span class="chip gold">+{{ q.reward }} 洪城币</span>
            <button v-if="!store.quests.includes(q.id)" class="btn ghost sm" @click="emit('guide', q.id)">{{ q.id === 'q_downstairs' ? '提示' : '带路' }}</button>
          </span>
        </div>
      </div>
      <div class="row between wrap" style="margin-top: 12px; gap: 8px">
        <span class="hint" style="flex: 1; min-width: 200px">点「带路」会在街面升起金色光柱并在小地图标记目标；靠近过早摊、地铁站、滕王阁、夜钓台与绳金塔灯谜台{{ store.touchUi ? '点右下角主操作键体验。' : '按 E 体验。' }}</span>
        <button class="btn ghost sm" @click="emit('open-panel', 'itinerary')">查看南昌一日线</button>
      </div>
    </div>
  </div>
</template>
