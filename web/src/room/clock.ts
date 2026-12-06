import type { Layout } from './layout';

/**
 * 书屋的天色和季节跟着这台设备的时间走（不让孩子选）：
 *   天色：5~7 点清晨、7~17 点白天、17~19 点傍晚、其余夜里（清晨和傍晚用同一种暖色光）
 *   季节：3~5 月春天、6~8 月夏天、9~11 月秋天、12~2 月冬天
 */
export function lightAt(d = new Date()): Layout['light'] {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 7 && h < 17) return 'day';
  if ((h >= 5 && h < 7) || (h >= 17 && h < 19)) return 'dusk';
  return 'night';
}

export function seasonAt(d = new Date()): string {
  const m = d.getMonth() + 1;
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'snow';
}
