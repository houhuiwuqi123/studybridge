import { defineStore } from 'pinia';
import { computed } from 'vue';
import { useKidStore } from './kid';

/** 孩子端：登录的就是孩子自己（设备绑定的孩子账号）。给从 frontadmin 搬来的代码用 */
export const useUserStore = defineStore('user', () => {
  const kid = useKidStore();
  const member = computed(() => (kid.child ? { id: kid.child.id, name: kid.child.name, avatar: kid.child.avatar, role: 'child' as const } : null));
  const isChild = () => kid.bound;
  return { member, isChild };
});
