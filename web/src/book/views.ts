import type { Dir, View } from './types';

/** 从各个方向看（书转到哪个角度） */
export const DIR_VIEW: Record<Dir, View> = {
  front: { pitch: 80, yaw: 0 },
  back: { pitch: 80, yaw: 180 },
  // 书逆时针转 90°：左边转到近处，孩子看到的就是左面
  left: { pitch: 80, yaw: -90 },
  right: { pitch: 80, yaw: 90 },
  top: { pitch: 0, yaw: 0 },
};

export const DIR_LABEL: Record<Dir, string> = { front: '前面', back: '后面', left: '左面', right: '右面', top: '上面' };

/** 角度差（-180 ~ 180） */
export const angleDiff = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

/** 现在的角度算不算“从这个方向看”：转到差不多就行 */
export function isDirView(v: View, d: Dir): boolean {
  const t = DIR_VIEW[d];
  if (d === 'top') return v.pitch <= 22;
  return v.pitch >= 58 && Math.abs(angleDiff(v.yaw, t.yaw)) <= 25;
}

/** 现在大概是从哪个方向看（没有就 null） */
export function currentDir(v: View): Dir | null {
  for (const d of ['top', 'front', 'left', 'right', 'back'] as Dir[]) if (isDirView(v, d)) return d;
  return null;
}

/**
 * 小正方体从某个方向看到的形状：返回格子图（rows × cols，true 是有方块），第 0 行是最上面。
 * 坐标：x 向右、y 向近处、z 向上。
 *   前面：左右是 x；后面：左右反过来；
 *   左面：站在左边往右看，近处在右手边，所以左右是 y；右面反过来；
 *   上面：从上往下看，近处在下面
 */
export function projectCubes(cubes: number[][], dir: Dir): boolean[][] {
  if (!cubes.length) return [];
  const xs = cubes.map((c) => c[0]);
  const ys = cubes.map((c) => c[1]);
  const zs = cubes.map((c) => c[2]);
  const [x0, x1, y0, y1, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), Math.max(...zs)];
  const z0 = 0;
  let cols: number, rows: number, cell: (c: number[]) => [number, number];
  switch (dir) {
    case 'front':
      [cols, rows] = [x1 - x0 + 1, z1 - z0 + 1];
      cell = (c) => [z1 - c[2], c[0] - x0];
      break;
    case 'back':
      [cols, rows] = [x1 - x0 + 1, z1 - z0 + 1];
      cell = (c) => [z1 - c[2], x1 - c[0]];
      break;
    case 'left':
      [cols, rows] = [y1 - y0 + 1, z1 - z0 + 1];
      cell = (c) => [z1 - c[2], c[1] - y0];
      break;
    case 'right':
      [cols, rows] = [y1 - y0 + 1, z1 - z0 + 1];
      cell = (c) => [z1 - c[2], y1 - c[1]];
      break;
    default:
      [cols, rows] = [x1 - x0 + 1, y1 - y0 + 1];
      cell = (c) => [c[1] - y0, c[0] - x0];
  }
  const grid = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  for (const c of cubes) {
    const [r, k] = cell(c);
    grid[r][k] = true;
  }
  return grid;
}

/** 两个形状看起来一样吗 */
export const sameGrid = (a: boolean[][], b: boolean[][]) => JSON.stringify(a) === JSON.stringify(b);
