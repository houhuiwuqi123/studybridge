import { get, post } from '@/utils/request';
import { LLM } from './ai';

/**
 * 英语精读与我的单词（参考“词间”）
 *
 * 课文（EnText）挂在课程库的英语单元下，逐句保存英文和中文翻译：
 *   source=demo   平台的原创演示短文（按单元主题和单词编写，不是教材原文），所有家庭可见
 *   source=family 家长对照孩子课本录入的课文，只有录入人所在家庭（同一孩子的家长）可见，仅供家庭学习使用
 * 每个词的中文释义来自词典（english/text/detail 返回本课用到的词条），课文可以用 glossary 覆盖个别词的释义。
 *
 * 我的单词（WordItem）：孩子在精读时把不会的词标成“不懂意思 / 不会读 / 都不会”，进入五轮间隔复习，
 * 每轮答对后隔 1、2、4、7、15 天再复习，五轮都过就算“已巩固”；答错回到第一轮。
 */
export interface EnSentence {
  /** 说话人（对话课文），旁白为空 */
  speaker: string;
  en: string;
  zh: string;
}
export interface EnText {
  id: number;
  book_id: number;
  unit_id: number;
  title: string;
  /** 一句话导读 */
  intro: string;
  sentences: EnSentence[];
  /** 本课对个别词的释义覆盖：小写单词 → 中文 */
  glossary: Record<string, string>;
  source: 'demo' | 'family';
  created_by: number;
  created_on: number;
}
export type EnTextItem = Omit<EnText, 'sentences' | 'glossary'> & {
  sentence_count: number;
  unit_title: string;
  /** 孩子读过的次数和最近一次 */
  read_count?: number;
  read_on?: number;
};

export interface DictEntry {
  zh: string;
  phonetic: string;
}
/** mark：meaning 不懂意思 / sound 不会读 / both 都不会 */
export type WordMark = 'meaning' | 'sound' | 'both';
export interface WordItem {
  id: number;
  child_id: number;
  word: string;
  zh: string;
  phonetic: string;
  /** 遇到这个词的句子 */
  sentence: string;
  text_id: number;
  mark: WordMark;
  /** 孩子自己的记忆小提示 */
  note: string;
  /** 已完成的复习轮数 0~5，5 为已巩固 */
  stage: number;
  /** 下次复习日期 YYYY-MM-DD */
  next_review: string;
  last_review: number;
  created_on: number;
}
export interface WordStats {
  total: number;
  /** 今天（含逾期）待复习 */
  due: number;
  /** 完成五轮 */
  mastered: number;
}

export interface TextDetail {
  text: EnText;
  /** 本课出现的词（小写、去掉词尾变化后）→ 释义与音标 */
  dict: Record<string, DictEntry>;
  /** 重点词：本单元课程库里的单词 */
  keys: string[];
  /** 孩子已经标记过的词 */
  marks: Record<string, WordMark>;
}

// ---------------------------------------------------------------- 孩子端
/** 孩子年级英语教材下的课文，按单元分组 */
export const listTexts = (child_id: number) => get<{ book_id: number; book_title: string; units: { id: number; no: string; title: string; texts: EnTextItem[] }[] }>('english/texts', { child_id });
export const textDetail = (id: number, child_id: number) => get<TextDetail>('english/text/detail', { id, child_id });
/** 读完一遍：记学习足迹，第一次读完加积分；课程库排到的同单元“课文精读”任务自动打卡（task_done） */
export const finishRead = (data: { child_id: number; text_id: number; seconds: number }) => post<{ points: number; first_time: boolean; task_done: boolean }>('english/read/finish', data);

export const listWords = (params: { child_id: number; filter?: string; keyword?: string }) => get<{ list: WordItem[]; stats: WordStats }>('english/words', params);
/** 标记生词：同一个词再点同一个标记表示取消 */
export const markWord = (data: { child_id: number; word: string; zh: string; phonetic: string; sentence: string; text_id: number; mark: WordMark }) =>
  post<{ item: WordItem | null; removed: boolean }>('english/word/mark', data);
export const saveWordNote = (id: number, note: string) => post('english/word/note', { id, note });
export const removeWord = (id: number) => post('english/word/remove', { id });
/** 提交一次复习：ok 记住了进入下一轮，否则回到第一轮明天再来 */
export const reviewWords = (child_id: number, results: { id: number; ok: boolean }[]) => post<{ advanced: number; mastered: number; points: number }>('english/word/review', { child_id, results });

// ---------------------------------------------------------------- 家长：录入课文
export const textsForEdit = (unit_id: number) => get<EnText[]>('english/text/list', { unit_id });
export const saveText = (data: Partial<EnText>) => post<{ id: number }>('english/text/save', data);
export const removeText = (id: number) => post('english/text/remove', { id });
/** 粘贴整段课文，自动拆句；AI 补全每句的中文翻译（只返回预览） */
export const annotateText = (raw: string) => post<{ sentences: EnSentence[] }>('english/text/annotate', { raw }, LLM);
