// Structural barrel: re-exports the landmark builder API.
// Shared material caches live in ./landmarks/shared.ts (single instance).
// Procedural fallback runtime hooks remain unchanged in the moved builders:
//   ./landmarks/hero1.ts: jets.name = 'fountainJets', mainJet.name = 'mainJet', g.userData.fountainJets = jets
//   ./landmarks/hero2.ts: g.userData.wheel = wheel
export type { HipRoofOpts } from './landmarks/shared';
export { buildLandmark } from './landmarks/registry';
export { buildStall } from './landmarks/leisure';
export { buildNightMarket } from './landmarks/leisure';
export { buildCruiseDock } from './landmarks/leisure';
export { buildFishingSpot } from './landmarks/leisure';
export { buildRiddleStand } from './landmarks/leisure';
export { buildStationSign } from './landmarks/leisure';
