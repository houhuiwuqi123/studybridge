import { defineConfig } from 'vite';
import net from 'node:net';
import path from 'node:path';
import vue from '@vitejs/plugin-vue';
import Components from 'unplugin-vue-components/vite';
import { NaiveUiResolver } from 'unplugin-vue-components/resolvers';

// 启动开发服务器前检查端口：被占用时依次递增 1（Windows 下重复监听同一端口可能不报错，
// 连接却只会进入先启动的进程，所以这里主动探测，而不是依赖 vite 的 bind 失败回退）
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
  // 修改配置后 vite 会在同一进程内重启，此时旧端口仍由自己占用，沿用即可
  const chosen = Number(process.env.DEV_SERVER_PORT);
  if (chosen) {
    return chosen;
  }
  for (let port = start; port < start + 100; port++) {
    if (!(await isPortBusy(port))) {
      if (port !== start) {
        console.log(`[vite] port ${start} is in use, using ${port}`);
      }
      process.env.DEV_SERVER_PORT = String(port);
      return port;
    }
  }
  return start;
}

export default defineConfig(async ({ command }) => ({
  // 相对路径：dist 可部署在任意子目录（如 /admin/）
  base: './',
  server: {
    host: '0.0.0.0',
    port: command === 'serve' ? await findFreePort(5174) : 5174,
    strictPort: true,
    // 开发时网页用同一个地址请求接口，由这里转给后端：用 localhost、局域网 IP、公网 IP 打开都能用，也不用跨域
    // （.env.development.local 里 VITE_API_BASE 留空；后端不在本机时用环境变量 API_PROXY 指定）
    proxy: {
      '/admin': { target: process.env.API_PROXY || 'http://127.0.0.1:8005', ws: true },
      '/media': { target: process.env.API_PROXY || 'http://127.0.0.1:8005' },
    },
  },
  plugins: [
    vue(),
    Components({
      resolvers: [NaiveUiResolver()],
      dts: false,
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
  build: {
    chunkSizeWarningLimit: 1500,
  },
}));
