import { get, post, type PageData } from '@/utils/request';

export interface Option {
  value: string;
  label: string;
}

/** 调用大模型，放宽超时 */
export const LLM = { timeout: 180000 };

// ---------------------------------------------------------------- 模型管理
export interface AiProvider {
  id: number;
  name: string;
  vendor: string;
  base_url: string;
  /** 掩码 */
  api_key: string;
  model: string;
  max_tokens: number;
  is_default: number;
  status: number;
  remark: string;
  call_count: number;
  fail_count: number;
  last_used_on: number;
  last_error: string;
  created_on: number;
}
export interface AiVendor extends Option {
  base_url: string;
  model: string;
  /** 模型名示例（厂商没有默认模型时） */
  hint?: string;
}
export const listAi = () => get<{ list: AiProvider[]; vendors: AiVendor[] }>('ai/model/list');
export const addAi = (data: Record<string, any>) => post('ai/model/add', data);
export const editAi = (data: Record<string, any>) => post('ai/model/edit', data);
export const removeAi = (id: number) => post('ai/model/remove', { id });
export const defaultAi = (id: number) => post('ai/model/default', { id });
export const testAi = (id: number) => post<{ reply: string; ms: number }>('ai/model/test', { id }, LLM);

// ---------------------------------------------------------------- 调用日志
export interface AiLogRow {
  id: number;
  provider_id: number;
  provider_name: string;
  model: string;
  scene: string;
  scene_name: string;
  admin_id: number;
  ok: number;
  error: string;
  input_tokens: number;
  output_tokens: number;
  duration_ms: number;
  created_on: number;
}
export interface AiLogDetail extends AiLogRow {
  request: string;
  response: string;
}
export interface LogSum {
  calls: number;
  fails: number;
  input_tokens: number;
  output_tokens: number;
  avg_ms: number;
}
export const listLogs = (params: Record<string, any>) => get<PageData<AiLogRow> & { scenes: Option[] }>('ai/log/list', params);
export const logDetail = (id: number) => get<AiLogDetail>('ai/log/detail', { id });
export const logStats = (params: Record<string, any>) =>
  get<{
    total: LogSum;
    by_scene: (LogSum & { scene: string; scene_name: string })[];
    by_model: (LogSum & { provider_id: number; model: string; provider_name: string })[];
  }>('ai/log/stats', params);

// ---------------------------------------------------------------- AI 导师
/** 导师形象：preset 为内置卡通形象 key（owl / robot / panda / fox），custom 时使用 avatar_url */
export interface TutorConfig {
  name: string;
  avatar: string;
  avatar_url: string;
  /** 欢迎语（打开对话框时朗读） */
  greeting: string;
  /** 0 为默认模型 */
  provider_id: number;
  /** 系统提示词，可用变量 {{child_name}} {{grade}} {{tutor_name}} {{today_tasks}} {{interests}} */
  system_prompt: string;
  /** 回复字数上限，保证孩子能听完 */
  max_chars: number;
  /** 语音朗读 */
  tts_enabled: boolean;
  tts_voice: string;
  tts_rate: number;
  tts_pitch: number;
  /** 回答完成后附带一个引导探索的问题 */
  follow_up: boolean;
  /** 禁止话题，每行一个 */
  blocked_topics: string;
  /** 页面右下角常驻（关闭后只在学习空间显示） */
  floating: boolean;
}
export const getTutorConfig = () => get<TutorConfig>('ai/tutor/config');
export const saveTutorConfig = (data: TutorConfig) => post('ai/tutor/save', data);

export interface TutorReply {
  reply: string;
  /** 引导探索的线索 */
  follow_up: string;
  /** 成就动效：star 小星星 / confetti 彩带 / none */
  effect: 'star' | 'confetti' | 'none';
  /** 本次回复奖励的积分（如答对问题） */
  points: number;
}
export const tutorChat = (data: { child_id: number; text: string; history: { role: 'user' | 'assistant'; text: string }[] }) =>
  post<TutorReply>('ai/tutor/chat', data, LLM);
/** 用当前配置（含未保存的提示词）试聊 */
export const tutorPreview = (data: { config: TutorConfig; text: string }) => post<TutorReply & { system: string; ms: number }>('ai/tutor/preview', data, LLM);

export type { PageData };
