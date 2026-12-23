import { defineConfig, normalizePath, type Plugin } from 'vite';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import vue from '@vitejs/plugin-vue';
import Components from 'unplugin-vue-components/vite';
import { NaiveUiResolver } from 'unplugin-vue-components/resolvers';

/**
 * 孩子端（我的小书房）：和 frontadmin 共用同一个 Go 后端、同一套孩子账号。
 *
 * 共用 frontadmin 的代码（接口封装、朗读、学习助手形象……）：
 *   `@/xxx` 先找孩子端自己的 src/xxx，没有再用 frontadmin/src/xxx。
 *   所以孩子端只要放一个同名文件就能替换掉 frontadmin 里的那个，比如 src/utils/request.ts
 *   （frontadmin 的版本会弹 Naive UI 的提示框，孩子端不带 Naive UI）。
 *   孩子端自己的文件不要和 frontadmin 里不想替换的文件重名。
 */
const WEB_SRC = path.resolve(import.meta.dirname, 'src');
const ADMIN_SRC = path.resolve(import.meta.dirname, '../frontadmin/src');
const EXTS = ['', '.ts', '.vue', '.js', '/index.ts'];
const norm = (p: string) => path.resolve(p).replace(/\\/g, '/').toLowerCase();
// frontadmin 里用相对路径引进来的，也要换成孩子端的
const OVERRIDES = new Map(['utils/request.ts', 'utils/discrete.ts', 'utils/token.ts'].map((f) => [norm(path.join(ADMIN_SRC, f)), path.join(WEB_SRC, f)]));

function findIn(rest: string): string | null {
  for (const base of [WEB_SRC, ADMIN_SRC]) {
    for (const ext of EXTS) {
      const f = path.join(base, rest + ext);
      // 返回正斜杠路径：反斜杠的 id 会让打包时收集不到 .vue 里的 <style>（Windows 下整页没样式）
      if (fs.existsSync(f) && fs.statSync(f).isFile()) return normalizePath(f);
    }
  }
  return null;
}

function sharedSrc(): Plugin {
  return {
    name: 'sb-shared-src',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (source.startsWith('@/')) return findIn(source.slice(2));
      if (importer && source.startsWith('.') && norm(importer).startsWith(norm(ADMIN_SRC))) {
        const r = await this.resolve(source, importer, { ...options, skipSelf: true });
        const over = r && OVERRIDES.get(norm(r.id.split('?')[0]));
        if (over) return normalizePath(over);
      }
      return null;
    },
  };
}

// 构建版本号：打进代码（__BUILD_ID__），同时输出 version.json。
// iPad（尤其是添加到主屏幕的）会把旧的 index.html 缓存很久，部署后还在用旧版本；App.vue 打开时比一比，不一样就带上新版本号重新打开
const BUILD_ID = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
function buildStamp(): Plugin {
  return {
    name: 'sb-build-stamp',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID }) });
    },
  };
}

// 端口被占用时依次递增（Windows 下重复监听同一端口可能不报错，所以主动探测）
function isPortBusy(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host: '127.0.0.1' });
    sock.setTimeout(500);
    sock.once('connect', () => {
      sock.destroy();
      resolve(true);
    });
    sock.once('timeout', () => {
      sock.destroy();
      resolve(false);
    });
    sock.once('error', () => resolve(false));
  });
}

async function findFreePort(start: number): Promise<number> {
  const chosen = Number(process.env.DEV_SERVER_PORT);
  if (chosen) return chosen;
  for (let port = start; port < start + 100; port++) {
    if (!(await isPortBusy(port))) {
      if (port !== start) console.log(`[vite] port ${start} is in use, using ${port}`);
      process.env.DEV_SERVER_PORT = String(port);
      return port;
    }
  }
  return start;
}

export default defineConfig(async ({ command }) => ({
  base: './',
  define: { __BUILD_ID__: JSON.stringify(command === 'build' ? BUILD_ID : 'dev') },
  server: {
    host: '0.0.0.0',
    port: command === 'serve' ? await findFreePort(Number(process.env.WEB_KID_PORT) || 5190) : 5190,
    strictPort: true,
    // 要读 frontadmin/src 里的共用代码
    fs: { allow: [path.resolve(import.meta.dirname, '..')] },
    proxy: {
      '/admin': { target: process.env.API_PROXY || 'http://127.0.0.1:8005', ws: true },
      '/media': { target: process.env.API_PROXY || 'http://127.0.0.1:8005' },
    },
  },
  plugins: [
    sharedSrc(),
    buildStamp(),
    vue(),
    // 星辰学院等页面直接用 frontadmin 的组件（模板里的 <n-button> 等按需引入 Naive UI）；孩子端自己的页面不用它
    Components({ resolvers: [NaiveUiResolver()], dts: false, dirs: [] }),
  ],
  resolve: {
    // frontadmin 的文件里 import 'vue' 会先找到 frontadmin/node_modules：统一用孩子端自己的，避免两份 Vue
    dedupe: ['vue', 'vue-router', 'pinia', 'three', 'axios', 'naive-ui', '@vicons/ionicons5'],
  },
  build: {
    // 两份 three 各成一块（架构师 12-23 基线 1）：three 从来不变，每次部署孩子只重下书屋自己的代码；
    // 书屋用 three（0.170），立体书舞台用 three-stage（0.187）
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-room', test: /node_modules[\\/]three[\\/]/ },
            { name: 'three-stage', test: /node_modules[\\/]three-stage[\\/]/ },
          ],
        },
      },
    },
  },
}));
