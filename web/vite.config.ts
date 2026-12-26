import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const target = process.env.VITE_PROXY_TARGET || 'http://localhost:8088';

// Public base path for sub-path deployments such as https://oldbird.run/nanchang330000/.
// Defaults to '/' so local builds and tests are unchanged.
function normalizeBase(raw: string | undefined): string {
  const trimmed = (raw || '').trim().replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}/` : '/';
}

/** Per-file SHA-256 short hashes so rebuilt GLB/VRM assets always bust browser, proxy and SW caches. */
function computeModelHashes(modelsRoot: string): Record<string, string> {
  const hashes: Record<string, string> = {};
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.glb') || entry.name.endsWith('.vrm')) {
        const rel = path.relative(path.dirname(modelsRoot), full).split(path.sep).join('/');
        hashes[rel] = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex').slice(0, 10);
      }
    }
  };
  walk(modelsRoot);
  return hashes;
}

const publicBase = normalizeBase(process.env.VITE_PUBLIC_BASE);
const modelHashes = computeModelHashes(path.resolve(__dirname, 'public/models'));

export default defineConfig({
  base: publicBase,
  plugins: [vue()],
  define: {
    __MODEL_HASHES__: JSON.stringify(modelHashes),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target, changeOrigin: false },
      '/ws': { target, ws: true, changeOrigin: false },
      '/world': { target, changeOrigin: false },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/build/')) return 'three';
          if (id.includes('node_modules/vue/') || id.includes('node_modules/pinia/') || id.includes('node_modules/@vue/')) return 'vue';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
