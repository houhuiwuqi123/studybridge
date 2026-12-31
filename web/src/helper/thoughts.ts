/**
 * 助手的“小念头”（产品 art-work/product/helper-talk-1231.md 第 B 节，试玩开关后面）：问“想学哪一个？”、讲小知识。
 * 这里只放本机存的东西：书桌、星辰学院各自留下的“下一步去哪”，和每天问了几次、讲了几次。
 * 书屋里不为这个去调接口：书桌页、学院页自己算出下一步时顺手存一份，书屋读这一份；没去过就给“去看看”。
 */

/** 书桌（课本页）停在哪：课本页选书时算出“第一个没学完的知识点所在的课”，存在这里 */
export type DeskNext = { book: number; lesson: string; started: boolean; ts: number };
/** 星辰学院推荐哪颗星：学院读到进度时按首页的“接着探险 / 推荐”算，存在这里 */
export type AcadNext = { course: string; node: string; name: string; resume: boolean; ts: number };
/** 一天的次数：问了几次、讲了几次小知识、被拒绝 / 没人理几次 */
export type ThinkLog = { day: string; ask: number; tip: number; refuse: number };

/** 点亮过的星：名字和一句介绍（学院读到进度时存；书屋讲小知识“还记得「训练」吗？”用，不在书屋里引学院的大数据） */
export type LitStar = { course: string; id: string; name: string; desc: string };

const DESK_KEY = 'sb-desk-next';
const LIT_KEY = 'sb-acad-lit';
const SAID_KEY = 'sb-tip-said';
const ACAD_KEY = 'sb-acad-next';
const THINK_KEY = 'sb-think';

function read<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* 隐私模式下不记 */
  }
}

export const readDesk = () => read<DeskNext>(DESK_KEY);
export const readAcad = () => read<AcadNext>(ACAD_KEY);
export function saveAcad(v: Omit<AcadNext, 'ts'> | null) {
  if (!v) {
    try {
      localStorage.removeItem(ACAD_KEY);
    } catch {
      /* 不记 */
    }
    return;
  }
  write(ACAD_KEY, { ...v, ts: Date.now() });
}

export const readLit = () => read<LitStar[]>(LIT_KEY) ?? [];
export const saveLit = (v: LitStar[]) => write(LIT_KEY, v.slice(0, 60));
/** 小知识上次说的时间（按 id：星是 star:课程:id，好奇小知识是 tips 的 id）；7 天内不重复 */
export function saidAt(id: string) {
  return read<Record<string, number>>(SAID_KEY)?.[id] ?? 0;
}
export function markSaid(id: string) {
  const m = read<Record<string, number>>(SAID_KEY) ?? {};
  m[id] = Date.now();
  // 只留 30 天内的
  for (const k of Object.keys(m)) if (Date.now() - m[k] > 30 * 864e5) delete m[k];
  write(SAID_KEY, m);
}

const ymd = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
export function thinkLog(): ThinkLog {
  const today = ymd(new Date());
  const k = read<ThinkLog>(THINK_KEY);
  return k && k.day === today ? { day: today, ask: k.ask || 0, tip: k.tip || 0, refuse: k.refuse || 0 } : { day: today, ask: 0, tip: 0, refuse: 0 };
}
export function bumpThink(field: 'ask' | 'tip' | 'refuse') {
  const k = thinkLog();
  k[field]++;
  write(THINK_KEY, k);
}
