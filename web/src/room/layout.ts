import { SLOT_MAP, SLOTS } from './catalog';

/**
 * 书屋的样子：家具位置固定，装扮只换款式——每件家具的款式、墙纸、地板、房子外观、院子、灯光。
 * 存法：本机 localStorage 一份（没绑定设备也能装扮），绑定了孩子再同步到后端 kid/room（谁新用谁）
 */

export const ROOM = 10;
export const HALF = ROOM / 2;

export interface Layout {
  v: 2;
  wall: string;
  floor: string;
  /** 房子外观（屋顶、外墙、地基） */
  house: string;
  /** 院子（地面、树、篱笆） */
  yard: string;
  light: 'day' | 'dusk' | 'night';
  /** 家具位子 → 款式 id */
  styles: Record<string, string>;
  /**
   * 长按挪过的家具 → 新位置（没挪过的用 catalog 里的默认位置）：
   *   地上的是 (x, z)；挂墙的是沿墙的位置（后墙用 x、左墙用 z）+ 离地高度 y
   */
  pos: Record<string, Pos>;
}
export interface Pos {
  x: number;
  z: number;
  y?: number;
}

export interface Theme {
  id: string;
  name: string;
  unlock: number;
  /** 色块（选择器里显示） */
  swatch: string;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

const stripes = (a: string, b: string, n = 8) => (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  ctx.fillStyle = a;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = b;
  for (let i = 0; i < n; i++) ctx.fillRect((i * w) / n, 0, w / n / 2, h);
};
const dots = (a: string, b: string) => (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  ctx.fillStyle = a;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = b;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      ctx.beginPath();
      ctx.arc(((x + (y % 2) * 0.5) * w) / 8 + 8, (y * h) / 8 + 16, 6, 0, Math.PI * 2);
      ctx.fill();
    }
};
const plain = (a: string) => (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  ctx.fillStyle = a;
  ctx.fillRect(0, 0, w, h);
};
const stars = (a: string, b: string) => (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  ctx.fillStyle = a;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = b;
  ctx.font = '26px sans-serif';
  for (let i = 0; i < 26; i++) ctx.fillText(i % 3 ? '✦' : '★', (i * 89) % w, ((i * 53) % h) + 20);
};

export const WALLS: Theme[] = [
  { id: 'lilac', name: '薰衣草圆点', unlock: 0, swatch: '#c9b3ea', draw: dots('#cdb8ee', '#dccbf5') },
  { id: 'cream', name: '奶油条纹', unlock: 0, swatch: '#f6e3c0', draw: stripes('#f6e3c0', '#fbeed6') },
  { id: 'mint', name: '薄荷绿', unlock: 0, swatch: '#bfe8d5', draw: plain('#bfe8d5') },
  { id: 'sky', name: '天空蓝条纹', unlock: 30, swatch: '#a9d4f5', draw: stripes('#a9d4f5', '#bfe0fa', 10) },
  { id: 'peach', name: '蜜桃圆点', unlock: 60, swatch: '#fbc6b3', draw: dots('#fbc6b3', '#fdd9cc') },
  { id: 'space', name: '星空', unlock: 150, swatch: '#2c3e66', draw: stars('#2c3e66', '#fbe7a0') },
];

const planks = (a: string, b: string) => (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  ctx.fillStyle = a;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = b;
  for (let i = 0; i <= 8; i++) ctx.fillRect(0, (i * h) / 8 - 1, w, 3);
  for (let i = 0; i < 8; i++) ctx.fillRect(((i * 37) % 8) * (w / 8), (i * h) / 8, 3, h / 8);
};
const tiles = (a: string, b: string) => (ctx: CanvasRenderingContext2D, w: number, h: number) => {
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      ctx.fillStyle = (x + y) % 2 ? a : b;
      ctx.fillRect((x * w) / 8, (y * h) / 8, w / 8, h / 8);
    }
};

export const FLOORS: Theme[] = [
  { id: 'oak', name: '原木地板', unlock: 0, swatch: '#e6c08a', draw: planks('#e6c08a', '#d3a96f') },
  { id: 'walnut', name: '胡桃木', unlock: 0, swatch: '#b07a4f', draw: planks('#b98459', '#9f6b43') },
  { id: 'check', name: '棋盘格', unlock: 40, swatch: '#f3ead8', draw: tiles('#f3ead8', '#d9c9a8') },
  { id: 'grass', name: '草地地毯', unlock: 90, swatch: '#9fd39a', draw: dots('#9fd39a', '#b6e0b0') },
  { id: 'candy', name: '糖果格', unlock: 180, swatch: '#f7c6d5', draw: tiles('#f7c6d5', '#c8e4f7') },
];

/** 房子外观：外墙、屋顶、地基、门框的颜色 */
export interface HouseStyle {
  id: string;
  name: string;
  unlock: number;
  swatch: string;
  outer: string;
  roof: string;
  roofEdge: string;
  base: string;
  trim: string;
}
export const HOUSES: HouseStyle[] = [
  { id: 'cream', name: '奶油小屋', unlock: 0, swatch: '#e8604c', outer: '#f6e7cf', roof: '#e8604c', roofEdge: '#c94a37', base: '#c9b8a0', trim: '#fffaf0' },
  { id: 'mint', name: '薄荷小屋', unlock: 0, swatch: '#3fb5a8', outer: '#e3f4ec', roof: '#3fb5a8', roofEdge: '#2e8f84', base: '#b9c9bd', trim: '#fffaf0' },
  { id: 'blue', name: '蓝白小屋', unlock: 40, swatch: '#4a90d9', outer: '#f4f8fc', roof: '#4a90d9', roofEdge: '#2f6fb3', base: '#b8c4d2', trim: '#ffffff' },
  { id: 'wood', name: '木头小屋', unlock: 80, swatch: '#a86c3d', outer: '#d9a874', roof: '#7a4a2a', roofEdge: '#5a3a26', base: '#9a8a7a', trim: '#f3dcb8' },
  { id: 'candy', name: '糖果城堡', unlock: 200, swatch: '#f29bb2', outer: '#fde3ea', roof: '#f29bb2', roofEdge: '#d97393', base: '#e9c8d4', trim: '#fff6c8' },
];

/** 院子：地面、篱笆、周围的树 */
export interface YardStyle {
  id: string;
  name: string;
  unlock: number;
  swatch: string;
  ground: string;
  ground2: string;
  path: string;
  fence: string;
  tree: 'round' | 'autumn' | 'pine';
  flowers: string[];
  /** 页面背景（天空）：白天的上下两种颜色 */
  sky: [string, string];
}
/** 院子的四季：不让孩子选，跟着设备日期走（见 clock.ts） */
export const YARDS: YardStyle[] = [
  { id: 'spring', name: '春天草地', unlock: 0, swatch: '#8fd17f', ground: '#9fd88a', ground2: '#8bcb78', path: '#ead7b0', fence: '#fffaf0', tree: 'round', flowers: ['#f29bb2', '#f5c542', '#ffffff'], sky: ['#bfe6ff', '#eaf7ff'] },
  { id: 'autumn', name: '秋天果园', unlock: 0, swatch: '#e9a54a', ground: '#d8c27a', ground2: '#cdb46a', path: '#e9d3a8', fence: '#c98a55', tree: 'autumn', flowers: ['#e85d4a', '#f5a742'], sky: ['#ffe2bd', '#fff4e3'] },
  { id: 'snow', name: '冬天雪地', unlock: 0, swatch: '#e9f2fa', ground: '#f4f8fc', ground2: '#e3edf6', path: '#cfdbe6', fence: '#a86c3d', tree: 'pine', flowers: [], sky: ['#cfe2f3', '#f1f6fb'] },
  { id: 'summer', name: '夏天草地', unlock: 0, swatch: '#78c260', ground: '#86cf6e', ground2: '#78c260', path: '#e6d2a6', fence: '#fffaf0', tree: 'round', flowers: ['#f5c542', '#e85d4a', '#ffffff'], sky: ['#9fd6ff', '#e3f4ff'] },
];

export const LIGHTS: { id: Layout['light']; name: string; emoji: string }[] = [
  { id: 'day', name: '白天', emoji: '☀️' },
  { id: 'dusk', name: '傍晚', emoji: '🌇' },
  { id: 'night', name: '夜里', emoji: '🌙' },
];

/** 第一次打开的书屋：每件家具用第一个款式 */
export function defaultLayout(): Layout {
  return { v: 2, wall: 'lilac', floor: 'oak', house: 'cream', yard: 'spring', light: 'day', styles: {}, pos: {} };
}

const pickId = <T extends { id: string }>(list: T[], id: unknown, def: string) => (list.some((t) => t.id === id) ? (id as string) : def);

/** 读到的布局不完整 / 是旧格式（v1 自由摆放）时修一修：保留墙纸地板灯光，款式用默认 */
export function normalize(l: Partial<Layout> | null | undefined): Layout {
  const d = defaultLayout();
  if (!l || typeof l !== 'object') return d;
  const styles: Record<string, string> = {};
  const raw = l.v === 2 && l.styles && typeof l.styles === 'object' ? l.styles : {};
  for (const [k, v] of Object.entries(raw)) if (SLOT_MAP[k]?.styles.some((s) => s.id === v)) styles[k] = v;
  const pos: Record<string, Pos> = {};
  const rawPos = l.v === 2 && l.pos && typeof l.pos === 'object' ? l.pos : {};
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 50;
  for (const [k, v] of Object.entries(rawPos)) {
    if (!SLOT_MAP[k] || !v || !num(v.x) || !num(v.z)) continue;
    pos[k] = num(v.y) ? { x: v.x, z: v.z, y: v.y } : { x: v.x, z: v.z };
  }
  return {
    v: 2,
    wall: pickId(WALLS, l.wall, d.wall),
    floor: pickId(FLOORS, l.floor, d.floor),
    house: pickId(HOUSES, l.house, d.house),
    yard: pickId(YARDS, l.yard, d.yard),
    light: pickId(LIGHTS, l.light, d.light) as Layout['light'],
    styles,
    pos,
  };
}

/** 这个位子现在的款式 id */
export const styleIdOf = (l: Layout, slotId: string) => l.styles[slotId] ?? SLOTS.find((s) => s.id === slotId)?.styles[0].id ?? '';

const key = (childId: number) => `STUDYBRIDGES_KID_ROOM_${childId || 'guest'}`;

export function loadLocal(childId: number): { layout: Layout; updated: number } | null {
  try {
    const raw = localStorage.getItem(key(childId));
    if (!raw) return null;
    const o = JSON.parse(raw);
    return { layout: normalize(o.layout), updated: Number(o.updated) || 0 };
  } catch {
    return null;
  }
}

export function saveLocal(childId: number, layout: Layout, updated: number) {
  try {
    localStorage.setItem(key(childId), JSON.stringify({ layout, updated }));
  } catch {
    /* 隐私模式 / 空间满 */
  }
}
