import { AdminApiError, type InviteCode } from '../api';

/** 把任意异常归一成可展示的中文提示 */
export function errMsg(e: unknown): string {
  return e instanceof AdminApiError ? e.message : (e instanceof Error ? e.message : '操作失败');
}

export function initialOf(name: string | null | undefined): string {
  const s = (name || '?').trim();
  return s.slice(0, 1).toUpperCase();
}

export function netAsset(v: number | string): string {
  const n = Number(v || 0);
  return n > 0 ? `+${n}` : `${n}`;
}

export function pct(v: number | null | undefined): string {
  if (v === null || v === undefined) return '暂无数据';
  return (v * 100).toFixed(1) + '%';
}

function parseDate(ts: string | null | undefined): Date | string {
  if (!ts) return '—';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? String(ts) : d;
}

export function fmt(ts: string | null | undefined): string {
  const v = parseDate(ts);
  return typeof v === 'string' ? v : v.toLocaleString('zh-CN', { hour12: false });
}

export function fmtShort(ts: string | null | undefined): string {
  const v = parseDate(ts);
  return typeof v === 'string' ? v : v.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

export function dayText(ts: string | null | undefined): string {
  const v = parseDate(ts);
  return typeof v === 'string' ? v : v.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

export function metricStatus(v: number | null | undefined, target: number): 'good' | 'warn' | 'none' {
  if (v === null || v === undefined) return 'none';
  return v <= target ? 'good' : 'warn';
}

export function rateStatus(v: number | null | undefined, target: number): 'good' | 'warn' | 'none' {
  if (v === null || v === undefined) return 'none';
  return v >= target ? 'good' : 'warn';
}

export function fmtCstTime(at: number | null | undefined): string {
  if (!at) return '—';
  const d = new Date(Number(at) + 8 * 3600 * 1000);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().slice(11, 19);
}

export function shortId(id: string | null | undefined): string {
  return (id || '').slice(0, 8) || '—';
}

export function inviteUsage(i: InviteCode): number {
  if (!i.max_uses) return 0;
  return Math.min(100, Math.round((Number(i.used_count || 0) / Number(i.max_uses)) * 100));
}

export function inviteExpired(i: InviteCode): boolean {
  return !i.active || i.used_count >= i.max_uses;
}

export function chatScopeLabel(scope: string): string {
  return scope === 'city' ? '全城' : '附近';
}

/** 创作投稿 payload 的展示文本（后端 payload 为任意 JSON） */
export function payloadText(p: unknown): string {
  if (!p) return '';
  if (typeof p === 'object') {
    const payload = p as { stops?: unknown; intro?: unknown; palette?: unknown };
    if (Array.isArray(payload.stops)) return '站点：' + payload.stops.join(' → ');
    if (payload.intro) return '介绍：' + String(payload.intro);
    if (Array.isArray(payload.palette)) return '配色：' + payload.palette.join(' ');
  }
  return JSON.stringify(p) ?? '';
}

/* ---------- 枚举 / 标签映射 ---------- */

export const REPORT_REASON: Record<string, string> = { nickname: '不当昵称', behavior: '不当行为', other: '其他' };
export const REPORT_ACTION: Record<string, string> = { none: '不处理', warn: '警告', mute: '禁言', ban: '封禁' };
export const CREATOR_KIND: Record<string, { label: string; tone: string }> = {
  route: { label: '路线', tone: 'jade' }, shop: { label: '店铺', tone: 'gold' }, uniform: { label: '校服', tone: 'coral' },
};
export const CREATOR_STATE: Record<string, string> = { pending: '待审核', approved: '已通过', rejected: '已驳回' };
export const SANCTION_LABEL: Record<string, string> = { warn: '警告', mute: '禁言', ban: '封禁' };
export const TITLE_LABEL: Record<string, string> = {
  title_new_resident: '新居民',
  title_new_nanchang: '新南昌人',
  title_city_walker: '洪城漫步者',
  title_city_atlas: '洪城活地图',
};
export const QUEST_LABELS: Record<string, string> = {
  q_downstairs: '下楼取车',
  q_breakfast: '巷口过早',
  q_metro: '坐地铁过江',
  q_first_stamp: '盖第一枚章',
  q_fishing: '赣江夜钓',
  q_riddle: '绳金塔猜灯谜',
};

export function reasonLabel(v: string): string { return REPORT_REASON[v] ?? v; }
export function actionLabel(v: string): string { return REPORT_ACTION[v] ?? v; }
export function creatorKind(k: string): { label: string; tone: string } { return CREATOR_KIND[k] ?? { label: k, tone: 'ink' }; }
export function creatorState(s: string): string { return CREATOR_STATE[s] ?? s; }
export function creatorIsPending(s: string): boolean { return s === 'pending'; }
export function titleLabel(id: string | null | undefined): string { return TITLE_LABEL[id || ''] ?? (id || '—'); }
export function questLabel(id: string): string { return QUEST_LABELS[id] ?? id; }
