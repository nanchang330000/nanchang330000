<script setup lang="ts">
import { computed, ref } from 'vue';
import { useSessionStore } from '../stores/session';
import type { Apartment } from '../game/contentTypes';
import VehicleShowroom from './VehicleShowroom.vue';

const store = useSessionStore();
const emit = defineEmits<{ (e: 'close'): void; (e: 'enter-apartment', apartment: Apartment): void }>();
const busy = ref('');
const decorItems = computed(() => (store.content?.shop ?? []).filter((s) => s.kind === 'decor'));
const ownership = computed(() => {
  const c = store.content;
  const inv = store.saveState?.inventory;
  const vehicles = c?.vehicles ?? [];
  const apartments = c?.apartments ?? [];
  const ownedVehicles = inv ? vehicles.filter((v) => inv.vehicles.includes(v.id)).length : 0;
  const ownedApartments = inv ? apartments.filter((a) => inv.apartments.includes(a.id)).length : 0;
  const ownedDecor = inv ? decorItems.value.filter((d) => (inv.decor ?? []).includes(d.item_id)).length : 0;
  return {
    vehicles: ownedVehicles, vehicleTotal: vehicles.length,
    apartments: ownedApartments, apartmentTotal: apartments.length,
    decor: ownedDecor, decorTotal: decorItems.value.length,
  };
});
const VEHICLE_DESC: Record<string, string> = {
  vh_ebike_shared: '街边扫码即骑，通勤代步够用',
  vh_ebike_personal: '自带车筐的小电驴，菜场巷口都能钻',
  vh_hongcheng_car: '方头方脑的洪城小皮卡，上桥跑得快',
  vh_ganjiang_bike: '轻量化公路车，蹬起来省道又省电',
  vh_banfen_delivery: '后座绑着保温箱，送拌粉不洒汤',
  vh_hongcheng_gt: '黑白熊猫涂装的电动小钢炮，起步灵敏',
  vh_ganjiang_cruiser: '长续航巡航电摩，跨江通勤中途不充电',
  vh_hongcheng_xl: '加长车身的家用轿车，带家人过桥不挤',
  vh_hongdu_rs: '低趴小轿跑，开着有轰鸣声',
  vh_yuzhang_gt: '豫章旗舰 GT，街面回头率最高',
};
function vehicleDesc(vehicle?: { id: string; kind?: string }): string {
  if (vehicle && VEHICLE_DESC[vehicle.id]) return VEHICLE_DESC[vehicle.id];
  if (vehicle?.kind === 'car') return '原创小型车，街机手感';
  if (vehicle?.kind === 'bike') return '人力公路车，轻快省道，发力踩踏';
  return '电单车，穿街走巷最方便';
}
const selectedVehicleId = ref(store.activeVehicleId || store.content?.vehicles[0]?.id || '');
const previewVehicle = computed(() => {
  const list = store.content?.vehicles ?? [];
  return list.find((v) => v.id === selectedVehicleId.value) ?? list[0] ?? null;
});

function owned(itemId: string, kind: string): boolean {
  const inv = store.saveState?.inventory;
  if (!inv) return false;
  if (kind === 'vehicle') return inv.vehicles.includes(itemId);
  if (kind === 'apartment') return inv.apartments.includes(itemId);
  return (inv.decor ?? []).includes(itemId);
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
  selectedVehicleId.value = id;
  store.toast('已设为当前载具', 'success');
}

function setActiveApartment(id: string): void {
  store.updateSave((s) => { s.home.apartment_id = id; });
  store.toast('已设为当前住所', 'success');
}

function enterApartment(apartment: Apartment): void {
  emit('enter-apartment', apartment);
}
</script>

<template>
  <div class="panel-layer" @click.self="emit('close')">
    <div class="panel card wide">
      <div class="panel-head">
        <div>
          <h2>车库与公寓</h2>
          <div class="sub">洪城币 {{ store.balance }} · 不卖数值，只换载具、住所与软装 · 已拥有载具 {{ ownership.vehicles }}/{{ ownership.vehicleTotal }} · 公寓 {{ ownership.apartments }}/{{ ownership.apartmentTotal }} · 软装 {{ ownership.decor }}/{{ ownership.decorTotal }}</div>
        </div>
        <button class="panel-close" @click="emit('close')">×</button>
      </div>
      <div class="garage-grid">
        <section class="garage-stage">
          <VehicleShowroom
            v-if="previewVehicle"
            :key="previewVehicle.id"
            :vehicle-id="previewVehicle.id"
            :kind="previewVehicle.kind"
          />
          <div class="garage-stage-meta">
            <div>
              <div class="garage-vehicle-name">{{ previewVehicle?.name }}</div>
              <div class="muted garage-vehicle-desc">{{ vehicleDesc(previewVehicle ?? undefined) }}</div>
            </div>
            <span class="chip">{{ previewVehicle?.max_speed_kmh }} km/h</span>
          </div>
        </section>
        <section class="garage-lists">
          <h3>载具</h3>
          <div class="list">
            <div
              v-for="v in store.content?.vehicles ?? []"
              :key="v.id"
              class="list-item vehicle-row"
              :class="{ selected: v.id === selectedVehicleId }"
              @click="selectedVehicleId = v.id"
            >
              <div>
                <div style="font-weight: 800">{{ v.name }} <span class="chip">{{ v.max_speed_kmh }} km/h</span></div>
                <div class="muted" style="font-size: 12px">{{ vehicleDesc(v) }}</div>
              </div>
              <div class="garage-actions">
                <template v-if="owned(v.id, 'vehicle')">
                  <span v-if="store.activeVehicleId === v.id" class="chip jade">当前载具</span>
                  <button v-else class="btn ghost sm" @click.stop="setActiveVehicle(v.id)">设为当前</button>
                </template>
                <button v-else class="btn gold sm" :disabled="busy !== ''" @click.stop="buy(v.id)">{{ v.price }} 洪城币购买</button>
              </div>
            </div>
          </div>
          <h3>公寓</h3>
          <div class="list">
            <div v-for="a in store.content?.apartments ?? []" :key="a.id" class="list-item">
              <div>
                <div style="font-weight: 800">{{ a.name }}</div>
                <div class="muted" style="font-size: 12px">{{ a.tagline || '可进入的第一人称江景房间，窗外是赣江与滕王阁' }}</div>
              </div>
              <div class="garage-actions">
                <template v-if="owned(a.id, 'apartment')">
                  <button class="btn jade sm" @click="enterApartment(a)">进入住所</button>
                  <span v-if="store.saveState?.home.apartment_id === a.id" class="chip jade">当前住所</span>
                  <button v-else class="btn ghost sm" @click="setActiveApartment(a.id)">设为住所</button>
                </template>
                <button v-else class="btn gold sm" :disabled="busy !== ''" @click="buy(a.id)">{{ a.price }} 洪城币升级</button>
              </div>
            </div>
          </div>
          <h3>软装</h3>
          <div class="list">
            <div v-for="d in decorItems" :key="d.item_id" class="list-item">
              <div>
                <div style="font-weight: 800">{{ d.name }}</div>
                <div class="muted" style="font-size: 12px">{{ d.desc || '买下后自动摆进两套公寓的客厅' }}</div>
              </div>
              <div class="garage-actions">
                <template v-if="owned(d.item_id, 'decor')">
                  <span class="chip jade">已拥有</span>
                  <button class="btn ghost sm" @click="enterApartment(store.content!.apartments.find((a) => a.id === store.saveState?.home.apartment_id) || store.content!.apartments[0])">进屋查看</button>
                </template>
                <button v-else class="btn gold sm" :disabled="busy !== ''" @click="buy(d.item_id)">{{ d.price }} 洪城币购买</button>
              </div>
            </div>
          </div>
          <p class="hint" style="margin-top: 12px">{{ store.touchUi ? '点底部「车库」打开车库；站在楼下点「查看」也能直接回家' : '按 G 打开车库；站在楼下按 E 也能直接回家' }}；已购软装会同时摆进 1802 与 2802 室内。</p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.garage-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  gap: 22px;
  align-items: start;
}
.garage-stage-meta {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
  padding: 0 4px;
}
.garage-vehicle-name {
  font-family: var(--serif);
  font-size: 20px;
  font-weight: 900;
  letter-spacing: .02em;
}
.garage-vehicle-desc { font-size: 12.5px; margin-top: 3px; }
.garage-lists h3:first-child { margin-top: 2px; }
.vehicle-row {
  cursor: pointer;
  transition: border-color 150ms ease, box-shadow 160ms ease, background-color 150ms ease;
}
.vehicle-row.selected {
  border-color: var(--ink);
  box-shadow: 0 0 0 1px var(--ink), var(--shadow-sm);
  background: #fff;
}
.garage-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}
@media (max-width: 820px) {
  .garage-grid { grid-template-columns: 1fr; gap: 16px; }
  .vehicle-row { flex-wrap: wrap; }
  .garage-actions { justify-content: flex-start; }
}
</style>
