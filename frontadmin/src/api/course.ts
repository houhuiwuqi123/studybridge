import { get, getQuiet, post } from '@/utils/request';

/**
 * 课程库：教材（册）→ 单元 → 课（课文 / 小节）→ 知识点
 *
 * 知识点是排课的最小单位，一个知识点生成一个 10~15 分钟的主线任务（task.point_id 关联）。
 * 知识点的状态不单独存表，由关联任务推出：没有任务 = 未学，任务未完成 = 已排课，任务已完成 = 已学（带练习得分）。
 *
 * 版权：现代课文只放篇名；古诗、文言等公版作品可以放原文（lesson.content），用于背诵检查。
 */
export type CourseTerm = 1 | 2;
/** 课的类型：课文、古诗文、口语交际、习作、语文园地 / 复习、快乐读书吧、英语分部分、综合与实践 */
export type LessonKind = 'text' | 'poem' | 'oral' | 'writing' | 'garden' | 'reading' | 'part' | 'practice';
/**
 * 知识点类型：
 *   chars 识字写字  words 词语 / 单词  recite 背诵  read 朗读  comprehend 理解  write 写作  oral 口语表达
 *   concept 概念  calc 计算  solve 解决问题  measure 测量  sentence 句型  phonics 语音
 */
export type PointKind = 'chars' | 'words' | 'recite' | 'read' | 'comprehend' | 'write' | 'oral' | 'concept' | 'calc' | 'solve' | 'measure' | 'sentence' | 'phonics';

export interface CourseBook {
  id: number;
  /** 教材版本，如 人教版 / 统编版 / 人教 PEP */
  edition: string;
  /** 版次说明，如 2024 年审定 · 2026 秋 */
  version: string;
  subject: string;
  grade: number;
  term: CourseTerm;
  title: string;
  cover: string;
  /** 官方电子课本地址（国家中小学智慧教育平台），孩子在“我的课本”里点开对照阅读 */
  ebook_url: string;
  status: 0 | 1;
  sort: number;
  created_on: number;
  /** 0 平台教材（所有家庭可见）；否则是导入它的家长 sys_user.id，只有这个家庭可见、可改 */
  owner_id: number;
}
export interface CourseUnit {
  id: number;
  book_id: number;
  /** 序号标题，如 第一单元 / Unit 1；综合与实践等不编号的为空 */
  no: string;
  title: string;
  /** 单元要点（阅读要素、学习目标等） */
  goal: string;
  /** 建议用几周 */
  weeks: number;
  sort: number;
}
export interface CourseLesson {
  id: number;
  unit_id: number;
  kind: LessonKind;
  /** 课号，如 1、4、Part A；不编号为空 */
  no: string;
  title: string;
  /** 略读课文等标记 */
  optional: boolean;
  /** 作者 / 出处（古诗文） */
  author: string;
  /** 公版原文（古诗、文言）；现代课文留空 */
  content: string;
  /** 在课本里的起始页码，不知道为 null */
  page: number | null;
  sort: number;
}

export interface CoursePoint {
  id: number;
  unit_id: number;
  /** 所属课，0 表示整个单元的知识点 */
  lesson_id: number;
  kind: PointKind;
  title: string;
  /** 学习方法 / 要求，生成任务时作为任务内容 */
  detail: string;
  /** 条目：英语单词“apple|苹果”、句型、要背的句子等，排课时自动生成练习题 */
  items: string[];
  minutes: number;
  /** 1 基础 2 重点 3 拓展 */
  level: 1 | 2 | 3;
  sort: number;
}
/** 0 未学 1 已排课 2 已学 */
export type PointStatus = 0 | 1 | 2;
export interface PointProgress {
  point_id: number;
  status: PointStatus;
  task_id: number;
  plan_date: string;
  score: number | null;
}

export interface CourseUnitTree extends CourseUnit {
  lessons: CourseLesson[];
  points: CoursePoint[];
}
export interface CourseBookDetail extends CourseBook {
  units: CourseUnitTree[];
  editable: boolean;
}
/** editable：当前账号能不能改这本教材（管理员，或自己家导入的） */
export type CourseBookItem = CourseBook & { unit_count: number; point_count: number; editable: boolean };

/** 排课预览里的一条（还没入库） */
export interface PlanItem {
  point_id: number;
  book_id: number;
  subject: string;
  plan_date: string;
  title: string;
  content: string;
  minutes: number;
  weight: number;
  /** 所属单元 / 课，展示用 */
  unit_title: string;
  lesson_title: string;
  /** 会自动生成的练习题数 */
  question_count: number;
}
export interface PlanParams {
  child_id: number;
  week_start: string;
  /** 排几周 */
  weeks: number;
  /** 一周哪几天学：1~7（周一 ~ 周日） */
  weekdays: number[];
  /** 每科：用哪本教材、每天几个知识点（0 表示这科不排） */
  subjects: { book_id: number; per_day: number }[];
  /** 从哪个单元开始（为空从第一个没学完的知识点开始） */
  start_unit_ids?: Record<number, number>;
}

// ---------------------------------------------------------------- 教材内容
export const listBooks = (params: Record<string, any> = {}) => get<CourseBookItem[]>('course/book/list', params);
export const bookDetail = (id: number) => get<CourseBookDetail>('course/book/detail', { id });
export const saveBook = (data: Partial<CourseBook>) => post<{ id: number }>('course/book/save', data);
/** 整本删除（连同单元、课、知识点）：只能删自己能改的教材 */
export const removeBook = (id: number) => post('course/book/remove', { id });
/** 从自己家移除 / 恢复平台教材：平台教材是所有家庭共用的，家长不能删本体，只是自己家不再显示（listBooks({ hidden: 1 }) 查已移除的） */
export const hideBook = (id: number, hidden: boolean) => post('course/book/hide', { id, hidden });
export const saveUnit = (data: Partial<CourseUnit>) => post<{ id: number }>('course/unit/save', data);
export const removeUnit = (id: number) => post('course/unit/remove', { id });
export const saveLesson = (data: Partial<CourseLesson>) => post<{ id: number }>('course/lesson/save', data);
export const removeLesson = (id: number) => post('course/lesson/remove', { id });
export const savePoint = (data: Partial<CoursePoint>) => post<{ id: number }>('course/point/save', data);
export const removePoint = (id: number) => post('course/point/remove', { id });

/**
 * 从文件导入教材：文件（PDF 电子课本的目录 / Excel、CSV 表格）在浏览器里解析成下面的结构，确认后一次提交
 *   管理员导入的是平台教材；家长导入的只有自己家可见（owner_id），任何年级都可以导入，孩子的“我的课本”和排课里都能选
 */
export type ImportPoint = Pick<CoursePoint, 'kind' | 'title' | 'detail' | 'items' | 'minutes' | 'level'>;
export interface ImportLesson extends Pick<CourseLesson, 'kind' | 'no' | 'title' | 'optional' | 'author' | 'content' | 'page'> {
  /** 这一课在 PDF 里的第几页（从书签读到时才有），导入后自动成为电子课本的跳页标记 */
  pdf_page?: number;
  points: ImportPoint[];
}
export interface ImportUnit extends Pick<CourseUnit, 'no' | 'title' | 'goal' | 'weeks'> {
  pdf_page?: number;
  /** 目录上印的页码（只在解析时用来算 pdf_page） */
  page?: number;
  lessons: ImportLesson[];
  points: ImportPoint[];
}
export interface ImportBookData {
  /** 填了表示替换这本教材的全部内容（只能替换自己能改的） */
  id?: number;
  book: Pick<CourseBook, 'edition' | 'version' | 'subject' | 'grade' | 'term' | 'title' | 'cover'>;
  units: ImportUnit[];
}
/** marks：有 pdf_page 的单元 / 课对应的电子课本跳页标记（键同 BookFile.marks） */
export type ImportBookResult = { id: number; units: number; lessons: number; points: number; marks: Record<string, number>; file?: boolean };
export const importBook = (data: ImportBookData) => post<ImportBookResult>('course/book/import', data);
/**
 * 教材内容和电子课本一起导入（一个请求）：文件没传上去，教材内容也不会存，不会出现“只有数据、没有课本”的情况
 * 跳页标记直接写进电子课本，不用再调 saveBookFileSetting
 */
export const importBookWithFile = (data: ImportBookData, extra: { child_id: number; page_count: number; file: File }) => {
  const form = new FormData();
  form.append('payload', JSON.stringify(data));
  form.append('child_id', String(extra.child_id));
  form.append('page_count', String(extra.page_count));
  form.append('file', extra.file);
  return post<ImportBookResult>('course/book/import', form as any, { timeout: 0 });
};
/** 调整顺序：同一父级下按 ids 顺序重排 sort */
export const sortCourse = (type: 'unit' | 'lesson' | 'point', ids: number[]) => post('course/sort', { type, ids });

// ---------------------------------------------------------------- 进度与排课

/**
 * 家庭上传的电子课本（PDF）：家长把官方电子课本上传到自己家的空间，孩子在“我的课本”里直接翻整本书
 * 只有这个孩子的家长和孩子能看到，仅供家庭学习使用；同一家庭同一册只保留一份
 */
export interface BookFile {
  id: number;
  book_id: number;
  name: string;
  size: number;
  page_count: number;
  /** 页码对齐：课本上印的第 1 页是 PDF 的第 offset + 1 页（封面、目录占掉的页数） */
  offset: number;
  /** 家长标记的“这一课从 PDF 第几页开始”：键为 l<课 id> 或 u<单元 id> */
  marks: Record<string, number>;
  /** 文件地址；演示模式为 idb:<key>（存在浏览器本地） */
  url: string;
  created_by: number;
  created_on: number;
  /** 平台提供的电子课本（所有家庭共用）：家长不能删，可以上传自己的一份替换 */
  platform?: boolean;
}
export const bookFile = (book_id: number, child_id: number) => get<BookFile | null>('course/book/file', { book_id, child_id });
export const uploadBookFile = (data: { book_id: number; child_id: number; page_count: number; file: File }) => {
  const form = new FormData();
  Object.entries(data).forEach(([k, v]) => form.append(k, v instanceof File ? v : String(v)));
  return post<BookFile>('course/book/file/upload', form as any, { timeout: 0 });
};
/** 页码对齐（offset）、标记某一课的起始页（key + page，page 为 0 表示取消标记）或一次写入多个标记（marks，导入教材时用） */
export const saveBookFileSetting = (data: { book_id: number; child_id: number; offset?: number; key?: string; page?: number; marks?: Record<string, number> }) => post<BookFile>('course/book/file/setting', data);
export const removeBookFile = (book_id: number, child_id: number) => post('course/book/file/remove', { book_id, child_id });

/** 孩子在某本教材上的知识点进度 */
export const courseProgress = (child_id: number, book_id: number) => get<PointProgress[]>('course/progress', { child_id, book_id });
/** 孩子适合的教材（同年级的平台教材 + 自己家导入的任何年级的教材，上架）与每本的完成数，孩子端“我的课本”和排课默认值用 */
export const childBooks = (child_id: number) => get<(CourseBookItem & { done: number; planned: number })[]>('course/child/books', { child_id });
/** 自动排课预览：按顺序取每科还没学 / 没排的知识点，分到选中的日子里 */
export const planPreview = (data: PlanParams) => post<{ items: PlanItem[]; left: Record<number, number> }>('course/plan/preview', data);
/** 确认排课：生成主线任务（source=course，带 point_id），附带自动生成的练习题 */
export const planApply = (data: { child_id: number; items: PlanItem[] }) => post<{ added: number; questions: number }>('course/plan/apply', data);

// ---------------------------------------------------------------- 学习页 / 练习页
/** 学习页：这一课（或这个单元）的知识总结和注意事项。接大模型后按课本内容生成 */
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
export interface LessonGuide {
  summary: { kind: PointKind; title: string; text: string; items: string[] }[];
  /** 整课的提示（略读课文、古诗文），不属于某一个知识点 */
  tips: string[];
  /** 每个知识点自己的注意事项和知识关联 */
  points: { point_id: number; notes: string[]; links: PointLink[] }[];
}
export interface LessonTarget {
  child_id: number;
  unit_id: number;
  /** 0 表示单元页 */
  lesson_id: number;
}
export const lessonGuide = (p: LessonTarget) => get<LessonGuide>('course/lesson/guide', p);
/** 上一次练这一课的成绩 */
export interface LessonPracticeLast {
  score: number;
  stars: number;
  correct: number;
  total: number;
  created_on: number;
}
/**
 * 练习页的题目：按知识点条目、古诗原文、英语课文出题；text 是从电子课本里读出的这一课文字（有的话一起发过去，用来出朗读、造句题）
 * 用 POST 是因为 text 可能比较长
 */
export const lessonPractice = (p: LessonTarget & { text?: string; book_id?: number; from?: number; to?: number }) =>
  post<{ questions: import('./practice').Question[]; last: LessonPracticeLast | null; talk?: number }>('course/lesson/practice', p, { timeout: 60000 });
/** 交卷：后端复核判分，答错的进错题本；保留分数和星级（课本学习是传统学科，照常打分） */
export const submitLessonPractice = (p: LessonTarget & { minutes: number; answers: import('./practice').AnswerRecord[] }) =>
  post<LessonPracticeLast & { wrong_added: number }>('course/lesson/practice/submit', p);

// ---------------------------------------------------------------- 学习页内容：AI 异步整理
/**
 * 一课（或一个单元页）整理好的学习内容。由后端异步生成：
 *   取出这几页的文字（扫描版先 OCR）→ 大模型按学科整理成结构化内容 → 存起来，以后直接给
 *   语文：古诗 / 儿歌按行，文章按段；数学：题号、算式、分数、填空框按数学格式；英语：一句一句（同英语精读）
 * 目录页、封面、只有插图的页不整理（pageType 不是 content），这些页只看课本原页
 */
export type ContentBlock =
  | { t: 'heading'; text: string }
  | { t: 'poem'; title: string; author: string; lines: string[] }
  | { t: 'para'; text: string }
  | { t: 'sentence'; text: string; speaker: string; zh: string }
  | { t: 'math'; no: string; text: string; sub: boolean };
export type PageType = 'content' | 'toc' | 'credits' | 'illustration' | 'empty';
export interface LessonContent {
  subject: string;
  pageType: PageType;
  blocks: ContentBlock[];
  /** 课本注释：圈码 → 内容 */
  notes: Record<string, string>;
  /** 课本里的阅读提示、学习提示、课后练习要求（不放进学习页正文，挂在注意事项里） */
  tips?: string[];
  /** ai 大模型整理 / rules 规则整理（演示模式、或模型不可用时） */
  source: 'ai' | 'rules';
  built_on: number;
}
/**
 * 电子课本 AI 整理：按文件内容记，一页一页整理、存下来；同一份文件每一页只整理一次（不会重复调用大模型）
 *   家长点「AI 整理全书」（上传、重新对齐后也会自动开始）：浏览器读出每一页的文字交上去，后端排队整理
 *   一课的学习页 = 这一课的页拼起来；没整理好之前这一课只能看课本原页，没有学习页和练习页
 */
export type DocStatus = 'none' | 'organizing' | 'done' | 'partial';
export type DocPageStatus = 'queued' | 'running' | 'done' | 'failed';
export interface DocState {
  status: DocStatus;
  /** 交去整理的页数、整理好的、失败的 */
  total: number;
  done: number;
  failed: number;
  /** PDF 页码 → 状态（没交过的页不在里面） */
  pages: Record<string, DocPageStatus>;
  /** 有没有配置好可用的大模型（没有就不能整理） */
  model_ready: boolean;
  finished_on?: number;
  /** 这一次排进去几页（organize 返回） */
  queued?: number;
}
export interface OrganizePage {
  page: number;
  raw: { paras: string[]; notes: Record<string, string> };
  hint: { subject: string; lesson_kind: string; unit_title: string; title: string };
  /** 按规则整理的结果：目录 / 插图页直接用它，模型多次失败时也用它 */
  rules: LessonContent;
}
export const bookDoc = (p: { child_id: number; book_id: number }) => get<DocState>('course/book/doc', p);
export const organizeBook = (p: { child_id: number; book_id: number; pages: OrganizePage[] }) => post<DocState>('course/book/organize', p, { timeout: 120000 });
/** done 这一课的页都整理好了 / working 正在整理 / failed 有页整理失败 / none 还没整理 */
export type LessonContentStatus = 'none' | 'working' | 'done' | 'failed';
export const lessonContent = (p: { child_id: number; book_id: number; from: number; to: number }) =>
  get<{ status: LessonContentStatus; content: LessonContent | null; done?: number; total?: number }>('course/lesson/content', p);

// ---------------------------------------------------------------- 讲一讲：老师把一课备成一节白板课
/**
 * 讲稿：本课要点（这一课的知识库）+ 小节 → 步骤（讲解词会读出来，板书元素跟着出现，讲到关键处停下来提问）
 * 后端按电子课本的页码 / 课存下来，只备一次；情境图在后台画，画好后 url 才有
 */
export interface TalkEl {
  t:
    | 'text'
    | 'calc'
    | 'vertical'
    | 'bars'
    | 'numberline'
    | 'shape'
    | 'objects'
    | 'fraction'
    | 'grid'
    | 'chart'
    | 'clock'
    | 'money'
    | 'table'
    | 'flow'
    | 'poem'
    | 'chars'
    | 'en'
    | 'words'
    | 'phonics'
    | 'image';
  text?: string;
  size?: 'title' | 'big' | 'normal' | 'small';
  /** 荧光笔划出的词 / 圈出来的词 */
  mark?: string[];
  circle?: string[];
  /** calc：一步一行的算式；poem：诗句 */
  lines?: string[];
  title?: string;
  author?: string;
  dialog?: { speaker?: string; en: string; zh?: string }[];
  /** 竖式：两个整数，结果前端算（÷ 时 a 是被除数、b 是除数） */
  op?: '+' | '-' | '×' | '÷';
  a?: string;
  b?: string;
  /** 线段图：每条几份；braces 在第 bar 条的第 from 份到第 to 份下面画大括号 */
  bars?: { label: string; parts: number }[];
  braces?: { bar: number; from: number; to: number; text: string }[];
  unit?: string;
  axis?: { from: number; to: number; step: number };
  marks?: { at: number; text: string }[];
  jumps?: { from: number; to: number; text: string }[];
  /** 几何图形；分数图用 circle / bar */
  shape?: 'rect' | 'square' | 'triangle' | 'circle' | 'parallelogram' | 'trapezoid' | 'cuboid' | 'cube' | 'bar';
  labels?: Partial<Record<'w' | 'h' | 'r' | 'top' | 'd', string>>;
  groups?: { emoji: string; count: number }[];
  /** 分数图：平均分成 parts 份、涂 fill 份 */
  fracs?: { parts: number; fill: number }[];
  /** 方格图：涂左上角 fill_cols × fill_rows，或按行涂前 count 个 */
  grid?: { cols: number; rows: number; fill_cols: number; fill_rows: number; count: number };
  chart?: { kind: 'bar' | 'line'; title: string; labels: string[]; values: number[]; unit: string };
  /** 钟面 “8:30” */
  time?: string;
  money?: { value: string; count: number }[];
  /** 英语单词卡 */
  words?: { en: string; zh?: string; emoji?: string; ipa?: string }[];
  /** 自然拼读：字母组合、发音，例词放在 items */
  letters?: string;
  sound?: string;
  /** 生字：拼音由前端按词注音 */
  chars?: { char: string; word?: string }[];
  head?: string[];
  rows?: string[][];
  items?: string[];
  alt?: string;
  url?: string;
  /** 情境图：pending 正在画 / done 画好了 / none 没有能画图的模型 / failed 没画成 */
  status?: 'pending' | 'done' | 'none' | 'failed';
}
export interface TalkAsk {
  type: 'choice' | 'fill' | 'say';
  q: string;
  options?: string[];
  /** choice：正确选项原文；fill：可以接受的答案 */
  answer?: string[];
  explain?: string;
  /** say：参考说法 */
  sample?: string;
  lang?: 'zh' | 'en';
}
export interface TalkStep {
  say: string;
  show: TalkEl[];
  ask?: TalkAsk;
  /** 讲的是电子课本第几页（PDF 页码） */
  page?: number;
}
export interface Talk {
  subject: string;
  title: string;
  goal: string;
  points: { title: string; detail: string }[];
  mistakes: string[];
  sections: { title: string; steps: TalkStep[] }[];
  /** 配套作业题（作业页出题时排在前面） */
  homework: { type: 'choice' | 'judge' | 'fill'; stem: string; options?: string[]; answer: string[]; explain?: string }[];
  /** 星辰学院：小检查题库（每个要点两三道，答错换一道同类的） */
  checks?: TalkCheck[];
  /** 星辰学院：课后在家动手做 */
  tryit?: string;
  built_on: number;
}
/**
 * 小检查的一道题（星辰学院）
 *   choice：answer[0] 是正确选项原文；judge：right；order：items 是正确顺序（显示时打乱）；fill：answer 是可以接受的答案
 *   point：考的是第几个要点，答错时换同一个要点的另一道
 */
export interface TalkCheck {
  type: 'choice' | 'judge' | 'order' | 'fill';
  point: number;
  stem: string;
  options?: string[];
  answer?: string[];
  right?: boolean;
  items?: string[];
  explain?: string;
}
/** 汉字笔顺数据（hanzi-writer 的格式），一次最多 30 个字 */
export const hanziStrokes = (chars: string) => get<{ chars: Record<string, { strokes: string[]; medians: number[][][] }> }>('hanzi', { c: chars });
export interface TalkTarget extends LessonTarget {
  book_id: number;
  /** 这一课在电子课本里的页码，没有电子课本为 0 */
  from: number;
  to: number;
}
export type TalkStatus = 'none' | 'working' | 'done' | 'failed';
export interface TalkState {
  status: TalkStatus;
  talk: Talk | null;
  error: string;
  model_ready: boolean;
  can_draw: boolean;
}
export const lessonTalk = (p: TalkTarget) => getQuiet<TalkState>('course/lesson/talk', p);
/** 备课：第一次上这节课时调大模型，半分钟到两分钟；regen 重新备（爸爸妈妈） */
export const makeLessonTalk = (p: TalkTarget & { regen?: boolean }) => post<{ status: 'done'; talk: Talk }>('course/lesson/talk/make', p, { timeout: 60000 });
/** 上课时举手提问 */
export const askLessonTalk = (p: TalkTarget & { question: string; context: string }) => post<{ answer: string }>('course/lesson/talk/ask', p, { timeout: 60000 });
/** 讲一讲的讲稿从哪来：课本的一课，或者星辰学院的一颗星（key 变了就是换了一节课） */
export interface TalkSource {
  key: string;
  load: () => Promise<TalkState | null>;
  make: (regen?: boolean) => Promise<{ status: 'done'; talk: Talk }>;
  ask: (question: string, context: string) => Promise<{ answer: string }>;
}
export const courseTalkSource = (t: TalkTarget): TalkSource => ({
  key: 'course:' + JSON.stringify(t),
  load: () => lessonTalk(t),
  make: (regen) => makeLessonTalk(regen ? { ...t, regen } : t),
  ask: (question, context) => askLessonTalk({ ...t, question, context }),
});

// ---------------------------------------------------------------- 图画书故事课（孩子端演出来；本地生成、确认、导出，生产导入）

/** board：拆解后认为这一课更适合白板课，没写故事（孩子的课本里这一课用白板课讲） */
export type StoryStatus = 'none' | 'working' | 'done' | 'failed' | 'board';
export interface CourseStory {
  id: number;
  book_key: string;
  unit_title: string;
  /** 空 = 整个单元的故事 */
  lesson_title: string;
  title: string;
  /** 故事课脚本（JSON 字符串，格式同孩子端 PopLesson）；列表里不带 */
  script?: string;
  /** 还没有插图的场景（JSON 字符串 [{name, desc}]） */
  scenes?: string;
  /** 有没有拆解单（先拆课本再写故事；故事没写成也可能有） */
  has_outline?: boolean;
  /** 程序核对的结果：数学、每页有没有让孩子动手（JSON 字符串 StoryNote[]） */
  notes?: string;
  status: StoryStatus;
  error: string;
  confirmed: 0 | 1;
  model: string;
  modified_on: number;
  /** 取一课时给：这句话 → 提前合成好的声音地址（CosyVoice 3） */
  voice?: Record<string, string>;
  /** 后台列表给：声音合成到哪儿了 */
  voice_stat?: StoryVoiceStat;
}
/** 一课的声音：一共几句、合成好几句、在排队 / 正在合成、上次失败的原因 */
export interface StoryVoiceStat {
  total: number;
  ready: number;
  queued: boolean;
  working: boolean;
  error?: string;
}
/** 程序核对：fixed 程序已改正（答案序号标错了），check 要人核对（讲的话里算式不对、选项里没有正确答案、没写 calc、某页没有让孩子动手） */
export interface StoryNote {
  level: 'fixed' | 'check';
  text: string;
}
/** 拆解单：这一课教什么、教到多深、孩子容易错在哪（只记教什么，不抄课本原文和原题） */
export interface StoryOutline {
  summary: string;
  points: { name: string; level: string; teach: string; examples: string; mistakes: string }[];
  words: string[];
  figures: string[];
  exercises: { tests: string; level: string }[];
  issues: string[];
  /** 讲法：story 图画书故事 / board 白板课 */
  fit: 'story' | 'board';
  fit_why: string;
}
export interface StoryFile {
  format: string;
  version: number;
  book: { key: string; title: string; edition: string; subject: string; grade: number; term: number };
  stories: { unit_title: string; lesson_title: string; title: string; script: unknown }[];
  /** 提前合成好的声音：文件名 → MP3 的 base64 */
  voice?: Record<string, string>;
}
/** cosy_ready：这台电脑的本地语音服务装了 CosyVoice，能提前合成故事课的声音 */
export const storyList = (book_id: number) =>
  getQuiet<{ list: CourseStory[]; editable: boolean; model_ready: boolean; cosy_ready: boolean; batch?: { story: StoryBatch | null; voice: StoryBatch | null } }>('course/story/list', { book_id });
/** 一键生成故事 / 一键合成声音：后端另起命令行进程一课一课做，这里是进度 */
export interface StoryBatch {
  what: 'story' | 'voice';
  started: number;
  updated: number;
  total: number;
  done: number;
  skipped: number;
  failed: number;
  /** 正在做的课 */
  current: string;
  running: boolean;
  finished: boolean;
  stopped: boolean;
  error?: string;
  /** 最近的记录（哪一课写好了 / 没做成、为什么） */
  log: string[];
}
export const storyBatch = (book_id: number, what: 'story' | 'voice') => post<StoryBatch>('course/story/batch', { book_id, what });
export const storyBatchStop = (book_id: number, what: 'story' | 'voice') => post<{ ok: boolean }>('course/story/batch/stop', { book_id, what });
/** 把这一课排进声音合成队列（确认时会自动排） */
export const storyVoice = (id: number) => post<StoryVoiceStat>('course/story/voice', { id });
/** token：预览还没确认的稿子（后台 storyPreview 签的限时令牌）；管理员自己取不用 */
export const storyGet = (id: number, token = '') => get<CourseStory>('course/story/get', token ? { id, token } : { id });
/** 给还没确认的稿子签预览令牌（24 小时内有效），拼进孩子端预览地址 */
export const storyPreview = (id: number) => get<{ id: number; token: string; hours: number }>('course/story/preview', { id });
/** redo_outline：重新拆课本（默认沿用已有的拆解单，后台可能改过） */
/** force：拆解单说适合白板课也照样写故事 */
export const makeStory = (data: { book_id: number; unit_id: number; lesson_id: number; redo_outline?: boolean; force?: boolean }) => post<{ id: number }>('course/story/make', data);
/** outline 是 JSON 字符串 */
export const storyOutline = (id: number) => get<{ id: number; outline: string }>('course/story/outline', { id });
export const saveStoryOutline = (id: number, outline: StoryOutline) => post<{ id: number; outline: StoryOutline }>('course/story/outline/save', { id, outline: JSON.stringify(outline) });
export const saveStory = (data: { id: number; script?: string; confirmed?: boolean }) => post<CourseStory>('course/story/save', data);
/** 今天我学会了（learned）：现在的句子和每句最多几个字（一二年级 25、三四年级 35、五六年级 45） */
export const storyLearned = (id: number) => get<{ lines: string[]; max: number }>('course/story/learned', { id });
/** 只换今天我学会了（2～3 句），故事别的地方不动；上线的课自动排进声音队列 */
export const saveStoryLearned = (id: number, lines: string[]) => post<CourseStory>('course/story/learned/save', { id, lines });
/** 让大模型写今天我学会了（不存） */
// 大模型慢：后端最多约 4 分钟，默认 30 s 会先报超时、再点一次就是两份调用（架构师 12-25）；要小于 Nginx 的 300 s
export const draftStoryLearned = (id: number) => post<{ lines: string[] }>('course/story/learned/draft', { id }, { timeout: 270000 });
export const exportStories = (book_id: number) => get<StoryFile>('course/story/export', { book_id });
export const importStories = (book_id: number, file: StoryFile) => post<{ saved: number; skipped: number; unmatched: string[]; busy: string[]; voices: number; arts?: number; renamed?: string[] }>('course/story/import', { book_id, file });
