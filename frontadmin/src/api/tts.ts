import { get, post } from '@/utils/request';

/**
 * 家人的声音：家长录一段话（+ 原文），本地语音服务用它克隆出这个声音来朗读（只在自己家里可见）
 * 选用时声音写成 `clone:<id>`（学习助手设置、讲一讲的老师声音都能选）
 */
export interface FamilyVoice {
  id: number;
  name: string;
  ref_text: string;
  duration_ms: number;
  created_on: number;
}
export const listFamilyVoices = () => get<FamilyVoice[]>('tts/voice/list');
/** 录音要转成 WAV（utils/recorder.ts 的 toWav），text 是录音里读的原文 */
export const uploadFamilyVoice = (data: { name: string; text: string; wav: Blob }) => {
  const fd = new FormData();
  fd.append('name', data.name);
  fd.append('text', data.text);
  fd.append('file', data.wav, 'voice.wav');
  return post<FamilyVoice>('tts/voice/upload', fd as unknown as Record<string, unknown>, { timeout: 60000 });
};
export const removeFamilyVoice = (id: number) => post('tts/voice/remove', { id });
