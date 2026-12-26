import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';

export interface PostFxPipeline {
  render(): void;
  resize(width: number, height: number, pixelRatio: number): void;
  setBloom(strength: number): void;
  dispose(): void;
}

/**
 * Lazily-loaded bloom pipeline used only for dusk/night at medium/high quality.
 * EffectComposer bypasses the default canvas MSAA buffer, so create a
 * multisampled HalfFloat render target on WebGL2 (falling back to SMAA when
 * hardware MSAA render targets are unavailable) to keep edges smooth.
 */
export function createPostFx(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): PostFxPipeline {
  const w = Math.max(1, renderer.domElement.clientWidth || window.innerWidth);
  const h = Math.max(1, renderer.domElement.clientHeight || window.innerHeight);
  const pr = renderer.getPixelRatio();
  const maxSamples = renderer.capabilities.isWebGL2
    ? (renderer.capabilities.maxSamples || 0)
    : 0;
  const samples = maxSamples >= 2 ? Math.min(4, maxSamples) : 0;
  const rt = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(w * pr)),
    Math.max(1, Math.floor(h * pr)),
    {
      type: THREE.HalfFloatType,
      samples,
    },
  );
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  composer.addPass(new RenderPass(scene, camera));
  // Run bloom blur passes at half resolution: 4x less GPU fill-rate and softer cinematic glow.
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2))),
    0.24,
    0.24,
    1.02,
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  let smaa: SMAAPass | null = null;
  if (samples === 0) {
    const rw = Math.max(1, Math.floor(w * pr));
    const rh = Math.max(1, Math.floor(h * pr));
    smaa = new SMAAPass(rw, rh);
    composer.addPass(smaa);
  }
  return {
    render: () => composer.render(),
    resize: (width, height, pixelRatio) => {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
      bloom.setSize(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2)));
      smaa?.setSize(
        Math.max(1, Math.floor(width * pixelRatio)),
        Math.max(1, Math.floor(height * pixelRatio)),
      );
    },
    setBloom: (strength) => {
      bloom.strength = strength;
      bloom.enabled = strength > 0.01;
    },
    dispose: () => {
      bloom.dispose();
      smaa?.dispose();
      composer.dispose();
      rt.dispose();
    },
  };
}
