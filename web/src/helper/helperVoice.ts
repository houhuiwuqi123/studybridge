import data from './helperVoice.json';

/**
 * 学习助手的声音：固定台词提前用 CosyVoice 3 合成好（每个形象一种声音，2026-12-15 家长在试听页选定），
 * 放在 public/helper-voice/<形象>/<id>.mp3；台词表 helperVoice.json 由 art-work/helper-voice/gen.py 从台词源码生成。
 * 聊天回复这类现说的话没有声音（只显示文字）。自定义图片的形象用猫头鹰的声音
 */
const VOICES = ['owl', 'robot', 'panda', 'fox', 'cat', 'rabbit', 'dino'];

/** 和 gen.py 里的 norm 一样：去掉 emoji、～~、空白 */
const norm = (s: string) => s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}\u{200D}～~\s]/gu, '');

const keys = data.keys as Record<string, string>;
// 带孩子名字的句子：名字换成任意文字去匹配
const patterns = (data.patterns as [string, string][]).map(([rx, id]) => [new RegExp(rx, 'u'), id] as const);

/** 这句话有没有提前合成好的声音：有就给出地址（完整网址，speak 不会再接接口地址） */
export function helperClip(avatar: string, text: string): string | undefined {
  const k = norm(text);
  const id = keys[k] ?? patterns.find(([r]) => r.test(k))?.[1];
  if (!id) return undefined;
  const who = VOICES.includes(avatar) ? avatar : 'owl';
  return new URL(`${import.meta.env.BASE_URL}helper-voice/${who}/${id}.mp3`, location.href).href;
}
