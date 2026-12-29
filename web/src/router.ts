import { createRouter, createWebHashHistory } from 'vue-router';
import { useKidStore } from '@/store/kid';
import { playOn } from '@/room/trial';

/**
 * 打开就是书屋（/）。没登录时用这台设备的体验账号，功能都能用；家长在 /setup 登录、把设备设置给孩子。
 * 原来的页面（星辰学院、课本……）地址和后台一样；纸艺立体书只在教学那一步盖在页面上出现
 */
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: () => import('@/views/Room.vue') },
    { path: '/setup', component: () => import('@/views/Setup.vue') },
    // frontadmin 原来的页面（地址也和后台一样，页面之间互相跳转照样能用）；只有教学那一步翻开立体书
    // 星辰学院 v1 孩子端新样子在试玩开关后面（开关关着照旧原来的页面；架构师：两个都动态加载，不进 index）
    { path: '/lab/hall', component: () => (playOn() ? import('@/views/Academy.vue') : import('@/views/AdminShell.vue')) },
    ...['/video/hall', '/english/words', '/english/read', '/course/book', '/story/hall', '/study/space'].map((path) => ({ path, component: () => import('@/views/AdminShell.vue') })),
    // 图画书样课直达：不用课本数据，在 iPad 上看翻书和插图效果
    { path: '/sample', component: () => import('@/views/Sample.vue') },
    { path: '/academy', redirect: '/lab/hall' },
    { path: '/login', redirect: '/setup' },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

router.beforeEach(async (to) => {
  const kid = useKidStore();
  // 不等服务器：孩子信息先用本机缓存，页面马上出来（断网、服务器慢也不白屏）
  void kid.load();
  return true;
});

// 部署了新版本、旧页面还开着：按需加载的页面文件已经换掉了，进页面会失败。重新打开一次就拿到新版本（同一个地址只重试一次）
router.onError((err, to) => {
  if (!/dynamically imported module|Importing a module script failed|Failed to fetch/i.test(String(err?.message ?? err))) return;
  const key = 'sb-chunk-reload';
  if (sessionStorage.getItem(key) === to.fullPath) return;
  sessionStorage.setItem(key, to.fullPath);
  const q = new URLSearchParams(location.search);
  q.set('r', String(Date.now()));
  location.replace(`${location.pathname}?${q}#${to.fullPath}`);
});

export default router;
