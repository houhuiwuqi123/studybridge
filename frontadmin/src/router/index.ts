import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';
import type { MenuNode } from '@/api/auth';
import { useUserStore } from '@/store/user';
import { loadingBar } from '@/utils/discrete';
import { menuPath } from '@/utils/permission';
import Layout from '@/layout/index.vue';

const TITLE = import.meta.env.VITE_APP_TITLE || 'Study Bridges';

/** 静态路由：登录、首页、个人中心、错误页 */
const constantRoutes: RouteRecordRaw[] = [
  { path: '/login', name: 'login', component: () => import('@/views/login/index.vue'), meta: { title: '登录', public: true } },
  {
    path: '/',
    name: 'layout',
    component: Layout,
    redirect: '/dashboard',
    children: [
      { path: 'dashboard', name: 'dashboard', component: () => import('@/views/dashboard/index.vue'), meta: { title: '成长看板' } },
      { path: 'profile', name: 'profile', component: () => import('@/views/profile/index.vue'), meta: { title: '个人中心' } },
      { path: '403', name: '403', component: () => import('@/views/error/403.vue'), meta: { title: '无权限' } },
    ],
  },
];

const router = createRouter({
  history: createWebHashHistory(),
  routes: constantRoutes,
});

// views 下的页面组件，按 sys_menu.component（如 system/user/index）匹配
const views = import.meta.glob('../views/**/*.vue');

/**
 * 菜单树 → 路由：类型 C（菜单）生成页面路由，路径为各级 path 拼接
 */
function menuRoutes(menus: MenuNode[], base = ''): RouteRecordRaw[] {
  const routes: RouteRecordRaw[] = [];
  for (const menu of menus) {
    const path = menuPath(base, menu.path);
    if (menu.type === 'C') {
      const component = views[`../views/${menu.component}.vue`];
      routes.push({
        path: path.replace(/^\//, ''),
        name: `menu-${menu.id}`,
        component: component || (() => import('@/views/error/404.vue')),
        meta: { title: menu.name, perms: menu.perms },
      });
    }
    if (menu.children) {
      routes.push(...menuRoutes(menu.children, path));
    }
  }
  return routes;
}

router.beforeEach(async (to) => {
  loadingBar.start();
  const store = useUserStore();
  if (to.meta.public) {
    return store.token && to.name === 'login' ? '/' : true;
  }
  if (!store.token) {
    return { path: '/login', query: { redirect: to.fullPath } };
  }
  if (!store.loaded) {
    try {
      await store.load();
    } catch {
      store.logout();
      return { path: '/login', query: { redirect: to.fullPath } };
    }
    for (const route of menuRoutes(store.menus)) {
      router.addRoute('layout', route);
    }
    // 未匹配的地址（含无权访问的菜单）在布局内显示 404
    router.addRoute('layout', { path: ':pathMatch(.*)*', name: '404', component: () => import('@/views/error/404.vue'), meta: { title: '页面不存在' } });
    // 动态路由添加后重新匹配
    return { ...to, replace: true };
  }
  return true;
});

router.afterEach((to) => {
  loadingBar.finish();
  document.title = to.meta.title ? `${to.meta.title} - ${TITLE}` : TITLE;
});

router.onError(() => loadingBar.error());

export default router;
