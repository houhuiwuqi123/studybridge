import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import type { GlobalThemeOverrides } from 'naive-ui';

/**
 * 学习装扮：界面主题。颜色定义在 style.css 的 html[data-sb-theme] 变量里，
 * 这里同步 Naive UI 组件的主色，并把选择记在本机（每台设备各自记住）
 */
export type ThemeKey = 'vivid' | 'calm';

export const THEMES: Record<ThemeKey, { name: string; desc: string; emoji: string; swatch: string[]; primary: [string, string, string]; radius: string }> = {
  vivid: { name: '阳光橙', desc: '明亮活泼，适合低年级', emoji: '🌞', swatch: ['#f76707', '#fff4e6', '#2f9e44'], primary: ['#f76707', '#fd7e14', '#d9480f'], radius: '6px' },
  calm: { name: '清新紫', desc: '柔和安静，读书更专注', emoji: '🌿', swatch: ['#5b5bd6', '#efeffc', '#6f8f5e'], primary: ['#5b5bd6', '#7072e0', '#4446a8'], radius: '8px' },
};

const KEY = 'STUDYBRIDGES_THEME';
const read = (): ThemeKey => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'calm' || v === 'vivid' ? v : 'vivid';
  } catch {
    return 'vivid';
  }
};

export const useThemeStore = defineStore('theme', () => {
  const key = ref<ThemeKey>(read());
  const apply = () => document.documentElement.setAttribute('data-sb-theme', key.value);
  apply();
  watch(key, () => {
    apply();
    try {
      localStorage.setItem(KEY, key.value);
    } catch {
      /* 隐私模式下忽略 */
    }
  });

  const overrides = computed<GlobalThemeOverrides>(() => {
    const t = THEMES[key.value];
    const [main, hover, pressed] = t.primary;
    return {
      common: { primaryColor: main, primaryColorHover: hover, primaryColorPressed: pressed, primaryColorSuppl: hover, borderRadius: t.radius },
    };
  });

  return { key, overrides, set: (k: ThemeKey) => (key.value = k) };
});
