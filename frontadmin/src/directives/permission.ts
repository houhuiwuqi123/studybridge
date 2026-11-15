import type { Directive } from 'vue';
import { useUserStore } from '@/store/user';

/**
 * 按钮级权限：没有权限时移除元素
 *   v-permission="'system:user:add'"
 *   v-permission="['forum:post:edit', 'forum:post:remove']"   任一即可
 */
export const permission: Directive<HTMLElement, string | string[]> = {
  mounted(el, binding) {
    if (!binding.value || (Array.isArray(binding.value) && binding.value.length === 0)) {
      return;
    }
    if (!useUserStore().can(binding.value)) {
      el.parentNode?.removeChild(el);
    }
  },
};
