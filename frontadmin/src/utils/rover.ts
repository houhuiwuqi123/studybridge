/**
 * 火星车编程：地图、指令、关卡、执行
 *   指令：前进、左转、右转，以及“重复 n 次 { … }”（只能套一层，够小学生用）
 *   走到样本（⭐）上就采集；撞到岩石或开出地图就停下——失败了看看是哪一步出的错
 */
export type Dir = 0 | 1 | 2 | 3; // 北 东 南 西
export interface RoverMap {
  w: number;
  h: number;
  start: { x: number; y: number; dir: Dir };
  rocks: string[];
  stars: string[];
}
export type Op = 'F' | 'L' | 'R';
export type Block = { id: string; op: Op } | { id: string; op: 'loop'; n: number; body: { id: string; op: Op }[] };
export interface Level {
  no: number;
  title: string;
  tip: string;
  map: RoverMap;
  /** 最多用几块（越少越好，逼着用循环） */
  maxBlocks: number;
}

export const DIR_ARROW = ['↑', '→', '↓', '←'];
export const OP_LABEL: Record<Op | 'loop', string> = { F: '前进', L: '左转', R: '右转', loop: '重复' };
export const key = (x: number, y: number) => `${x},${y}`;
export const uid = () => Math.random().toString(36).slice(2, 9);
const m = (start: [number, number, Dir], stars: [number, number][], rocks: [number, number][] = [], w = 7, h = 7): RoverMap => ({ w, h, start: { x: start[0], y: start[1], dir: start[2] }, stars: stars.map(([x, y]) => key(x, y)), rocks: rocks.map(([x, y]) => key(x, y)) });

export const LEVELS: Level[] = [
  { no: 1, title: '第一次出发', tip: '样本就在正前方。数一数要前进几格？', map: m([0, 3, 1], [[4, 3]]), maxBlocks: 6 },
  { no: 2, title: '学会转弯', tip: '先往前开，到了样本的下面再转向它。', map: m([1, 6, 1], [[4, 2]]), maxBlocks: 10 },
  { no: 3, title: '一口气走到底', tip: '只能用 2 块！试试“重复”：把“前进”放进去。', map: m([0, 0, 1], [[6, 0]]), maxBlocks: 2 },
  { no: 4, title: '绕着基地巡逻', tip: '四个角都有样本。每条边的走法都一样——用“重复”。', map: m([1, 5, 0], [[1, 1], [5, 1], [5, 5]], [[3, 3]]), maxBlocks: 6 },
  { no: 5, title: '躲开岩石', tip: '中间被岩石挡住了，找一条绕过去的路。', map: m([0, 3, 1], [[6, 3]], [[3, 2], [3, 3], [3, 4]]), maxBlocks: 12 },
  { no: 6, title: '爬台阶', tip: '台阶一级一级都一样：右、上、右、上……找出重复的那一段。', map: m([0, 6, 1], [[1, 5], [2, 4], [3, 3], [4, 2], [5, 1]], [[0, 5], [1, 4], [2, 3], [3, 2], [4, 1]]), maxBlocks: 6 },
  { no: 7, title: '收集全部样本', tip: '五个样本，路线自己规划。用得块越少越厉害。', map: m([0, 0, 2], [[0, 3], [3, 3], [3, 0], [6, 0], [6, 6]], [[1, 1], [2, 1], [4, 4], [5, 4]]), maxBlocks: 14 },
];

export const countBlocks = (prog: Block[]) => prog.reduce((n, b) => n + (b.op === 'loop' ? 1 + b.body.length : 1), 0);
/** 程序展开成一步一步的指令 */
export const flatten = (prog: Block[]): Op[] => prog.flatMap((b) => (b.op === 'loop' ? Array.from({ length: b.n }, () => b.body.map((x) => x.op)).flat() : [b.op]));

export interface Step {
  x: number;
  y: number;
  dir: Dir;
  /** 这一步执行的指令序号 */
  i: number;
  got: string[];
  crash: '' | 'rock' | 'edge';
}
/** 模拟执行，返回每一步之后的状态（最多 200 步，防止写出很长的程序） */
export function simulate(map: RoverMap, prog: Block[]): Step[] {
  const ops = flatten(prog).slice(0, 200);
  let { x, y, dir } = map.start;
  const got: string[] = map.stars.includes(key(x, y)) ? [key(x, y)] : [];
  const steps: Step[] = [];
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    if (op === 'L') dir = ((dir + 3) % 4) as Dir;
    else if (op === 'R') dir = ((dir + 1) % 4) as Dir;
    else {
      const nx = x + (dir === 1 ? 1 : dir === 3 ? -1 : 0);
      const ny = y + (dir === 2 ? 1 : dir === 0 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) {
        steps.push({ x, y, dir, i, got: [...got], crash: 'edge' });
        break;
      }
      if (map.rocks.includes(key(nx, ny))) {
        steps.push({ x, y, dir, i, got: [...got], crash: 'rock' });
        break;
      }
      x = nx;
      y = ny;
      if (map.stars.includes(key(x, y)) && !got.includes(key(x, y))) got.push(key(x, y));
    }
    steps.push({ x, y, dir, i, got: [...got], crash: '' });
  }
  return steps;
}
