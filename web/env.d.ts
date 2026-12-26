/// <reference types="vite/client" />
declare const __MODEL_HASHES__: Record<string, string> | undefined;
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<{}, {}, any>;
  export default component;
}
