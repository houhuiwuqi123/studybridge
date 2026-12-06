import { get, post, type PageData } from '@/utils/request';
import type { StoryRead } from './story';
import type { VideoWatch } from './video';
import { LLM } from './ai';
import type { Question } from './practice';

/**
 * Study Bridges 业务接口（业务库 studybridges）
 * 日期统一使用 YYYY-MM-DD 字符串，时间戳为 Unix 秒
 */

// ================================================================ 家庭成员
export interface Child {
  id: number;
  name: string;
  nickname: string;
  /** emoji 头像 */
  avatar: string;
  gender: 0 | 1 | 2;
  /** 年级 1~9 */
  grade: number;
  school: string;
  birthday: string;
  /** 兴趣标签，学习助手与兴趣盲盒会参考 */
  interests: string[];
  parents: { id: number; name: string; relation: string }[];
  /** 绑定的登录账号（后台 sys_user，角色为孩子），0 为未开通 */
  sys_user_id: number;
  username?: string;
  status: number;
  points: number;
  streak: number;
  max_streak: number;
  badge_count: number;
  created_on: number;
}
export interface Parent {
  id: number;
  name: string;
  phone: string;
  relation: string;
  children: { id: number; name: string }[];
  sys_user_id: number;
  username?: string;
  /** 每日反馈提醒时间 HH:mm，空为不提醒 */
  remind_at: string;
  status: number;
  created_on: number;
}
/** guest：孩子端的体验账号（没有家长） */
export type ChildOption = Pick<Child, 'id' | 'name' | 'nickname' | 'avatar' | 'grade' | 'interests'> & { guest?: boolean };

export const childOptions = () => get<ChildOption[]>('family/child/options');
export const listChild = (params: Record<string, any>) => get<PageData<Child>>('family/child/list', params);
export const addChild = (data: Record<string, any>) => post('family/child/add', data);
export const editChild = (data: Record<string, any>) => post('family/child/edit', data);
export const removeChild = (ids: number[]) => post('family/child/remove', { ids });
export const listParent = (params: Record<string, any>) => get<PageData<Parent>>('family/parent/list', params);
export const addParent = (data: Record<string, any>) => post('family/parent/add', data);
export const editParent = (data: Record<string, any>) => post('family/parent/edit', data);
export const removeParent = (ids: number[]) => post('family/parent/remove', { ids });

// ================================================================ 任务
/** status：0 待开始 1 进行中 2 已完成 3 已跳过 */
export interface Task {
  id: number;
  child_id: number;
  child_name: string;
  track: 'main' | 'side';
  /** 主线为学科（chinese / math / english），支线为兴趣类别（ai / history / art …） */
  subject: string;
  title: string;
  content: string;
  /** 建议时长（分钟），主线微知识点为 10~15 */
  minutes: number;
  /** 权重 1~5，影响成长值与排序 */
  weight: number;
  points: number;
  /** 所属周的周一 */
  week_start: string;
  plan_date: string;
  /** manual 手动 / outline 大纲拆解 / blindbox 兴趣盲盒 / wish 愿望清单 / course 课程库排课 */
  source: 'manual' | 'outline' | 'blindbox' | 'wish' | 'course';
  /** 课程库排课生成的任务对应的知识点，及其类型和所属单元（英语“课文精读”任务直接跳到精读页） */
  point_id?: number;
  point_kind?: string;
  unit_id?: number;
  status: 0 | 1 | 2 | 3;
  sort: number;
  /** 练习题数量，大于 0 时孩子在学习空间直接答题，答完自动打卡 */
  question_count: number;
  /** 练习得分 0~100，未练习为 null */
  score: number | null;
  done_on: number;
  created_on: number;
}
export interface SplitItem {
  title: string;
  content: string;
  minutes: number;
  weight: number;
  plan_date: string;
  /** 拆解时一并生成的练习题 */
  questions?: Question[];
}
export const listTask = (params: Record<string, any>) => get<PageData<Task>>('task/list', params);
export const addTask = (data: Record<string, any>) => post('task/add', data);
export const editTask = (data: Record<string, any>) => post('task/edit', data);
export const removeTask = (ids: number[]) => post('task/remove', { ids });
export const setTaskStatus = (id: number, status: Task['status']) => post('task/status', { id, status });
/** AI 按周拆解大纲为 10~15 分钟的微知识点（只返回预览，不入库） */
export const splitOutline = (data: {
  subject: string;
  grade: number;
  week_start: string;
  outline: string;
  minutes_min: number;
  minutes_max: number;
  /** 为每个知识点生成 3~5 道练习题 */
  gen_questions: boolean;
}) =>
  post<{ items: SplitItem[] }>('task/split', data, LLM);
/** 批量保存（大纲拆解结果可同时下发给多个孩子） */
export const batchAddTask = (data: { child_ids: number[]; track: Task['track']; subject: string; week_start: string; items: SplitItem[] }) =>
  post<{ added: number }>('task/batchAdd', data);
export const todayTasks = (child_id: number) => get<{ date: string; main: Task[]; side: Task[] }>('task/today', { child_id });

// ---------------------------------------------------------------- 支线：兴趣盲盒
export interface BoxItem {
  id: number;
  category: string;
  title: string;
  content: string;
  minutes: number;
  /** 1 简单 2 适中 3 挑战 */
  difficulty: 1 | 2 | 3;
  points: number;
  /** 适合年级范围 */
  grade_min: number;
  grade_max: number;
  status: number;
  draw_count: number;
  created_on: number;
}
export const listBox = (params: Record<string, any>) => get<PageData<BoxItem>>('side/box/list', params);
export const addBox = (data: Record<string, any>) => post('side/box/add', data);
export const editBox = (data: Record<string, any>) => post('side/box/edit', data);
export const removeBox = (ids: number[]) => post('side/box/remove', { ids });
/** 抽取盲盒：按孩子的兴趣与年级随机，生成当天的支线任务 */
export const drawBox = (child_id: number, category?: string) => post<{ item: BoxItem; task: Task }>('side/box/draw', { child_id, category });

// ---------------------------------------------------------------- 支线：愿望清单
/** status：0 待审核 1 已通过（已生成任务） 2 已完成 3 未通过 */
export interface Wish {
  id: number;
  child_id: number;
  child_name: string;
  category: string;
  title: string;
  reason: string;
  status: 0 | 1 | 2 | 3;
  points: number;
  /** 家长回复 */
  reply: string;
  task_id: number;
  created_on: number;
  audited_on: number;
}
export const listWish = (params: Record<string, any>) => get<PageData<Wish>>('side/wish/list', params);
export const addWish = (data: { child_id: number; category: string; title: string; reason: string }) => post('side/wish/add', data);
export const auditWish = (data: { id: number; status: 1 | 3; points: number; reply: string; plan_date: string; minutes: number }) =>
  post('side/wish/audit', data);

// ================================================================ 进度与打卡
export interface Checkin {
  id: number;
  child_id: number;
  child_name: string;
  task_id: number;
  task_title: string;
  track: Task['track'];
  subject: string;
  date: string;
  minutes: number;
  /** 心情 1~5 */
  mood: number;
  note: string;
  points: number;
  /** 练习得分 0~100，直接打卡（没有练习）为 null */
  score: number | null;
  /** 练习答对 / 总题数 */
  correct: number;
  total: number;
  created_on: number;
}
export interface Badge {
  id: number;
  name: string;
  /** emoji */
  icon: string;
  description: string;
  /** streak 连续打卡天数 / tasks 累计完成任务 / subject 某学科完成数 / side 支线完成数 / points 累计积分 / perfect 练习全对次数 / mastered 掌握错题数 / manual 家长手动颁发 */
  rule: 'streak' | 'tasks' | 'subject' | 'side' | 'points' | 'perfect' | 'mastered' | 'manual';
  subject: string;
  threshold: number;
  /** 获得时额外奖励的积分 */
  points: number;
  /** 1 铜 2 银 3 金 */
  level: 1 | 2 | 3;
  status: number;
  awarded_count: number;
  created_on: number;
}
export interface ChildBadge {
  id: number;
  badge_id: number;
  child_id: number;
  child_name: string;
  name: string;
  icon: string;
  level: Badge['level'];
  description: string;
  reason: string;
  awarded_on: number;
}
export interface CheckinResult {
  points: number;
  streak: number;
  /** 本次打卡新获得的勋章 */
  new_badges: ChildBadge[];
  /** 今天的任务是否全部完成 */
  all_done: boolean;
}
export interface Board {
  child: ChildOption & { points: number; streak: number; max_streak: number; badge_count: number };
  today: { done: number; total: number; minutes: number };
  /** 近 7 天，含今天 */
  week: { date: string; main_done: number; side_done: number; total: number; minutes: number }[];
  subjects: { subject: string; track: Task['track']; done: number; total: number }[];
  badges_recent: ChildBadge[];
  /** 距离下一枚勋章最近的进度 */
  next_badges: { badge: Badge; current: number }[];
}

export const checkin = (data: { task_id: number; minutes: number; mood: number; note: string }) => post<CheckinResult>('progress/checkin', data);
export const listCheckin = (params: Record<string, any>) => get<PageData<Checkin>>('progress/list', params);
export const checkinCalendar = (child_id: number, month: string) =>
  get<{ days: { date: string; done: number; total: number; minutes: number }[] }>('progress/calendar', { child_id, month });
export const growthBoard = (child_id: number) => get<Board>('progress/board', { child_id });

export const listBadge = (params: Record<string, any>) => get<PageData<Badge>>('badge/list', params);
export const addBadge = (data: Record<string, any>) => post('badge/add', data);
export const editBadge = (data: Record<string, any>) => post('badge/edit', data);
export const removeBadge = (ids: number[]) => post('badge/remove', { ids });
export const awardBadge = (data: { badge_id: number; child_ids: number[]; reason: string }) => post<{ awarded: number }>('badge/award', data);
/** 孩子的勋章墙：全部勋章及获得情况、进度 */
export const childBadges = (child_id: number) =>
  get<{ list: (Badge & { earned_on: number; current: number; reason: string })[] }>('badge/child', { child_id });

// ================================================================ 亲子反馈
export interface DailyFeedback {
  date: string;
  child_id: number;
  done: number;
  total: number;
  minutes: number;
  points: number;
  /** 当天练习正确率 0~100，没有练习为 null */
  accuracy: number | null;
  /** 当天新增错题 */
  wrong_added: number;
  /** 当天平均心情，0 为无打卡 */
  mood: number;
  tasks: Task[];
  checkins: Checkin[];
  /** 当天读过的故事（含“说一说”里的想法） */
  stories: StoryRead[];
  /** 当天看的视频 */
  videos?: VideoWatch[];
  comment: string;
  liked: boolean;
  parent_name: string;
  commented_on: number;
}
/** status：0 生成中 1 已生成 2 家长已阅 */
export interface WeeklyReport {
  id: number;
  child_id: number;
  child_name: string;
  week_start: string;
  week_end: string;
  stats: { done: number; total: number; minutes: number; streak: number; points: number; badges: number; accuracy: number | null; wrong_pending: number };
  subjects: { subject: string; track: Task['track']; done: number; total: number }[];
  /** AI 总结，Markdown */
  summary: string;
  highlights: string[];
  suggestions: string[];
  guidance: string;
  status: 0 | 1 | 2;
  created_on: number;
}
export const dailyFeedback = (child_id: number, date: string) => get<DailyFeedback>('feedback/daily', { child_id, date });
export const commentDaily = (data: { child_id: number; date: string; comment: string; liked: boolean }) => post('feedback/comment', data);
export const listWeekly = (params: Record<string, any>) => get<PageData<WeeklyReport>>('feedback/weekly/list', params);
export const generateWeekly = (child_id: number, week_start: string) => post<WeeklyReport>('feedback/weekly/generate', { child_id, week_start }, LLM);
export const saveGuidance = (id: number, guidance: string) => post('feedback/weekly/guidance', { id, guidance });

export type { PageData };
