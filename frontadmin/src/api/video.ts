import { get, post, type PageData } from '@/utils/request';
import { LLM } from './ai';
import type { AnswerRecord, Question, QuestionType } from './practice';

/**
 * 视频库：家长 / 管理员添加视频来源，孩子在视频库里观看，看完答题
 *
 * 两种来源（平台不抓取、不托管有版权的动画）：
 *   bilibili  B 站嵌入：保存 BV 号和分 P，用 B 站官方外链播放器播放；iframe 跨域，读不到播放进度，按打开时长估算
 *   upload    上传文件：家长自己拥有的视频（录的课、自制的动画等），存到服务器 / 对象存储，用 <video> 播放，进度准确
 *
 * 每个视频可以配：重点单词、重点句子（可带出现时间，点一下跳过去）、看完后的练习题（复用任务练习的题型）。
 * 观看时间受孩子的观看设置限制：每天最多看多久、连续看多久提醒休息眼睛。
 */
export type VideoSource = 'bilibili' | 'upload';

export interface VideoWord {
  word: string;
  meaning: string;
  emoji: string;
}
export interface VideoSentence {
  text: string;
  meaning: string;
  /** 在视频里出现的秒数，null 表示不定位 */
  at: number | null;
}

export interface Video {
  id: number;
  title: string;
  /** 封面 emoji；cover_url 有值时优先显示图片 */
  cover: string;
  cover_url: string;
  summary: string;
  subject: string;
  source: VideoSource;
  /** B 站：BV 号与分 P（从 1 开始） */
  bvid: string;
  page: number;
  /** 上传：文件地址、原始文件名、大小（字节） */
  file_url: string;
  file_name: string;
  file_size: number;
  /** 时长（秒）：上传文件自动读取，B 站需手动填写，用来判断看完没有 */
  duration: number;
  /** 合集：同一合集按集数排序 */
  series: string;
  episode: number;
  grade_min: number;
  grade_max: number;
  /** 看完（并答完题）第一次获得的积分 */
  points: number;
  words: VideoWord[];
  sentences: VideoSentence[];
  status: 0 | 1;
  view_count: number;
  created_on: number;
}

/** 列表项：管理端带题数；孩子端带自己的观看情况 */
export interface VideoItem extends Video {
  question_count: number;
  /** 看完过（达到时长的 80%，有题目时还要答完） */
  done?: boolean;
  /** 最近一次的播放位置（秒），只有上传的视频有 */
  position?: number;
  /** 累计观看秒数 */
  watched?: number;
  /** 最好的答题成绩，没答过为 null */
  best_score?: number | null;
}

/** 孩子的观看设置：0 表示不限制 */
export interface VideoSetting {
  child_id: number;
  /** 每天最多看几分钟 */
  daily_minutes: number;
  /** 连续看几分钟提醒休息 */
  rest_minutes: number;
  /** 休息多少秒（看看远处） */
  rest_seconds: number;
  /** 允许观看的来源 */
  sources: VideoSource[];
}

export interface VideoHall {
  list: VideoItem[];
  /** 今天已看的秒数与限制 */
  today: { seconds: number };
  setting: VideoSetting;
  stats: { done: number; total: number };
}

/** 孩子一天看一个视频的记录（同一天同一视频合并） */
export interface VideoWatch {
  id: number;
  child_id: number;
  child_name: string;
  video_id: number;
  video_title: string;
  subject: string;
  date: string;
  seconds: number;
  completed: boolean;
  /** 答题成绩，没答为 null */
  score: number | null;
  correct: number;
  total: number;
  points: number;
  modified_on: number;
}

export interface VideoFinishResult {
  points: number;
  first_time: boolean;
  correct: number;
  total: number;
  score: number;
  stars: number;
  wrong_added: number;
  new_badges: { name: string; icon: string }[];
}

// ---------------------------------------------------------------- 孩子端
export const videoHall = (child_id: number) => get<VideoHall>('video/hall', { child_id });
export const videoDetail = (id: number) => get<Video>('video/detail', { id });
export const videoQuestions = (id: number) => get<Question[]>('video/questions', { id });
/**
 * 上报观看：seconds 为这次新增的观看秒数（累加到今天），position 为播放位置，completed 为这次是否看完
 * 没有练习题的视频看完即算完成，第一次完成加积分
 */
export const videoWatch = (data: { video_id: number; child_id: number; seconds: number; position: number; completed: boolean }) =>
  post<{ today_seconds: number; points: number; new_badges: { name: string; icon: string }[] }>('video/watch', data);
/** 提交看完后的练习：后端复核判分，答错的题进错题本，第一次完成加积分 */
export const videoFinish = (data: { video_id: number; child_id: number; minutes: number; answers: AnswerRecord[] }) => post<VideoFinishResult>('video/finish', data);

// ---------------------------------------------------------------- 管理
export const listVideos = (params: Record<string, any>) => get<PageData<VideoItem>>('video/list', params);
export const addVideo = (data: Partial<Video>) => post('video/add', data);
export const editVideo = (data: Partial<Video>) => post('video/edit', data);
export const removeVideo = (id: number) => post('video/remove', { id });
/** 已有的合集名，新增时下拉选择 */
export const videoSeries = () => get<string[]>('video/series');
/** 上传视频文件（multipart，字段 file），返回可播放的地址 */
export const uploadVideoFile = (file: File, onProgress?: (percent: number) => void) => {
  const form = new FormData();
  form.append('file', file);
  return post<{ url: string; name: string; size: number }>('video/upload', form as any, {
    timeout: 0,
    onUploadProgress: (e) => e.total && onProgress?.(Math.round((e.loaded / e.total) * 100)),
  });
};
export const saveVideoQuestions = (id: number, questions: Partial<Question>[]) => post<{ saved: number }>('video/questions/save', { id, questions });
/** AI 按视频的重点单词和句子出题，只返回预览 */
export const generateVideoQuestions = (data: { id: number; types: QuestionType[]; count: number }) => post<{ questions: Question[] }>('video/questions/generate', data, LLM);
export const listVideoWatches = (params: Record<string, any>) => get<PageData<VideoWatch>>('video/watches', params);
export const getVideoSetting = (child_id: number) => get<VideoSetting>('video/setting', { child_id });
export const saveVideoSetting = (data: VideoSetting) => post('video/setting/save', data);
