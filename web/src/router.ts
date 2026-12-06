import { createRouter, createWebHashHistory } from 'vue-router';
import { useKidStore } from '@/store/kid';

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
    ...['/lab/hall', '/video/hall', '/english/words', '/english/read', '/course/book', '/story/hall', '/study/space'].map((path) => ({ path, component: () => import('@/views/AdminShell.vue') })),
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

export default router;
