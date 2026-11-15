import { get, post } from '@/utils/request';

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
  status: 0 | 1;
  sort: number;
  created_on: number;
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
}
export type CourseBookItem = CourseBook & { unit_count: number; point_count: number };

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
export const removeBook = (id: number) => post('course/book/remove', { id });
export const saveUnit = (data: Partial<CourseUnit>) => post<{ id: number }>('course/unit/save', data);
export const removeUnit = (id: number) => post('course/unit/remove', { id });
export const saveLesson = (data: Partial<CourseLesson>) => post<{ id: number }>('course/lesson/save', data);
export const removeLesson = (id: number) => post('course/lesson/remove', { id });
export const savePoint = (data: Partial<CoursePoint>) => post<{ id: number }>('course/point/save', data);
export const removePoint = (id: number) => post('course/point/remove', { id });
/** 调整顺序：同一父级下按 ids 顺序重排 sort */
export const sortCourse = (type: 'unit' | 'lesson' | 'point', ids: number[]) => post('course/sort', { type, ids });

// ---------------------------------------------------------------- 进度与排课
/** 孩子在某本教材上的知识点进度 */
export const courseProgress = (child_id: number, book_id: number) => get<PointProgress[]>('course/progress', { child_id, book_id });
/** 孩子适合的教材（同年级、上架）与每本的完成数，孩子端“我的课本”和排课默认值用 */
export const childBooks = (child_id: number) => get<(CourseBookItem & { done: number; planned: number })[]>('course/child/books', { child_id });
/** 自动排课预览：按顺序取每科还没学 / 没排的知识点，分到选中的日子里 */
export const planPreview = (data: PlanParams) => post<{ items: PlanItem[]; left: Record<number, number> }>('course/plan/preview', data);
/** 确认排课：生成主线任务（source=course，带 point_id），附带自动生成的练习题 */
export const planApply = (data: { child_id: number; items: PlanItem[] }) => post<{ added: number; questions: number }>('course/plan/apply', data);
