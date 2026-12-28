export type ShareTemplate = 'share_resident_card' | 'share_passport_page' | 'share_postcard';

export interface StampDef { id: string; name: string; description: string; unlocked_in_mvp: boolean }

export interface ShareData {
  template: ShareTemplate;
  nickname: string;
  residentNo: string;
  titleName: string;
  registeredAt: string;
  stamps: string[];
  stampDefs: StampDef[];
  attribution: string;
}

export const SHARE_WIDTH = 1080;
export const SHARE_HEIGHT = 1440;

export function shareFileName(template: ShareTemplate, residentNo: string): string {
  if (template === 'share_resident_card') return `nanchang-resident-${residentNo}.png`;
  if (template === 'share_passport_page') return `nanchang-passport-${residentNo}.png`;
  return 'nanchang-postcard.png';
}

export function fitNameSize(name: string, base = 118, min = 56): number {
  const len = Array.from(name).length;
  if (len <= 6) return base;
  return Math.max(min, Math.round(base * (6 / len)));
}

export function stampList(defs: StampDef[], owned: string[]): { id: string; name: string; owned: boolean; mvp: boolean }[] {
  return defs.map((d) => ({ id: d.id, name: d.name, owned: owned.includes(d.id), mvp: d.unlocked_in_mvp }));
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ShareData.attribution may hold several credit lines separated by newlines.
// Draw them bottom-up from the footer baseline so 1080px cards keep all credits.
function drawAttribution(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  const lines = text.split('\n').filter((line) => line.trim().length > 0);
  ctx.fillStyle = '#6c6a60';
  ctx.font = '400 17px "PingFang SC", sans-serif';
  lines.forEach((line, i) => ctx.fillText(line, x, y - (lines.length - 1 - i) * 25));
}

function pavilion(ctx: CanvasRenderingContext2D, cx: number, baseY: number, s: number, color: string): void {
  ctx.save();
  ctx.translate(cx, baseY);
  ctx.fillStyle = color;
  const tiers = [
    { w: 150, h: 34, y: -10 },
    { w: 112, h: 30, y: -70 },
    { w: 78, h: 30, y: -124 },
  ];
  for (const t of tiers) {
    ctx.fillRect(-t.w * 0.34, t.y, t.w * 0.68, t.h);
    ctx.beginPath();
    ctx.moveTo(-t.w * 0.72, t.y);
    ctx.quadraticCurveTo(-t.w * 0.3, t.y - 16, 0, t.y - 36);
    ctx.quadraticCurveTo(t.w * 0.3, t.y - 16, t.w * 0.72, t.y);
    ctx.lineTo(t.w * 0.45, t.y + 4);
    ctx.lineTo(-t.w * 0.45, t.y + 4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(-70, -168);
  ctx.lineTo(70, -168);
  ctx.lineTo(0, -206);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(-3, -236, 6, 32);
  ctx.restore();
}

function waveLines(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, rows: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  for (let r = 0; r < rows; r++) {
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const px = x + (w * i) / 40;
      const py = y + r * 20 + Math.sin(i * 0.6 + r) * 5;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
}

function drawResident(ctx: CanvasRenderingContext2D, d: ShareData): void {
  ctx.fillStyle = '#16181c';
  ctx.fillRect(0, 0, SHARE_WIDTH, 430);
  ctx.fillStyle = '#f2c14e';
  rr(ctx, 70, 64, 440, 52, 10);
  ctx.fill();
  ctx.fillStyle = '#16181c';
  ctx.font = '700 26px "PingFang SC", "Hiragino Sans GB", sans-serif';
  ctx.fillText('网上南昌 · NANCHANG ONLINE', 90, 99);
  ctx.fillStyle = '#f4f0e6';
  ctx.font = '800 92px "Songti SC", "Noto Serif SC", serif';
  ctx.fillText('洪城居民证', 70, 260);
  ctx.fillStyle = '#9aa3ae';
  ctx.font = '600 28px ui-monospace, Menlo, monospace';
  ctx.fillText('RESIDENT CERTIFICATE · NANCHANG', 72, 316);
  ctx.fillStyle = '#f2c14e';
  ctx.fillRect(72, 360, 120, 6);
  ctx.fillStyle = '#f4f0e6';
  ctx.font = '600 30px "PingFang SC", sans-serif';
  ctx.fillText(d.titleName, 72, 400);

  ctx.fillStyle = '#16181c';
  ctx.font = `800 ${fitNameSize(d.nickname)}px "PingFang SC", sans-serif`;
  ctx.fillText(d.nickname, 70, 590);
  ctx.fillStyle = '#6c6a60';
  ctx.font = '500 28px "PingFang SC", sans-serif';
  ctx.fillText('昵称', 72, 640);

  ctx.fillStyle = '#f4f0e6';
  rr(ctx, 70, 690, 940, 150, 18);
  ctx.fill();
  ctx.strokeStyle = '#ddd5c3';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#6c6a60';
  ctx.font = '500 26px "PingFang SC", sans-serif';
  ctx.fillText('居民号', 104, 742);
  ctx.fillStyle = '#16181c';
  ctx.font = '700 58px ui-monospace, Menlo, monospace';
  ctx.fillText(d.residentNo.replace(/^(.{6})(.{6})(.{4})$/, '$1 $2 $3'), 104, 808);

  const mvpIds = new Set(d.stampDefs.filter((s) => s.unlocked_in_mvp).map((s) => s.id));
  const mvpOwned = d.stamps.filter((id) => mvpIds.has(id)).length;
  const cells = [
    { label: '落地日期', value: d.registeredAt.slice(0, 10) },
    { label: '护照印章', value: `${mvpOwned} / ${mvpIds.size || 6}` },
    { label: '称号', value: d.titleName },
  ];
  cells.forEach((c, i) => {
    const x = 70 + i * 320;
    ctx.fillStyle = '#6c6a60';
    ctx.font = '500 24px "PingFang SC", sans-serif';
    ctx.fillText(c.label, x, 900);
    ctx.fillStyle = '#16181c';
    ctx.font = '700 36px "PingFang SC", sans-serif';
    ctx.fillText(c.value, x, 946);
  });

  pavilion(ctx, 820, 1260, 1, '#c8402e');
  waveLines(ctx, 70, 1180, 560, 5, '#0f7a6a');
  ctx.fillStyle = '#6c6a60';
  ctx.font = '500 24px "PingFang SC", sans-serif';
  ctx.fillText('一江两岸 · 英雄城南昌 · nanchang330000.com', 72, 1320);
  drawAttribution(ctx, d.attribution, 72, 1376);
}

function drawPassport(ctx: CanvasRenderingContext2D, d: ShareData): void {
  ctx.fillStyle = '#f4f0e6';
  ctx.fillRect(0, 0, SHARE_WIDTH, SHARE_HEIGHT);
  ctx.fillStyle = '#16181c';
  ctx.fillRect(0, 0, SHARE_WIDTH, 26);
  ctx.fillStyle = '#0f7a6a';
  ctx.font = '700 26px ui-monospace, Menlo, monospace';
  ctx.fillText('NANCHANG TEN-BRIDGE PASSPORT', 70, 98);
  ctx.fillStyle = '#16181c';
  ctx.font = '800 86px "Songti SC", "Noto Serif SC", serif';
  ctx.fillText('十桥护照', 70, 196);
  const ownedCount = d.stampDefs.filter((s) => s.unlocked_in_mvp && d.stamps.includes(s.id)).length;
  ctx.fillStyle = '#6c6a60';
  ctx.font = '600 34px "PingFang SC", sans-serif';
  ctx.fillText(`${d.nickname} · 已盖印章 ${ownedCount} / 6`, 70, 258);

  const list = stampList(d.stampDefs, d.stamps);
  list.forEach((s, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 70 + col * 480;
    const y = 320 + row * 190;
    const w = 440;
    const h = 160;
    ctx.save();
    if (!s.mvp) ctx.globalAlpha = 0.55;
    rr(ctx, x, y, w, h, 16);
    ctx.fillStyle = s.owned ? '#fffdf8' : '#ece5d5';
    ctx.fill();
    ctx.strokeStyle = s.owned ? '#c8402e' : '#b8b0a0';
    ctx.lineWidth = s.owned ? 5 : 3;
    if (!s.owned) ctx.setLineDash([12, 8]);
    ctx.stroke();
    ctx.setLineDash([]);
    const cx = x + 86;
    const cy = y + h / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 52, 0, Math.PI * 2);
    ctx.fillStyle = s.owned ? (i % 2 === 0 ? '#c8402e' : '#0f7a6a') : '#d7cfbf';
    ctx.fill();
    ctx.fillStyle = '#fffdf8';
    ctx.font = '800 40px "Songti SC", serif';
    ctx.textAlign = 'center';
    ctx.fillText(s.name.slice(0, 1), cx, cy + 14);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#16181c';
    ctx.font = '700 38px "PingFang SC", sans-serif';
    ctx.fillText(s.name, x + 164, y + 72);
    ctx.fillStyle = s.owned ? '#0f7a6a' : '#8c8678';
    ctx.font = '600 24px "PingFang SC", sans-serif';
    ctx.fillText(s.owned ? '已盖章' : (s.mvp ? '未盖章' : '公测开放'), x + 164, y + 118);
    ctx.restore();
  });
  drawAttribution(ctx, d.attribution, 70, 1376);
  ctx.fillStyle = '#16181c';
  ctx.fillRect(0, SHARE_HEIGHT - 26, SHARE_WIDTH, 26);
}

function drawPostcard(ctx: CanvasRenderingContext2D, d: ShareData): void {
  ctx.fillStyle = '#14161a';
  ctx.fillRect(0, 0, SHARE_WIDTH, SHARE_HEIGHT);
  const grad = ctx.createLinearGradient(0, 0, 0, 1000);
  grad.addColorStop(0, '#1d2530');
  grad.addColorStop(1, '#3a2f2a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SHARE_WIDTH, 1010);
  ctx.beginPath();
  ctx.arc(780, 300, 120, 0, Math.PI * 2);
  ctx.fillStyle = '#f2c14e';
  ctx.fill();
  pavilion(ctx, 360, 920, 1.6, '#c8402e');
  ctx.fillStyle = '#0f7a6a';
  ctx.fillRect(0, 930, SHARE_WIDTH, 80);
  waveLines(ctx, 0, 940, SHARE_WIDTH, 3, '#b8e2d8');
  ctx.fillStyle = '#f4f0e6';
  ctx.font = '700 54px "Songti SC", "Noto Serif SC", serif';
  ctx.fillText('落霞与孤鹜齐飞', 70, 150);
  ctx.fillText('秋水共长天一色', 70, 226);
  ctx.fillStyle = '#9aa3ae';
  ctx.font = '600 26px ui-monospace, Menlo, monospace';
  ctx.fillText('TENGWANG PAVILION · NANCHANG', 72, 286);

  ctx.fillStyle = '#f4f0e6';
  ctx.fillRect(0, 1010, SHARE_WIDTH, SHARE_HEIGHT - 1010);
  ctx.fillStyle = '#6c6a60';
  ctx.font = '600 28px "PingFang SC", sans-serif';
  ctx.fillText('滕王阁明信片 · nanchang330000.com', 70, 1090);
  ctx.fillStyle = '#16181c';
  ctx.font = `800 ${fitNameSize(d.nickname, 96, 52)}px "PingFang SC", sans-serif`;
  ctx.fillText(`来自 ${d.nickname}`, 70, 1190);
  ctx.fillStyle = '#c8402e';
  rr(ctx, 760, 1100, 250, 84, 12);
  ctx.fill();
  ctx.fillStyle = '#f4f0e6';
  ctx.font = '700 32px "PingFang SC", sans-serif';
  ctx.fillText('网上南昌', 818, 1154);
  drawAttribution(ctx, d.attribution, 70, 1376);
}

export function renderShareCard(d: ShareData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SHARE_WIDTH;
  canvas.height = SHARE_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d unavailable');
  if (d.template === 'share_resident_card') drawResident(ctx, d);
  else if (d.template === 'share_passport_page') drawPassport(ctx, d);
  else drawPostcard(ctx, d);
  return canvas;
}

export async function exportSharePng(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  if (!blob) throw new Error('导出失败');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
