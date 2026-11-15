import { get, post } from '@/utils/request';

export interface AssistantChat {
  id: number;
  title: string;
  /** 0 为跟随默认模型 */
  provider_id: number;
  allow_write: number;
  message_count: number;
  created_on: number;
  modified_on: number;
}
export interface AssistantModel {
  id: number;
  name: string;
  vendor: string;
  model: string;
  is_default: number;
}
export interface AssistantTool {
  name: string;
  description: string;
  write: boolean;
  perms: string;
}
/** role：user 提问 / assistant 回复 / tool 工具结果 / notice 提示 */
export interface AssistantMessage {
  id: number;
  role: 'user' | 'assistant' | 'tool' | 'notice';
  text: string;
  /** 思考过程（摘要） */
  thinking: string;
  model: string;
  /** [输入 token, 输出 token] */
  usage: [number, number];
  created_on: number;
  tool_calls: { id: string; name: string; input: Record<string, any> | null }[];
  results: { id: string; name: string; ok: boolean; output: string }[];
}

/** 一步包含一次模型调用与工具执行，可能较慢 */
const SLOW = { timeout: 300000 };

export const listChats = () => get<{ list: AssistantChat[]; models: AssistantModel[] }>('ai/assistant/chats');
export const listTools = () => get<AssistantTool[]>('ai/assistant/tools');
export const createChat = (provider_id: number) => post<AssistantChat>('ai/assistant/create', { provider_id });
export const updateChat = (id: number, data: Partial<Pick<AssistantChat, 'title' | 'provider_id' | 'allow_write'>>) =>
  post('ai/assistant/update', { id, ...data });
export const removeChat = (id: number) => post('ai/assistant/remove', { id });
export const chatMessages = (id: number) => get<{ chat: AssistantChat; list: AssistantMessage[] }>('ai/assistant/messages', { id });
export const sendMessage = (id: number, text: string) => post<AssistantMessage>('ai/assistant/send', { id, text });
export const stepChat = (id: number) => post<{ messages: AssistantMessage[]; done: boolean }>('ai/assistant/step', { id }, SLOW);
