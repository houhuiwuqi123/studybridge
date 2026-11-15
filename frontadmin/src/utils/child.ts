import { computed, onMounted, watch } from 'vue';
import { useFamilyStore } from '@/store/family';

/**
 * 依赖“当前孩子”的页面：孩子列表加载完成后调用 loader，顶栏切换孩子时重新调用
 *   loader 只在选中了孩子时执行
 */
export function useCurrentChild(loader: (childId: number) => unknown) {
  const family = useFamilyStore();
  const childId = computed(() => family.currentId);

  const run = () => {
    if (family.currentId) loader(family.currentId);
  };

  onMounted(async () => {
    await family.load().catch(() => undefined);
    run();
  });
  watch(childId, run);

  return { family, childId, reload: run };
}
