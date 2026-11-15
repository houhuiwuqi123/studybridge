import type { DictEntry, WordMark } from '@/api/english';
import { addDays, ymd } from './study';

export interface Token {
  /** 原文 */
  text: string;
  /** 是否是单词（标点、空格为 false） */
  word: boolean;
  /** 词典查找用的小写形式 */
  key: string;
}

const TOKEN = /[A-Za-z]+(?:['’][A-Za-z]+)*|\d+|\s+|[^\sA-Za-z\d]/g;

/** 拆成单词 / 空格 / 标点，保持原顺序 */
export function tokenize(sentence: string): Token[] {
  return (sentence.match(TOKEN) ?? []).map((t) => {
    const word = /^[A-Za-z]/.test(t);
    return { text: t, word, key: word ? t.toLowerCase().replace(/’/g, "'") : '' };
  });
}

/** 词尾变化的候选原形：pandas → panda、grapes → grape、cities → city、liked → like、running → run */
export function lemmas(key: string): string[] {
  const out = [key];
  if (key.endsWith("'s")) out.push(key.slice(0, -2));
  if (key.endsWith('ies')) out.push(key.slice(0, -3) + 'y');
  if (key.endsWith('es')) out.push(key.slice(0, -2));
  if (key.endsWith('s')) out.push(key.slice(0, -1));
  if (key.endsWith('ed')) out.push(key.slice(0, -2), key.slice(0, -1));
  if (key.endsWith('ing')) out.push(key.slice(0, -3), key.slice(0, -3) + 'e');
  return out;
}

/** 按原形查词典：返回命中的词条和它的原形 */
export function lookup(dict: Record<string, DictEntry>, key: string): { base: string; entry: DictEntry } | null {
  for (const k of lemmas(key)) if (dict[k]) return { base: k, entry: dict[k] };
  return null;
}

export const WORD_MARKS: Record<WordMark, { label: string; emoji: string; tip: string }> = {
  meaning: { label: '不懂意思', emoji: '👁️', tip: '复习时先想意思，再看答案' },
  sound: { label: '不会读', emoji: '🎧', tip: '复习时先听发音，再跟着读' },
  both: { label: '都不会', emoji: '❓', tip: '意思和读音都要练' },
};

/** 五轮间隔复习：第 n 轮答对后隔几天再复习 */
export const REVIEW_GAPS = [1, 2, 4, 7, 15];
export const REVIEW_ROUNDS = REVIEW_GAPS.length;
/** 答对：进入下一轮；答错：回到第一轮，明天再来 */
export function nextReview(stage: number, ok: boolean, today = ymd()) {
  if (!ok) return { stage: 0, next_review: addDays(today, 1) };
  const s = Math.min(stage + 1, REVIEW_ROUNDS);
  return { stage: s, next_review: s >= REVIEW_ROUNDS ? '' : addDays(today, REVIEW_GAPS[s]) };
}
