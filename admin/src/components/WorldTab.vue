<script setup lang="ts">
import { useWorld } from '../composables/useWorld';
import { fmt } from '../composables/useFormat';

const { opsSettings, worldForm, worldCommands, saveMultiplier, setMultiplierPreset, sendWorldCommand } = useWorld();
</script>

<template>
  <section class="view">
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
</template>
