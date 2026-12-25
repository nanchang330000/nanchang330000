import * as THREE from 'three';
import { batchStaticLandmarkMeshes } from '../landmarkModels';
import { tengwangge } from './tengwangge';
import { qiushuiSquare, bayiSquare } from './hero1';
import { bayiMemorial, ncStar } from './hero2';
import { wanshougong, shengjinta } from './hero3';
import { greenland303, jxMuseum, jxArtMuseum } from './modern';
import { youminTemple, zhongshanArcade } from './streets';

const BUILDERS: Record<string, () => THREE.Group> = {
  lm_tengwangge: tengwangge,
  lm_qiushui_square: qiushuiSquare,
  lm_bayi_square: bayiSquare,
  lm_bayi_memorial: bayiMemorial,
  lm_nc_star: ncStar,
  lm_wanshougong: wanshougong,
  lm_shengjinta: shengjinta,
  lm_greenland_303: greenland303,
  lm_jx_museum: jxMuseum,
  lm_jx_art_museum: jxArtMuseum,
  lm_youmin_temple: youminTemple,
  lm_zhongshan_arcade: zhongshanArcade,
};

export function buildLandmark(id: string): THREE.Group | null {
  const fn = BUILDERS[id];
  if (!fn) return null;
  const g = fn();
  g.name = id;
  batchStaticLandmarkMeshes(g);
  return g;
}

