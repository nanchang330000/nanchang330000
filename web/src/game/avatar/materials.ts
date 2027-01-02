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
    float _sheen = pow( max( 0.0, dot( _n, normalize( vec3( 0.10, 0.80, 0.58 ) ) ) ), 18.0 );
    float _sheenMask = smoothstep( 0.10, 0.55, _n.y ) * smoothstep( 0.15, 0.85, _ndv );
    outgoingLight += ${rimVec} * _sheen * _sheenMask * ${hs};`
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
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08 }),
  {
    rimColor: 0x8fa4c8,
    rimStrength: 0.20,
    wrapBoost: 0.025,
    rimMix: 0.86,
    hairSheen: 0.16,
    cacheKey: 'avatar-hair-rim-v2',
  },
);
export const leatherMat = applySoftRimAndWrap(
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.54, metalness: 0.05 }),
  { rimColor: 0xf4f0e8, rimStrength: 0.16, wrapBoost: 0.05, cacheKey: 'avatar-leather-rim-v2' },
);
export const metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.68 });

