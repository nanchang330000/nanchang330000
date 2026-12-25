<script setup lang="ts">
import { useSeasons } from '../composables/useSeasons';
import { fmt } from '../composables/useFormat';

const { seasons, seasonForm, activeSeason, createSeason, endSeason } = useSeasons();
</script>

<template>
  <section class="view">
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
</template>
