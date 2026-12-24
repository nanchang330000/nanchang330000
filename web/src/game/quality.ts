export type QualityTier = 'low' | 'medium' | 'high';
export type QualityMode = 'auto' | QualityTier;

/** Pixel-ratio caps relative to CSS pixels; never below 1x so the 3D buffer matches HUD crispness. */
export const QUALITY_DPR_CAP: Record<QualityTier, number> = {
  low: 1,
  medium: 1.5,
  high: 2,
};

export const AUTO_DOWNGRADE_FPS = 44;
export const AUTO_FALLBACK_FPS = 32;
export const AUTO_UPGRADE_FPS = 57;
export const AUTO_WARMUP_MS = 5000;
export const AUTO_COOLDOWN_MS = 8000;

export interface QualityProfile {
  tier: QualityTier;
  pixelRatio: number;
  fogFar: number;
  treesVisible: boolean;
  shadowsEnabled: boolean;
  bloomEnabled: boolean;
}

export function qualityProfile(tier: QualityTier, deviceDpr: number): QualityProfile {
  const dpr = Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1;
  return {
    tier,
    pixelRatio: Math.min(dpr, QUALITY_DPR_CAP[tier]),
    fogFar: tier === 'low' ? 2400 : tier === 'medium' ? 3000 : 3800,
    treesVisible: true,
    shadowsEnabled: tier !== 'low',
    bloomEnabled: tier !== 'low',
  };
}

/** Decide an auto-tier transition from accumulated 2s FPS windows. */
export function nextAutoTier(tier: QualityTier, lowWindows: number, highWindows: number): QualityTier | null {
  const downNeed = tier === 'high' ? 2 : 3;
  if (tier !== 'low' && lowWindows >= downNeed) return tier === 'high' ? 'medium' : 'low';
  if (tier !== 'high' && highWindows >= 4) return tier === 'low' ? 'medium' : 'high';
  return null;
}
