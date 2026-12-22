import { exportSharePng, SHARE_HEIGHT, SHARE_WIDTH } from './cards';
import { FISHING_ALL_BONUS, fishingQualityLabel, type FishingOutcome } from '../game/fishing';

export interface FishingCardCatch {
  name: string;
  quality: FishingOutcome;
}

export interface FishingCardData {
  spotId?: string;
  spotName: string;
  nickname: string;
  score: number;
  grade: string;
  catches: FishingCardCatch[];
  hotspotApplied: boolean;
  hotspotMultiplier: number;
}

export function fishingCardFileName(spotId?: string): string {
  const safe = (spotId ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
  return safe ? `nanchang-fishing-${safe}.png` : 'nanchang-fishing-card.png';
}

export function fishingSummary(d: FishingCardData): string {
  const caught = d.catches.filter((c) => c.quality !== 'miss').length;
  return `${d.score} 分 · ${d.grade} 级 · 上鱼 ${caught}/${d.catches.length}`;
}

export function fishingHotspotNote(d: FishingCardData): string {
  if (!d.hotspotApplied) return '';
  return `夜钓热点 ×${d.hotspotMultiplier}`;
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

function drawNightScene(ctx: CanvasRenderingContext2D): void {
  const w = SHARE_WIDTH;
  const sky = ctx.createLinearGradient(0, 0, 0, 560);
  sky.addColorStop(0, '#061426');
  sky.addColorStop(0.55, '#102f4c');
  sky.addColorStop(1, '#1d4a6c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, 560);

  for (let i = 0; i < 92; i++) {
    const x = (i * 197 + 37) % w;
    const y = (i * 73 + 19) % 360;
    const r = 1.2 + (i % 4) * 0.6;
    ctx.fillStyle = `rgba(255, 246, 214, ${0.24 + ((i * 7) % 5) * 0.09})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const mx = 842;
  const my = 178;
  const glow = ctx.createRadialGradient(mx, my, 6, mx, my, 210);
  glow.addColorStop(0, 'rgba(255, 240, 202, .75)');
  glow.addColorStop(0.34, 'rgba(255, 220, 160, .22)');
  glow.addColorStop(1, 'rgba(255, 220, 160, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(mx - 220, 0, 440, 420);
  ctx.fillStyle = '#fff2cf';
  ctx.beginPath();
  ctx.arc(mx, my, 54, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(230, 205, 160, .35)';
  ctx.beginPath();
  ctx.arc(mx - 18, my - 12, 10, 0, Math.PI * 2);
  ctx.arc(mx + 16, my + 16, 8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(210, 228, 245, .08)';
  ctx.beginPath();
  ctx.ellipse(230, 130, 150, 18, 0, 0, Math.PI * 2);
  ctx.ellipse(340, 154, 96, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  const horizon = 520;
  // far skyline
  for (let i = 0; i < 34; i++) {
    const bw = 28 + ((i * 37) % 42);
    const bh = 36 + ((i * 53) % 128);
    const bx = (i * 39 + 8) % w;
    ctx.fillStyle = i % 3 === 0 ? '#0b2138' : '#081b2f';
    ctx.fillRect(bx, horizon - bh, bw, bh);
    for (let r = 0; r < Math.floor(bh / 16); r++) {
      for (let c = 0; c < 2; c++) {
        if ((i * 5 + r * 7 + c * 3) % 6 < 2) continue;
        ctx.fillStyle = (i + r + c) % 3 === 0 ? 'rgba(255, 214, 130, .68)' : 'rgba(210, 230, 250, .34)';
        ctx.fillRect(bx + 5 + (c * (bw - 12)) / 2, horizon - bh + 8 + r * 16, 5, 4);
      }
    }
  }

  // Tengwang Pavilion
  const px = 200;
  const tiers = [{ w: 164, h: 46 }, { w: 124, h: 40 }, { w: 90, h: 36 }];
  let ty = horizon;
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    ctx.fillStyle = '#122e43';
    ctx.fillRect(px - t.w * 0.34, ty - t.h, t.w * 0.68, t.h);
    ctx.fillStyle = i % 2 ? '#1f5c4b' : '#184a3c';
    ctx.beginPath();
    ctx.moveTo(px - t.w * 0.56, ty - t.h + 4);
    ctx.quadraticCurveTo(px - t.w * 0.24, ty - t.h - 12, px - t.w * 0.05, ty - t.h - 4);
    ctx.lineTo(px + t.w * 0.05, ty - t.h - 4);
    ctx.quadraticCurveTo(px + t.w * 0.24, ty - t.h - 12, px + t.w * 0.56, ty - t.h + 4);
    ctx.lineTo(px + t.w * 0.34, ty - t.h + 10);
    ctx.lineTo(px - t.w * 0.34, ty - t.h + 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(242, 193, 78, .8)';
    ctx.fillRect(px - t.w * 0.32, ty - t.h + 12, t.w * 0.64, 3);
    for (let k = -1; k <= 1; k++) {
      ctx.fillStyle = 'rgba(255, 214, 130, .78)';
      ctx.fillRect(px + k * t.w * 0.2 - 4, ty - t.h + 18, 8, 14);
    }
    ty -= t.h + 2;
  }
  ctx.fillStyle = '#f2c14e';
  ctx.fillRect(px - 3, ty - 34, 6, 34);
  ctx.beginPath();
  ctx.arc(px, ty - 36, 5, 0, Math.PI * 2);
  ctx.fill();

  // Greenland twin towers
  const tx = 590;
  for (const [off, th] of [[-34, 190], [34, 176]] as [number, number][]) {
    ctx.fillStyle = '#102a44';
    ctx.fillRect(tx + off - 22, horizon - th, 44, th);
    ctx.fillRect(tx + off - 14, horizon - th - 16, 28, 16);
    ctx.fillStyle = '#16395b';
    ctx.fillRect(tx + off - 9, horizon - th - 28, 18, 12);
    ctx.strokeStyle = 'rgba(242, 193, 78, .85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(tx + off, horizon - th - 28);
    ctx.lineTo(tx + off, horizon - th - 56);
    ctx.stroke();
    ctx.fillStyle = '#e8543e';
    ctx.beginPath();
    ctx.arc(tx + off, horizon - th - 58, 4, 0, Math.PI * 2);
    ctx.fill();
    for (let r = 0; r < 14; r++) {
      ctx.fillStyle = r % 3 === 0 ? 'rgba(255, 214, 130, .8)' : 'rgba(180, 225, 255, .42)';
      ctx.fillRect(tx + off - 19, horizon - th + 12 + r * 12, 38, 4);
    }
  }

  // Ferris wheel
  const fx = 862;
  const fy = 418;
  ctx.strokeStyle = 'rgba(242, 193, 78, .85)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(fx, fy, 84, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(200, 222, 245, .42)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(fx - 58, horizon);
  ctx.lineTo(fx, fy);
  ctx.lineTo(fx + 58, horizon);
  ctx.stroke();
  const colors = ['#e8543e', '#f2c14e', '#2fb39a', '#4f86e8', '#ff9f68', '#8e7be8'];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const cx = fx + Math.cos(a) * 84;
    const cy = fy + Math.sin(a) * 84;
    ctx.strokeStyle = 'rgba(200, 222, 245, .32)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(cx, cy);
    ctx.stroke();
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#f2c14e';
  ctx.beginPath();
  ctx.arc(fx, fy, 5, 0, Math.PI * 2);
  ctx.fill();

  // river
  const river = ctx.createLinearGradient(0, horizon, 0, 980);
  river.addColorStop(0, '#23445f');
  river.addColorStop(0.5, '#112a44');
  river.addColorStop(1, '#07172b');
  ctx.fillStyle = river;
  ctx.fillRect(0, horizon, w, 580);
  const refl = ['rgba(255, 224, 150, .42)', 'rgba(232, 84, 62, .34)', 'rgba(120, 210, 195, .32)', 'rgba(130, 180, 255, .3)'];
  for (let i = 0; i < 56; i++) {
    const y = horizon + 18 + (i * 57) % 360;
    const len = 34 + (i * 67) % 150;
    const x = (i * 163) % w;
    ctx.strokeStyle = refl[i % refl.length];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y);
    ctx.stroke();
  }
  for (let i = 0; i < 7; i++) {
    ctx.strokeStyle = `rgba(170, 210, 235, ${0.14 - i * 0.012})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 40) {
      const y = horizon + 44 + i * 56 + Math.sin(x * 0.02 + i * 1.2) * 7;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // rod, line and float
  ctx.strokeStyle = '#0b0a09';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(1010, 800);
  ctx.quadraticCurveTo(920, 360, 700, 246);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(220, 236, 248, .5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(700, 246);
  ctx.quadraticCurveTo(590, 500, 512, 662);
  ctx.stroke();
  ctx.lineCap = 'butt';
  // float
  ctx.fillStyle = 'rgba(200, 230, 245, .35)';
  ctx.beginPath();
  ctx.ellipse(512, 674, 46, 13, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(200, 230, 245, .5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = '#f2c14e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(512, 618);
  ctx.lineTo(512, 646);
  ctx.stroke();
  ctx.fillStyle = '#e8543e';
  rr(ctx, 505, 642, 14, 24, 7);
  ctx.fill();
  ctx.fillStyle = '#f6f1e6';
  rr(ctx, 506, 664, 12, 15, 5);
  ctx.fill();
  // 中鱼跃鱼剪影
  ctx.save();
  ctx.translate(640, 548);
  ctx.rotate(-0.5);
  ctx.fillStyle = 'rgba(222, 242, 252, .82)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 38, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-34, 0);
  ctx.lineTo(-62, -17);
  ctx.lineTo(-62, 17);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(200, 235, 255, .4)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(512, 676, 82, 22, 0, 0, Math.PI * 2);
  ctx.stroke();
}

export function renderFishingCard(d: FishingCardData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SHARE_WIDTH;
  canvas.height = SHARE_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d unavailable');

  drawNightScene(ctx);

  // outer gold frame
  ctx.strokeStyle = 'rgba(242, 193, 78, .55)';
  ctx.lineWidth = 4;
  rr(ctx, 24, 24, SHARE_WIDTH - 48, SHARE_HEIGHT - 48, 26);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(242, 193, 78, .22)';
  ctx.lineWidth = 1.5;
  rr(ctx, 38, 38, SHARE_WIDTH - 76, SHARE_HEIGHT - 76, 18);
  ctx.stroke();

  // paper info card
  const cx = 64;
  const cy = 820;
  const cw = SHARE_WIDTH - 128;
  const ch = 524;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, .38)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = '#fbf6ea';
  rr(ctx, cx, cy, cw, ch, 38);
  ctx.fill();
  ctx.restore();

  // seal + title
  ctx.fillStyle = '#c8402e';
  rr(ctx, cx + 44, cy + 40, 62, 62, 14);
  ctx.fill();
  ctx.fillStyle = '#fff3df';
  ctx.font = '900 42px "Songti SC", "STSong", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('昌', cx + 75, cy + 73);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#22262b';
  ctx.font = '900 42px "Songti SC", "STSong", serif';
  ctx.fillText('赣江夜钓战报', cx + 126, cy + 66);
  ctx.fillStyle = '#8a8272';
  ctx.font = '600 20px "PingFang SC", sans-serif';
  ctx.fillText('NANCHANG NIGHT FISHING', cx + 128, cy + 100);

  const note = fishingHotspotNote(d);
  if (note) {
    ctx.font = '700 22px "PingFang SC", sans-serif';
    const tw = ctx.measureText(note).width + 36;
    ctx.fillStyle = '#f6e7bd';
    rr(ctx, cx + cw - 44 - tw, cy + 48, tw, 44, 22);
    ctx.fill();
    ctx.strokeStyle = '#d9b464';
    ctx.lineWidth = 1.5;
    rr(ctx, cx + cw - 44 - tw, cy + 48, tw, 44, 22);
    ctx.stroke();
    ctx.fillStyle = '#7a5716';
    ctx.fillText(note, cx + cw - 44 - tw + 18, cy + 71);
  }

  // divider
  ctx.strokeStyle = '#e0d6c2';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx + 44, cy + 124);
  ctx.lineTo(cx + cw - 44, cy + 124);
  ctx.stroke();

  // spot + angler
  ctx.fillStyle = '#b0732a';
  ctx.font = '700 22px "PingFang SC", sans-serif';
  ctx.fillText('钓点', cx + 46, cy + 162);
  ctx.fillStyle = '#22262b';
  ctx.font = '900 34px "Songti SC", "STSong", serif';
  ctx.fillText(d.spotName, cx + 106, cy + 162);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#6f6a5e';
  ctx.font = '600 22px "PingFang SC", sans-serif';
  ctx.fillText(`夜钓人 · ${d.nickname}`, cx + cw - 44, cy + 162);
  ctx.textAlign = 'left';

  // grade badge
  const gx = cx + 150;
  const gy = cy + 276;
  ctx.save();
  ctx.beginPath();
  ctx.arc(gx, gy, 82, 0, Math.PI * 2);
  ctx.fillStyle = '#f6ecd6';
  ctx.fill();
  ctx.strokeStyle = '#d9b464';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(gx, gy, 68, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(200, 64, 46, .35)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = d.grade === 'S' ? '#c8402e' : d.grade === 'A' ? '#b0732a' : d.grade === 'B' ? '#2f7f74' : '#4a5560';
  ctx.font = '900 108px "Songti SC", "STSong", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(d.grade, gx, gy + 6);
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // score + summary
  ctx.fillStyle = '#22262b';
  ctx.font = '900 88px "Georgia", "Songti SC", serif';
  ctx.fillText(String(d.score), cx + 272, cy + 256);
  const sw = ctx.measureText(String(d.score)).width;
  ctx.fillStyle = '#6f6a5e';
  ctx.font = '700 32px "PingFang SC", sans-serif';
  ctx.fillText('分', cx + 282 + sw, cy + 274);
  ctx.fillStyle = '#3a3f45';
  ctx.font = '700 26px "PingFang SC", sans-serif';
  const caught = d.catches.filter((c) => c.quality !== 'miss').length;
  ctx.fillText(`${d.grade} 级 · 上鱼 ${caught}/${d.catches.length}${caught === d.catches.length ? ` · 全中 +${FISHING_ALL_BONUS}` : ''}`, cx + 276, cy + 324);

  // catch pills
  const pills = d.catches.slice(0, 5);
  const gap = 12;
  const pw = (cw - 88 - gap * Math.max(0, pills.length - 1)) / Math.max(1, pills.length);
  pills.forEach((c, i) => {
    const x = cx + 44 + i * (pw + gap);
    const y = cy + 380;
    ctx.fillStyle = c.quality === 'perfect' ? '#fbf1d4' : c.quality === 'good' ? '#e8f5ef' : c.quality === 'ok' ? '#edf3fb' : '#f0ece2';
    rr(ctx, x, y, pw, 86, 16);
    ctx.fill();
    ctx.strokeStyle = c.quality === 'perfect' ? '#e2c16c' : c.quality === 'good' ? '#a9d9c8' : c.quality === 'ok' ? '#bfd0e8' : '#d9d2c2';
    ctx.lineWidth = 2;
    rr(ctx, x, y, pw, 86, 16);
    ctx.stroke();
    ctx.fillStyle = c.quality === 'miss' ? '#8a8478' : '#22262b';
    ctx.font = '700 22px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(c.name.length > 5 ? c.name.slice(0, 5) : c.name, x + pw / 2, y + 32);
    ctx.fillStyle = c.quality === 'perfect' ? '#a06a12' : c.quality === 'good' ? '#1f7a6a' : c.quality === 'ok' ? '#3a62a8' : '#9a5a50';
    ctx.font = '600 18px "PingFang SC", sans-serif';
    ctx.fillText(c.quality === 'miss' ? '脱钩' : fishingQualityLabel(c.quality), x + pw / 2, y + 62);
  });
  ctx.textAlign = 'left';

  // footer
  ctx.fillStyle = '#6f6a5e';
  ctx.font = '600 22px "PingFang SC", sans-serif';
  ctx.fillText('网上南昌 · nanchang330000.com', cx + 44, cy + ch - 36);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#b0732a';
  ctx.font = '700 20px "PingFang SC", sans-serif';
  ctx.fillText('按 Space 提竿 · 每晚 19:00–23:00 夜钓热点', cx + cw - 44, cy + ch - 36);
  ctx.textAlign = 'left';
  return canvas;
}

export async function exportFishingCard(d: FishingCardData): Promise<void> {
  await exportSharePng(renderFishingCard(d), fishingCardFileName(d.spotId));
}
