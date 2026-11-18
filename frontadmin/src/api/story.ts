import { get, post, type PageData } from '@/utils/request';
import { LLM } from './ai';

/**
 * 故事馆：山海经、神话传说、历史故事、成语故事、寓言故事，按“中国 / 世界”两条线排在同一条时间轴上
 *
 * 时间轴（utils/story.ts 的 STORY_ERAS）按时期分段，每个时期并列中国和世界当时的样子；
 * 每篇故事标明 region（中国 / 世界）、era（时期）和大致年份，神话传说放在最前面的“神话时代”。
 *
 * 一篇故事分成若干段（卡片），段落后面可以带一个思考题：
 *   predict 预测：读到一半猜后面会怎样，下一段揭晓（answer 为真实结果的下标）
 *   why     因果：为什么会这样
 *   logic   推理：用道理想一想、换个情况还成立吗
 *   open    开放讨论：没有标准答案，孩子说出想法后由 学习助手回应（ai_hint 告诉 AI 回应时要强调什么）
 */
export type StoryCategory = 'shanhai' | 'myth' | 'history' | 'idiom' | 'fable';
export type StoryRegion = 'cn' | 'world';
/** 时期：神话时代 → 近现代，见 STORY_ERAS */
/** 地图上的位置：地点名 + 经纬度（神话或无确切地点时为 null），以及可选的行程路线（经度, 纬度） */
export interface GeoInfo {
  place: string;
  lon: number | null;
  lat: number | null;
  route: [number, number][];
}
export type StoryEra = 'legend' | 'early' | 'axial' | 'empire' | 'division' | 'tang' | 'song' | 'ming' | 'modern';
export type StoryQuestionKind = 'predict' | 'why' | 'logic' | 'open';

export interface StoryQuestion {
  kind: StoryQuestionKind;
  prompt: string;
  /** 开放讨论为空 */
  options: string[];
  /** 正确 / 真实结果的下标，开放讨论为 -1 */
  answer: number;
  /** 答完后展示的讲解 */
  explain: string;
  /** 开放讨论：给 AI 的回应要点（孩子看不到），如安全提醒 */
  ai_hint: string;
}

export interface StorySegment {
  /** 场景插图（emoji，后续可换成图片地址） */
  emoji: string;
  text: string;
  question: StoryQuestion | null;
}

/** 异兽图鉴卡片：读完故事解锁 */
export interface Creature {
  name: string;
  emoji: string;
  /** 一句话特征 */
  trait: string;
  desc: string;
}

export interface Story extends GeoInfo {
  id: number;
  category: StoryCategory;
  region: StoryRegion;
  era: StoryEra;
  /** 大致年份，公元前为负数；神话传说为 null。同一时期内按它排序 */
  year: number | null;
  /** 展示用的时间，如“东汉 · 公元 132 年”“战国 · 出自《韩非子》” */
  year_label: string;
  title: string;
  /** 封面 emoji */
  cover: string;
  summary: string;
  /** 出处，如《山海经·北山经》 */
  source: string;
  grade_min: number;
  grade_max: number;
  minutes: number;
  /** 第一次读完获得的积分 */
  points: number;
  tags: string[];
  segments: StorySegment[];
  creature: Creature | null;
  status: 0 | 1;
  read_count: number;
  created_on: number;
}

/** 列表项（不含正文） */
export type StoryItem = Omit<Story, 'segments'> & { segment_count: number; question_count: number; read?: boolean; read_on?: number };

/** 孩子读过一次故事的记录 */
export interface StoryRead {
  id: number;
  child_id: number;
  child_name: string;
  story_id: number;
  story_title: string;
  category: StoryCategory;
  /** 有标准答案的题（因果 / 推理）答对数 */
  correct: number;
  total: number;
  /** 预测题猜中数 */
  predicted: number;
  /** 开放讨论：题目、孩子的想法、学习助手的回应 */
  thoughts: { prompt: string; answer: string; reply: string }[];
  minutes: number;
  points: number;
  created_on: number;
}

/** 历史长河里的大事（不是故事）：和故事一起按年份排进时间线 */
export interface HistoryEvent extends GeoInfo {
  id: number;
  region: StoryRegion;
  era: StoryEra;
  year: number | null;
  year_label: string;
  emoji: string;
  title: string;
  /** 一句话介绍 */
  desc: string;
  status: 0 | 1;
  created_on: number;
}

export interface StoryHall {
  list: StoryItem[];
  /** 今日推荐：适合年级、还没读过的 */
  today: StoryItem | null;
  /** 时间线上的历史大事（只含上架的） */
  events: HistoryEvent[];
  stats: { read: number; total: number; creatures: number; creature_total: number };
}

export interface CreatureCard extends Creature {
  story_id: number;
  story_title: string;
  unlocked: boolean;
  unlocked_on: number;
}

export interface StoryFinishResult {
  /** 第一次读完才有积分 */
  points: number;
  first_time: boolean;
  correct: number;
  total: number;
  creature: Creature | null;
  new_badges: { name: string; icon: string }[];
}

// ---------------------------------------------------------------- 孩子端
export const storyHall = (child_id: number) => get<StoryHall>('story/hall', { child_id });
export const storyDetail = (id: number) => get<Story>('story/detail', { id });
export const storyCreatures = (child_id: number) => get<CreatureCard[]>('story/creatures', { child_id });
/** 开放讨论：把孩子的想法发给 学习助手，返回鼓励式回应与追问 */
export const storyDiscuss = (data: { story_id: number; child_id: number; prompt: string; answer: string }) => post<{ reply: string }>('story/discuss', data, LLM);
/** 读完一篇：记录答题与想法，第一次读完加积分、解锁图鉴、检查勋章 */
export const storyFinish = (data: {
  story_id: number;
  child_id: number;
  minutes: number;
  answers: { segment: number; choice: number; correct: boolean }[];
  thoughts: { prompt: string; answer: string; reply: string }[];
}) => post<StoryFinishResult>('story/finish', data);

// ---------------------------------------------------------------- 管理
export const listStories = (params: Record<string, any>) => get<PageData<StoryItem>>('story/list', params);
export const addStory = (data: Partial<Story>) => post('story/add', data);
export const editStory = (data: Partial<Story>) => post('story/edit', data);
export const removeStory = (id: number) => post('story/remove', { id });
/** AI 按主题写一篇故事草稿（分段 + 思考题），返回预览，确认后再保存 */
export const generateStory = (data: { topic: string; category: StoryCategory; grade: number; region?: StoryRegion; era?: StoryEra }) => post<Partial<Story>>('story/generate', data, LLM);
export const listStoryReads = (params: Record<string, any>) => get<PageData<StoryRead>>('story/reads', params);
export const listHistoryEvents = (params: Record<string, any>) => get<PageData<HistoryEvent>>('story/event/list', params);
export const addHistoryEvent = (data: Partial<HistoryEvent>) => post('story/event/add', data);
export const editHistoryEvent = (data: Partial<HistoryEvent>) => post('story/event/edit', data);
export const removeHistoryEvent = (id: number) => post('story/event/remove', { id });
