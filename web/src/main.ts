import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import router from './router';
import './style.css';

// 页面不能缩放：iPad Safari 不认 viewport 的 user-scalable=no，双指缩放要在这里拦（只拦浏览器自己的缩放，书屋和立体书的手势照常收到）
const stop = (e: Event) => e.preventDefault();
['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => document.addEventListener(t, stop, { passive: false }));
// 新的 iPad Safari 在课本这些页面上拦不住：两指照样能缩放，连着点图片 / 按钮也会放大（touch-action: manipulation 只管双击，不管两指）。
// 再从触摸事件拦一次：两根手指在屏幕上移动 → 不让浏览器缩放；同一个地方 350ms 内连点第二下 → 不让浏览器当成双击放大。
// 页面自己的两指缩放（白板课）用的是 pointer 事件，不受影响；输入框不拦（要能双击选字）
document.addEventListener('touchmove', (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });
let lastTap = { t: -1e9, x: 0, y: 0 };
let downAt = { x: 0, y: 0 };
document.addEventListener(
  'touchstart',
  (e) => {
    const p = e.touches[0];
    if (p && e.touches.length === 1) downAt = { x: p.clientX, y: p.clientY };
  },
  { passive: true },
);
document.addEventListener(
  'touchend',
  (e) => {
    const p = e.changedTouches[0];
    if (!p || e.touches.length) return;
    // 手指拖动过（滑动、滚动）不算一次点：浏览器本来就不发点击，这里也不管
    const tap = Math.abs(p.clientX - downAt.x) < 10 && Math.abs(p.clientY - downAt.y) < 10;
    const near = Math.abs(p.clientX - lastTap.x) < 40 && Math.abs(p.clientY - lastTap.y) < 40;
    const typing = (e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
    if (tap && e.cancelable && e.timeStamp - lastTap.t < 350 && near && !typing) {
      // 拦下的是浏览器的“双击放大”，这一下点击本身不能丢（连按下一步、连点纸片、作业改选、星辰学院在画布上连着点）：
      // 自己补发一次，带上手指的位置（按点击坐标算位置的地方要用）；SVG 图标上也能发
      e.preventDefault();
      e.target?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, detail: 1, clientX: p.clientX, clientY: p.clientY, screenX: p.screenX, screenY: p.screenY }));
    }
    if (tap) lastTap = { t: e.timeStamp, x: p.clientX, y: p.clientY };
  },
  { passive: false },
);
// 电脑上 Ctrl + 滚轮、Ctrl + 加减号 / 0
window.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false });
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '_', '0'].includes(e.key)) e.preventDefault();
});

// 纸纹 --grain 原来是带 feTurbulence 滤镜的 SVG：iPad 上书一转、一缩放，每块纸都要重新算一遍噪点，画面会闪。
// 启动时把它画成一张 PNG 换上（画不出来就还用 SVG）
function rasterGrain() {
  const m = getComputedStyle(document.documentElement).getPropertyValue('--grain').match(/url\(\s*"(.+)"\s*\)/);
  if (!m) return;
  const img = new Image();
  img.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 160;
      c.getContext('2d')?.drawImage(img, 0, 0, 160, 160);
      c.toBlob((b) => b && document.documentElement.style.setProperty('--grain', `url("${URL.createObjectURL(b)}")`), 'image/png');
    } catch {
      /* 画不出来：还用 SVG */
    }
  };
  img.src = m[1];
}
rasterGrain();

createApp(App).use(createPinia()).use(router).mount('#app');
