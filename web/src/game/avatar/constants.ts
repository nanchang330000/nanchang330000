export const SHOE_UPPER = 0xf5f2ec;
export const SHOE_MID = 0xffffff;
export const SHOE_SOLE = 0xb8a388;
export const CREAM = 0xf2ece1;
export const DARK = 0x22252b;
export const STRAP_DARK = 0x262d3a;
export const STAR_RED = 0xc8402e;
export const STAR_GOLD = 0xf2c14e;

// ~5.1-head-ratio youthful Japanese campus figure (HIP fixed at 0.80 for vehicle mounts).
export const HIP = 0.80;
export const HEAD_PIVOT = 1.405;
export const HEAD_Y = 1.618;
export const TORSO_SQUASH = 0.70;

// Soft rounded-oval anime face semi-axes.
export const HEAD_RX = 0.158;
export const HEAD_RY = 0.182;
export const HEAD_RZ = 0.166;

// Front spherical parameter range for the sculpted face overlay.
export const FACE_PHI0 = Math.PI / 2 - 0.92;
export const FACE_DPHI = 1.84;
export const FACE_TH0 = 0.82;
export const FACE_DTH = 1.56;
export const FACE_W = 768;
export const FACE_H = Math.round((FACE_W * FACE_DTH) / FACE_DPHI);

// Leg joint offsets chosen so shoe soles rest cleanly at y = 0.00.
export const KNEE_OFFSET = -0.39;
export const SOLE_FROM_KNEE = -0.41;
