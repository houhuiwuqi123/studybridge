import { get, post } from '@/utils/request';
import { LLM } from './ai';
import type { StoryItem } from './story';
import type { VideoItem } from './video';

/**
 * 内容自动化：故事馆、视频库尽量不用人管
 *   故事 —— 按“哪个时代、哪边故事少”自动挑题，AI 写成带分段和思考题的故事，自动放到时间长河和地图上
 *   视频 —— 家长订阅 B 站合集 / UP 主，有新视频就自动加进来：读字幕提取重点单词句子，自动出题
 * 由后端定时任务执行（每天一次）；页面上也可以“立即运行一次”。每次运行都留一条记录
 *
 * 上架方式：auto 自动上架（AI 自查通过的直接给孩子看）/ review 先放进“待审核”，家长看一眼再上架
 */
export type AutoPublish = 'auto' | 'review';
export interface AutoRun {
  id: number;
  at: number;
  /** schedule 定时 / manual 手动 */
  by: 'schedule' | 'manual';
  added: number;
  /** 这一次的说明，如“补了 3 篇：秦汉 2、隋唐 1” */
  note: string;
}

// ---------------------------------------------------------------- 故事
export interface StoryAutoSetting {
  enabled: boolean;
  /** 每周新增几篇 */
  per_week: number;
  /** 优先补故事少的时代和地区，让中外两边、每个时代都有故事 */
  fill_gaps: boolean;
  /** 按孩子的兴趣挑主题 */
  by_interest: boolean;
  /** 想要的故事类型（空 = 都可以） */
  categories: string[];
  publish: AutoPublish;
}
export interface StoryAutoState {
  setting: StoryAutoSetting;
  runs: AutoRun[];
  /** 待审核的故事数 */
  pending: number;
  /** 下次定时运行的时间 */
  next_at: number;
  /** 正在后台写故事：写到第几篇 */
  running?: { busy: boolean; done: number; total: number };
}
export const storyAuto = () => get<StoryAutoState>('story/auto');
export const saveStoryAuto = (setting: StoryAutoSetting) => post('story/auto/save', setting);
export const runStoryAuto = (count?: number) => post<{ added: StoryItem[]; run: AutoRun }>('story/auto/run', { count }, LLM);
/** 待审核的一键上架 */
export const publishStories = (ids: number[]) => post<{ count: number }>('story/publish', { ids });

// ---------------------------------------------------------------- 视频
export interface VideoSourceSub {
  id: number;
  /** B 站合集 / UP 主空间 / 收藏夹的链接 */
  url: string;
  name: string;
  subject: string;
  grade_min: number;
  grade_max: number;
  enabled: boolean;
  /** 已经收进来几集 */
  count: number;
  last_at: number;
}
export interface VideoAutoSetting {
  enabled: boolean;
  /** 读字幕提取重点单词和句子 */
  extract: boolean;
  /** 自动出题 */
  questions: boolean;
  publish: AutoPublish;
}
export interface VideoAutoState {
  setting: VideoAutoSetting;
  sources: VideoSourceSub[];
  runs: AutoRun[];
  /** 还没有题的视频数 */
  no_questions: number;
  pending: number;
  next_at: number;
}
export const videoAuto = () => get<VideoAutoState>('video/auto');
export const saveVideoAuto = (setting: VideoAutoSetting) => post('video/auto/save', setting);
export const saveVideoSource = (data: Partial<VideoSourceSub>) => post<{ id: number }>('video/source/save', data);
export const removeVideoSource = (id: number) => post('video/source/remove', { id });
export const runVideoAuto = (source_id?: number) => post<{ added: VideoItem[]; run: AutoRun }>('video/auto/run', { source_id }, LLM);
/** 给所有还没有题的视频自动出题 */
export const fillVideoQuestions = () => post<{ count: number }>('video/questions/fill', {}, LLM);
export const publishVideos = (ids: number[]) => post<{ count: number }>('video/publish', { ids });
