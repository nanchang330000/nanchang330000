import type { ContentPack } from './contentTypes';

type AttributedContent = Pick<ContentPack, 'attribution'> | null | undefined;

function credits(content: AttributedContent): Record<string, string> {
  return content?.attribution ?? {};
}

/**
 * Full credit lines for panels: map data, building data, then the schematic disclaimer.
 * GBA LoD1 is CC BY-NC 4.0, so a build without its credit must not look complete.
 */
export function attributionLines(content: AttributedContent): string[] {
  const a = credits(content);
  return [a.osm, a.gba, a.disclaimer].filter((line): line is string => typeof line === 'string' && line.trim().length > 0);
}

/** Single-line form for hint text. */
export function attributionLabel(content: AttributedContent): string {
  return attributionLines(content).join(' · ');
}

/**
 * Two-line credit for 1080px share cards drawn at 17px. The full GBA sentence is
 * too wide for the card, so the licence and institution are kept but condensed.
 */
export function attributionCardLines(content: AttributedContent): string[] {
  const a = credits(content);
  const lines: string[] = [];
  const map = a.osm ? '地图 © OpenStreetMap 贡献者' : '';
  const buildings = a.gba ? '建筑数据含 GlobalBuildingAtlas LoD1' : '';
  if (map || buildings) lines.push([map, buildings].filter(Boolean).join(' · '));
  if (a.gba) lines.push('CC BY-NC 4.0 · Technical University of Munich, zhu-xlab · 地图为示意');
  return lines;
}

/** Compact footer for the exploration map canvas; one array entry per drawn line. */
export function attributionMapLines(content: AttributedContent, scaleLabel = '8.8 × 7.2 km'): string[] {
  const a = credits(content);
  const lines: string[] = [];
  if (a.osm) lines.push(`© OpenStreetMap 贡献者 · ${scaleLabel}`);
  if (a.gba) {
    lines.push('建筑高度/轮廓含 GlobalBuildingAtlas LoD1');
    lines.push('CC BY-NC 4.0 · Technical University of Munich, zhu-xlab');
  }
  return lines;
}
