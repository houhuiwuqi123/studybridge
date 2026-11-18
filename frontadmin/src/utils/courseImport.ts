/**
 * 教材导入：把文件解析成 单元 → 课 → 知识点 的结构（在浏览器里完成，确认后交给 course/book/import）
 *
 *   PDF 电子课本：先读书签（最准，带 PDF 页码）；没有书签就在前 20 页里找目录页，按“标题 …… 页码”识别
 *                PDF 里没有知识点，可以按学科自动补上基础知识点（生字、朗读、背诵、单词、例题……），之后再改
 *   Excel / CSV：一行一个知识点，列名见 SHEET_COLUMNS；可以先“导出表格”拿一本现成的教材当样板
 */
import { strFromU8, unzipSync } from 'fflate';
import type { CourseBookDetail, ImportLesson, ImportPoint, ImportUnit, LessonKind, PointKind } from '@/api/course';
import { LESSON_KINDS, POINT_KINDS, POINT_LEVELS } from './course';
import { loadPdfLib, pdfOptions } from './pdf';

export interface ImportMeta {
  subject?: string;
  grade?: number;
  term?: 1 | 2;
  edition?: string;
}
export interface ImportParsed {
  source: 'pdf' | 'sheet';
  units: ImportUnit[];
  /** 解析时发现的问题，给家长看 */
  warnings: string[];
  meta: ImportMeta;
  /** PDF：总页数、目录从哪里读到的 */
  pageCount?: number;
  toc?: 'outline' | 'text' | 'none';
  /** PDF 页码 - 课本印的页码（从正文里找到单元标题算出来的；算不出为 undefined） */
  offset?: number;
}

const CN_NUM = '一二三四五六七八九十';
const cnToNum = (s: string) => {
  if (s === '十') return 10;
  if (s.startsWith('十')) return 10 + CN_NUM.indexOf(s[1]) + 1;
  if (s.endsWith('十')) return (CN_NUM.indexOf(s[0]) + 1) * 10;
  return CN_NUM.indexOf(s[0]) + 1;
};

/** 从文件名猜学科、年级、学期、版本，如“义务教育教科书·数学四年级上册（人教版）.pdf” */
export function guessMeta(name: string): ImportMeta {
  const m: ImportMeta = {};
  if (/语文|chinese/i.test(name)) m.subject = 'chinese';
  else if (/数学|math/i.test(name)) m.subject = 'math';
  else if (/英语|english|pep/i.test(name)) m.subject = 'english';
  const g = name.match(/([一二三四五六七八九])\s*年级/) ?? name.match(/(?:grade|g)\s*([1-9])/i);
  if (g) m.grade = /\d/.test(g[1]) ? Number(g[1]) : cnToNum(g[1]);
  if (/上册|上学期|第一学期/.test(name)) m.term = 1;
  else if (/下册|下学期|第二学期/.test(name)) m.term = 2;
  const e = name.match(/(统编版|部编版|人教版?\s*PEP|人教版|北师大版|苏教版|外研版|沪教版|冀教版|青岛版|西师版|译林版)/i);
  if (e) m.edition = /PEP/i.test(e[1]) ? '人教 PEP' : e[1].replace(/\s+/g, ' ');
  return m;
}

// ---------------------------------------------------------------- 表格（CSV / xlsx）
export const SHEET_COLUMNS = ['单元序号', '单元标题', '单元要点', '建议周数', '课类型', '课号', '课标题', '略读', '作者', '页码', '原文', '知识点类型', '知识点标题', '学习要求', '条目', '分钟', '等级'] as const;
type Col = (typeof SHEET_COLUMNS)[number];

/** CSV 文本 → 二维数组（支持引号、引号里的换行和逗号） */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  // 中文 Excel 另存的 CSV 有时用分号或制表符分隔
  const head = s.slice(0, s.indexOf('\n') < 0 ? s.length : s.indexOf('\n'));
  const sep = head.includes('\t') ? '\t' : head.split(';').length > head.split(',').length ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** 读 CSV 文件：先按 UTF-8，不是的话按 GBK（中文 Windows 上 Excel 另存 CSV 的默认编码） */
async function readCsvFile(file: File) {
  const buf = await file.arrayBuffer();
  try {
    return parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(buf));
  } catch {
    return parseCsv(new TextDecoder('gbk').decode(buf));
  }
}

/** 读 xlsx 的第一个工作表（只取文字，不算公式） */
async function readXlsxFile(file: File): Promise<string[][]> {
  const zip = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const xml = (path: string) => (zip[path] ? new DOMParser().parseFromString(strFromU8(zip[path]), 'application/xml') : null);
  const textOf = (el: Element) => Array.from(el.getElementsByTagName('t')).map((t) => t.textContent ?? '').join('');
  const shared = Array.from(xml('xl/sharedStrings.xml')?.getElementsByTagName('si') ?? []).map((si) => {
    // 去掉拼音注音（rPh）
    Array.from(si.getElementsByTagName('rPh')).forEach((x) => x.remove());
    return textOf(si);
  });
  const sheetPath = Object.keys(zip)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0];
  const sheet = sheetPath ? xml(sheetPath) : null;
  if (!sheet) throw new Error('这个 Excel 文件里没有工作表');
  const rows: string[][] = [];
  for (const r of Array.from(sheet.getElementsByTagName('row'))) {
    const row: string[] = [];
    for (const c of Array.from(r.getElementsByTagName('c'))) {
      const ref = c.getAttribute('r') ?? '';
      const letters = ref.replace(/\d+/g, '');
      const col = letters ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      row[col] = t === 's' ? (shared[Number(v)] ?? '') : t === 'inlineStr' ? textOf(c) : v;
    }
    rows.push(Array.from(row, (x) => x ?? ''));
  }
  return rows;
}

const byLabel = <K extends string>(map: Record<K, { label: string }>) => {
  const out: Record<string, K> = {};
  (Object.keys(map) as K[]).forEach((k) => {
    out[k] = k;
    out[map[k].label] = k;
    out[map[k].label.replace(/\s/g, '')] = k;
  });
  return out;
};
const LESSON_BY_LABEL = { ...byLabel(LESSON_KINDS), 古诗: 'poem', 文言文: 'poem', 小节: 'part', 部分: 'part' } as Record<string, LessonKind>;
const POINT_BY_LABEL = { ...byLabel(POINT_KINDS), 词语: 'words', 单词: 'words', 生字: 'chars', 识字: 'chars', 写字: 'chars', 理解: 'comprehend', 写作: 'write', 口语: 'oral', 应用题: 'solve' } as Record<string, PointKind>;
const LEVEL_BY_LABEL: Record<string, 1 | 2 | 3> = { '1': 1, '2': 2, '3': 3, 基础: 1, 重点: 2, 拓展: 3 };
const yes = (v: string) => /^(是|1|y|yes|true|√|略读|选学)$/i.test(v.trim());

/** 表格行 → 单元树 */
export function rowsToUnits(rows: string[][]): { units: ImportUnit[]; warnings: string[] } {
  const warnings: string[] = [];
  const hi = rows.findIndex((r) => r.some((c) => c.trim() === '单元标题'));
  if (hi < 0) throw new Error('没有找到表头：第一行要有“单元标题”“课标题”“知识点标题”等列名，可以先下载模板');
  const idx = {} as Record<Col, number>;
  SHEET_COLUMNS.forEach((c) => (idx[c] = rows[hi].findIndex((x) => x.trim() === c)));
  const units: ImportUnit[] = [];
  let unit: ImportUnit | null = null;
  let badKinds = 0;
  rows.slice(hi + 1).forEach((r, ri) => {
    const v = (c: Col) => (idx[c] >= 0 ? (r[idx[c]] ?? '').trim() : '');
    if (!r.some((c) => c.trim())) return;
    const uTitle = v('单元标题');
    const uNo = v('单元序号');
    if ((uTitle || uNo) && (!unit || unit.title !== (uTitle || unit.title) || unit.no !== (uNo || unit.no))) {
      unit = { no: uNo, title: uTitle || uNo, goal: v('单元要点'), weeks: Math.min(8, Math.max(1, Number(v('建议周数')) || 2)), lessons: [], points: [] };
      units.push(unit);
    }
    if (!unit) {
      warnings.push(`第 ${hi + ri + 2} 行没有单元标题，已跳过`);
      return;
    }
    let lesson: ImportLesson | null = null;
    const lTitle = v('课标题');
    if (lTitle) {
      const no = v('课号');
      lesson = unit.lessons.find((l) => l.title === lTitle && l.no === no) ?? null;
      if (!lesson) {
        const kindText = v('课类型');
        const kind = LESSON_BY_LABEL[kindText.replace(/\s/g, '')] ?? 'text';
        if (kindText && !LESSON_BY_LABEL[kindText.replace(/\s/g, '')]) badKinds++;
        lesson = { kind, no, title: lTitle, optional: yes(v('略读')), author: v('作者'), content: v('原文'), page: Number(v('页码')) > 0 ? Number(v('页码')) : null, points: [] };
        unit.lessons.push(lesson);
      }
    }
    const pTitle = v('知识点标题');
    if (!pTitle) return;
    const kindText = v('知识点类型').replace(/\s/g, '');
    if (kindText && !POINT_BY_LABEL[kindText]) badKinds++;
    const kind = POINT_BY_LABEL[kindText] ?? 'concept';
    const raw = v('条目');
    // 背诵的原文是一整条；其余按换行或全角分号分成多条
    const items = !raw ? [] : kind === 'recite' ? [raw] : raw.split(/\n|；/).map((x) => x.trim()).filter(Boolean);
    const point: ImportPoint = { kind, title: pTitle, detail: v('学习要求'), items, minutes: Math.min(30, Math.max(5, Number(v('分钟')) || 10)), level: LEVEL_BY_LABEL[v('等级')] ?? 1 };
    (lesson ?? unit).points.push(point);
  });
  if (badKinds) warnings.push(`有 ${badKinds} 处“课类型 / 知识点类型”不认识，已按“课文 / 概念”处理`);
  if (!units.length) throw new Error('表格里没有内容');
  return { units, warnings };
}

async function parseSheetFile(file: File): Promise<ImportParsed> {
  const rows = /\.xlsx$/i.test(file.name) ? await readXlsxFile(file) : await readCsvFile(file);
  return { source: 'sheet', ...rowsToUnits(rows), meta: guessMeta(file.name) };
}

// ---------------------------------------------------------------- 导出 / 模板
const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (rows: unknown[][]) => `﻿${[SHEET_COLUMNS as readonly unknown[], ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

/** 把一本教材导出成表格（改完可以再导入，替换原来的内容） */
export function bookToCsv(book: CourseBookDetail) {
  const rows: unknown[][] = [];
  for (const u of book.units) {
    const uCols = [u.no, u.title, u.goal, u.weeks];
    const pCols = (p: ImportPoint) => [POINT_KINDS[p.kind].label, p.title, p.detail, p.items.join('\n'), p.minutes, POINT_LEVELS[p.level]];
    const unitPoints = u.points.filter((p) => !p.lesson_id);
    unitPoints.forEach((p) => rows.push([...uCols, '', '', '', '', '', '', '', ...pCols(p)]));
    for (const l of u.lessons) {
      const lCols = [LESSON_KINDS[l.kind].label, l.no, l.title, l.optional ? '是' : '', l.author, l.page ?? '', l.content];
      const ps = u.points.filter((p) => p.lesson_id === l.id);
      if (!ps.length) rows.push([...uCols, ...lCols]);
      // 原文只在这一课的第一行写一次
      ps.forEach((p, i) => rows.push([...uCols, ...(i ? [...lCols.slice(0, 6), ''] : lCols), ...pCols(p)]));
    }
    if (!unitPoints.length && !u.lessons.length) rows.push(uCols);
  }
  return toCsv(rows);
}

/** 空白模板：几行示例，说明每一列怎么填 */
export const templateCsv = () =>
  toCsv([
    ['第一单元', '示例：四季的诗', '单元要点（可不填）', 2, '古诗文', '1', '示例古诗', '', '[唐] 作者', 2, '这里只放古诗、文言等公版原文\n现代课文请留空', '背诵', '背诵《示例古诗》', '先说说意思，再分句背诵', '要背的原文写在这里', 10, '重点'],
    ['第一单元', '示例：四季的诗', '', '', '课文', '2', '示例课文', '', '', 5, '', '识字写字', '《示例课文》生字词', '认读生字，书写会写字', '', 15, '基础'],
    ['第一单元', '示例：四季的诗', '', '', '课文', '2', '示例课文', '', '', 5, '', '朗读', '朗读《示例课文》', '正确、流利地朗读', '', 10, '基础'],
    ['Unit 1', 'Example: Hello', '', 2, '', '', '', '', '', '', '', '词语 / 单词', 'Unit 1 单词', '一行一个：单词|释义|emoji', 'apple|苹果|🍎\nbook|书|📖', 10, '基础'],
    ['Unit 1', 'Example: Hello', '', '', '', '', '', '', '', '', '', '计算', '示例：口算', '一行一道：算式=答案', '36 + 4=40\n25 × 4=100', 10, '基础'],
  ]);

export function downloadText(name: string, text: string, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------------------------------------------------------- PDF 目录
const UNIT_RE = /^(第\s*[一二三四五六七八九十百]+\s*(?:单元|章|组)|Unit\s*\d+|Module\s*\d+|Recycle\s*\d*|[一二三四五六七八九十]{1,3}(?=\s*[、．.\s]))\s*[、．.:：·•]?\s*(.*)$/i;
const SKIP_RE = /^(目\s*录|contents?|前言|致同学|写给同学|后记|版权|封面|封底|扉页)$/i;
/** 附录（单词表、歌曲、谚语……）不是课 */
const APPENDIX_RE = /^(appendix|附\s*录|识字表|写字表|词语表|生字表|生字条)/i;
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/[.…·•‥┈─_]{2,}/g, ' ').trim();

const lessonKindOf = (title: string, subject?: string): LessonKind => {
  if (/古诗|文言|词[一二三四]首|古文/.test(title)) return 'poem';
  if (/口语交际/.test(title)) return 'oral';
  if (/^习作/.test(title)) return 'writing';
  if (/语文园地|复习|总复习|整理和复习/.test(title)) return 'garden';
  if (/快乐读书吧/.test(title)) return 'reading';
  if (/综合与实践|综合性学习|数学广角|Project/i.test(title)) return 'practice';
  return subject === 'chinese' || !subject ? 'text' : 'part';
};
const toLesson = (raw: string, subject?: string): ImportLesson => {
  let title = clean(raw).replace(/^[★☆●◆■▲◎○◇]\s*/, '');
  let no = '';
  const m = title.match(/^(\d{1,2}|Part\s*[A-C]|Lesson\s*\d+)\s*[.．、:：]?\s*(\*?)\s*(.+)$/i);
  let optional = false;
  if (m) {
    no = m[1];
    optional = !!m[2];
    title = m[3];
  }
  if (title.startsWith('*')) {
    optional = true;
    title = title.slice(1).trim();
  }
  return { kind: lessonKindOf(title, subject), no, title, optional, author: '', content: '', page: null, points: [] };
};

interface Entry {
  title: string;
  /** 课本上印的页码 */
  page?: number;
  /** PDF 的第几页 */
  pdf_page?: number;
  children?: Entry[];
}
/** 目录条目 → 单元树：有单元标题（第 X 单元 / Unit X）的按它分组；没有的话每一条就是一个单元（数学常见） */
function entriesToUnits(entries: Entry[], subject?: string): ImportUnit[] {
  const list = entries.filter((e) => e.title && !SKIP_RE.test(e.title.replace(/\s/g, '')) && !APPENDIX_RE.test(e.title.trim()));
  // 只有“第一单元”没有名字的，序号就是标题
  const mkUnit = (no: string, title: string, e?: Entry): ImportUnit => ({ no: title ? no : '', title: title || no, goal: '', weeks: 2, pdf_page: e?.pdf_page, page: e?.page, lessons: [], points: [] });
  const withPage = (l: ImportLesson, e: Entry) => Object.assign(l, { page: e.page ?? null, pdf_page: e.pdf_page });
  // 书签本身分了两层
  if (list.some((e) => e.children?.length)) {
    return list.map((e) => {
      const m = clean(e.title).match(UNIT_RE);
      const u = mkUnit(m ? m[1].replace(/\s+/g, m[1].match(/^[A-Za-z]/) ? ' ' : '') : '', m ? m[2] : clean(e.title), e);
      u.lessons = (e.children ?? []).filter((c) => c.title.trim()).map((c) => withPage(toLesson(c.title, subject), c));
      return u;
    });
  }
  const hasUnits = list.filter((e) => UNIT_RE.test(clean(e.title))).length >= 2;
  const units: ImportUnit[] = [];
  for (const e of list) {
    const title = clean(e.title);
    const m = hasUnits ? title.match(UNIT_RE) : null;
    if (m) units.push(mkUnit(m[1].replace(/\s+/g, /^[A-Za-z]/.test(m[1]) ? ' ' : ''), m[2], e));
    else if (!hasUnits) {
      const l = toLesson(title, subject);
      const u = mkUnit(l.no, l.title, e);
      // 单元页码记在一条“单元起始”课上，方便跳页
      if (e.page) u.lessons.push(withPage({ ...l, no: '', title: l.title, kind: lessonKindOf(l.title, subject) }, e));
      units.push(u);
    } else {
      const l = toLesson(title, subject);
      const cur = units[units.length - 1];
      const prev = cur?.lessons[cur.lessons.length - 1];
      // “7 古诗二首”下面的“登鹳雀楼”“望庐山瀑布”：是这一课里的诗，不是新的一课
      if (prev && !l.no && prev.no && /古诗|词|首/.test(prev.title) && e.page && prev.page && e.page - prev.page <= 4) continue;
      if (subject === 'math' && !l.no && !/^[◎○]/.test(e.title)) {
        units.push(mkUnit('', title, e));
        continue;
      }
      if (!units.length) units.push(mkUnit('', '开篇'));
      units[units.length - 1].lessons.push(withPage(l, e));
    }
  }
  return units.filter((u) => u.title);
}

/**
 * 一页的文字按行拼起来（同一行 = y 坐标相近）
 * @param columns 目录页常排成两栏：左右两边都有字的行多时，先读完左栏再读右栏
 */
export async function pageLines(page: any, columns = false): Promise<string[]> {
  const content = await page.getTextContent();
  const items = (content.items as { str: string; transform: number[] }[]).filter((i) => i.str.trim());
  const lines: { y: number; parts: { x: number; s: string }[] }[] = [];
  for (const it of items) {
    const y = it.transform[5];
    let line = lines.find((l) => Math.abs(l.y - y) < 4);
    if (!line) lines.push((line = { y, parts: [] }));
    line.parts.push({ x: it.transform[4], s: it.str });
  }
  const sorted = lines.sort((a, b) => b.y - a.y);
  const lineOf = (parts: { x: number; s: string }[]) => parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(' ');
  if (columns) {
    const mid = (page.view?.[2] ?? 600) / 2;
    // 右半边要有真正的标题文字才算两栏（只是靠右对齐的页码不算）
    const both = sorted.filter((l) => l.parts.some((p) => p.x < mid * 0.9) && l.parts.some((p) => p.x > mid * 1.02 && /[一-龥A-Za-z]{2}/.test(p.s))).length;
    if (both >= 4) {
      const side = (left: boolean) => sorted.map((l) => l.parts.filter((p) => (p.x < mid) === left)).filter((ps) => ps.length).map(lineOf);
      return [...side(true), ...side(false)];
    }
  }
  return sorted.map((l) => lineOf(l.parts));
}
const LEADER ='.…·•‥┈─_';
/** “标题 …… 12”：有引导点的，一行可以有两栏 */
const LEADER_RE = new RegExp(String.raw`(.+?)\s*[${LEADER}][${LEADER}\s]*[${LEADER}]\s*(\d{1,3})`, 'g');
/** 没有引导点：页码在行尾 */
const TAIL_RE = /^(.+?)\s+(\d{1,3})$/;
/** 页码在行首 */
const HEAD_RE = /^(\d{1,3})\s+(\D.*)$/;
const BARE_UNIT_RE = /^(Unit|Module|Recycle|Lesson)\s*\d*$/i;
/** 目录页上的一行 → 条目（一行两栏时会有两条）；单元标题行通常没有页码 */
export function lineEntries(line: string): Entry[] {
  const text = line.trim();
  const out: Entry[] = [];
  for (const m of text.matchAll(LEADER_RE)) {
    const title = clean(m[1]);
    if (title && !/^\d+$/.test(title)) out.push({ title, page: Number(m[2]) });
  }
  if (out.length) return out;
  const rest = clean(text);
  if (BARE_UNIT_RE.test(rest)) return [{ title: rest }];
  // 页码在前面：只认后面跟着单元 / 附录这类标题的（“1 大青树下的小学”里的 1 是课号，不是页码）；
  // 要先于“页码在行尾”判断，否则“32 Recycle 1”会把 Recycle 的序号当成页码
  const h = rest.match(HEAD_RE);
  if (h && (UNIT_RE.test(h[2]) || BARE_UNIT_RE.test(h[2]) || APPENDIX_RE.test(h[2]))) return [{ title: h[2], page: Number(h[1]) }];
  const m = rest.match(TAIL_RE);
  // “Unit 1”“第一单元”这种行尾的数字是序号，不是页码
  if (m && !BARE_UNIT_RE.test(m[1]) && !/^\d+$/.test(m[1])) return [{ title: m[1], page: Number(m[2]) }];
  if (UNIT_RE.test(rest) && rest.length <= 30) return [{ title: rest }];
  return [];
}
/** 目录页的文字行 → 单元树（测试和排查用） */
export const linesToUnits = (lines: string[], subject?: string) => entriesToUnits(tocEntries(lines), subject);
/** 一页目录的所有行 → 条目：页码单独占一行时，接到上一条没有页码的条目上 */
export function tocEntries(lines: string[]): Entry[] {
  const out: Entry[] = [];
  let pendingNo = '';
  let pendingTitle = '';
  for (const line of lines) {
    let t = clean(line);
    if (!t) continue;
    if (/^\d{1,3}$/.test(t)) {
      const last = out[out.length - 1];
      if (last && !last.page) last.page = Number(t);
      continue;
    }
    if (/^[一二三四五六七八九十]{1,3}$/.test(t)) {
      pendingNo = t;
      continue;
    }
    if (pendingNo) {
      t = `${pendingNo} ${t}`;
      pendingNo = '';
    }
    const found = lineEntries(t);
    if (!found.length && /^[◎○]|快乐读书吧|口语交际|日积月累/.test(t) && t.length <= 14) {
      pendingTitle = t.replace(/^[◎○]\s*/, '');
      continue;
    }
    if (pendingTitle && found.length) {
      found[0].title = `${pendingTitle}：${found[0].title}`;
      pendingTitle = '';
    }
    out.push(...found);
  }
  return out;
}

/**
 * 算出“PDF 第几页 = 课本印的第几页 + offset”，两种线索一起投票：
 *   ① 目录里的标题：到它印的页码往后 20 页里找标题第一次出现在哪一页（跳过目录页本身——目录页上当然有所有标题）
 *      很多课本的课文标题是图片，读不出字；语文园地、识字表这类标题通常是文字，所以目录里每一条都试
 *   ② 页脚 / 页眉上印的页码：正文页角落里单独的一个数字
 *   英语书的单元页常写成“Unit One”，所以 Unit 1 也按英文数字找
 */
const EN_NUM = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const norm = (s: string) => s.toLowerCase().replace(/[\s’'.,!?，。！？:：、·]/g, '');
/** 页角上单独印着的页码（离上下边 70 以内、只有 1~3 位数字的文字） */
async function cornerNumber(page: any): Promise<number | undefined> {
  const h = page.view?.[3] ?? 800;
  const items = ((await page.getTextContent()).items as { str: string; transform: number[] }[]).filter((i) => /^\d{1,3}$/.test(i.str.trim()));
  const hit = items.find((i) => i.transform[5] < 70 || i.transform[5] > h - 70);
  return hit ? Number(hit.str.trim()) : undefined;
}
/** 导出给排查脚本用 */
export async function guessOffset(doc: any, entries: Entry[], pageCount: number, tocEnd = 0): Promise<number | undefined> {
  const texts = new Map<number, string>();
  const textOf = async (i: number) => {
    if (!texts.has(i)) texts.set(i, norm((await pageLines(await doc.getPage(i))).join('')));
    return texts.get(i)!;
  };
  const votes = new Map<number, number>();
  const vote = (off: number) => off >= 0 && votes.set(off, (votes.get(off) ?? 0) + 1);
  for (const e of entries.filter((x) => x.page).slice(0, 40)) {
    const m = clean(e.title).match(UNIT_RE);
    const name = norm(m ? m[2] : e.title.replace(/^[◎○★☆●◆■▲◇]\s*/, '').replace(/^\d{1,2}\s+/, '').replace(/^.*[：:]/, ''));
    const num = e.title.match(/unit\s*(\d+)/i)?.[1];
    const keys = [name.length >= 3 ? name : '', num ? `unit${EN_NUM[Number(num)] ?? num}` : ''].filter(Boolean);
    if (!keys.length) continue;
    for (let i = Math.max(e.page!, tocEnd + 1); i <= Math.min(pageCount, e.page! + 20); i++) {
      const t = await textOf(i);
      if (keys.some((k) => t.includes(k))) {
        vote(i - e.page!);
        break;
      }
    }
  }
  for (let i = tocEnd + 1; i <= Math.min(pageCount, tocEnd + 30); i++) {
    const n = await cornerNumber(await doc.getPage(i)).catch(() => undefined);
    if (n && n < i) vote(i - n);
  }
  const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  const [best, second] = ranked;
  // 至少两票，并且明显比第二名多
  return best && best[1] >= 2 && (!second || best[1] >= second[1] * 2) ? best[0] : undefined;
}

async function parsePdfFile(file: File): Promise<ImportParsed> {
  const lib = await loadPdfLib();
  const doc = await lib.getDocument({ data: await file.arrayBuffer(), ...pdfOptions() }).promise;
  const meta = guessMeta(file.name);
  const warnings: string[] = [];
  try {
    const pageCount = doc.numPages as number;
    // ① 书签
    const outline = ((await doc.getOutline().catch(() => null)) ?? []) as { title: string; dest: unknown; items?: any[] }[];
    const pageOf = async (dest: unknown) => {
      try {
        const d = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
        return Array.isArray(d) && d[0] ? ((await doc.getPageIndex(d[0])) as number) + 1 : undefined;
      } catch {
        return undefined;
      }
    };
    const walk = async (nodes: typeof outline, depth: number): Promise<Entry[]> => {
      const out: Entry[] = [];
      for (const n of nodes) out.push({ title: n.title ?? '', pdf_page: await pageOf(n.dest), children: depth < 1 && n.items?.length ? await walk(n.items, depth + 1) : undefined });
      return out;
    };
    if (outline.length >= 3) {
      const units = entriesToUnits(await walk(outline, 0), meta.subject);
      if (units.length) return { source: 'pdf', units, warnings, meta, pageCount, toc: 'outline' };
    }
    // ② 目录页
    const entries: Entry[] = [];
    let started = false;
    let textPages = 0;
    let tocEnd = 0;
    for (let i = 1; i <= Math.min(20, pageCount); i++) {
      const lines = await pageLines(await doc.getPage(i), true);
      if (lines.length) textPages++;
      const found = tocEntries(lines);
      const paged = found.filter((e) => e.page).length;
      const isToc = paged >= (started ? 3 : 4) || (paged >= 2 && lines.some((l) => /目\s*录|contents/i.test(l)));
      if (isToc) {
        started = true;
        tocEnd = i;
        entries.push(...found);
      } else if (started) break;
    }
    if (entries.length) {
      warnings.push('目录是从目录页的文字里认出来的，可能有认错的地方，请对照课本看一下');
      const units = entriesToUnits(entries, meta.subject);
      // 算出页码偏移以后，每个单元 / 课都知道在 PDF 的第几页，导入后电子课本能直接跳过去
      const offset = await guessOffset(doc, entries, pageCount, tocEnd);
      if (offset !== undefined)
        for (const u of units) {
          if (!u.pdf_page && u.page) u.pdf_page = u.page + offset;
          for (const l of u.lessons) if (!l.pdf_page && l.page) l.pdf_page = l.page + offset;
        }
      else warnings.push('没算出课本页码和 PDF 页码的对应关系，导入后可以在“我的课本”里用“页码对齐”设置一次');
      return { source: 'pdf', units, warnings, meta, pageCount, toc: 'text', offset };
    }
    warnings.push(textPages ? '没有在前 20 页里找到目录' : '这个 PDF 是扫描的图片，读不出文字');
    return { source: 'pdf', units: [], warnings, meta, pageCount, toc: 'none' };
  } finally {
    doc.destroy?.();
  }
}

/** PDF 目录里没有知识点：按学科给每一课补上基础的知识点，保证导入后马上能排课 */
export function withBasicPoints(units: ImportUnit[], subject: string): ImportUnit[] {
  const pt = (kind: PointKind, title: string, detail: string, minutes = 10, level: 1 | 2 | 3 = 1): ImportPoint => ({ kind, title, detail, items: [], minutes, level });
  const forLesson = (l: ImportLesson, u: ImportUnit): ImportPoint[] => {
    const t = l.title;
    if (subject === 'chinese') {
      if (l.kind === 'poem') return [pt('recite', `背诵《${t}》`, '先借助注释说说意思，再分句背诵，最后背给家长听', 10, 2), pt('chars', `《${t}》生字词`, '认读生字，书写会写字，给生字组词', 15)];
      if (l.kind === 'oral') return [pt('oral', `口语交际：${t}`, '围绕话题说清楚、说完整，认真听别人讲')];
      if (l.kind === 'writing') return [pt('write', `习作：${t}`, '先列提纲，再写下来，写完自己读一读、改一改', 20, 2)];
      if (l.kind === 'garden') return [pt('comprehend', `${t}：交流与积累`, '梳理这个单元学到的方法，读一读、背一背日积月累', 15)];
      if (l.kind === 'reading') return [pt('read', `${t}`, '每天读 15 分钟，和家长聊聊读到了什么', 15)];
      return l.optional ? [pt('read', `朗读《${t}》`, '正确、流利地朗读，说说课文讲了什么')] : [pt('chars', `《${t}》生字词`, '认读生字，书写会写字，给生字组词', 15), pt('read', `朗读《${t}》`, '正确、流利地朗读，说说课文讲了什么'), pt('comprehend', `读懂《${t}》`, '带着课后题再读课文，说说自己的理解', 10, 2)];
    }
    if (subject === 'math') return [pt('concept', `${t}：看懂例题`, '读例题，用自己的话讲给家长听', 10, 2), pt('solve', `${t}：练一练`, '完成课本上的“做一做”和练习', 15)];
    if (subject === 'english') return [pt('read', `${[u.no, t].filter(Boolean).join(' ')}：听读`, '听录音，指读，再跟读两遍')];
    return [pt('concept', t, '读课本，说说学到了什么')];
  };
  return units.map((u) => {
    const lessons = u.lessons.map((l) => (l.points.length ? l : { ...l, points: forLesson(l, u) }));
    let points = u.points;
    if (!points.length) {
      const name = [u.no, u.title].filter(Boolean).join(' ');
      if (subject === 'english') points = [pt('words', `${name} 单词`, '听读、认读本单元单词，说出意思'), pt('sentence', `${name} 句型`, '听读、跟读本单元重点句型，试着替换说一说', 10, 2)];
      else if (!lessons.length) points = [pt('concept', `${u.title}：看懂例题`, '读例题，用自己的话讲给家长听', 10, 2), pt('solve', `${u.title}：练一练`, '完成课本上的练习', 15)];
    }
    return { ...u, lessons, points };
  });
}

export const countOf = (units: ImportUnit[]) => ({
  units: units.length,
  lessons: units.reduce((s, u) => s + u.lessons.length, 0),
  points: units.reduce((s, u) => s + u.points.length + u.lessons.reduce((n, l) => n + l.points.length, 0), 0),
});

export const IMPORT_ACCEPT = '.pdf,.xlsx,.csv,application/pdf,text/csv';
/** 解析要导入的文件；格式不对或读不出来时抛错（错误信息可以直接给家长看） */
export async function parseImportFile(file: File): Promise<ImportParsed> {
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return parsePdfFile(file);
  if (/\.(xlsx|csv)$/i.test(file.name)) return parseSheetFile(file);
  if (/\.xls$/i.test(file.name)) throw new Error('老版本的 .xls 读不了，请在 Excel 里另存为 .xlsx 或 CSV');
  throw new Error('只能导入 PDF 电子课本、Excel（.xlsx）或 CSV 表格');
}
