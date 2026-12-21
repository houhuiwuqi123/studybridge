/**
 * 学习助手的心情与动作：根据今天的学习进度、时间段和孩子多久没动，自动在“调皮可爱”和“严师督促”之间切换
 */
export type Mood = 'proud' | 'happy' | 'calm' | 'worried' | 'sleepy';
export type Mode = 'playful' | 'strict' | 'rest';

export const MOODS: Record<Mood, { label: string; emoji: string; mode: Mode }> = {
  proud: { label: '骄傲', emoji: '😎', mode: 'playful' },
  happy: { label: '开心', emoji: '😄', mode: 'playful' },
  calm: { label: '平静', emoji: '🙂', mode: 'playful' },
  worried: { label: '着急', emoji: '😤', mode: 'strict' },
  sleepy: { label: '犯困', emoji: '😪', mode: 'rest' },
};

/** 督促程度：多晚开始着急（时）、多久不动开始督促（分钟）、动作间隔（秒） */
const STRICT = [
  { late: 20, idle: 8, gap: [30, 50] },
  { late: 19, idle: 5, gap: [22, 40] },
  { late: 18, idle: 3, gap: [15, 28] },
] as const;
export const STRICT_TIPS = ['晚上 8 点后还有任务没做、或 8 分钟没动才督促，督促得少', '晚上 7 点后还有任务没做、或 5 分钟没动开始督促', '晚上 6 点后还有任务没做、或 3 分钟没动就督促，督促得勤'];

export interface MoodInput {
  done: number;
  total: number;
  /** 当前时间（小时，可带小数） */
  hour: number;
  /** 多少秒没有操作 */
  idleSec: number;
  /** 最近一次完成任务 / 获得奖励是多少秒前（没有为 Infinity） */
  sinceCelebrate: number;
  strictness: 0 | 1 | 2;
  /** 只有孩子账号才严师督促；家长、管理员看到的助手一直是轻松模式 */
  canScold: boolean;
}

export function moodOf(i: MoodInput): Mood {
  const s = STRICT[i.strictness];
  const left = i.total - i.done;
  if (i.hour >= 21.5 || i.hour < 6.5) return 'sleepy';
  if (i.total > 0 && left === 0) return 'proud';
  if (i.sinceCelebrate < 90) return 'happy';
  if (i.canScold && left > 0 && (i.hour >= s.late || i.idleSec >= s.idle * 60)) return 'worried';
  if (i.total > 0 && i.done / i.total >= 0.5) return 'happy';
  return 'calm';
}

export const nextGap = (strictness: 0 | 1 | 2, mode: Mode) => {
  const [a, b] = STRICT[strictness].gap;
  const base = a + Math.random() * (b - a);
  return Math.round((mode === 'strict' ? base * 0.8 : base) * 1000);
};

/** 动作：CSS 动画名 + 道具 emoji（可选） */
export interface Action {
  key: string;
  prop?: string;
}
const ACTIONS: Record<Mode | 'proud', Action[]> = {
  playful: [{ key: 'wave', prop: '👋' }, { key: 'jump' }, { key: 'spin' }, { key: 'wiggle' }, { key: 'peek' }, { key: 'heart', prop: '💗' }, { key: 'face', prop: '😜' }],
  proud: [{ key: 'jump', prop: '🎉' }, { key: 'spin', prop: '⭐' }, { key: 'heart', prop: '💗' }, { key: 'wave', prop: '🏆' }],
  strict: [{ key: 'glasses', prop: '👓' }, { key: 'knock', prop: '📏' }, { key: 'watch', prop: '⏰' }, { key: 'point', prop: '👉' }],
  rest: [{ key: 'yawn', prop: '💤' }, { key: 'doze', prop: '💤' }],
};
export const pickAction = (mood: Mood): Action => {
  const list = mood === 'proud' ? ACTIONS.proud : ACTIONS[MOODS[mood].mode];
  return list[Math.floor(Math.random() * list.length)];
};

/** 气泡台词：{name} 孩子昵称、{left} 剩余任务数、{done} 已完成数 */
const LINES: Record<Mood, string[]> = {
  proud: ['今天的任务全部完成！{name}是最棒的！🎉', '全部打卡啦，奖励自己休息一下吧～', '哇，今天的你闪闪发光 ✨'],
  happy: ['嘿嘿，已经完成 {done} 个任务啦！', '抓到一个认真学习的小朋友 👀', '你学习的样子真帅！', '再完成一个，我就给你翻个跟头～'],
  calm: ['今天想先学哪一个？', '点我一下，我们聊聊天吧～', '我在这儿陪着你哦', '要不要比赛背单词？'],
  // 2026-12-21 验收 S10：用邀请，不用质问、内疚来催（去掉了“先完成任务再去玩，好不好？”“咳咳，xx同学，作业做完了吗？”）
  worried: ['还有 {left} 个任务没完成哦，先做一个吧！', '⏰ 时间不早啦，今天的任务还差 {left} 个', '坐端正，专心十分钟，我帮你计时！', '我们一起做一个任务吧，做完我陪你玩猜拳！'],
  sleepy: ['好困呀……早点睡觉，明天再学吧 😪', '眼睛累了，该休息啦', '晚安前记得收拾好书包哦'],
};
export const lineOf = (mood: Mood, v: { name: string; left: number; done: number }) => {
  const list = LINES[mood];
  return list[Math.floor(Math.random() * list.length)].replace(/\{name\}/g, v.name).replace(/\{left\}/g, String(v.left)).replace(/\{done\}/g, String(v.done));
};

/** 拖动时的台词 */
export const DRAG_LINES = ['哇，飞起来啦！', '轻一点轻一点～', '好高呀，别松手！', '要带我去哪儿？'];
export const LAND_LINES = ['安全着陆～', '这里视野不错！', '呼，站稳了'];
export const PAT_LINES = ['嘿嘿，好舒服～', '再摸摸嘛 💗', '呼噜呼噜……', '最喜欢你啦！'];
export const FEED_LINES = ['啊呜～真好吃！', '谢谢你！这是你认真学习换来的 😋', '好吃好吃，还想再来一口'];
export const FULL_LINES = ['吃不下啦，肚子圆滚滚的～', '我已经很饱了，留着下次吃吧'];
export const NO_SNACK_LINES = ['零食吃完啦，完成一个任务就能得到一个哦', '没有零食了……去学习空间做个任务给我带一个吧！'];
export const PLAY_LINES = ['接住啦！再来一个！', '好玩好玩～', '看我的，嘿！'];
export const TIRED_LINES = ['让我歇一会儿，喘口气～', '玩累啦，等一下下再玩'];
/** 饱食低的时候偶尔说（不说“饿”来让孩子内疚，2026-12-21 验收 S10） */
export const HUNGRY_LINES = ['想吃小饼干 🍪', '我们一起做一个任务吧，做完我陪你玩猜拳！'];
export const SLEEP_PLAY_LINES = ['太晚啦，明天再玩吧 😪'];
