/**
 * 故事课讲到哪儿了（2026-12-22 打磨清单第 8 条前半）：先记在这台设备上，按课的 key 存。
 *   si：讲到第几页（从 0 数）；done：整课讲完过（带作业的课做完作业才算）。
 * 下次翻开封面：没讲完的出“接着讲（第 N 页）/ 从头讲”，讲完过的封面盖“学过啦 ⭐”。以后再记到后端。
 */
const KEY = 'sb-lesson-progress';
const MAX = 200;

export interface LessonProgress {
  si: number;
  done: boolean;
  at: number;
}

function all(): Record<string, LessonProgress> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

export function getProgress(key: string): LessonProgress | null {
  if (!key) return null;
  const p = all()[key];
  return p && typeof p.si === 'number' ? p : null;
}

export function saveProgress(key: string, patch: Partial<LessonProgress>) {
  if (!key) return;
  const m = all();
  const old = m[key] ?? { si: 0, done: false, at: 0 };
  m[key] = { ...old, ...patch, done: old.done || !!patch.done, at: Date.now() };
  // 只留最近的 MAX 课，别越存越多
  const keys = Object.keys(m);
  if (keys.length > MAX) {
    keys
      .sort((a, b) => m[a].at - m[b].at)
      .slice(0, keys.length - MAX)
      .forEach((k) => delete m[k]);
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    /* 存不下就算了 */
  }
}

/**
 * 讲完的课：课名和“今天我学会了”，书屋助手讲小知识时拿来帮孩子回忆（产品 helper-talk-1231 B ①）。
 * 只留最近讲完的 30 课；saidAt 是助手上次提起它的时间（7 天内不重复）
 */
const RECALL_KEY = 'sb-lesson-recall';
export interface Recall {
  title: string;
  learned: string[];
  doneAt: number;
  saidAt: number;
}
export function recalls(): Record<string, Recall> {
  try {
    const v = JSON.parse(localStorage.getItem(RECALL_KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
function saveRecalls(m: Record<string, Recall>) {
  const keys = Object.keys(m);
  if (keys.length > 30)
    keys
      .sort((a, b) => m[a].doneAt - m[b].doneAt)
      .slice(0, keys.length - 30)
      .forEach((k) => delete m[k]);
  try {
    localStorage.setItem(RECALL_KEY, JSON.stringify(m));
  } catch {
    /* 隐私模式下不记 */
  }
}
/** 讲完一课时调：没写“今天我学会了”的课不记 */
export function saveRecall(key: string, title: string, learned?: string[]) {
  if (!key || !learned?.length) return;
  const m = recalls();
  m[key] = { title, learned: learned.slice(0, 3), doneAt: Date.now(), saidAt: m[key]?.saidAt ?? 0 };
  saveRecalls(m);
}
export function markRecallSaid(key: string) {
  const m = recalls();
  if (!m[key]) return;
  m[key].saidAt = Date.now();
  saveRecalls(m);
}
