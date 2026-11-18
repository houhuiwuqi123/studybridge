import { get, post, type PageData } from '@/utils/request';
import { LLM } from './ai';
import type { CheckinResult, Task } from './study';

/**
 * 任务内练习：题目、作答判分、错题本
 *
 * 题型：
 *   choice 单选题  options 为选项，answer[0] 为正确选项下标（字符串）
 *   judge  判断题  answer[0] 为 '1'（对）或 '0'（错）
 *   fill   填空 / 计算题  answer 为所有可接受的答案
 *   word   单词卡  stem 单词，phonetic 音标，meaning 释义，example 例句；孩子自评认识 / 不认识
 *   read   跟读    stem 为跟读原文（单词、句子、古诗、课文段落），按识别结果与原文的吻合度评分
 *   dictation 听写  stem 为要写的字词（朗读给孩子听，不展示），answer 为可接受的写法（为空时取 stem），
 *                   meaning 为展示给孩子的提示（释义，如“苹果”），example 为只朗读不展示的组词（如“荷花的荷”），phonetic 为拼音 / 音标；
 *                   孩子可以直接输入（后端复核），也可以写在本子上对照答案自评（answer 记为 paper:1 / paper:0）
 *   recite 背诵检查  stem 为背诵原文（不展示），meaning 为篇名作者；按识别结果与原文的吻合度评分，用了提示会扣分
 *   listen 听音选图  stem 为朗读内容（不展示），options 为图片选项（emoji 或短文字），answer[0] 为正确下标，meaning 为答完后展示的释义
 *   match  连连看    options 每项为 “左|右” 一组配对（如 apple|🍎），展示时右侧打乱；连错次数决定得分
 *   order  拼句子    answer[0] 为正确句子；options 为词块（按正确顺序），为空时按空格拆分 answer[0]；meaning 为中文意思提示
 *   dialog 情景对话  stem 为场景说明，emoji 为角色形象，options 每项为一轮 “角色说的话|关键词1,关键词2|参考回答”；
 *                    孩子用语音（或打字）回答，包含任一关键词即算通过（关键词可以是词组，单复数通用）
 */
export type QuestionType = 'choice' | 'judge' | 'fill' | 'word' | 'read' | 'dictation' | 'recite' | 'listen' | 'match' | 'order' | 'dialog' | 'make';

export interface Question {
  id: number;
  /** 所属任务；视频的练习题为 0，用 video_id 标明所属视频 */
  task_id: number;
  video_id?: number;
  /** “我的课本”练习页出的题：所属的课（单元页为单元 id 取负数） */
  lesson_id?: number;
  type: QuestionType;
  stem: string;
  options: string[];
  answer: string[];
  /** 讲解，答完后展示 */
  explain: string;
  /** 朗读与语音识别的语言 */
  lang: 'zh-CN' | 'en-US';
  phonetic: string;
  meaning: string;
  example: string;
  /** 配图 emoji（单词卡） */
  emoji: string;
  sort: number;
}

/** 单题作答记录：score 0~100（选择 / 填空 / 听写第一次答对 100、第二次 60，跟读与背诵为吻合度） */
export interface AnswerRecord {
  question_id: number;
  answer: string;
  correct: boolean;
  score: number;
  /** 作答次数（答错可以再试一次） */
  attempts: number;
  /** 是否请学习助手提示过 */
  hinted: boolean;
}

export interface PracticeResult extends CheckinResult {
  correct: number;
  total: number;
  /** 平均得分 0~100 */
  score: number;
  /** 1~3 颗星 */
  stars: number;
  /** 本次新加入错题本的题数 */
  wrong_added: number;
}

// ---------------------------------------------------------------- 孩子端
export const practiceQuestions = (task_id: number) => get<{ task: Task; questions: Question[] }>('practice/questions', { task_id });
/** 提交整套练习：后端复核判分、写入打卡记录（含得分），答错的题加入错题本 */
export const submitPractice = (data: { task_id: number; minutes: number; mood: number; note: string; answers: AnswerRecord[] }) =>
  post<PracticeResult>('practice/submit', data);
/** 答错时请 学习助手给提示（引导思考，不直接给答案） */
export const practiceHint = (question_id: number, answer: string) => post<{ hint: string }>('practice/hint', { question_id, answer }, LLM);

// ---------------------------------------------------------------- 题目管理
export const listQuestions = (task_id: number) => get<Question[]>('question/list', { task_id });
/** 整体保存某个任务的题目（按数组顺序，未出现的题目会被删除） */
export const saveQuestions = (task_id: number, questions: Partial<Question>[]) => post<{ saved: number }>('question/save', { task_id, questions });
/** AI 按知识点出题，只返回预览 */
export const generateQuestions = (data: { task_id: number; types: QuestionType[]; count: number }) =>
  post<{ questions: Question[] }>('question/generate', data, LLM);

// ---------------------------------------------------------------- 错题本
/** status：0 未掌握 1 已掌握 */
export interface WrongItem {
  id: number;
  child_id: number;
  question: Question;
  task_title: string;
  subject: string;
  /** 最近一次的错误答案 */
  last_answer: string;
  wrong_count: number;
  status: 0 | 1;
  last_wrong_on: number;
  mastered_on: number;
}
export const listWrong = (params: Record<string, any>) => get<PageData<WrongItem> & { stats: { pending: number; mastered: number } }>('wrong/list', params);
/** 复习错题：答对即标记为已掌握，答错累计错误次数 */
export const reviewWrong = (child_id: number, results: { id: number; correct: boolean; answer: string }[]) =>
  post<{ mastered: number; points: number }>('wrong/review', { child_id, results });
export const removeWrong = (ids: number[]) => post('wrong/remove', { ids });
