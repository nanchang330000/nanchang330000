import { computed, reactive } from 'vue';
import {
  adminApi,
  type AdminReport,
  type ClientErrorGroup,
  type GateMetrics,
  type InviteCode,
  type Season,
} from '../api';

const overview = reactive({
  loaded: false,
  reports: [] as AdminReport[],
  flags: {} as Record<string, boolean>,
  invites: [] as InviteCode[],
  errors: [] as ClientErrorGroup[],
  gates: null as GateMetrics | null,
  pendingCreator: 0,
  seasons: [] as Season[],
});

const overviewUnresolved = computed(() => overview.reports.filter((r) => r.status !== 'resolved').length);
const overviewActiveInvites = computed(() => overview.invites.filter((i) => i.active && i.used_count < i.max_uses).length);
const overviewEnabledFlags = computed(() => Object.values(overview.flags).filter(Boolean).length);
const overviewErrorTotal = computed(() => overview.errors.reduce((sum, e) => sum + Number(e.count || 0), 0));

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

/** 运营总览页数据与派生指标 */
export function useOverview() {
  return {
    overview,
    overviewUnresolved,
    overviewActiveInvites,
    overviewEnabledFlags,
    overviewErrorTotal,
    loadOverview,
  };
}
