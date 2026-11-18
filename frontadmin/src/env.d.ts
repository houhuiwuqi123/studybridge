/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<object, object, unknown>;
  export default component;
}

declare module 'pdfjs-dist/build/pdf';

interface ImportMetaEnv {
  readonly VITE_API_BASE: string;
  readonly VITE_APP_TITLE: string;
  /** true 时使用前端演示数据，不请求后端 */
  readonly VITE_MOCK?: string;
}
