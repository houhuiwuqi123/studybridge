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
    { path: '/read/:shelf', component: () => import('@/views/Reader.vue') },
    { path: '/login', redirect: '/setup' },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

router.beforeEach(async (to) => {
  const kid = useKidStore();
  await kid.load();
  // 课本要知道是哪个孩子
  if (to.path === '/read/textbook' && !kid.bound) return '/setup';
  return true;
});

export default router;
