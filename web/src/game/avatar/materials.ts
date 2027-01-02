import * as THREE from 'three';

/**
 * Adds a restrained Half-Lambert wrap lift and soft Fresnel rim light to a MeshStandardMaterial.
 * Optional hair sheen creates a silky upper-crown highlight without turning dark hair gray.
 */
export function applySoftRimAndWrap(
  mat: THREE.MeshStandardMaterial,
  opts: {
    rimColor: THREE.ColorRepresentation;
    rimStrength: number;
    wrapBoost: number;
    cacheKey: string;
    rimMix?: number;
    hairSheen?: number;
  },
): THREE.MeshStandardMaterial {
  const rc = new THREE.Color(opts.rimColor);
  const rimVec = `vec3(${rc.r.toFixed(3)}, ${rc.g.toFixed(3)}, ${rc.b.toFixed(3)})`;
  const rs = opts.rimStrength.toFixed(3);
  const wb = opts.wrapBoost.toFixed(3);
  const rm = (opts.rimMix ?? 0.55).toFixed(3);
  const hs = (opts.hairSheen ?? 0).toFixed(3);
  mat.customProgramCacheKey = () => opts.cacheKey;
  mat.onBeforeCompile = (shader) => {
    const sheenBlock = opts.hairSheen
      ? `
    vec3 _sheenDir = normalize( vec3( -0.12, 0.86, 0.50 ) );
    float _band = exp( -pow( ( dot( _n, _sheenDir ) - 0.72 ) / 0.11, 2.0 ) );
    float _haloMask = smoothstep( -0.2, 0.45, _ndv ) * smoothstep( 0.02, 0.35, _n.y );
    vec3 _hlCol = mix( diffuseColor.rgb, mix( ${rimVec}, vec3( 1.0 ), 0.30 ), 0.62 );
    outgoingLight += _hlCol * _band * _haloMask * ${hs};`
      : '';
    const inject = `
  {
    vec3 _n = normalize( normal );
    vec3 _v = normalize( geometryViewDir );
    float _wrap = pow( max( 0.0, dot( _n, normalize( vec3( 0.22, 0.72, 0.45 ) ) ) * 0.5 + 0.5 ), 1.55 );
    outgoingLight += diffuseColor.rgb * _wrap * ${wb};
    float _ndv = clamp( dot( _n, _v ), 0.0, 1.0 );
    float _rim = pow( 1.0 - _ndv, 3.0 );
    float _rimMask = smoothstep( -0.35, 0.75, _n.y ) * 0.55 + 0.45;
    vec3 _rimTint = mix( diffuseColor.rgb, ${rimVec}, ${rm} );
    outgoingLight += _rimTint * _rim * _rimMask * ${rs};${sheenBlock}
  }
  #include <opaque_fragment>`;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', inject);
  };
  return mat;
}

// Material tiers: skin, cloth, deep silky ink hair (cool moonlight rim!), leather, metal.
export const skinMat = applySoftRimAndWrap(
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.0 }),
  { rimColor: 0xffe9d8, rimStrength: 0.18, wrapBoost: 0.09, cacheKey: 'avatar-skin-rim-v2' },
);
export const clothMat = applySoftRimAndWrap(
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.0 }),
  { rimColor: 0xf4f0e8, rimStrength: 0.16, wrapBoost: 0.06, cacheKey: 'avatar-cloth-rim-v2' },
);
export const hairMat = applySoftRimAndWrap(
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.0 }),
  {
    rimColor: 0x9fb0cc,
    rimStrength: 0.10,
    wrapBoost: 0.04,
    rimMix: 0.62,
    hairSheen: 0.24,
    cacheKey: 'avatar-hair-rim-v4',
  },
);

const hairMaterialTiers = new Map<string, THREE.MeshStandardMaterial>();
export function getHairMaterial(sheen: string): THREE.MeshStandardMaterial {
  const tier = sheen === 'matte' || sheen === 'glossy' ? sheen : 'natural';
  let mat = hairMaterialTiers.get(tier);
  if (!mat) {
    const roughness = tier === 'matte' ? 0.74 : tier === 'glossy' ? 0.46 : 0.60;
    const sheenAmt = tier === 'matte' ? 0.0 : tier === 'glossy' ? 0.40 : 0.24;
    mat = applySoftRimAndWrap(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 0.0 }),
      {
        rimColor: 0xa6b8d8,
        rimStrength: tier === 'matte' ? 0.08 : 0.11,
        wrapBoost: 0.04,
        rimMix: 0.62,
        hairSheen: sheenAmt || undefined,
        cacheKey: `avatar-hair-rim-v4-${tier}`,
      },
    );
    hairMaterialTiers.set(tier, mat);
  }
  return mat;
}

let skirtMatShared: THREE.MeshStandardMaterial | null = null;
export function getSkirtMaterial(): THREE.MeshStandardMaterial {
  if (!skirtMatShared) {
    skirtMatShared = applySoftRimAndWrap(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.0, side: THREE.DoubleSide }),
      { rimColor: 0xf4f0e8, rimStrength: 0.15, wrapBoost: 0.06, cacheKey: 'avatar-skirt-rim-v1' },
    );
  }
  return skirtMatShared;
}
export const leatherMat = applySoftRimAndWrap(
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.54, metalness: 0.05 }),
  { rimColor: 0xf4f0e8, rimStrength: 0.16, wrapBoost: 0.05, cacheKey: 'avatar-leather-rim-v2' },
);
export const metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.68 });

