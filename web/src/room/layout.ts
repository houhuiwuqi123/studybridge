import { SLOT_MAP, SLOTS } from './catalog';
import { plaster, warmPlanks } from './cozy';

/**
 * 书屋的样子：每件家具的款式和位置（长按挪）、墙纸和地板的花样 + 颜色、房子外观（院子、灯光跟着季节和时间，不存）。
 * 存法：本机 localStorage 一份（没绑定设备也能装扮），绑定了孩子再同步到后端 kid/room（谁新用谁）
 */

export const ROOM = 10;
export const HALF = ROOM / 2;

export interface Layout {
  v: 2;
  wall: string;
  floor: string;
  /** 墙纸 / 地板换的颜色（'' = 花样自己的颜色） */
  wallColor: string;
  floorColor: string;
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
  draw: Draw;
  /** 换成别的颜色时怎么画（同一个花样，底色换成 c） */
  paint: (c: string) => Draw;
  /** 插画贴图（2026-12-21，art-work/room-illust/texture.py，无缝平铺）：有就用图，不能换颜色；读不出来用 draw */
  img?: string;
}
type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

/** 把颜色调亮（amt > 0）或调暗（amt < 0） */
export function tone(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
  const [r, g, b] = [f((n >> 16) & 255), f((n >> 8) & 255), f(n & 255)];
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
/** 花纹的颜色：一般比底色亮一点（深色底亮得多些）；底色已经很浅（奶白之类）就调暗一点，不然看不出花纹 */
const dark = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 110;
};
const light = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 220;
};
const accent = (c: string, amt = 0.3) => (dark(c) ? tone(c, amt) : light(c) ? tone(c, -0.08) : tone(c, amt * 0.6));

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
  // 插画墙纸（2026-12-21 书屋改插画风，设计总监评审通过）：奶油色底、淡淡的鼠尾草绿小叶子
  { id: 'leaf', name: '小叶子', unlock: 0, swatch: '#fbefdc', draw: plain('#fbefdc'), paint: (c) => plain(c), img: 'room/wall.cream.webp' },
  // 暖木小屋（图1 的样子）：手抹的暖色灰泥
  { id: 'plaster', name: '暖灰泥', unlock: 0, swatch: '#f0d3ad', draw: plaster('#f0d3ad'), paint: (c) => plaster(c) },
  { id: 'lilac', name: '小圆点', unlock: 0, swatch: '#c9b3ea', draw: dots('#cdb8ee', '#dccbf5'), paint: (c) => dots(c, accent(c)) },
  { id: 'cream', name: '宽条纹', unlock: 0, swatch: '#f6e3c0', draw: stripes('#f6e3c0', '#fbeed6'), paint: (c) => stripes(c, accent(c)) },
  { id: 'mint', name: '纯色', unlock: 0, swatch: '#bfe8d5', draw: plain('#bfe8d5'), paint: (c) => plain(c) },
  { id: 'sky', name: '细条纹', unlock: 30, swatch: '#a9d4f5', draw: stripes('#a9d4f5', '#bfe0fa', 10), paint: (c) => stripes(c, accent(c), 10) },
  { id: 'peach', name: '蜜桃圆点', unlock: 60, swatch: '#fbc6b3', draw: dots('#fbc6b3', '#fdd9cc'), paint: (c) => dots(c, accent(c, 0.4)) },
  { id: 'space', name: '星星', unlock: 150, swatch: '#2c3e66', draw: stars('#2c3e66', '#fbe7a0'), paint: (c) => stars(c, dark(c) ? '#fbe7a0' : tone(c, -0.35)) },
];
/** 墙纸能换的颜色 */
export const WALL_COLORS: Paint[] = [
  { id: '#f7efe2', name: '奶白' },
  { id: '#f9cfd8', name: '樱花粉' },
  { id: '#f8e6a0', name: '柠檬黄' },
  { id: '#bfe8d5', name: '薄荷绿' },
  { id: '#b9dcf7', name: '天空蓝' },
  { id: '#d4c4f0', name: '薰衣草' },
  { id: '#f7b9a4', name: '珊瑚橙' },
  { id: '#2c3e66', name: '夜空蓝' },
];
export interface Paint {
  id: string;
  name: string;
}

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
  // 插画地板（2026-12-21）：浅色原木，比家具浅一档，家具轮廓才清楚（STYLE.md 第 2 节）
  { id: 'paleoak', name: '浅橡木', unlock: 0, swatch: '#dfb68d', draw: planks('#dfb68d', '#c9a074'), paint: (c) => planks(c, tone(c, -0.12)), img: 'room/floor.oak.webp' },
  { id: 'warm', name: '暖木宽板', unlock: 0, swatch: '#c98a55', draw: warmPlanks('#c98a55', '#7a4a2a'), paint: (c) => warmPlanks(c, tone(c, -0.45)) },
  { id: 'oak', name: '木地板', unlock: 0, swatch: '#e6c08a', draw: planks('#e6c08a', '#d3a96f'), paint: (c) => planks(c, tone(c, -0.12)) },
  { id: 'walnut', name: '深木地板', unlock: 0, swatch: '#b07a4f', draw: planks('#b98459', '#9f6b43'), paint: (c) => planks(tone(c, -0.15), tone(c, -0.3)) },
  { id: 'check', name: '棋盘格', unlock: 40, swatch: '#f3ead8', draw: tiles('#f3ead8', '#d9c9a8'), paint: (c) => tiles(c, tone(c, -0.15)) },
  { id: 'grass', name: '圆点地毯', unlock: 90, swatch: '#9fd39a', draw: dots('#9fd39a', '#b6e0b0'), paint: (c) => dots(c, accent(c)) },
  { id: 'candy', name: '糖果格', unlock: 180, swatch: '#f7c6d5', draw: tiles('#f7c6d5', '#c8e4f7'), paint: (c) => tiles(c, tone(c, 0.45)) },
];
/** 地板能换的颜色 */
export const FLOOR_COLORS: Paint[] = [
  { id: '#e6c08a', name: '原木' },
  { id: '#efe3cc', name: '白橡' },
  { id: '#a7744b', name: '胡桃' },
  { id: '#b5523b', name: '樱桃红' },
  { id: '#d8d4cc', name: '浅灰' },
  { id: '#8fc9b5', name: '青绿' },
  { id: '#f2c1cf', name: '粉色' },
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
  { id: 'cottage', name: '暖木小屋', unlock: 0, swatch: '#a0603a', outer: '#efd6b0', roof: '#b0683e', roofEdge: '#7a4a2a', base: '#b8a58c', trim: '#9a6438' },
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
  { id: 'spring', name: '春天草地', unlock: 0, swatch: '#8fd17f', ground: '#9fd88a', ground2: '#8bcb78', path: '#ead7b0', fence: '#c98a55', tree: 'round', flowers: ['#f29bb2', '#f5c542', '#ffffff'], sky: ['#bfe6ff', '#eaf7ff'] },
  { id: 'autumn', name: '秋天果园', unlock: 0, swatch: '#e9a54a', ground: '#d8c27a', ground2: '#cdb46a', path: '#e9d3a8', fence: '#c98a55', tree: 'autumn', flowers: ['#e85d4a', '#f5a742'], sky: ['#ffe2bd', '#fff4e3'] },
  { id: 'snow', name: '冬天雪地', unlock: 0, swatch: '#e9f2fa', ground: '#f4f8fc', ground2: '#e3edf6', path: '#cfdbe6', fence: '#a86c3d', tree: 'pine', flowers: [], sky: ['#cfe2f3', '#f1f6fb'] },
  { id: 'summer', name: '夏天草地', unlock: 0, swatch: '#78c260', ground: '#86cf6e', ground2: '#78c260', path: '#e6d2a6', fence: '#c98a55', tree: 'round', flowers: ['#f5c542', '#e85d4a', '#ffffff'], sky: ['#9fd6ff', '#e3f4ff'] },
];

export const LIGHTS: { id: Layout['light']; name: string; emoji: string }[] = [
  { id: 'day', name: '白天', emoji: '☀️' },
  { id: 'dusk', name: '傍晚', emoji: '🌇' },
  { id: 'night', name: '夜里', emoji: '🌙' },
];

/** 第一次打开的书屋：每件家具用第一个款式 */
export function defaultLayout(): Layout {
  return { v: 2, wall: 'leaf', floor: 'paleoak', wallColor: '', floorColor: '', house: 'cottage', yard: 'spring', light: 'day', styles: {}, pos: {} };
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
    wallColor: pickId(WALL_COLORS, l.wallColor, ''),
    floorColor: pickId(FLOOR_COLORS, l.floorColor, ''),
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
