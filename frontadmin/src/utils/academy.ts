/**
 * 星辰学院（AD ASTRA）的内容框架
 *   首页：一张星辰轨道运转的动态图，四颗闪耀的星辰就是四门课程
 *   每颗星辰里是一张“知识星图”：知识点是星星，前置知识连着它；点亮一颗（回答它的启发问题，或做完它的一个情境挑战），和它相连的才亮起来
 *   情境挑战三种来源：内置游戏（game）、工坊里的挑战（lab，按标题开头对应）、AI 生成（ai，现在是模板示例，以后由大模型按知识点生成）
 * 内容以后可以全部由 AI 生成，这里先定下框架和流程
 */
export type CourseKey = 'ai' | 'science' | 'robot' | 'ethics';
export type GameKey = 'trainbot' | 'rover-levels' | 'rover-studio';

export interface Course {
  key: CourseKey;
  code: string;
  name: string;
  en: string;
  icon: string;
  /** 星辰的颜色 */
  color: string;
  tagline: string;
  /** 在首页轨道上：第几条轨道、起始角度（弧度） */
  orbit: number;
  phase: number;
}
export const COURSES: Course[] = [
  { key: 'ai', code: 'AI-01', name: '人工智能与编程', en: 'ARTIFICIAL INTELLIGENCE & CODING', icon: '🧠', color: '#38BDF8', tagline: '不只会用 AI，而是知道它怎么学会的', orbit: 0, phase: 0.4 },
  { key: 'science', code: 'SCI-02', name: '应用科学与工程', en: 'APPLIED SCIENCE & ENGINEERING', icon: '⚙️', color: '#F59E0B', tagline: '先见问题，再学工具', orbit: 1, phase: 2.2 },
  { key: 'robot', code: 'BOT-03', name: '机器人与设计', en: 'ROBOTICS & DESIGN', icon: '🦾', color: '#A78BFA', tagline: '把脑子里的构想，变成真的能跑的东西', orbit: 2, phase: 4.0 },
  { key: 'ethics', code: 'ETH-04', name: '伦理与哲学', en: 'ETHICS & PHILOSOPHY', icon: '⚖️', color: '#34D399', tagline: '能做到的事，就应该去做吗？', orbit: 3, phase: 5.5 },
];
export const courseOf = (key: string) => COURSES.find((c) => c.key === key);

export type Challenge = { type: 'game'; game: GameKey; level?: number; title: string } | { type: 'lab'; title: string } | { type: 'ai'; title: string };
export interface KNode {
  id: string;
  name: string;
  en: string;
  /** 在星图上的位置（0~1） */
  x: number;
  y: number;
  /** 一句话讲这是什么 */
  desc: string;
  /** 启发问题：没有标准答案，想一想、说一说就能点亮 */
  question: string;
  /** 连着它的前置知识点：都点亮了，它才亮起来可以探索 */
  needs: string[];
  challenges: Challenge[];
}

export const GRAPHS: Record<CourseKey, KNode[]> = {
  ai: [
    { id: 'data', name: '数据', en: 'DATA', x: 0.1, y: 0.5, needs: [], desc: '电脑学东西，靠的是一条一条的记录——这就是数据。', question: '你今天做的哪些事，可能被变成了“数据”？', challenges: [{ type: 'ai', title: '数据侦探：一天里的数据' }] },
    { id: 'feature', name: '特征', en: 'FEATURES', x: 0.3, y: 0.26, needs: ['data'], desc: '要分辨两样东西，得先找出能区分它们的特点。', question: '只能看两样东西来分辨苹果和橙子，你会看什么？', challenges: [{ type: 'game', game: 'trainbot', title: '训练识别机器人' }] },
    { id: 'train', name: '训练', en: 'TRAINING', x: 0.5, y: 0.16, needs: ['feature'], desc: '给机器看很多例子，它自己总结出规律，就叫训练。', question: '你是怎么学会认出一只猫的？有人给你讲过规则吗？', challenges: [{ type: 'game', game: 'trainbot', title: '训练识别机器人' }] },
    { id: 'bias', name: '测试与偏差', en: 'TEST & BIAS', x: 0.7, y: 0.26, needs: ['train'], desc: '用没见过的例子考它；例子本身有偏，它就会学歪。', question: '如果机器人只见过红苹果，它看到青苹果会怎么想？', challenges: [{ type: 'game', game: 'trainbot', title: '训练识别机器人' }, { type: 'ai', title: '找找 AI 的偏见' }] },
    { id: 'command', name: '指令', en: 'COMMANDS', x: 0.3, y: 0.74, needs: ['data'], desc: '电脑只会照着一条一条的指令做，一步都不会多。', question: '教一个从没刷过牙的机器人刷牙，第一条指令是什么？', challenges: [{ type: 'game', game: 'rover-levels', level: 1, title: '火星车：第一次出发' }] },
    { id: 'loop', name: '循环', en: 'LOOPS', x: 0.5, y: 0.84, needs: ['command'], desc: '一样的事做很多遍，不用写很多遍，用“重复”。', question: '生活里有哪些事，是在一遍一遍地重复？', challenges: [{ type: 'game', game: 'rover-levels', level: 3, title: '火星车：一口气走到底' }] },
    { id: 'debug', name: '调试', en: 'DEBUGGING', x: 0.7, y: 0.74, needs: ['loop'], desc: '程序出错很正常，一步一步找出是哪一步错了。', question: '上次你做错一件事，是怎么找到错在哪的？', challenges: [{ type: 'game', game: 'rover-levels', level: 5, title: '火星车：躲开岩石' }] },
    { id: 'algorithm', name: '算法', en: 'ALGORITHMS', x: 0.9, y: 0.5, needs: ['bias', 'debug'], desc: '解决一类问题的步骤，好的算法又快又不出错。', question: '整理一堆乱七八糟的卡片，你有什么最快的办法？', challenges: [{ type: 'game', game: 'rover-levels', level: 7, title: '火星车：收集全部样本' }, { type: 'ai', title: '设计你自己的算法' }] },
  ],
  science: [
    { id: 'observe', name: '观察', en: 'OBSERVATION', x: 0.1, y: 0.5, needs: [], desc: '科学从仔细看开始：看到别人没注意的地方。', question: '你家附近有什么东西，是你最近才第一次注意到的？', challenges: [{ type: 'ai', title: '十分钟观察挑战' }] },
    { id: 'hypothesis', name: '假设', en: 'HYPOTHESIS', x: 0.3, y: 0.26, needs: ['observe'], desc: '先猜一个可能的原因，再想办法去验证它。', question: '面包放久了会长毛，你猜是为什么？怎么验证？', challenges: [{ type: 'ai', title: '猜想与验证' }] },
    { id: 'variable', name: '控制变量', en: 'VARIABLES', x: 0.5, y: 0.16, needs: ['hypothesis'], desc: '一次只改一个地方，才知道是哪个起了作用。', question: '纸飞机飞得远，是因为翅膀还是因为扔的力气？怎么分清？', challenges: [{ type: 'lab', title: '飞得最远的纸飞机' }] },
    { id: 'structure', name: '结构与受力', en: 'STRUCTURE', x: 0.3, y: 0.74, needs: ['observe'], desc: '形状决定了东西能不能撑住——同一张纸，折起来就变硬。', question: '为什么桥、塔、自行车架上到处都是三角形？', challenges: [{ type: 'lab', title: '纸做的桥' }, { type: 'lab', title: '最高的纸塔' }] },
    { id: 'filter', name: '过滤与分离', en: 'SEPARATION', x: 0.5, y: 0.84, needs: ['structure'], desc: '大的拦大的，小的拦小的，一层一层把东西分开。', question: '没有净水器，野外的人怎么让水变干净一点？', challenges: [{ type: 'lab', title: '把泥水变清' }] },
    { id: 'energy', name: '缓冲与能量', en: 'ENERGY', x: 0.7, y: 0.74, needs: ['structure'], desc: '让撞击变慢、变软，东西就不容易坏。', question: '从高处跳下来时，为什么要弯膝盖？', challenges: [{ type: 'lab', title: '护蛋行动' }] },
    { id: 'system', name: '资源与系统', en: 'SYSTEMS', x: 0.7, y: 0.26, needs: ['variable'], desc: '水、电、食物互相牵连，动一个，别的都跟着变。', question: '家里停电一天，会连带影响哪些事？', challenges: [{ type: 'lab', title: '火星基地的 6 个月' }, { type: 'lab', title: '大旱的村子' }, { type: 'lab', title: '荒岛上的 6 天' }] },
    { id: 'iterate', name: '工程迭代', en: 'ITERATION', x: 0.9, y: 0.5, needs: ['system', 'energy'], desc: '做出来、测试、找问题、再改——工程师就是这样一圈一圈变好的。', question: '有没有一样东西，你改了好几次才做好？', challenges: [{ type: 'ai', title: '一周改进计划' }] },
  ],
  robot: [
    { id: 'sense', name: '感知', en: 'SENSING', x: 0.1, y: 0.5, needs: [], desc: '机器人靠传感器“看见、听见、摸到”周围。', question: '如果你只能用耳朵认路，你会怎么走回家？', challenges: [{ type: 'ai', title: '给机器人装上感官' }] },
    { id: 'control', name: '控制', en: 'CONTROL', x: 0.3, y: 0.26, needs: ['sense'], desc: '根据看到的情况决定下一步做什么。', question: '骑自行车快要倒的时候，你是怎么把它扶正的？', challenges: [{ type: 'game', game: 'rover-levels', level: 2, title: '火星车：学会转弯' }] },
    { id: 'actuate', name: '执行', en: 'ACTUATION', x: 0.3, y: 0.74, needs: ['sense'], desc: '轮子、手臂、马达：把决定变成真的动作。', question: '你的身体里，哪些部分像机器人的“马达”？', challenges: [{ type: 'ai', title: '拆解一个会动的玩具' }] },
    { id: 'path', name: '路径规划', en: 'PATH PLANNING', x: 0.5, y: 0.5, needs: ['control', 'actuate'], desc: '从起点到终点，找一条能走、又不太绕的路。', question: '从家到学校，你有几条路可以走？你为什么选现在这条？', challenges: [{ type: 'game', game: 'rover-studio', title: '火星车设计沙盒' }] },
    { id: 'design', name: '设计迭代', en: 'DESIGN', x: 0.7, y: 0.26, needs: ['path'], desc: '先设计，再测试，不行就改——设计是一圈一圈做出来的。', question: '如果让你给火星车加一个新本领，你会加什么？', challenges: [{ type: 'game', game: 'rover-studio', title: '火星车设计沙盒' }] },
    { id: 'together', name: '协作', en: 'COLLABORATION', x: 0.7, y: 0.74, needs: ['path'], desc: '复杂的机器人从来不是一个人做出来的。', question: '和别人一起做一件事时，最难的是什么？', challenges: [{ type: 'game', game: 'rover-studio', title: '火星车设计沙盒（开房间一起改）' }] },
    { id: 'robo-ethics', name: '机器人与人', en: 'ROBOTS & US', x: 0.9, y: 0.5, needs: ['design', 'together'], desc: '机器人越来越能干，哪些事该让它做，哪些不该？', question: '你愿意让机器人当你的老师吗？为什么？', challenges: [{ type: 'lab', title: '能不能关掉一个说' }] },
  ],
  ethics: [
    { id: 'honest', name: '诚实', en: 'HONESTY', x: 0.1, y: 0.5, needs: [], desc: '说真话不总是容易，有时候还会让人难过。', question: '有没有一种情况，说真话反而不好？', challenges: [{ type: 'lab', title: '为了让朋友开心说个小谎' }] },
    { id: 'duty', name: '责任', en: 'RESPONSIBILITY', x: 0.3, y: 0.26, needs: ['honest'], desc: '一件事是谁做的，谁就要为它负责——那 AI 做的呢？', question: '用了别人帮忙做的东西，功劳算谁的？', challenges: [{ type: 'lab', title: 'AI 帮你写的作文' }] },
    { id: 'life', name: '生命', en: 'LIFE', x: 0.3, y: 0.74, needs: ['honest'], desc: '人和动物、植物，都有自己的生命。', question: '动物园里的动物，过得好吗？你怎么判断？', challenges: [{ type: 'lab', title: '该不该有动物园' }] },
    { id: 'limit', name: '科技的边界', en: 'LIMITS', x: 0.5, y: 0.2, needs: ['duty'], desc: '能做到的事，就一定应该去做吗？', question: '如果能让人永远不生病，会有什么新的问题？', challenges: [{ type: 'lab', title: '该不该在出生前把病' }] },
    { id: 'nature', name: '人与自然', en: 'NATURE', x: 0.5, y: 0.8, needs: ['life'], desc: '人改变自然的本事越来越大，界线在哪里？', question: '已经消失的动物，我们欠它们什么吗？', challenges: [{ type: 'lab', title: '该不该把恐龙复活' }] },
    { id: 'mind', name: '机器与心灵', en: 'MIND', x: 0.7, y: 0.5, needs: ['limit', 'nature'], desc: '机器会不会有一天也有“感觉”？我们怎么知道？', question: '你怎么确定别人真的会难过，而不只是看起来难过？', challenges: [{ type: 'lab', title: '能不能关掉一个说' }] },
    { id: 'stance', name: '我的立场', en: 'MY STANCE', x: 0.9, y: 0.5, needs: ['mind'], desc: '听了各种说法以后，说出你自己的想法和理由。', question: '这一路上，你改变过哪个想法？是什么让你改变的？', challenges: [{ type: 'ai', title: '写给十年后的自己' }] },
  ],
};

/** 识别机器人考到几个算过关 */
export const TRAIN_PASS = 8;

export type NodeState = 'lit' | 'open' | 'locked';
/** 点亮了的、可以探索的（前置都点亮了）、还暗着的 */
export const nodeState = (n: KNode, lit: string[]): NodeState => (lit.includes(n.id) ? 'lit' : n.needs.every((x) => lit.includes(x)) ? 'open' : 'locked');
/** 工坊里的挑战属于哪些知识星：按标题开头对上 */
export const labChallengeNodes = (title: string) => {
  const out: { course: CourseKey; node: KNode }[] = [];
  for (const c of COURSES) for (const n of GRAPHS[c.key]) if (n.challenges.some((x) => x.type === 'lab' && title.startsWith(x.title))) out.push({ course: c.key, node: n });
  return out;
};

// ---------------------------------------------------------------- 情境挑战卡组：每颗星一副牌，可以随机抽，也可以自己挑；组队时只抽能一起做的
export interface Card {
  key: string;
  ch: Challenge | { type: 'ai-team'; title: string };
  icon: string;
  /** 卡面上的类型 */
  kind: string;
  /** 能不能组队一起做 */
  team: boolean;
  /** 怎样算完成 */
  goal: string;
}
export const deckOf = (n: KNode): Card[] => [
  ...n.challenges.map((ch, i): Card => {
    if (ch.type === 'game') {
      const team = ch.game === 'rover-studio';
      const goal = ch.game === 'trainbot' ? `考试认对 ${TRAIN_PASS} 个以上` : ch.game === 'rover-levels' ? `通过第 ${ch.level} 关` : '设计一张地图，编程跑通后保存';
      return { key: `c${i}`, ch, icon: ch.game === 'trainbot' ? '🤖' : '🛰️', kind: team ? '协作沙盒' : '游戏沙盒', team, goal };
    }
    if (ch.type === 'lab') return { key: `c${i}`, ch, icon: '🧪', kind: '情境挑战', team: false, goal: '达成挑战目标' };
    return { key: `c${i}`, ch, icon: '✨', kind: 'AI 情境', team: false, goal: '写下办法，回答导师的追问' };
  }),
  { key: 'ai', ch: { type: 'ai', title: `${n.name}：AI 新情境` }, icon: '🎲', kind: 'AI 情境', team: false, goal: '写下办法，回答导师的追问' },
  { key: 'ai-team', ch: { type: 'ai-team', title: `${n.name}：团队任务` }, icon: '👥', kind: 'AI 团队任务', team: true, goal: '每人认领一个角色，一起交出团队方案' },
];
