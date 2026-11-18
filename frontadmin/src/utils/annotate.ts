import { NOTE_MARKS } from './pdf';

/**
 * 学习页的“下划线批注”：把课本注释和知识点挂到正文里的词句上
 *   注释 —— 正文里的 ①② 标记：挂在标记前面的那个词上（注释开头写的就是这个词），标记本身不显示
 *   知识点 —— 知识点条目里的字词、单词、句子：在正文里找到第一次出现的地方
 * 一段文字切成若干片段，有批注的片段带上批注 id（同一处可以有好几条）
 */
export interface Seg {
  text: string;
  ids: string[];
}
export interface Anchor {
  id: string;
  term: string;
}

/** 注释开头的那个词：“翡翠：一种玉石” → 翡翠 */
export const noteHead = (note: string) => (note.match(/^[〔［\[【]([^〕］\]】]+)[〕］\]】]/)?.[1] ?? note.split(/[：:，,。\s（(]/)[0]).trim().slice(0, 10);

const isLatin = (s: string) => /^[A-Za-z]/.test(s);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 在文字里找一个词：英文按整词、不分大小写；中文直接找 */
const findTerm = (text: string, term: string): number => {
  if (!term) return -1;
  if (isLatin(term)) {
    const m = new RegExp(`(^|[^A-Za-z])(${escape(term)})(?![A-Za-z])`, 'i').exec(text);
    return m ? m.index + m[1].length : -1;
  }
  return text.indexOf(term);
};

/**
 * 切分一段文字
 * @param notes 这一课的注释（圈码 → 注释内容）
 * @param anchors 知识点要找的词；used 记录已经标过的（同一个词整篇只标第一次）
 */
export function segmentText(raw: string, notes: Record<string, string>, anchors: Anchor[], used: Set<string>): Seg[] {
  const ranges: { s: number; e: number; ids: string[] }[] = [];
  // 1) 注释标记：去掉圈码，把注释挂到它前面的词上
  let text = '';
  for (const ch of raw) {
    if (!NOTE_MARKS.includes(ch)) {
      text += ch;
      continue;
    }
    if (!notes[ch]) continue;
    const head = noteHead(notes[ch]);
    const len = head && text.endsWith(head) ? head.length : Math.min(2, text.length);
    if (len) ranges.push({ s: text.length - len, e: text.length, ids: [`n${ch}`] });
  }
  // 2) 知识点的词
  for (const a of anchors) {
    const key = `${a.id}|${a.term.toLowerCase()}`;
    if (used.has(key)) continue;
    const i = findTerm(text, a.term);
    if (i < 0) continue;
    used.add(key);
    ranges.push({ s: i, e: i + a.term.length, ids: [a.id] });
  }
  // 3) 合并：位置相同的放在一起；和前面重叠的跳过
  ranges.sort((x, y) => x.s - y.s || y.e - x.e);
  const kept: typeof ranges = [];
  for (const r of ranges) {
    const last = kept[kept.length - 1];
    if (last && r.s === last.s && r.e === last.e) last.ids = [...new Set([...last.ids, ...r.ids])];
    else if (!last || r.s >= last.e) kept.push({ ...r });
  }
  const segs: Seg[] = [];
  let at = 0;
  for (const r of kept) {
    if (r.s > at) segs.push({ text: text.slice(at, r.s), ids: [] });
    segs.push({ text: text.slice(r.s, r.e), ids: r.ids });
    at = r.e;
  }
  if (at < text.length) segs.push({ text: text.slice(at), ids: [] });
  return segs;
}
