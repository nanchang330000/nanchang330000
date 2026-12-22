import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const target = process.env.VITE_PROXY_TARGET || 'http://localhost:8088';

// Public base path for sub-path deployments such as https://oldbird.run/nanchang330000/.
// Defaults to '/' so local builds and tests are unchanged.
function normalizeBase(raw: string | undefined): string {
  const trimmed = (raw || '').trim().replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}/` : '/';
}

const publicBase = normalizeBase(process.env.VITE_PUBLIC_BASE);

export default defineConfig({
  base: publicBase,
  plugins: [vue()],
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
