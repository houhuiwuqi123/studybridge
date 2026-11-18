import { get, getQuiet, post, type PageData } from '@/utils/request';
import { LLM } from './ai';

/**
 * 探索工坊：围绕“自己创作、独立思考、不怕失败”的开放式挑战。和课本学习不同——
 *   没有日程：不分周几、不排顺序，孩子想做哪个做哪个，做到一半可以放几天再回来
 *   没有分数：没有对错、积分、星级；留下来的是作品、决定和原话
 *   失败算成就：每个挑战都可以反复重来，“第几次尝试”“失败后改了什么”被当作好事记下来
 *
 * 三种玩法（kind）：
 *   sim  困境模拟：资源有限的处境，一回合一回合做决定，世界按规则给出后果；有人会来找你商量
 *   make 造物挑战：先见问题再学工具——给一个要动手做出来的东西，不先教方法；卡住了自己去要“工具卡”
 *   ask  大问题：伦理和哲学问题，助手故意站到对面追问，不下结论
 */
export type LabKind = 'sim' | 'make' | 'ask';

// ---------------------------------------------------------------- 困境模拟
export interface SimMeter {
  key: string;
  label: string;
  emoji: string;
  /** 起始值，范围 0~10；任何一项到 0，这一局就撑不下去了 */
  init: number;
}
export interface SimAction {
  key: string;
  emoji: string;
  label: string;
  desc: string;
  /** 对各项的影响 */
  effects: Record<string, number>;
}
export interface SimDilemma {
  /** 谁来找你 */
  who: string;
  say: string;
  choices: { label: string; effects: Record<string, number>; reply: string }[];
}
export interface SimRound {
  title: string;
  /** 这一回合一开始发生的事 */
  event?: { text: string; effects: Record<string, number> };
  dilemma?: SimDilemma;
}
export interface SimDef {
  /** 目标，如“撑过 6 个月，等到补给船” */
  goal: string;
  meters: SimMeter[];
  /** 每回合自然消耗 */
  upkeep: Record<string, number>;
  /** 每回合能做几件事 */
  picks: number;
  actions: SimAction[];
  rounds: SimRound[];
}

// ---------------------------------------------------------------- 造物挑战
export interface MakeDef {
  /** 要做出什么 */
  goal: string;
  materials: string[];
  rules: string[];
  /** 怎么检验做成了没有 */
  test: string;
  /** 工具卡：孩子自己来要才给的知识 */
  tools: { title: string; text: string }[];
}

// ---------------------------------------------------------------- 大问题
export interface AskDef {
  question: string;
  /** 可以站的几边 */
  sides: string[];
  /** 孩子站某一边时，助手从对面提出的两个反问（和 sides 一一对应） */
  counters: string[][];
  /** 一个新情况：“如果……你还这样想吗？” */
  twist: string;
}

export interface LabChallenge {
  id: number;
  kind: LabKind;
  emoji: string;
  title: string;
  tag: string;
  /** 情境 / 背景 */
  intro: string;
  sim?: SimDef;
  make?: MakeDef;
  ask?: AskDef;
  status: 0 | 1;
  sort: number;
}

// ---------------------------------------------------------------- 尝试记录
export interface SimLog {
  rounds: { picks: string[]; dilemma?: { choice: string; reason: string }; meters: Record<string, number> }[];
  /** made 撑到了最后 / collapsed 中途撑不下去 */
  outcome: '' | 'made' | 'collapsed';
  /** 哪一项先用光了 */
  broke: string;
  /** 如果重来，会改什么 */
  lesson: string;
}
export type MakeResult = 'ok' | 'half' | 'fail';
export interface MakeLog {
  plan: string;
  /** 要过的工具卡（下标） */
  tools: number[];
  result: '' | MakeResult;
  what: string;
  /** 从哪儿坏的 / 哪里没成 */
  broke: string;
  /** 下次改什么 */
  next: string;
  photo: string;
}
export interface AskLog {
  side: string;
  turns: { role: 'ai' | 'child'; text: string }[];
  final: '' | 'stay' | 'change' | 'unsure';
  final_side: string;
}

export interface LabAttempt {
  id: number;
  child_id: number;
  challenge_id: number;
  kind: LabKind;
  /** 这个挑战的第几次尝试 */
  no: number;
  /** doing 做到一半（可以回来接着做）/ done 这一次结束了（成没成都算） */
  status: 'doing' | 'done';
  sim?: SimLog;
  make?: MakeLog;
  ask?: AskLog;
  created_on: number;
  modified_on: number;
}

/** 足迹（不是分数）：试过几个挑战、一共尝试几次、其中重来了几次、留下几件作品 / 想法 */
export interface LabStats {
  challenges: number;
  attempts: number;
  retries: number;
  works: number;
}
/** completed：已经达成目标（造物做成了、模拟撑到最后、大问题聊完）——完成了才解锁下一个任务 */
export type LabChallengeItem = LabChallenge & { attempts: number; doing: boolean; last_on: number; completed: boolean };
export type LabAttemptItem = LabAttempt & { challenge: LabChallenge };

export const labHall = (child_id: number) => get<{ list: LabChallengeItem[]; stats: LabStats }>('lab/hall', { child_id });
/** 这个挑战以前的尝试（新的在前），开始前先看看上次是怎么回事 */
export const labHistory = (child_id: number, challenge_id: number) => get<LabAttempt[]>('lab/history', { child_id, challenge_id });
/** 开始一次新的尝试；有做到一半的就接着做（restart 为 true 时放下那一次，重新开始） */
export const startLabAttempt = (data: { child_id: number; challenge_id: number; restart?: boolean }) => post<LabAttempt>('lab/attempt/start', data);
export const saveLabAttempt = (data: { id: number; status: 'doing' | 'done'; sim?: SimLog; make?: MakeLog; ask?: AskLog }) => post<LabAttempt>('lab/attempt/save', data);
/** 大问题：助手从对面追问。接大模型后按孩子的原话生成（提示词：站到孩子对面，一次只问一个问题，不下结论，不评对错） */
export const labAskReply = (data: { child_id: number; challenge_id: number; side: string; step: number; text: string }) => post<{ reply: string }>('lab/ask/reply', data, LLM);
export const uploadLabPhoto = (child_id: number, file: File) => {
  const form = new FormData();
  form.append('child_id', String(child_id));
  form.append('file', file);
  return post<{ url: string }>('lab/photo', form as any, { timeout: 0 });
};
/** 作品集：做过的每一次尝试（新的在前） */
export const listLabAttempts = (params: { child_id: number; kind?: LabKind; page: number; page_size: number }) => get<PageData<LabAttemptItem> & { stats: LabStats }>('lab/attempts', params);

// ---------------------------------------------------------------- 星辰学院的游戏沙盒：进度
export interface RoverProgress {
  /** 通过的编程关卡 */
  levels: number[];
  /** 自己设计的关卡 */
  designs: { id: string; name: string; map: import('@/utils/rover').RoverMap; program: import('@/utils/rover').Block[]; /** 存的时候是不是已经跑通了 */ passed?: boolean }[];
}
export interface GameProgress {
  rover: RoverProgress;
  trainbot: { best: number; examples: number };
  /** 星辰学院：每门课点亮了哪些知识星（课程 → 知识点 id） */
  stars: Record<string, string[]>;
  /** 孩子对启发问题的回答（课程:知识点 → 原话） */
  thoughts: Record<string, string>;
  /** 学完了“学一学”的知识星（课程 → 知识点 id） */
  learned: Record<string, string[]>;
  /** 点亮时完成的是哪个挑战（课程:知识点 → 挑战名） */
  cleared: Record<string, string>;
  /** 知识库里读懂了的条目（课程 → 条目 id），只是读书记录，和点亮星星无关 */
  library?: Record<string, string[]>;
}
export const labGameProgress = (child_id: number) => get<GameProgress>('lab/game/progress', { child_id });
export const saveLabGame = (data: { child_id: number } & Partial<GameProgress>) => post('lab/game/save', data);
/** 点亮一颗知识星（回答了启发问题，或者做完了它的情境挑战） */
/** team：一起点亮的队友（组队时）；room：队伍号 */
export const lightStar = (data: { child_id: number; course: string; node: string; challenge: string; thought?: string; team?: string[]; room?: string }) => post<GameProgress>('lab/star/light', data);
/** 演示模式记录进队伍、聊天（接后端后由 WebSocket 服务端自己记录） */
/** 组队广场上的一支队伍（正在找伙伴、开队时选了公开） */
export interface PlazaRoom {
  code: string;
  course: string;
  node: string;
  host: { name: string; avatar: string };
  members: { name: string; avatar: string }[];
  since: number;
  full: boolean;
  /** 我已经在这支队伍里了 */
  mine: boolean;
}
export const labPlaza = (child_id: number) => getQuiet<{ rooms: PlazaRoom[]; max: number }>('lab/plaza', { child_id });
export const logRoom = (data: { child_id: number; code: string; kind: 'join' | 'chat'; text?: string; flags?: string[] }) => post('lab/room/log', data);
/** 家长端：星辰学院的成长报告 */
export interface StarReport {
  courses: { key: string; name: string; icon: string; color: string; lit: string[]; learned: string[]; total: number }[];
  /** 点亮记录（最新在前） */
  events: { course: string; node: string; name: string; challenge: string; thought: string; team: string[]; at: number }[];
  /** 组过的队伍和聊天记录（最新在前） */
  rooms: { code: string; at: number; last_at: number; mates: string[]; messages: { name: string; avatar: string; text: string; flags: string[]; at: number }[] }[];
}
export const starReport = (child_id: number) => get<StarReport>('lab/star/report', { child_id });
/** 学一学的微课（演示是手写示例，以后由大模型生成） */
export const starLesson = (params: { child_id: number; course: string; node: string }) => get<import('@/utils/academyLessons').Lesson>('lab/star/lesson', params);
/** 学完了（小检查答对），可以附带“想一想”的回答 */
export const learnStar = (data: { child_id: number; course: string; node: string; thought?: string }) => post<GameProgress>('lab/star/learn', data);
/** AI 按知识点生成一个情境挑战（演示是模板，以后接大模型） */
export interface AiScenario {
  title: string;
  scene: string;
  task: string;
  question: string;
  /** 团队任务：每人认领一个角色 */
  roles?: { key: string; icon: string; name: string; job: string }[];
}
export const aiScenario = (data: { child_id: number; course: string; node: string; title: string; team?: boolean }) => post<AiScenario>('lab/ai/scenario', data, LLM);
