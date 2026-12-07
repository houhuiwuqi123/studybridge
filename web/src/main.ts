import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import router from './router';
import './style.css';

// 页面不能缩放：iPad Safari 不认 viewport 的 user-scalable=no，双指缩放要在这里拦（只拦浏览器自己的缩放，书屋和立体书的手势照常收到）
const stop = (e: Event) => e.preventDefault();
['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => document.addEventListener(t, stop, { passive: false }));
document.addEventListener('touchmove', (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });
// 电脑上 Ctrl + 滚轮、Ctrl + 加减号 / 0
window.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false });
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '_', '0'].includes(e.key)) e.preventDefault();
});

createApp(App).use(createPinia()).use(router).mount('#app');
