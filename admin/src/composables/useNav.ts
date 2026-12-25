export interface NavItem {
  id: string;
  label: string;
  kicker: string;
  desc: string;
  icon: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const ICON = {
  overview: 'M4 13h6V4H4v9Zm10 7h6V4h-6v16ZM4 20h6v-4H4v4Zm10-6h6v3h-6v-3Z',
  reports: 'M6 3h12a1 1 0 0 1 1 1v16l-3-2-4 2-4-2-3 2V4a1 1 0 0 1 1-1Zm3 5h6M9 12h6',
  users: 'M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20M9.5 10.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM17 11a3 3 0 1 0 0-6M21 20v-1.3a3.4 3.4 0 0 0-2.4-3.2',
  creator: 'M12 3.5 14.6 9l6 .9-4.3 4.2 1 6-5.3-2.8-5.3 2.8 1-6L3.4 9.9l6-.9L12 3.5Z',
  announcements: 'M4 10v4a1 1 0 0 0 1 1h2l4 4V5L7 9H5a1 1 0 0 0-1 1Zm11-2.5a6 6 0 0 1 0 9M18 5a10 10 0 0 1 0 14',
  mail: 'M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm-.5 1.5L12 13l8.5-5.5',
  world: 'M4 6h16v12H4zM8 3v3M16 3v3M8 18v3M16 18v3M8 10h8M8 14h5',
  seasons: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Zm10 1h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3',
  invites: 'M15 7a4 4 0 1 1-3.9 5H4v3h2v2h3v-2h2.1A4 4 0 1 1 15 7Z',
  flags: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6',
  errors: 'M12 4 2.8 19.5A1.5 1.5 0 0 0 4.1 22h15.8a1.5 1.5 0 0 0 1.3-2.5L12 4Zm0 6.5v4M12 17.5h.01',
  gates: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  moderation: 'M12 3 4 6v5c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V6l-8-3Zm-3 9 2.2 2.2L15.5 10',
};

export const NAV_GROUPS: NavGroup[] = [
  { label: '工作台', items: [
    { id: 'overview', label: '运营总览', kicker: 'OVERVIEW', desc: '一眼掌握洪城今日待办、关键指标与系统状态。', icon: ICON.overview },
  ] },
  { label: '社区治理', items: [
    { id: 'reports', label: '举报队列', kicker: 'REPORTS', desc: '处理居民举报，警告、禁言或封禁违规账号。', icon: ICON.reports },
    { id: 'players', label: '玩家管理', kicker: 'PLAYERS', desc: '检索居民档案，查看处置、流水与存档版本。', icon: ICON.users },
    { id: 'creator', label: '创作审核', kicker: 'CREATOR REVIEW', desc: '审核居民投稿的路线、店铺与校服模板。', icon: ICON.creator },
    { id: 'moderation', label: '内容安全', kicker: 'MODERATION', desc: '维护敏感词库并热更新，巡查全城与附近频道消息。', icon: ICON.moderation },
  ] },
  { label: '城市运营', items: [
    { id: 'announcements', label: '公告', kicker: 'ANNOUNCEMENTS', desc: '发布站内公告，在客户端 HUD 顶部展示。', icon: ICON.announcements },
    { id: 'mail', label: '邮件', kicker: 'MAIL', desc: '向指定居民或全体寄出城主来信与洪城币。', icon: ICON.mail },
    { id: 'world', label: '世界导演', kicker: 'WORLD DIRECTOR', desc: '调节经济倍率，实时下发全城烟花与广播。', icon: ICON.world },
    { id: 'seasons', label: '赛季', kicker: 'SEASONS', desc: '开启或结束校园联赛赛季，查看历史赛季。', icon: ICON.seasons },
  ] },
  { label: '增长与配置', items: [
    { id: 'invites', label: '邀请码', kicker: 'INVITES', desc: '管理内测邀请码与使用额度，控制注册入口。', icon: ICON.invites },
    { id: 'flags', label: '特性开关', kicker: 'FEATURE FLAGS', desc: '开启或关闭玩法模块，客户端 60 秒内生效。', icon: ICON.flags },
  ] },
  { label: '系统', items: [
    { id: 'errors', label: '错误上报', kicker: 'CLIENT ERRORS', desc: '查看最近 7 天客户端错误聚合与堆栈。', icon: ICON.errors },
    { id: 'gates', label: 'Gate 指标', kicker: 'GATE METRICS', desc: '按日聚合 Gate 1 与 Gate 2 的关键验证指标。', icon: ICON.gates },
  ] },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);
