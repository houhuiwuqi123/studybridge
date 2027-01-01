// 测试截图：在 GitHub Actions 上跑（.github/workflows/shots.yml），本机不跑（本机 4 核没显卡）。
// 按 web/test/plan.json 打开孩子端开发服务器的页面，iPad 横屏尺寸截图，把截图和页面报错写进 out 目录。
//
//   node web/test/shots.mjs [plan.json] [outDir]
//
// plan.json：
// {
//   "base": "http://127.0.0.1:5190/",           // 开发服务器
//   "viewport": { "width": 1180, "height": 820, "dpr": 2 },
//   "timezone": "Asia/Shanghai",
//   "shots": [
//     { "name": "day", "path": "#/", "time": "2026-12-21T12:00", "wait": 5000,
//       "steps": ["__room.setInside(true, true)", 3000, "__room.testPet(3.6, -3.2)", 2000],
//       "storage": { "key": "value" } }        // 打开前写进 localStorage（可选）
//     另可加 "media": [{ "name": "prefers-reduced-motion", "value": "reduce" }]   // 模拟系统设置（可选，减少动态效果等）
//     另可加 "base": "http://127.0.0.1:5191/"   // 这张用别的开发服务器（5191 候选 2 = 632c371、5192 候选 3 = 40bfcbb，计量对比用，ARCH 5.1）
//   ]
// }
// steps 里的字符串在页面里执行（开发服务器上 window.__room 是书屋场景、window.__lesson 是故事课的 runner），数字是等多少毫秒，
//   { "tap": "表达式" }：表达式算出 [x, y]（页面 CSS 像素，比如 __room.screenOf('desk')），用鼠标真的点一下。
//   { "frames": { "name": "walk", "n": 90, "every": 2, "dt": 0.016667, "clip": "表达式（可选）", "log": "表达式（可选）", "scale": 2 } }：
//     逐帧拍小片（测试员 12-26 方案第 1 节）：先 __roomPause() 停掉真实时间，每次 __roomStep(every, dt) 往前推 every 帧再截一张，共 n 张，
//     存到 frames/<图名>-<name>/0001.png…（1 倍像素；clip 算出 {x, y, width, height} 就只截那一块）。log 每张算一次、打成 T:frame。
//     拍完 __roomResume()。工作流拼成 mp4、gif 和帧序列大图，原始帧只留 6 张关键帧
// 天色、季节靠把页面里的 Date 固定到 time（时间照常往前走）。
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const planFile = process.argv[2] || path.join(import.meta.dirname, 'plan.json');
const outDir = process.argv[3] || 'shots-out';
const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
const base = plan.base || 'http://127.0.0.1:5190/';
const vp = plan.viewport || { width: 1180, height: 820, dpr: 2 };
fs.mkdirSync(outDir, { recursive: true });

const launch = () =>
  puppeteer.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
    headless: true,
    // 云端 SwiftShader 一帧能到 3 s，主线程一卡单条命令就过了默认 180 s：放宽，让单张上限（cap）来掐（测试员 en3 第 3 轮：6 张报 Runtime.evaluate / captureScreenshot timed out）
    protocolTimeout: 290000,
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  });
let browser = await launch();
/** 一张最多跑多久（秒，计划里 "cap" 可改）：超了这张记 error、关掉接着下一张（测试员 c7f：一张卡 180 s 后整轮停了，后面 9 张一张没截） */
const CAP = 300;
const timeout = (ms, what) => new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} 超过 ${Math.round(ms / 1000)} s`)), ms));

const report = [];

/** 逐帧拍：停住真实时间，按固定步长推一点截一张（见上面 frames 的说明） */
async function frames(page, shot, f, logs) {
  const dir = path.join(outDir, 'frames', `${shot}-${f.name || 'clip'}`);
  fs.mkdirSync(dir, { recursive: true });
  const every = f.every ?? 2;
  const dt = f.dt ?? 1 / 60;
  await page.evaluate('__roomPause()');
  let refLen = 0;
  try {
    for (let i = 1; i <= (f.n ?? 90); i++) {
      await page.evaluate(`__roomStep(${every}, ${dt})`);
      if (f.log) logs.push(`warn: T:frame ${i} ${JSON.stringify(await page.evaluate(f.log))}`);
      const c = f.clip ? await page.evaluate(f.clip) : null;
      // scale：截几倍像素（默认 1 倍；最多到 dpr）
      const sc = Math.min(f.scale ?? 1, vp.dpr || 2) / (vp.dpr || 2);
      const clip = c ? { x: Math.max(0, c.x), y: Math.max(0, c.y), width: c.width, height: c.height, scale: sc } : { x: 0, y: 0, width: vp.width, height: vp.height, scale: sc };
      // 偶尔截到空画布（整格奶油色，测试走路第 5 轮坐实：画面画好了、截图那一下拿到空的）：
      // 空格的 PNG 比正常的小（第 6 轮量到 238～330 KB 对 490～520 KB），小于这段见过最大的 0.7 倍就原地再画一帧（dt = 0，时间不往前走）重截，最多 3 次；
      // 第 1 张没得比，先多截一张取大的
      const file = path.join(dir, `${String(i).padStart(4, '0')}.png`);
      let buf = await page.screenshot({ clip });
      if (!refLen) {
        await page.evaluate(`__roomStep(1, 0)`);
        const b2 = await page.screenshot({ clip });
        if (b2.length > buf.length) buf = b2;
      }
      for (let k = 0; k < 3 && refLen && buf.length < refLen * 0.7; k++) {
        logs.push(`warn: T:frame-retake ${i} ${buf.length} ${refLen}`);
        await page.evaluate(`__roomStep(1, 0)`);
        const b2 = await page.screenshot({ clip });
        if (b2.length > buf.length) buf = b2;
      }
      fs.writeFileSync(file, buf);
      // 参照取见过最大的，慢慢往下放（画面内容变了 PNG 大小也会变）
      refLen = Math.max(buf.length, refLen * 0.98);
    }
  } finally {
    await page.evaluate('__roomResume()');
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const s of plan.shots) {
  // 每张图一个干净的上下文：前面几张写进 localStorage 的东西（学过啦、讲到哪）不带到后面
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warn') logs.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
  // 每张可以单独设尺寸（"viewport": { "width": 1024, "height": 768 }，测横竖屏）
  const v = { ...vp, ...(s.viewport || {}) };
  await page.setViewport({ width: v.width, height: v.height, deviceScaleFactor: v.dpr || 2, hasTouch: true, isMobile: false });
  await page.emulateTimezone(plan.timezone || 'Asia/Shanghai');
  if (s.time) {
    await page.evaluateOnNewDocument((iso) => {
      const RD = Date;
      const off = new RD(iso).getTime() - RD.now();
      class D extends RD {
        constructor(...a) {
          if (a.length) super(...a);
          else super(RD.now() + off);
        }
        static now() {
          return RD.now() + off;
        }
      }
      window.Date = D;
    }, s.time);
  }
  if (s.storage) {
    await page.evaluateOnNewDocument((kv) => {
      for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }, s.storage);
  }
  const t0 = Date.now();
  let err = '';
  const run = async () => {
    if (s.media) await page.emulateMediaFeatures(s.media);
    await page.goto(new URL(s.path || '#/', s.base || base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(s.wait ?? 5000);
    for (const st of s.steps || []) {
      if (typeof st === 'number') await sleep(st);
      else if (st && typeof st === 'object' && st.tap) {
        const xy = await page.evaluate(st.tap);
        if (!Array.isArray(xy)) throw new Error(`tap: ${st.tap} 没算出位置`);
        await page.mouse.click(xy[0], xy[1]);
      } else if (st && typeof st === 'object' && st.frames) await frames(page, s.name, st.frames, logs);
      else await page.evaluate(st);
    }
    await page.screenshot({ path: path.join(outDir, `${s.name}.png`) });
  };
  try {
    await Promise.race([run(), timeout((s.cap ?? CAP) * 1000, '这一张')]);
  } catch (e) {
    err = String(e?.message || e);
    // 卡住的那张也留一张当时的样子（截不了就算了）
    await Promise.race([page.screenshot({ path: path.join(outDir, `${s.name}.stuck.png`) }), timeout(15000, 'stuck 截图')]).catch(() => {});
  }
  report.push({ name: s.name, ms: Date.now() - t0, url: page.url(), error: err, logs });
  // 每截一张就写一次：超时被掐掉时已截的那些也有报告
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`${s.name}: ${err ? 'FAIL ' + err : 'ok'} (${logs.length} logs)`);
  try {
    await Promise.race([ctx.close(), timeout(15000, '关页面')]);
  } catch (e) {
    // 关不掉（渲染进程卡死）：整个浏览器重开，后面几张照样跑
    console.log(`${s.name}: ${e.message}，重开浏览器`);
    await Promise.race([browser.close(), timeout(10000, '关浏览器')]).catch(() => browser.process()?.kill('SIGKILL'));
    browser = await launch();
  }
}

await browser.close();
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
