import * as THREE from 'three-stage';
import { imageCard, type PaperTextures } from '../vendor/papercraft/paperkit-3d.js';
import type { Print } from '../types';

/**
 * 脚本里没有画好的素材时，用画布现画一张纸卡：表情符号贴纸（emoji:🔊）、写字的小牌子、带字的卡片、翻盖。
 * 画成透明底的图，再交给工具包的 imageCard 做成有厚度、有剪口的纸卡。
 */
const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

/** 表情符号贴纸：符号外面一圈白纸边（剪下来的样子），背面牛皮纸 */
export function emojiCard(emoji: string, paper: PaperTextures, height: number) {
  const S = 320;
  const pad = 26;
  const inner = document.createElement('canvas');
  inner.width = inner.height = S;
  const ig = inner.getContext('2d')!;
  ig.font = `${S - pad * 2 - 30}px ${EMOJI_FONT}`;
  ig.textAlign = 'center';
  ig.textBaseline = 'middle';
  ig.fillText(emoji, S / 2, S / 2 + 12);
  // 白纸边：把符号的剪影往四周挪着描一圈，涂白
  const sil = document.createElement('canvas');
  sil.width = sil.height = S;
  const sg = sil.getContext('2d')!;
  for (let a = 0; a < 24; a++) {
    const t = (a / 24) * Math.PI * 2;
    sg.drawImage(inner, Math.cos(t) * 14, Math.sin(t) * 14);
  }
  sg.globalCompositeOperation = 'source-in';
  sg.fillStyle = '#fffaf0';
  sg.fillRect(0, 0, S, S);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.drawImage(sil, 0, 0);
  g.drawImage(inner, 0, 0);
  return imageCard(trim(c), { height, paper, rim: 0.04, contact: 0.2 });
}

interface TextCardOpts {
  /** 卡片颜色 */
  color?: string;
  /** 大字（第一行）和小字 */
  lines: string[];
  emoji?: string;
  /** 宽高比（宽 / 高） */
  ratio?: number;
  /** 每行一样大（一句话折成的几行） */
  even?: boolean;
}
/** 写字的卡片（小牌子、翻盖、展板） */
export function textCard(paper: PaperTextures, height: number, o: TextCardOpts) {
  return imageCard(textCanvas(o), { height, paper, rim: 0.04, contact: 0.2 });
}
/** 卡片画成透明底的图 */
function textCanvas(o: TextCardOpts) {
  const H = 300;
  const W = Math.round(H * (o.ratio ?? 1.4));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const r = 34;
  g.beginPath();
  g.roundRect(6, 6, W - 12, H - 12, r);
  g.fillStyle = o.color ?? '#fffaf0';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(80,55,30,0.35)';
  g.stroke();
  const dark = luminance(o.color ?? '#fffaf0') < 0.5;
  g.fillStyle = dark ? '#fffaf0' : '#3a2c1c';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lines = o.lines.filter(Boolean).slice(0, 3);
  let y = H / 2;
  if (o.emoji) {
    g.font = `${lines.length ? 96 : 150}px ${EMOJI_FONT}`;
    g.fillText(o.emoji, W / 2, lines.length ? H * 0.34 : H / 2 + 8);
    y = H * 0.72;
  }
  if (lines.length && o.even) {
    const size = Math.min(...lines.map((l) => fitFont(g, l, W - 56, lines.length > 2 ? 62 : 76, 800)));
    const gap = size * 1.25;
    let ly = H / 2 - ((lines.length - 1) * gap) / 2;
    g.font = `800 ${size}px ${FONT}`;
    for (const l of lines) {
      g.fillText(l, W / 2, ly);
      ly += gap;
    }
  } else if (lines.length) {
    const big = fitFont(g, lines[0], W - 50, o.emoji ? 64 : 96);
    const rest = lines.slice(1);
    const total = big + rest.length * 46;
    let ly = (o.emoji ? y : H / 2) - (o.emoji ? 0 : total / 2 - big / 2);
    g.font = `900 ${big}px ${FONT}`;
    g.fillText(lines[0], W / 2, ly);
    ly += big / 2 + 30;
    for (const l of rest) {
      g.font = `700 ${fitFont(g, l, W - 50, 40, 700)}px ${FONT}`;
      g.fillText(l, W / 2, ly);
      ly += 46;
    }
  }
  return c;
}

/** 翻盖底下印的东西 → 几行字 */
export function printLines(p: Print): string[] {
  switch (p.t) {
    case 'title':
      return [p.text, p.sub ?? ''];
    case 'list':
      return p.items;
    case 'cards':
      return p.items.map((c) => `${c.term}：${c.def}`);
    case 'note':
      return [p.title, p.text];
    case 'img':
      return [p.label ?? ''];
    case 'views':
      return [p.label ?? ''];
    default:
      return 'text' in p ? [p.text] : [];
  }
}

interface FlapCardOpts {
  cover: string;
  under: string[];
  color?: string;
  ratio?: number;
  /** 转轴在哪：right 右边缘（默认，单张翻盖）；top 上沿（一排 ≥ 2 张的翻盖，设计总监 STYLE 13.10，翻开不压右边那张） */
  hinge?: 'right' | 'top';
  /** 上沿转轴翻到最开转多少弧度（director 按镜头视线算；不写 2.7） */
  lidAngle?: number;
}
/**
 * 翻盖：立着的贺卡。后面一层印着底下的内容，前面一层是封面，右边缘是转轴（往右打开，不挡左边站着的角色；一排的用上沿转轴，见 hinge）；
 * open(k)：0 合着，1 打开（封面朝镜头这边转开约 115°，像打开的贺卡立着，露出里面）。
 */
export function flapCard(paper: PaperTextures, height: number, o: FlapCardOpts) {
  const ratio = o.ratio ?? 1.2;
  const w = height * ratio;
  const g = new THREE.Group();
  // 一句长话折成几行（卡片上最多 3 行）
  const per = Math.max(5, Math.round(ratio * 7));
  const lines = o.under.filter(Boolean).flatMap((l) => (l.length <= per ? [l] : (l.match(new RegExp(`.{1,${per}}`, 'gu')) ?? [l])));
  const back = imageCard(textCanvas({ lines: lines.slice(0, 3), color: '#fffaf0', ratio, even: true }), { height, paper, rim: 0.04, contact: 0.2 });
  g.add(back);
  const hinge = new THREE.Group();
  const ch = height * 0.995;
  const face = o.color ?? '#f6c453';
  // 上沿转轴的盖子翻起来露的是内面、背着主光：内面 = 正面色和奶油色 7:3，再加一点自发光，孩子还认得出是哪张的盖子
  // （设计总监 12-25 第 4 轮：蓝的翻开成灰黑、绿的成橄榄；一排靠颜色对应，不统一成牛皮纸色；单张右转轴照旧牛皮纸）
  const inner = o.hinge === 'top' ? mixHex(face, '#f6ead7', 0.3) : undefined;
  const cover = imageCard(textCanvas({ lines: [o.cover, '点我打开'], color: face, ratio }), { height: ch, paper, rim: 0.04, contact: 0, back: 'kraft', backColor: inner ?? null });
  if (inner) {
    const bm = cover.userData.backMat as THREE.MeshStandardMaterial | undefined;
    if (bm) {
      bm.emissive.set(inner);
      bm.emissiveIntensity = 0.38;
    }
  }
  hinge.add(cover);
  g.add(hinge);
  if (o.hinge === 'top') {
    // 上沿转轴：封面底边朝镜头这边掀起来，翻过视线（镜头俯 45°）立到卡片上面、往前斜，转 lidAngle（刚过视线 8°，默认 2.7 ≈ 155°）：
    // 从镜头看是卡片上沿上方一条窄窄的牛皮纸背面，露出底下的字，左右不伸出去（不压同一排旁边那张）
    hinge.position.set(0, ch, 0.09);
    cover.position.y = -ch;
    const A = o.lidAngle ?? 2.7;
    const open = (k: number) => {
      hinge.rotation.x = -k * A;
    };
    return { node: g, open };
  }
  hinge.position.set(w / 2, 0, 0.09);
  cover.position.x = -w / 2;
  const open = (k: number) => {
    hinge.rotation.y = k * 2.0;
    // 打开的时候封面稍微离开地面一点，免得转的时候擦进地里
    hinge.position.y = Math.min(1, Math.abs(k)) * 0.04;
  };
  return { node: g, open };
}

/** 两个 #rrggbb 按 t 混（0 = a，1 = b） */
function mixHex(a: string, b: string, t: number) {
  const p = (h: string) => {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(h.trim());
    const x = m ? (m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]) : 'f6c453';
    return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16));
  };
  const [ca, cb] = [p(a), p(b)];
  return '#' + ca.map((v, i) => Math.round(v + (cb[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
function fitFont(g: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight = 900) {
  let s = size;
  for (; s > 18; s -= 4) {
    g.font = `${weight} ${s}px ${FONT}`;
    if (g.measureText(text).width <= maxW) break;
  }
  return s;
}
function luminance(hex: string) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})/i.exec(hex);
  if (!m) return 1;
  const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}
/** 裁掉四周的透明边（纸卡的底边要贴着地） */
function trim(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!;
  const { data, width: W, height: H } = g.getImageData(0, 0, c.width, c.height);
  let x0 = W;
  let y0 = H;
  let x1 = 0;
  let y1 = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (data[(y * W + x) * 4 + 3] > 20) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 <= x0 || y1 <= y0) return c;
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 3;
  out.height = y1 - y0 + 3;
  out.getContext('2d')!.drawImage(c, -x0 + 1, -y0 + 1);
  return out;
}
