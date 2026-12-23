/**
 * 故事徽章（2026-12-22 打磨清单第 9 条）：故事课最后一页发的那枚徽章，演到就存在这台设备上（不等孩子点“挂上”），
 * 回书屋挂在荣誉墙上。按孩子分开（一台 iPad 两个孩子各看各的），同一课只存一枚，最多 MAX 条。以后再记到后端。
 */
const KEY = 'sb-story-badges';
const MAX = 200;

export interface StoryBadge {
  /** 课的 key */
  key: string;
  emoji: string;
  name: string;
  /** 课名（荣誉墙卡片小字“故事课《…》”） */
  title: string;
  /** 哪个孩子（没登录是 0） */
  child: number;
  at: number;
}

function all(): StoryBadge[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((b) => b && typeof b.key === 'string' && typeof b.name === 'string') : [];
  } catch {
    return [];
  }
}

/** 这个孩子的故事徽章，新得的在前 */
export function storyBadges(child: number): StoryBadge[] {
  return all()
    .filter((b) => (b.child ?? 0) === child)
    .sort((a, b) => b.at - a.at);
}

export function saveStoryBadge(b: Omit<StoryBadge, 'at'>) {
  if (!b.key) return;
  const list = all();
  // 同一课只存一枚（重学不多给）
  if (list.some((x) => x.key === b.key && (x.child ?? 0) === b.child)) return;
  list.push({ ...b, at: Date.now() });
  list.sort((x, y) => y.at - x.at);
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* 存不下就算了 */
  }
}
