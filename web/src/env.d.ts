/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<object, object, any>;
  export default component;
}

interface ImportMetaEnv {
  readonly VITE_API_BASE: string;
  readonly VITE_APP_TITLE: string;
  readonly VITE_MOCK?: string;
}

/** 构建版本号（vite.config.ts 里打进来；开发时是 dev） */
declare const __BUILD_ID__: string;

// frontadmin 的共用代码在类型上会牵到 pdf.js（孩子端运行时不会加载它）
declare module 'pdfjs-dist/build/pdf';
