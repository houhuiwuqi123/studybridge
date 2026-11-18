import type { Question } from '@/api/practice';

/**
 * 判分规则（后端提交时按同样规则复核）
 */

/** 全角转半角、去空白、统一大小写与常见符号 */
export function normalize(s: string): string {
  return s
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ')
    .replace(/[×xX＊*]/g, '×')
    .replace(/[÷/]/g, '/')
    .replace(/\s+/g, '')
    .replace(/[。.，,！!？?；;：:、"'“”‘’]+$/g, '')
    .toLowerCase();
}

/** 数值相等（允许 0.5 与 .50、1/2 与 0.5） */
function sameNumber(a: string, b: string): boolean {
  const num = (s: string) => {
    if (/^-?\d+\/\d+$/.test(s)) {
      const [x, y] = s.split('/').map(Number);
      return y ? x / y : NaN;
    }
    return /^-?\d*\.?\d+$/.test(s) ? Number(s) : NaN;
  };
  const x = num(a);
  const y = num(b);
  return !Number.isNaN(x) && !Number.isNaN(y) && Math.abs(x - y) < 1e-9;
}

/** 听写可接受的写法：没有单独设置时就是原词 */
export const dictationAnswers = (q: Question) => (q.answer.length ? q.answer : [q.stem]);

/** 听写写在本子上、对照答案自评时记录的答案 */
export const PAPER_RIGHT = 'paper:1';
export const PAPER_WRONG = 'paper:0';
export const isPaper = (answer: string) => answer.startsWith('paper:');

/**
 * 是否由后端按答案复核：选择、判断、填空、输入作答的听写；
 * 单词卡自评、听写本子自评、跟读与背诵（浏览器识别）采用前端结果
 */
export const isObjective = (q: Question, answer: string) =>
  ['choice', 'judge', 'fill', 'listen', 'order', 'make'].includes(q.type) || (q.type === 'dictation' && !isPaper(answer));

// ---------------------------------------------------------------- 连连看 / 拼句子 / 情景对话的数据格式
/** 连连看配对：options 每项 “左|右” */
export const parsePairs = (q: Question) =>
  q.options.map((o) => {
    const [left = '', right = ''] = o.split('|');
    return { left: left.trim(), right: right.trim() };
  });

/** 拼句子的词块：options 优先，否则按空格拆分正确句子 */
export const orderChunks = (q: Question) => (q.options.length ? q.options : (q.answer[0] ?? '').split(/\s+/).filter(Boolean));

/** 拼好的句子：英文词块之间加空格，中文直接连起来 */
export const joinChunks = (chunks: string[], lang: string) => (lang.startsWith('en') ? chunks.join(' ').replace(/\s+([,.!?])/g, '$1') : chunks.join(''));

export interface DialogTurn {
  /** 角色说的话 */
  line: string;
  keywords: string[];
  /** 参考回答 */
  sample: string;
}
export const parseTurns = (q: Question): DialogTurn[] =>
  q.options.map((o) => {
    const [line = '', kws = '', sample = ''] = o.split('|');
    return { line: line.trim(), keywords: kws.split(/[,，]/).map((k) => k.trim()).filter(Boolean), sample: sample.trim() };
  });
export const stringifyTurn = (t: DialogTurn) => [t.line, t.keywords.join(','), t.sample].map((x) => x.replace(/\|/g, '/')).join('|');

/** 英文单复数视为同一个词：apple / apples、box / boxes */
export const samePlural = (a: string, b: string) => a === b || a + 's' === b || b + 's' === a || a + 'es' === b || b + 'es' === a;

const words = (s: string) => s.toLowerCase().match(/[a-z0-9']+/g) ?? [];
/** 情景对话：回答里出现任一关键词（词组按单词逐个匹配，单复数通用）即通过；没有关键词时说了话就算 */
export function dialogHit(reply: string, keywords: string[]): boolean {
  const said = words(reply);
  if (!said.length) return false;
  if (!keywords.length) return true;
  return keywords.some((k) => {
    const kw = words(k);
    return kw.length > 0 && kw.every((w) => said.some((x) => samePlural(x, w)));
  });
}

/**
 * 造句：句子里用上了要求的词，并且比这个词多出至少 4 个字（英文多出 3 个单词），就算造好了。
 * 意思通不通顺留给学习助手和家长看（接大模型后可以让模型点评）
 */
export function makeOk(q: Question, answer: string): boolean {
  const a = answer.trim();
  const w = (q.answer[0] || q.stem).trim();
  if (!a || !w) return false;
  if (q.lang === 'en-US') return a.toLowerCase().includes(w.toLowerCase()) && a.split(/\s+/).length >= w.split(/\s+/).length + 3;
  return a.includes(w) && a.replace(/[\s，。！？、,.!?]/g, '').length >= w.length + 4;
}

/** 选择 / 判断 / 听音选图 / 填空 / 听写 / 拼句子 / 造句是否答对 */
export function judge(q: Question, answer: string): boolean {
  if (q.type === 'choice' || q.type === 'judge' || q.type === 'listen') return answer === q.answer[0];
  if (q.type === 'order') return !!answer && normalize(answer) === normalize(q.answer[0] ?? '');
  if (q.type === 'fill') {
    const a = normalize(answer);
    return !!a && q.answer.some((x) => normalize(x) === a || sameNumber(normalize(x), a));
  }
  if (q.type === 'make') return makeOk(q, answer);
  if (q.type === 'dictation') {
    if (isPaper(answer)) return answer === PAPER_RIGHT;
    const a = normalize(answer);
    return !!a && dictationAnswers(q).some((x) => normalize(x) === a);
  }
  return false;
}

/** 听写逐字（字母）对照：标出写错 / 漏写的位置，用于展示 */
export function markChars(target: string, typed: string): { text: string; ok: boolean }[] {
  const t = [...target];
  const s = [...typed.replace(/\s+/g, '')];
  const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const dp: number[][] = Array.from({ length: t.length + 1 }, () => new Array(s.length + 1).fill(0));
  for (let i = t.length - 1; i >= 0; i--) for (let j = s.length - 1; j >= 0; j--) dp[i][j] = eq(t[i], s[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = t.map((text) => ({ text, ok: /\s/.test(text) }));
  let i = 0;
  let j = 0;
  while (i < t.length && j < s.length) {
    if (eq(t[i], s[j])) {
      out[i].ok = true;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return out;
}

// ---------------------------------------------------------------- 跟读比对
export interface ReadToken {
  text: string;
  /** 标点等不参与评分的片段 */
  skip: boolean;
  ok: boolean;
}

const isEn = (lang: string) => lang.startsWith('en');

/** 原文切分：英文按单词，中文按字，保留标点用于展示 */
function tokenize(text: string, lang: string): ReadToken[] {
  if (isEn(lang)) {
    return (text.match(/[A-Za-z0-9']+|[^A-Za-z0-9'\s]+|\s+/g) ?? []).map((t) => ({ text: t, skip: !/[A-Za-z0-9]/.test(t), ok: false }));
  }
  return [...text].map((t) => ({ text: t, skip: !/[\p{Script=Han}A-Za-z0-9]/u.test(t), ok: false }));
}

const units = (text: string, lang: string) =>
  isEn(lang)
    ? (text.toLowerCase().match(/[a-z0-9']+/g) ?? [])
    : [...text].filter((c) => /[\p{Script=Han}A-Za-z0-9]/u.test(c));

/** 中文数字与阿拉伯数字互换（语音识别常把“三”识别成“3”） */
const DIGITS: Record<string, string> = { 零: '0', 一: '1', 二: '2', 两: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9', 十: '10' };
/** 英文忽略单复数（识别常把 rabbits 听成 rabbit） */
const sameUnit = (a: string, b: string) => a === b || DIGITS[a] === b || DIGITS[b] === a || (/^[a-z']+$/.test(a) && samePlural(a, b));

/**
 * 按最长公共子序列比对原文与识别结果，返回逐字（词）的对错与得分（0~100）
 * 识别对孩子的发音比较宽容，结果用于鼓励而不是严格测评
 */
export function compareRead(target: string, spoken: string, lang: string): { tokens: ReadToken[]; score: number } {
  const tokens = tokenize(target, lang);
  const t = tokens.filter((x) => !x.skip);
  const tu = t.map((x) => (isEn(lang) ? x.text.toLowerCase() : x.text));
  const su = units(spoken, lang);
  const n = tu.length;
  const m = su.length;
  if (!n) return { tokens, score: 0 };
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = sameUnit(tu[i], su[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (sameUnit(tu[i], su[j])) {
      t[i].ok = true;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  const matched = t.filter((x) => x.ok).length;
  // 多读的内容按一半扣分，避免乱说一通也能得高分
  const extra = Math.max(0, m - matched);
  const score = Math.max(0, Math.round(((matched - extra * 0.5) / n) * 100));
  return { tokens, score: Math.min(100, score) };
}

// ---------------------------------------------------------------- 背诵
/** 背诵提示扣分：首字提示、看一眼原文 */
export const RECITE_PENALTY = { first: 10, peek: 20 } as const;

/** 每句的首字：背诵时“首字提示”展示，其余字用圆点代替（保留标点与换行） */
export function reciteMask(text: string, firstOnly: boolean, lang: string): string {
  let start = true;
  if (isEn(lang)) {
    return (text.match(/[A-Za-z0-9']+|[^A-Za-z0-9']+/g) ?? [])
      .map((w) => {
        if (!/[A-Za-z0-9]/.test(w)) {
          if (/[.!?,;\n]/.test(w)) start = true;
          return w;
        }
        const show = firstOnly && start;
        start = false;
        return show ? w : '_'.repeat(Math.min(w.length, 6));
      })
      .join('');
  }
  return [...text]
    .map((c) => {
      if (!/[\p{Script=Han}A-Za-z0-9]/u.test(c)) {
        if (/[，。！？；、,.!?;\n]/.test(c)) start = true;
        return c;
      }
      const show = firstOnly && start;
      start = false;
      return show ? c : '○';
    })
    .join('');
}

export const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];

/** 正确答案的展示文字 */
export function answerText(q: Question): string {
  if (q.type === 'choice') return `${OPTION_LABELS[Number(q.answer[0])]}. ${q.options[Number(q.answer[0])] ?? ''}`;
  if (q.type === 'judge') return q.answer[0] === '1' ? '对' : '错';
  if (q.type === 'word') return q.meaning;
  if (q.type === 'read') return q.stem;
  if (q.type === 'dictation') return dictationAnswers(q).join(' 或 ');
  if (q.type === 'listen') return `${q.options[Number(q.answer[0])] ?? ''} ${q.stem}${q.meaning ? `（${q.meaning}）` : ''}`;
  if (q.type === 'match') return parsePairs(q).map((p) => `${p.left} — ${p.right}`).join('；');
  if (q.type === 'order') return q.answer[0] ?? '';
  if (q.type === 'make') return q.example || `用上“${q.stem}”说一句完整的话`;
  if (q.type === 'dialog') return parseTurns(q).map((t) => t.sample).filter(Boolean).join(' / ');
  if (q.type === 'recite') return q.meaning ? `${q.meaning}（${q.stem.length > 24 ? q.stem.slice(0, 24) + '…' : q.stem}）` : q.stem;
  return q.answer.join(' 或 ');
}

/** 孩子答案的展示文字 */
export function childAnswerText(q: Question, answer: string): string {
  if (q.type === 'choice') return answer === '' ? '（未作答）' : `${OPTION_LABELS[Number(answer)]}. ${q.options[Number(answer)] ?? ''}`;
  if (q.type === 'listen') return answer === '' ? '（未作答）' : q.options[Number(answer)] ?? '';
  if (q.type === 'match') return answer.startsWith('mistakes:') ? `连错 ${answer.slice(9)} 次` : '（未完成）';
  if (q.type === 'judge') return answer === '1' ? '对' : answer === '0' ? '错' : '（未作答）';
  if (q.type === 'word') return answer === 'known' ? '认识' : '不认识';
  if (q.type === 'dictation' && isPaper(answer)) return answer === PAPER_RIGHT ? '写在本子上（自评写对）' : '写在本子上（自评写错）';
  return answer || '（未作答）';
}
