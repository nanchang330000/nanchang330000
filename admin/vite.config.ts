import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const target = process.env.VITE_PROXY_TARGET || 'http://localhost:8088';

export default defineConfig({
  base: '/admin/',
  plugins: [vue()],
  server: {
    port: 5174,
    proxy: {
      '/admin/api': { target, changeOrigin: false },
    },
  },
  build: { target: 'es2022' },
});
