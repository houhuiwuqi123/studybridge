/**
 * “我的课本”学习页 / 练习页的演示生成规则（接后端后由大模型按课本内容生成，这里用规则模拟）
 *   学习页：知识总结（来自这一课的知识点）+ 注意事项（按知识点类型的常见易错点）
 *   练习页：按知识点条目、古诗原文、英语课文、电子课本里读出的文字出题
 */
import type { CourseLesson, CoursePoint, PointKind } from '@/api/course';
import type { Question } from '@/api/practice';
import { pointQuestions } from './course';

// ---------------------------------------------------------------- 注意事项
const TIPS: Partial<Record<PointKind, (subject: string) => string[]>> = {
  chars: () => ['写字先看笔顺，再看结构：左右结构的字左窄右宽，上下结构的字上紧下松。', '形近字放在一起比一比，找出不一样的那一笔。', '多音字要结合词语记读音。'],
  words: (s) => (s === 'english' ? ['单词先听三遍再开口，注意重音在哪儿。', '记单词连着图和句子一起记，比单独背快。', '名词变复数、动词变第三人称时，词尾会变化。'] : ['不懂的词先联系上下文猜一猜，再查字典核对。', '学会一个词，试着用它说一句完整的话。']),
  recite: () => ['先读懂意思再背，比死记快很多。', '按停顿分句背，背熟一句再加一句。', '背完不看书默写一遍，最容易错的字圈出来。'],
  read: (s) => (s === 'english' ? ['跟读时模仿录音的语调，问句末尾一般往上扬。', '指着读，眼睛、嘴巴、手指一起动。'] : ['读准字音，不加字、不漏字、不读破句子。', '读出停顿和语气：问句、感叹句的语气不一样。']),
  comprehend: () => ['先找每段的关键句，再连起来说说整篇讲了什么。', '回答问题要从文中找依据，别只凭感觉。'],
  write: () => ['动笔前先列提纲：先写什么、再写什么、最后写什么。', '写完大声读一遍，读不通的地方就是要改的地方。', '用上这一单元学到的好词好句。'],
  oral: () => ['说之前想清楚要说哪几点，按顺序说。', '别人说话时看着对方，听完再补充。'],
  concept: () => ['用自己的话把意思说一遍，说得出来才算懂。', '找一个生活中的例子，比背定义记得牢。'],
  calc: () => ['列竖式时相同数位要对齐。', '进位、退位的小 1 别忘了写。', '算完用另一种方法验算一遍。'],
  solve: () => ['先找出已知条件和要求的问题，用笔圈出来。', '看不明白就画图、画线段图。', '别忘了写单位和答句。'],
  measure: () => ['测量时从 0 刻度开始对齐。', '注意单位：先统一单位再计算。'],
  sentence: () => ['句子开头字母大写，句末加标点。', '问句的语序和陈述句不一样，注意 be 动词 / 助动词的位置。'],
  phonics: () => ['先听准音，再看字母组合怎么拼。', '同一个字母在不同单词里可能发不同的音。'],
};

export interface PointLink {
  point_id: number;
  unit_id: number;
  lesson_id: number;
  title: string;
  /** 在哪一课 / 哪个单元 */
  where: string;
  /** before 前面学过 / after 后面会学 */
  relation: 'before' | 'after';
}
export interface PointGuide {
  point_id: number;
  notes: string[];
  links: PointLink[];
}
export interface LessonGuide {
  summary: { kind: PointKind; title: string; text: string; items: string[] }[];
  /** 整课的提示（略读课文、古诗文），不属于某一个知识点 */
  tips: string[];
  /** 每个知识点自己的注意事项和知识关联 */
  points: PointGuide[];
}

/** 一个知识点自己的注意事项：按类型的常见易错点 + 按条目内容补充 */
function pointNotes(p: CoursePoint, subject: string): string[] {
  const out = (TIPS[p.kind]?.(subject) ?? []).slice(0, 2);
  const text = p.items.join(' ');
  if (p.kind === 'calc') {
    if (text.includes('(')) out.unshift('有小括号的，先算括号里面的。');
    if (text.includes('÷')) out.push('除法想着乘法口诀来试商，余数一定要比除数小。');
    if (/\d\/\d/.test(text)) out.unshift('同分母分数相加减：分母不变，只把分子相加减。');
    if (/\d0\d|\d0\s*[×÷]|[×÷]\s*\d*0\b/.test(text)) out.push('数中间或末尾有 0 的，别把 0 漏掉。');
  }
  if (p.kind === 'recite' && p.items.length) out.unshift('背之前先把每一句的意思说一遍。');
  return [...new Set(out)].slice(0, 4);
}

/** 标题里用来找关联的词（去掉“生字、朗读”这类每课都有的词） */
const LINK_STOP = new Set(['生字', '字词', '朗读', '课文', '理解', '背诵', '练习', '解决', '问题', '认识', '单元', '句型', '单词', '口语', '交际', '习作', '词语', '学习', '看懂', '例题', '一练', '练一', '读本', '本课', '难懂', '精读', '说说', '讲讲']);
const titleKeys = (t: string) => {
  const out = new Set<string>();
  // 书名号里是课文题目、英语“单元名：”是单元名，都不是知识本身，不拿来找关联
  const core = t.replace(/《[^》]*》/g, '').replace(/^[A-Za-z][A-Za-z\s'’]*[：:]/, '');
  for (const seg of core.match(/[一-龥]{2,}/g) ?? [])
    for (let i = 0; i + 2 <= seg.length; i++) {
      const g = seg.slice(i, i + 2);
      if (!LINK_STOP.has(g) && !/[的了和与及一是在中]/.test(g)) out.add(g);
    }
  for (const w of core.match(/[A-Za-z]{3,}/g) ?? []) out.add(w.toLowerCase());
  return out;
};
/** 同一类型的知识点里，前后有联系的种类（生字、朗读、概念这类太宽泛，不算关联）；只在相邻单元里找 */
const LINK_KINDS = new Set<PointKind>(['calc', 'solve', 'measure', 'sentence', 'phonics']);

/**
 * 知识关联：在整本书里往前找“前面学过的”、往后找“后面会学的”
 *   先看标题有没有共同的词（如“几分之一”和“几分之几”），没有再找同一类型的
 */
function pointLinks(p: CoursePoint, book: CoursePoint[], whereOf: (x: CoursePoint) => string): PointLink[] {
  const idx = book.findIndex((x) => x.id === p.id);
  if (idx < 0) return [];
  const keys = titleKeys(p.title);
  const share = (x: CoursePoint) => [...titleKeys(x.title)].some((k) => keys.has(k));
  const unitOrder = [...new Set(book.map((x) => x.unit_id))];
  const near = (x: CoursePoint) => Math.abs(unitOrder.indexOf(x.unit_id) - unitOrder.indexOf(p.unit_id)) <= 1;
  const pick = (list: CoursePoint[]) => list.find((x) => share(x)) ?? (LINK_KINDS.has(p.kind) ? list.find((x) => x.kind === p.kind && near(x)) : undefined);
  const out: PointLink[] = [];
  // 同一页（同一课，或同一个单元页）里的不算关联
  const elsewhere = (x: CoursePoint) => !(x.unit_id === p.unit_id && x.lesson_id === p.lesson_id);
  const before = pick(book.slice(0, idx).reverse().filter(elsewhere));
  const after = pick(book.slice(idx + 1).filter(elsewhere));
  for (const [x, relation] of [[before, 'before'], [after, 'after']] as const) if (x) out.push({ point_id: x.id, unit_id: x.unit_id, lesson_id: x.lesson_id, title: x.title, where: whereOf(x), relation });
  return out;
}
/** 条目里给孩子看的部分：“apple|苹果|🍎”显示成“apple 苹果”，算式不显示答案 */
const itemShow = (x: string, kind: PointKind) => {
  if (kind === 'calc') return x.split('=')[0].trim();
  return x.split('|').slice(0, 2).join(' ').trim();
};
export function lessonGuide(points: CoursePoint[], lesson: CourseLesson | null, subject: string, book: CoursePoint[] = [], whereOf: (x: CoursePoint) => string = () => ''): LessonGuide {
  const summary = points.map((p) => ({ kind: p.kind, title: p.title, text: p.detail, items: p.items.filter((x) => x.trim()).slice(0, 12).map((x) => itemShow(x, p.kind)) }));
  const tips: string[] = [];
  if (lesson?.optional) tips.push('这是略读课文：读懂大意、说出印象最深的地方就可以，不用逐字逐句学。');
  if (lesson?.content) tips.push('古诗文里的生僻字、多音字先看注释读准，再借助注释说说每句的意思。');
  return { summary, tips, points: points.map((p) => ({ point_id: p.id, notes: pointNotes(p, subject), links: pointLinks(p, book, whereOf) })) };
}

// ---------------------------------------------------------------- 练习题
const q = (extra: Partial<Question> & Pick<Question, 'type' | 'stem'>): Question => ({ id: 0, task_id: 0, options: [], answer: [], explain: '', lang: 'zh-CN', phonetic: '', meaning: '', example: '', emoji: '', sort: 0, ...extra });
const STOP = new Set(['我们', '他们', '你们', '自己', '什么', '这个', '那个', '一个', '没有', '不是', '就是', '可以', '因为', '所以', '但是', '还是', '起来', '一样', '时候', '这样', '那样', '已经', '还有', '只是']);
/** 从课文里挑几个常用的两字词（出现两次以上、不是虚词），用来造句 */
const pickWords = (text: string, n: number) => {
  const count = new Map<string, number>();
  for (const seg of text.match(/[一-龥]{2,}/g) ?? []) for (let i = 0; i + 2 <= seg.length; i++) {
    const w = seg.slice(i, i + 2);
    if (!STOP.has(w)) count.set(w, (count.get(w) ?? 0) + 1);
  }
  return [...count.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w);
};
/** 适合朗读的句子：10~40 个字 */
const pickSentences = (text: string, n: number) => (text.match(/[^。！？\n]{10,40}[。！？]/g) ?? []).slice(0, n);

export interface LessonPracticeInput {
  subject: string;
  points: CoursePoint[];
  /** 同一单元里不属于某一课的知识点（这一课自己出不够题时补上） */
  unitPoints: CoursePoint[];
  lesson: CourseLesson | null;
  /** 英语：这个单元课文里的句子 */
  enSentences: { en: string; zh: string }[];
  /** 从电子课本里读出的这一课的文字（可能没有） */
  text: string;
}
/**
 * 一课的练习：
 *   语文 —— 古诗补全诗句 + 背诵、生字词听写、用词语造句、朗读句子
 *   数学 —— 计算题（知识点里的算式）
 *   英语 —— 单词卡（听和说）、听音选图、连连看、单词听写、句子跟读、拼句子
 */
export function lessonQuestions(input: LessonPracticeInput): Question[] {
  const { subject, lesson } = input;
  const out: Question[] = [];
  const zh = subject !== 'english';
  for (const p of input.points) out.push(...pointQuestions(p, subject));

  // 古诗文：补全诗句（给上半句写下半句）
  if (lesson?.content && zh) {
    const lines = lesson.content
      .split('\n')
      .map((x) => x.trim())
      .filter((x) => /[，。！？]/.test(x) && x.length <= 24);
    for (const line of lines.slice(0, 3)) {
      const m = line.match(/^(.+?)，(.+?)[。！？]$/);
      if (m) out.push(q({ type: 'fill', stem: `补全诗句：${m[1]}，（ ）。`, answer: [m[2]], explain: `${m[1]}，${m[2]}。` }));
    }
  }
  // 语文生字词：条目做听写，前两个词造句
  for (const p of input.points.filter((x) => zh && (x.kind === 'chars' || x.kind === 'words'))) {
    const items = p.items.map((x) => x.split('|')[0].trim()).filter(Boolean);
    for (const w of items.slice(0, 4)) out.push(q({ type: 'dictation', stem: w, answer: [w] }));
    for (const w of items.filter((x) => x.length >= 2).slice(0, 2)) out.push(q({ type: 'make', stem: w, answer: [w], explain: `句子里要用上“${w}”，意思通顺、说完整就可以。` }));
  }
  // 电子课本里读出的课文：朗读句子 + 造句
  if (input.text && zh) {
    for (const s of pickSentences(input.text, 2)) out.push(q({ type: 'read', stem: s }));
    if (!out.some((x) => x.type === 'make')) for (const w of pickWords(input.text, 2)) out.push(q({ type: 'make', stem: w, answer: [w], explain: `句子里要用上“${w}”，意思通顺、说完整就可以。` }));
  }
  // 英语：单词听写 + 课文句子跟读
  if (subject === 'english') {
    const words = [...input.points, ...input.unitPoints].filter((p) => p.kind === 'words').flatMap((p) => p.items.map((x) => x.split('|')));
    for (const [w, meaning = ''] of words.slice(0, 3)) if (w?.trim()) out.push(q({ type: 'dictation', stem: w.trim(), answer: [w.trim()], meaning: meaning.trim(), lang: 'en-US' }));
    for (const s of input.enSentences.filter((x) => x.en.split(' ').length >= 3).slice(0, 2)) out.push(q({ type: 'read', stem: s.en, meaning: s.zh, lang: 'en-US' }));
  }
  // 这一课自己出的题不够：用单元知识点补
  if (out.length < 4) for (const p of input.unitPoints) out.push(...pointQuestions(p, subject));
  // 去重（同类型同题干只留一道），最多 12 道
  const seen = new Set<string>();
  return out.filter((x) => !seen.has(x.type + x.stem) && seen.add(x.type + x.stem)).slice(0, 12);
}
