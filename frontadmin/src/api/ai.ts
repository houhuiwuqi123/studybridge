import { get, getQuiet, post, type PageData } from '@/utils/request';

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
  /** 推荐的模型（下拉框的默认选项；“读取可用模型”会从厂商接口读真实列表） */
  models?: string[];
}
export const listAi = () => get<{ list: AiProvider[]; vendors: AiVendor[] }>('ai/model/list');
export const addAi = (data: Record<string, any>) => post('ai/model/add', data);
export const editAi = (data: Record<string, any>) => post('ai/model/edit', data);
export const removeAi = (id: number) => post('ai/model/remove', { id });
export const defaultAi = (id: number) => post('ai/model/default', { id });
/** 读这个 API Key 能用的模型（编辑时 api_key 留空用已存的） */
export const listAiModels = (data: { id?: number; vendor: string; base_url: string; api_key: string }) => post<{ value: string; label: string }[]>('ai/model/models', data, LLM);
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

// ---------------------------------------------------------------- 学习助手
/** 学习助手形象：preset 为内置卡通形象 key（owl / robot / panda / fox / cat / rabbit / dino），custom 时使用 avatar_url */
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
  /** 动作音效（戳一戳、喂食、落地等的小声音） */
  sfx_enabled: boolean;
  /** 音效音量 0~1 */
  sfx_volume: number;
  /** 互动时把气泡里的话说出来（需要打开语音朗读） */
  speak_bubbles: boolean;
  /** 回答完成后附带一个引导探索的问题 */
  follow_up: boolean;
  /** 禁止话题，每行一个 */
  blocked_topics: string;
  /** 页面右下角常驻（关闭后只在学习空间显示） */
  floating: boolean;
  /** 主动做动作、冒气泡（调皮可爱 / 严师督促，随学习进度自动切换） */
  antics: boolean;
  /** 督促的严格程度：0 温和 / 1 适中 / 2 严格，影响多晚、多久不动开始督促以及督促的频率 */
  strictness: 0 | 1 | 2;
  /** 孩子端立体书用讲座模式（书自己讲、替孩子做）；默认关，孩子的书上没有这个开关（2026-12-21） */
  lecture_mode?: boolean;
}
/** 每个孩子有自己的学习助手（形象、名字、声音、督促程度都可以不一样）；没设置过的孩子用默认设置 */
export const getTutorConfig = (child_id: number) => get<TutorConfig>('ai/tutor/config', { child_id });
/** all 为 true 时同时用到这个家里的所有孩子 */
export const saveTutorConfig = (child_id: number, config: TutorConfig, all = false) => post('ai/tutor/save', { child_id, config, all });

/** 学习助手的养成状态（饱食 / 心情 / 成长 / 零食 / 装扮）：浏览器本地为主，后台同步一份；updated 是最后一次改动的毫秒时间，两边谁新用谁 */
export const getTutorPet = (child_id: number) => getQuiet<{ state: import('@/utils/pet').PetState | null; updated: number }>('ai/tutor/pet', { child_id });
export const saveTutorPet = (child_id: number, state: import('@/utils/pet').PetState, updated: number) =>
  post<{ applied: boolean; state?: import('@/utils/pet').PetState; updated: number }>('ai/tutor/pet/save', { child_id, state, updated }, { quiet: true } as any);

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
export const tutorPreview = (data: { config: TutorConfig; text: string; child_id?: number }) => post<TutorReply & { system: string; ms: number }>('ai/tutor/preview', data, LLM);

export type { PageData };
