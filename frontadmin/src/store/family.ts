import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { childOptions, type ChildOption } from '@/api/study';
import { useUserStore } from './user';

const KEY = 'STUDYBRIDGES_CHILD';

const readSaved = () => {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
};

/**
 * 当前查看的孩子：顶栏切换，各业务页面按它筛选
 *   孩子账号固定为自己；家长账号只能看到自己的孩子（后端按数据范围过滤）
 *   管理员（不是家庭成员）不选孩子（2026-12-14：孩子会有成千上万，管理员不该切换孩子，只有家长用）：
 *   孩子列表为空、currentId 为 0，按孩子看的页面显示空状态；我的课本改按年级看
 */
export const useFamilyStore = defineStore('family', () => {
  const children = ref<ChildOption[]>([]);
  const currentId = ref(readSaved());
  const loaded = ref(false);

  const current = computed(() => children.value.find((c) => c.id === currentId.value) ?? null);

  async function load(force = false) {
    if (loaded.value && !force) return;
    if (!useUserStore().member) {
      children.value = [];
      loaded.value = true;
      select(0);
      return;
    }
    children.value = await childOptions();
    loaded.value = true;
    const self = useUserStore().member;
    if (self?.role === 'child') {
      select(self.id);
    } else if (!children.value.some((c) => c.id === currentId.value)) {
      select(children.value[0]?.id ?? 0);
    }
  }

  function select(id: number) {
    currentId.value = id;
    try {
      localStorage.setItem(KEY, String(id));
    } catch {
      /* 隐私模式下忽略 */
    }
  }

  return { children, currentId, current, loaded, load, select };
});
