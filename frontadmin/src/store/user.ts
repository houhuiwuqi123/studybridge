import { defineStore } from 'pinia';
import { ref } from 'vue';
import { getInfo, getRouters, login as apiLogin, type AdminUser, type MemberInfo, type MenuNode } from '@/api/auth';
import { getToken, removeToken, setToken } from '@/utils/token';
import { hasPermi } from '@/utils/permission';

export const useUserStore = defineStore('user', () => {
  const token = ref(getToken());
  const user = ref<AdminUser | null>(null);
  const roles = ref<string[]>([]);
  const roleNames = ref<string[]>([]);
  const perms = ref<string[]>([]);
  const isSuper = ref(false);
  const member = ref<MemberInfo | null>(null);
  const menus = ref<MenuNode[]>([]);
  const loaded = ref(false);

  async function login(username: string, password: string) {
    const res = await apiLogin(username, password);
    token.value = res.token;
    setToken(res.token);
  }

  /** 加载当前用户、权限与菜单（路由守卫首次进入时调用） */
  async function load() {
    const [info, routers] = await Promise.all([getInfo(), getRouters()]);
    user.value = info.user;
    roles.value = info.roles;
    roleNames.value = info.role_names;
    perms.value = info.perms;
    isSuper.value = info.super;
    member.value = info.member;
    menus.value = routers;
    loaded.value = true;
  }

  function logout() {
    token.value = '';
    user.value = null;
    roles.value = [];
    roleNames.value = [];
    perms.value = [];
    member.value = null;
    menus.value = [];
    loaded.value = false;
    removeToken();
  }

  /** 是否拥有任一权限；超级管理员始终为 true */
  function can(required: string | string[]) {
    return isSuper.value || hasPermi(perms.value, required);
  }

  /** 孩子账号：界面切换为儿童模式 */
  const isChild = () => member.value?.role === 'child';

  return { token, user, roles, roleNames, perms, isSuper, member, isChild, menus, loaded, login, load, logout, can };
});
