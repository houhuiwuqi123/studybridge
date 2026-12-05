import { defineStore } from 'pinia';
import { computed } from 'vue';
import { useKidStore } from './kid';

/**
 * 孩子端的“当前孩子”：就是这台设备记住的那个孩子。
 * 从 frontadmin 搬来的代码（学习助手聊天、养成）用的是 useFamilyStore，这里给同样的接口
 */
export const useFamilyStore = defineStore('family', () => {
  const kid = useKidStore();
  const children = computed(() => (kid.child ? [kid.child] : []));
  const currentId = computed(() => kid.childId);
  const current = computed(() => kid.child);
  const loaded = computed(() => kid.loaded);
  const load = async () => kid.load();
  const select = (_id: number) => undefined;
  return { children, currentId, current, loaded, load, select };
});
