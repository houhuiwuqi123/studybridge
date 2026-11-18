/** pdf.js 体积较大，用到时才加载（电子课本阅读器、上传时读取页数共用） */
export interface PdfLib {
  getDocument: (src: Record<string, unknown>) => { promise: Promise<any> };
}
let libPromise: Promise<PdfLib> | null = null;
export const loadPdfLib = () =>
  (libPromise ??= (async () => {
    const [lib, worker] = await Promise.all([import('pdfjs-dist/build/pdf'), import('pdfjs-dist/build/pdf.worker.min.js?url')]);
    (lib as any).GlobalWorkerOptions.workerSrc = worker.default;
    return lib as unknown as PdfLib;
  })());

/** 中文 PDF 没有内嵌字体时需要的字符映射表（public/pdfjs/cmaps） */
export const pdfOptions = () => ({ cMapUrl: `${import.meta.env.BASE_URL}pdfjs/cmaps/`, cMapPacked: true });

/** 读取 PDF 的页数；不是有效的 PDF 时抛错 */
export async function pdfPageCount(file: File): Promise<number> {
  const lib = await loadPdfLib();
  const doc = await lib.getDocument({ data: await file.arrayBuffer(), ...pdfOptions() }).promise;
  const n = doc.numPages as number;
  doc.destroy?.();
  return n;
}

/**
 * 读出 PDF 每一页的文字（按行）。同一行 = y 坐标相近，行内按 x 排序。
 * 扫描版 PDF（每页是一张图片）读不出文字，返回的都是空页。最多读 maxPages 页
 */
export async function pdfTextPages(file: File, maxPages = 60): Promise<string[][]> {
  const lib = await loadPdfLib();
  const doc = await lib.getDocument({ data: await file.arrayBuffer(), ...pdfOptions() }).promise;
  const pages: string[][] = [];
  try {
    const n = Math.min(doc.numPages as number, maxPages);
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const items = (content.items as { str: string; transform: number[] }[]).filter((it) => it.str.trim());
      const lines: { y: number; parts: { x: number; s: string }[] }[] = [];
      for (const it of items) {
        const y = it.transform[5];
        let line = lines.find((l) => Math.abs(l.y - y) < 4);
        if (!line) lines.push((line = { y, parts: [] }));
        line.parts.push({ x: it.transform[4], s: it.str });
      }
      pages.push(lines.sort((a, b) => b.y - a.y).map((l) => l.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(' ').replace(/\s+/g, ' ').trim()));
      page.cleanup?.();
    }
  } finally {
    doc.destroy?.();
  }
  return pages;
}

/** 小标题段落的前缀（学习页按小标题显示） */
export const HEADING = '\u0000H';
const headKey = (s: string) => s.toLowerCase().replace(/[\s’'.,!?，。！？:：、·《》“”\d]/g, '');
/** 英语书单元首页的“Unit One / Unit 1” */
const UNIT_HEAD_RE = /^((unit|module)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)|第[一二三四五六七八九十]+单元.{0,6}|[一二三四五六七八九十]{1,3})$/i;
/** 英语书里每个板块的小标题 */
const SECTION_RE = /^(Let[’']s\s+\w+(\s+\w+){0,3}|Read and write|Story time|Part [A-C]|Look and \w+|Listen and \w+|Ask and answer|Think and \w+|Talk and \w+|Tips for pronunciation)[.!]?$/i;

/** 圈码：课本正文里的注释标记和页脚注释的开头 */
export const NOTE_MARKS = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';

/**
 * 读出电子课本里某几页的文字，整理成段落（学习页显示课文、练习页出题用）
 *   语文课本：拼音行去掉；段落按首行缩进来分（行尾的句号不一定是段尾）；居中的短行（课题、诗句）各自成行
 *   英语课本：一行一般就是一句（对话、句型），按句末标点分；“Let’s talk”这类板块名单独成小标题
 *   页脚的注释（在页面下部、以 ①② 开头的行，到这一页结束）单独放进 notes；正文里的 ①② 标记保留，学习页用它把注释挂到对应的词上
 *   和课题、单元名重复的行、页眉页脚、页码、版权声明、乱码行都去掉
 *   同一本书的 PDF 只解析一次；扫描版（整页是图片）读不出文字，返回空
 */
let cached: { url: string; doc: Promise<any> } | null = null;
interface Row {
  text: string;
  /** 这一行最左边的字的位置、字号 */
  x: number;
  size: number;
  page: number;
}
const CJK = /[一-龥]/g;
const CN_P = '一-龥，。！？、；：“”‘’（）《》…—·';
/** 中文里多出来的空格（PDF 里字和标点常常各自是一段，中间带空格） */
const TIDY_RE = new RegExp(String.raw`\s+(?=[${CN_P}])|(?<=[${CN_P}])\s+`, 'g');
const tidyCn = (s: string) => s.replace(TIDY_RE, '');
/** 写字格：“两 两条 条”“依 依尽 尽”这种一个字、一个词地重复（空格去掉以后是“两两条条”） */
const GRID_RE = /^([一-龥])\1([一-龥])\2/;
/** 识字条：一串没有标点的生字（7 到 14 个） */
const STRIP_RE = /^[一-龥]{7,20}$/;
const GRID_ANY_RE = /([\u4e00-\u9fa5])\1([\u4e00-\u9fa5])\2([\u4e00-\u9fa5])\3/;
/** 课后练习的开头 */
const EXERCISE_RE = /(分角色)?朗读课文|背诵课文|默读课文|读一读|说一说|写一写|连一连|选做|照样子|想一想|我会写|我会认|◇/;
/** 拼音行：语文课本字上面的注音（有的 PDF 里声调字母被编成了大写，如“xiAo kE dGu”） */
const PINYIN_RE = /^[A-Za-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüɑɡ'’\s]+$/;
export async function pdfRangeParagraphs(url: string, from: number, to: number, titles: string[] = [], opts: { poem?: boolean; lines?: boolean; subject?: string } = {}): Promise<{ paras: string[]; notes: Record<string, string> }> {
  const { fetchFile } = await import('./filestore');
  if (cached?.url !== url) {
    cached?.doc.then((d) => d.destroy?.()).catch(() => undefined);
    cached = { url, doc: (async () => (await loadPdfLib()).getDocument({ data: await fetchFile(url), ...pdfOptions() }).promise)() };
  }
  const doc = await cached.doc;
  const last = Math.min(to, doc.numPages as number);
  const rows: Row[] = [];
  const notes: Record<string, string> = {};
  for (let i = Math.max(1, from); i <= last; i++) {
    const page = await doc.getPage(i);
    const height = (page.view?.[3] as number) || 800;
    const content = await page.getTextContent();
    const items = (content.items as { str: string; transform: number[]; height?: number }[]).filter((it) => it.str.trim());
    const pageRows: { y: number; parts: { x: number; s: string; h: number }[] }[] = [];
    for (const it of items) {
      const y = it.transform[5];
      let row = pageRows.find((r) => Math.abs(r.y - y) < 3);
      if (!row) pageRows.push((row = { y, parts: [] }));
      row.parts.push({ x: it.transform[4], s: it.str, h: Math.abs(it.transform[3]) || it.height || 12 });
    }
    // 页面下部以圈码开头的行是页脚注释，后面的行是它的续行
    let noteMark = '';
    let noteZone = false;
    for (const r of pageRows.sort((a, b) => b.y - a.y)) {
      const parts = r.parts.sort((a, b) => a.x - b.x);
      const text = parts.map((p) => p.s).join('').trim();
      if (!text || isNotice(text)) continue;
      if (/^注\s*释$/.test(text)) {
        noteZone = true;
        continue;
      }
      const foot = noteZone || r.y < height * 0.25;
      if (foot && NOTE_MARKS.includes(text[0]) && text.length > 3) {
        noteMark = text[0];
        notes[noteMark] = text.slice(1).trim();
      } else if (noteMark && foot && !/^\d{1,3}$/.test(text) && !EXERCISE_RE.test(text) && !GRID_ANY_RE.test(tidyCn(text)) && !STRIP_RE.test(tidyCn(text))) notes[noteMark] += text;
      else if (noteZone && noteMark) noteZone = false;
      else rows.push({ text, x: parts[0].x, size: Math.max(...parts.map((p) => p.h)), page: i });
    }
    page.cleanup?.();
  }
  // 出处、版权这类注释不要
  for (const k of Object.keys(notes)) if (!notes[k] || isNotice(notes[k])) delete notes[k];

  // 英文课本还是中文课本：看汉字多不多（中文课本的拼音行字母也很多）
  const cjk = rows.reduce((n, r) => n + (r.text.match(CJK)?.length ?? 0), 0);
  const latin = rows.reduce((n, r) => n + (r.text.match(/[A-Za-z]/g)?.length ?? 0), 0);
  const latinBook = cjk < latin * 0.1;
  const titleKeys = new Set(titles.map(headKey).filter(Boolean));
  const keep = rows.filter((r) => {
    const t = r.text;
    if (/^\d{1,3}$/.test(t) || isNotice(t) || isGarbled(t)) return false;
    // 单独一行的圈码（标在课题旁边的注释号）、拼音行
    if (/^[①-⑳]+$/.test(t)) return false;
    if (!latinBook && PINYIN_RE.test(t)) return false;
    return true;
  });
  // 每一页正文的左边界：这一页里最多的行是从哪里开始的
  const margin = new Map<number, number>();
  for (const pg of new Set(keep.map((r) => r.page))) {
    const count = new Map<number, number>();
    for (const r of keep.filter((x) => x.page === pg)) count.set(Math.round(r.x / 4) * 4, (count.get(Math.round(r.x / 4) * 4) ?? 0) + 1);
    margin.set(pg, [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0);
  }

  // 每一页正文的字号：比它小一圈的行（气泡提示、图注）不是课文
  const mainSize = new Map<number, number>();
  for (const pg of new Set(keep.map((r) => r.page))) {
    const count = new Map<number, number>();
    for (const r of keep.filter((x) => x.page === pg)) count.set(Math.round(r.size), (count.get(Math.round(r.size)) ?? 0) + (r.text.match(CJK)?.length ?? 0));
    mainSize.set(pg, [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0);
  }
  // 每一页最长的一行有多少字（判断短行）
  const widest = new Map<number, number>();
  for (const r of keep) if (!latinBook) widest.set(r.page, Math.max(widest.get(r.page) ?? 0, tidyCn(r.text).length));

  const paras: string[] = [];
  let buf = '';
  const flush = () => {
    if (buf) paras.push(buf);
    buf = '';
  };
  for (const r of keep) {
    let t = latinBook ? r.text : tidyCn(r.text);
    // 古诗、儿歌里的作者（“北朝民歌”“〔唐〕李白”）字号也小，不算
    const byline = (opts.poem || opts.lines) && t.length <= 8 && !/[，。！？]/.test(t);
    if (!latinBook && !byline && r.size < (mainSize.get(r.page) ?? 0) * 0.85) continue;
    // 和页面标题重复的行（课题、单元名、页眉“2 分类与整理”、“Unit One”“第一单元·阅读”）不再重复显示
    if (titleKeys.has(headKey(t)) || UNIT_HEAD_RE.test(t)) {
      flush();
      continue;
    }
    if (SECTION_RE.test(t)) {
      flush();
      paras.push(HEADING + t);
      continue;
    }
    if (latinBook) {
      // 英文单词之间要留空格
      buf += buf && /[A-Za-z,]$/.test(buf) && /^[A-Za-z]/.test(t) ? ` ${t}` : t;
      if (/[.?!]["”’]?$/.test(t)) flush();
      continue;
    }
    // 语文：课文后面的识字条、写字格跳过；到了课后练习（“朗读课文”“读一读，记一记”……）就停
    // 课后练习、识字条、写字格只在语文课里截掉（数学书里例题、“做一做”就是内容）
    const cutting = !opts.subject || opts.subject === 'chinese';
    const started = cutting && (paras.length > 0 || !!buf);
    const atBreak = !buf || /[。！？”」…]$/.test(buf);
    if (started && atBreak && (GRID_RE.test(t) || STRIP_RE.test(t))) break;
    const grid = t.search(GRID_ANY_RE);
    if (started && grid >= 0) {
      const head = t.slice(0, grid).replace(/[\u4e00-\u9fa5]{7,}$/, '');
      if (head) buf += head;
      break;
    }
    const ex = cutting ? t.search(EXERCISE_RE) : -1;
    if (ex >= 0 && (paras.length || buf)) {
      const head = t.slice(0, ex);
      if (head && !GRID_RE.test(head) && !STRIP_RE.test(head)) buf += head;
      break;
    }
    // 古诗：一行就是一句（或诗题、作者），不合并
    if (opts.poem || opts.lines) {
      flush();
      buf = t;
      continue;
    }
    // 中文：比左边界缩进一个多字的是新的一段（或居中的标题）；但一句话没说完（上一行不是句末标点）就接着
    if (r.x > (margin.get(r.page) ?? 0) + r.size * 1.2 && (!buf || /[。！？”」…：]$/.test(buf))) flush();
    buf += t;
    if (/[。！？”」…]$/.test(t) && t.length < (widest.get(r.page) ?? 99) * 0.75) flush();
  }
  flush();
  // 一条说明有时被拆在两行里，接起来以后再查一遍
  return { paras: paras.filter((p) => p.length >= 2 && !isNotice(p) && /[一-龥A-Za-z0-9]/.test(p)), notes };
}

/**
 * 课本里不属于课文的说明文字：版权声明（未经许可不得商用 / 转载）、出版信息（出版社、ISBN、定价、印次）、
 * 课文出处的脚注（“本文作者某某，选作课文时有改动”）、页眉页脚的书名和页码
 */
const NOTICE = [
  /未经.{0,16}(许可|授权|同意)/,
  /不得.{0,12}(商用|商业|转载|复制|翻印|传播)/,
  /(版权所有|侵权必究|盗版|著作权|©|copyright)/i,
  /选作课文时/,
  /(有改动|有删改|有删节|有删减)[。）)]?$/,
  /^[①-⑳].{0,30}(作者|选自|译者|原题|改动)/,
  /(ISBN|CIP|定价|印次|版次|印张|开本|字数|邮编|责任编辑|装帧设计|出版发行|经销)/,
  /(出版社|教材编写|审定通过|教育部审定|义务教育教科书)/,
  /^第?\s*\d{1,3}\s*页$/,
];
export const isNotice = (s: string) => NOTICE.some((re) => re.test(s.trim()));

/** 字体没有嵌入编码表时读出来的乱码（大量不是汉字、字母、数字、标点的字符） */
const isGarbled = (s: string) => {
  const t = s.replace(/\s/g, '');
  if (!t) return true;
  const ok = t.match(/[一-龥A-Za-z0-9，。！？、；：“”‘’（）《》…—,.!?;:'"()\-①-⑳·]/g)?.length ?? 0;
  return ok / t.length < 0.7;
};
