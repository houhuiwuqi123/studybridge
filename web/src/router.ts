import { createRouter, createWebHashHistory } from 'vue-router';
import { useKidStore } from '@/store/kid';

/**
 * 不用登录：打开就是书屋（/）。设备没设置时书屋照样能玩，课本这些在书屋里提示请家长设置（/setup）。
 * 纸艺立体书只用来讲课本、讲故事：/read/textbook、/read/story、/read/sample
 */
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: () => import('@/views/Room.vue') },
    { path: '/setup', component: () => import('@/views/Setup.vue') },
    { path: '/read/academy', redirect: '/lab/hall' },
    { path: '/read/:shelf', component: () => import('@/views/Reader.vue') },
    // frontadmin 原来的页面（地址也和后台一样，页面之间互相跳转照样能用）；只有教学那一步翻开立体书
    ...['/lab/hall', '/video/hall', '/english/words', '/english/read', '/course/book', '/story/hall', '/study/space'].map((path) => ({ path, component: () => import('@/views/AdminShell.vue') })),
    { path: '/academy', redirect: '/lab/hall' },
    { path: '/login', redirect: '/setup' },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

router.beforeEach(async (to) => {
  const kid = useKidStore();
  // 不等服务器：孩子信息先用本机缓存，页面马上出来（断网、服务器慢也不白屏）；只有立体书课本要先确认是哪个孩子
  if (to.path !== '/read/textbook') {
    void kid.load();
    return true;
  }
  await kid.load();
  if (!kid.bound) return '/setup';
  return true;
});

export default router;
