import { get, post, type PageData } from '@/utils/request';
import { LLM } from './ai';

/**
 * 英语精读与我的单词（参考“词间”）
 *
 * 课文（EnText）逐句保存英文和中文翻译，有三种来源：
 *   source=library 读物库：从公版 / 开源素材采集的分级读物（scripts/en_collect.py 生成），不挂单元，按系列（series）和难度（level）组织，所有家庭可见
 *   source=demo    平台的原创演示短文（按课本单元主题编写，不是教材原文），挂在课程库的英语单元下，所有家庭可见
 *   source=family  家长从文件导入的读物，只有导入人所在家庭可见；可以挂到某个单元，也可以不挂（unit_id = 0）
 * 读物库里只有一部分有整句翻译（zh 为空表示没有），接入大模型后可以补全。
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
  source: 'demo' | 'family' | 'library';
  /** 读物库的系列 key（mcguffey1 / goose / mcguffey2 / aesop），其余为空 */
  series: string;
  /** 难度 1~4，0 表示没有分级 */
  level: number;
  /** 出处（书名、年份） */
  origin: string;
  created_by: number;
  created_on: number;
}
/** 读物库的一个系列 */
export interface EnSeries {
  key: string;
  title: string;
  en: string;
  desc: string;
  /** 来源与许可说明 */
  license: string;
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
/** 孩子能读的全部课文：年级英语教材下按单元分组（units）、自己家导入但没挂单元的（family）、读物库按系列分组（series） */
export const listTexts = (child_id: number) =>
  get<{ book_id: number; book_title: string; units: { id: number; no: string; title: string; texts: EnTextItem[] }[]; family: EnTextItem[]; series: (EnSeries & { texts: EnTextItem[] })[] }>('english/texts', { child_id });
export const textDetail = (id: number, child_id: number) => get<TextDetail>('english/text/detail', { id, child_id });
/** 读完一遍：记学习足迹，第一次读完加积分；课程库排到的同单元“课文精读”任务自动打卡（task_done） */
export const finishRead = (data: { child_id: number; text_id: number; seconds: number }) => post<{ points: number; first_time: boolean; task_done: boolean }>('english/read/finish', data);

/** 精读记录（成长记录 → 学习足迹）：每读完一遍一条 */
export interface ReadLog {
  id: number;
  child_id: number;
  text_id: number;
  text_title: string;
  unit_title: string;
  seconds: number;
  points: number;
  /** 这篇课文的第几遍 */
  nth: number;
  created_on: number;
}
/** stats：读过几篇课文、读完几遍、累计秒数 */
export const listReadLogs = (params: { child_id: number; page: number; page_size: number }) =>
  get<PageData<ReadLog> & { stats: { texts: number; times: number; seconds: number } }>('english/read/logs', params);

export const listWords = (params: { child_id: number; filter?: string; keyword?: string }) => get<{ list: WordItem[]; stats: WordStats }>('english/words', params);
/** 标记生词：同一个词再点同一个标记表示取消 */
export const markWord = (data: { child_id: number; word: string; zh: string; phonetic: string; sentence: string; text_id: number; mark: WordMark }) =>
  post<{ item: WordItem | null; removed: boolean }>('english/word/mark', data);
export const saveWordNote = (id: number, note: string) => post('english/word/note', { id, note });
export const removeWord = (id: number) => post('english/word/remove', { id });
/** 提交一次复习：ok 记住了进入下一轮，否则回到第一轮明天再来 */
export const reviewWords = (child_id: number, results: { id: number; ok: boolean }[]) => post<{ advanced: number; mastered: number; points: number }>('english/word/review', { child_id, results });

// ---------------------------------------------------------------- 词库：采集的常用词表，一组一组加进“我的单词”
export interface WordListItem {
  key: string;
  title: string;
  total: number;
  /** 已经在“我的单词”里的个数 */
  added: number;
  words: { word: string; zh: string; phonetic: string; added: boolean }[];
}
export const listWordLists = (child_id: number) => get<WordListItem[]>('english/wordlists', { child_id });
/** 把词表里还没加过的词按顺序加 count 个进“我的单词”（标成“都不会”，今天开始复习） */
export const addFromWordList = (data: { child_id: number; key: string; count: number }) => post<{ added: number }>('english/wordlist/add', data);

// ---------------------------------------------------------------- 管理：读物库与文件导入
/** 读物库概览：每个系列的篇数、有整句翻译的篇数和篇目 */
export const listLibrary = () => get<{ series: (EnSeries & { texts: (EnTextItem & { has_zh: boolean })[] })[]; dict_words: number; mine: (EnTextItem & { has_zh: boolean })[] }>('english/library');
/** 预览一篇（管理端，不记阅读） */
export const previewText = (id: number) => get<EnText>('english/text/preview', { id });
export const textsForEdit = (unit_id: number) => get<EnText[]>('english/text/list', { unit_id });
export const saveText = (data: Partial<EnText>) => post<{ id: number }>('english/text/save', data);
export const removeText = (id: number) => post('english/text/remove', { id });
/** 粘贴整段课文，自动拆句；AI 补全每句的中文翻译（只返回预览） */
export const annotateText = (raw: string) => post<{ sentences: EnSentence[] }>('english/text/annotate', { raw }, LLM);
