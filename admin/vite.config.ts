import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const target = process.env.VITE_PROXY_TARGET || 'http://localhost:8088';

function normalizeBase(raw: string | undefined): string {
  const trimmed = (raw || '').trim().replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}/` : '/';
}

const publicBase = normalizeBase(process.env.VITE_PUBLIC_BASE);

export default defineConfig({
  base: publicBase === '/' ? '/admin/' : `${publicBase}admin/`,
  plugins: [vue()],
  server: {
    port: 5174,
    proxy: {
      '/admin/api': { target, changeOrigin: false },
    },
  },
  build: { target: 'es2022' },
});
