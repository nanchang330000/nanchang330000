<script setup lang="ts">
import { ref } from 'vue';
import { useSessionStore } from '../stores/session';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void }>();
const busy = ref('');

function owned(itemId: string, kind: string): boolean {
  const inv = store.saveState?.inventory;
  if (!inv) return false;
  return kind === 'vehicle' ? inv.vehicles.includes(itemId) : inv.apartments.includes(itemId);
}

async function buy(itemId: string): Promise<void> {
  if (busy.value) return;
  busy.value = itemId;
  try {
    await store.purchase(itemId);
    const item = store.content?.shop.find((s) => s.item_id === itemId);
    store.toast(`已购买：${item?.name ?? itemId}`, 'success');
  } catch (e) {
    const msg = e instanceof Error && e.message.includes('insufficient') ? '洪城币不足，去过早摊或过桥攒一攒' : (e instanceof Error ? e.message : '购买失败');
    store.toast(msg, 'warn');
  } finally {
    busy.value = '';
  }
}

function setActiveVehicle(id: string): void {
  store.updateSave((s) => { s.inventory.active_vehicle = id; });
  store.toast('已设为当前载具', 'success');
}

function setActiveApartment(id: string): void {
  store.updateSave((s) => { s.home.apartment_id = id; });
  store.toast('已设为当前住所', 'success');
}
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card">
      <div class="panel-head">
        <div>
          <h2>车库与公寓</h2>
          <div class="sub">洪城币 {{ store.balance }} · 不卖数值，只换外观与载具</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>
      <h3>载具</h3>
      <div class="list">
        <div v-for="v in store.content?.vehicles ?? []" :key="v.id" class="list-item">
          <div>
            <div style="font-weight: 800">{{ v.name }} <span class="chip">{{ v.max_speed_kmh }} km/h</span></div>
            <div class="muted" style="font-size: 12px">{{ v.kind === 'car' ? '原创小型车，街机手感' : '电单车，穿街走巷最方便' }}</div>
          </div>
          <div class="row">
            <template v-if="owned(v.id, 'vehicle')">
              <span v-if="store.activeVehicleId === v.id" class="chip jade">当前载具</span>
              <button v-else class="btn ghost sm" @click="setActiveVehicle(v.id)">设为当前</button>
            </template>
            <button v-else class="btn gold sm" :disabled="busy !== ''" @click="buy(v.id)">{{ v.price }} 洪城币购买</button>
          </div>
        </div>
      </div>
      <h3>公寓</h3>
      <div class="list">
        <div v-for="a in store.content?.apartments ?? []" :key="a.id" class="list-item">
          <div>
            <div style="font-weight: 800">{{ a.name }}</div>
            <div class="muted" style="font-size: 12px">江景公寓，楼上能看到赣江与滕王阁</div>
          </div>
          <div class="row">
            <template v-if="owned(a.id, 'apartment')">
              <span v-if="store.saveState?.home.apartment_id === a.id" class="chip jade">当前住所</span>
              <button v-else class="btn ghost sm" @click="setActiveApartment(a.id)">设为住所</button>
            </template>
            <button v-else class="btn gold sm" :disabled="busy !== ''" @click="buy(a.id)">{{ a.price }} 洪城币升级</button>
          </div>
        </div>
      </div>
      <p class="hint" style="margin-top: 12px">按 G 打开车库（在设置面板中也有入口）。</p>
    </div>
  </div>
</template>
