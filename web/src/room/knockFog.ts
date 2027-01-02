/**
 * 敲屏幕 v2“哈气画画”的画面（STYLE 15.8；做法 ARCH 第 11 节）：
 *   单独一个小 <svg>（≤ 屏宽 1/4），画在页面最上面一层，不进 three；
 *   雾只用 radialGradient（不用 SVG 滤镜、不用 CSS blur）；长出 / 淡掉只改外层的 transform / opacity；
 *   画的线是 mask 里的黑线（把雾擦掉露出后面），用 stroke-dashoffset 按笔顺露出来；两边各一道 1 px 奶油亮边；
 *   擦：mask 里一个黑圆从点的地方长大，250 ms 清完；星星是 ≤ 5 个小元素的 transform / opacity。
 *   整层建一次，收起来 display: none 留着下次用。
 */

import * as THREE from 'three';
import type { KnockHost, KnockHow, KnockLine } from './knock';

const SVG = 'http://www.w3.org/2000/svg';
const CREAM = '#fffaf0';
let uid = 0;

export type FogPic = 'star' | 'smile' | 'heart';
/** 一笔：屏幕 px，相对雾中心 */
type Stroke = { pts: [number, number][]; len: number; cum: number[] };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** 三个图（归一化到 [-1, 1]，y 往下）：星星一笔、笑脸四笔（圆、两点、嘴）、爱心两笔（左右各一半） */
function shape(pic: FogPic): [number, number][][] {
  const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n: number) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = a0 + ((a1 - a0) * i) / n;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as [number, number];
    });
  if (pic === 'star') {
    const pts: [number, number][] = [];
    for (let k = 0; k <= 5; k++) {
      const a = -Math.PI / 2 + ((k * 4 * Math.PI) / 5) % (Math.PI * 2);
      pts.push([Math.cos(a), Math.sin(a) * 0.95 + 0.05]);
    }
    // 一笔画完：每条边中间补几个点，好让抖动均匀
    const out: [number, number][] = [];
    for (let k = 0; k < pts.length - 1; k++) for (let i = 0; i < 8; i++) out.push([pts[k][0] + ((pts[k + 1][0] - pts[k][0]) * i) / 8, pts[k][1] + ((pts[k + 1][1] - pts[k][1]) * i) / 8]);
    out.push(pts[pts.length - 1]);
    return [out];
  }
  if (pic === 'smile') {
    return [
      arc(0, 0, 1, -Math.PI / 2, (Math.PI * 3) / 2 - 0.15, 36),
      [
        [-0.36, -0.28],
        [-0.34, -0.24],
      ],
      [
        [0.34, -0.28],
        [0.36, -0.24],
      ],
      arc(0, 0.02, 0.55, 0.35, Math.PI - 0.35, 14),
    ];
  }
  // 爱心：x = 16 sin³t，y = 13 cos t − 5 cos 2t − 2 cos 3t − cos 4t（y 朝上），从上面的凹口分两笔画到底尖
  const half = (sgn: number) =>
    Array.from({ length: 25 }, (_, i) => {
      const t = (i / 24) * Math.PI;
      const x = 16 * Math.sin(t) ** 3 * sgn;
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      return [x / 16, -(y - 1.5) / 16] as [number, number];
    });
  return [half(-1), half(1)];
}

export class FogArt {
  readonly el: HTMLDivElement;
  private svg: SVGSVGElement;
  private fogPath: SVGPathElement;
  private grad: SVGStopElement[];
  private shade: SVGPathElement;
  private pen: SVGCircleElement;
  private drops: SVGGElement;
  private maskLines: SVGGElement;
  private edgeLines: SVGGElement;
  private wipeDot: SVGCircleElement;
  private strokes: Stroke[] = [];
  private maskEls: SVGPathElement[] = [];
  private edgeEls: SVGPathElement[] = [];
  private stars: HTMLDivElement[] = [];
  /** 头在雾的哪一侧（屏幕，−1 左 / 1 右 / 0 不知道）：软影不往头那边出（测试员 c9b 读代码：近边离头 4 px，影子外扩 12 会压进头） */
  nearSide = 0;
  /** 雾的外框（页面 px） */
  box = { l: 0, t: 0, r: 0, b: 0 };
  w = 0;
  h = 0;
  /** 减少动态（STYLE 15.8 第 7 节）：雾淡入、图整幅出、擦是淡出、星星原地淡入淡出 */
  reduced = false;
  /** 图（缩放后）的宽高 px：爪子画小图按它缩 */
  picW = 0;
  picH = 0;
  /** 总长（px），画的进度按长度分 */
  total = 0;

  constructor(parent: HTMLElement) {
    const id = `kf${++uid}`;
    const d = document.createElement('div');
    d.className = 'knock-fog';
    Object.assign(d.style, { position: 'absolute', left: '0', top: '0', display: 'none', pointerEvents: 'auto', willChange: 'opacity, transform', transformOrigin: '50% 50%' });
    // 磨砂纸纹 0.08，按雾的软边淡出（静态的 CSS 背景，只画一次）
    const grain = document.createElement('div');
    Object.assign(grain.style, {
      position: 'absolute',
      inset: '0',
      backgroundImage: 'var(--grain)',
      opacity: '0.08',
      borderRadius: '50%',
      maskImage: 'radial-gradient(closest-side, #000 60%, transparent 100%)',
      webkitMaskImage: 'radial-gradient(closest-side, #000 60%, transparent 100%)',
      pointerEvents: 'none',
    });
    d.appendChild(grain);
    const svg = document.createElementNS(SVG, 'svg');
    Object.assign(svg.style, { position: 'absolute', left: '0', top: '0', overflow: 'visible', pointerEvents: 'none' });
    svg.innerHTML =
      `<defs><radialGradient id="${id}g"><stop offset="0" stop-color="${CREAM}"/><stop offset="0.6" stop-color="${CREAM}"/><stop offset="1" stop-color="${CREAM}" stop-opacity="0"/></radialGradient>` +
      `<mask id="${id}m" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="4000" height="4000"><rect x="-2000" y="-2000" width="4000" height="4000" fill="#fff"/><g class="ml" fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round"/><circle class="mw" r="0" fill="#000"/></mask></defs>` +
      `<radialGradient id="${id}s"><stop offset="0" stop-color="#7a4a2a" stop-opacity="0"/><stop offset="0.78" stop-color="#7a4a2a" stop-opacity="0"/><stop offset="0.9" stop-color="#7a4a2a" stop-opacity="0.18"/><stop offset="1" stop-color="#7a4a2a" stop-opacity="0"/></radialGradient>` +
      `<radialGradient id="${id}p"><stop offset="0" stop-color="${CREAM}" stop-opacity="0.8"/><stop offset="0.5" stop-color="${CREAM}" stop-opacity="0.8"/><stop offset="1" stop-color="${CREAM}" stop-opacity="0"/></radialGradient>` +
      `<g mask="url(#${id}m)"><path class="sh" fill="url(#${id}s)"/><path class="fg" fill="url(#${id}g)"/><g class="dr"/><g class="el" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g><circle class="pn" r="6" fill="url(#${id}p)" opacity="0"/>`;
    d.appendChild(svg);
    parent.appendChild(d);
    this.el = d;
    this.svg = svg;
    this.fogPath = svg.querySelector('.fg')!;
    this.grad = [...svg.querySelectorAll(`#${id}g stop`)] as SVGStopElement[];
    this.shade = svg.querySelector('.sh')!;
    this.pen = svg.querySelector('.pn')!;
    this.drops = svg.querySelector('.dr')!;
    this.maskLines = svg.querySelector('.ml')!;
    this.edgeLines = svg.querySelector('.el')!;
    this.wipeDot = svg.querySelector('.mw')!;
  }

  /**
   * 摆好一片新雾：中心 (cx, cy)、宽 w（高 0.65～0.75 w）；画 pic；夜里雾淡一点、亮边淡一点。
   * 线宽 7～9 px；图占雾宽 55%，路径抖 ±1.5 px
   */
  setup(cx: number, cy: number, w: number, h: number, pic: FogPic, night: boolean) {
    this.w = w;
    this.h = h;
    this.box = { l: cx - w / 2, t: cy - h / 2, r: cx + w / 2, b: cy + h / 2 };
    const s = this.svg;
    s.setAttribute('width', String(w));
    s.setAttribute('height', String(h));
    s.setAttribute('viewBox', `${-w / 2} ${-h / 2} ${w} ${h}`);
    Object.assign(this.el.style, { width: `${w}px`, height: `${h}px`, transform: `translate3d(${cx - w / 2}px, ${cy - h / 2}px, 0) scale(0.6)`, opacity: '0', display: 'block' });
    // 雾的深浅：白天 0.78、夜里 0.45（不吃夜色；设计总监 c9a：白天 0.55 在浅地板上几乎看不见）
    const a = night ? 0.45 : 0.78;
    this.grad[0].setAttribute('stop-opacity', String(a));
    this.grad[1].setAttribute('stop-opacity', String(a));
    // 不规则软椭圆：边上 3～4 个浅鼓包
    const bumps = 3 + Math.floor(Math.random() * 2);
    const ph = Math.random() * Math.PI * 2;
    let d = '';
    for (let i = 0; i <= 48; i++) {
      const t = (i / 48) * Math.PI * 2;
      // 鼓包 ≤ 半径 8%（设计总监 c9a：别像撕下来的纸片）
      const k = 1 + 0.05 * Math.sin(t * bumps + ph) + 0.02 * Math.sin(t * (bumps + 2) + ph * 1.7);
      const x = Math.cos(t) * (w / 2) * k;
      const y = Math.sin(t) * (h / 2) * k;
      d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    this.fogPath.setAttribute('d', `${d}Z`);
    // 白天雾外一圈软影（0 2px 10px walnut 0.18，画成环形渐变，不用滤镜）把雾从浅底上托出来；夜里不加
    this.shade.setAttribute('d', `${d}Z`);
    // 软影只往远离头的那边和下面出：横向外扩 6、再往远侧挪 6，近边正好和雾边齐
    const ex = this.nearSide ? 6 : 12;
    this.shade.setAttribute('transform', `translate(${(-this.nearSide * 6).toFixed(0)} 2) scale(${((w / 2 + ex) / (w / 2)).toFixed(3)} ${((h / 2 + 12) / (h / 2)).toFixed(3)})`);
    this.shade.style.display = night ? 'none' : '';
    this.pen.setAttribute('opacity', '0');
    // 外圈 30% 里 8～14 个小水珠，直径 2～4、左上 1 px 高光
    let dr = '';
    const nd = 8 + Math.floor(Math.random() * 7);
    for (let i = 0; i < nd; i++) {
      const t = Math.random() * Math.PI * 2;
      const rr = 0.72 + Math.random() * 0.24;
      const x = Math.cos(t) * (w / 2) * rr;
      const y = Math.sin(t) * (h / 2) * rr;
      const r = 1 + Math.random();
      dr += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${CREAM}" fill-opacity="0.5"/><circle cx="${(x - r * 0.35).toFixed(1)}" cy="${(y - r * 0.35).toFixed(1)}" r="0.5" fill="#fff" fill-opacity="0.8"/>`;
    }
    this.drops.innerHTML = dr;
    // 画的线
    // 线宽 8～9；线两边：白天 1.5 px walnut 0.22 暗湿边，夜里 1 px 奶油亮边 0.25（设计总监 c9a）
    // 夜里线宽取上限 9、亮边 0.35（设计总监 c9c：夜里爱心对比弱）
    const lw = night ? 9 : 8 + Math.random();
    const ew = night ? 1 : 1.5;
    this.maskLines.setAttribute('stroke-width', lw.toFixed(1));
    this.edgeLines.setAttribute('stroke-width', (lw + ew * 2).toFixed(1));
    this.edgeLines.setAttribute('stroke', night ? CREAM : '#7a4a2a');
    this.edgeLines.setAttribute('stroke-opacity', night ? '0.35' : '0.22');
    this.maskLines.innerHTML = '';
    this.edgeLines.innerHTML = '';
    this.wipeDot.setAttribute('r', '0');
    this.maskLines.setAttribute('stroke-opacity', '1');
    this.edgeLines.style.opacity = '1';
    // 图居中、宽占雾 55%，四周至少留 12 px 雾边（含半个线宽和抖动）：爱心下尖比上边长，不居中会画出雾框（测试员 c9a：−1 px）
    const raws = shape(pic);
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const st of raws)
      for (const [x, y] of st) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    const pad = 12 + lw / 2 + 1.5;
    const sc = Math.min(Math.max(w * 0.55, 76) / (x1 - x0), (h - 2 * pad) / (y1 - y0), (w - 2 * pad) / (x1 - x0));
    this.picW = (x1 - x0) * sc;
    this.picH = (y1 - y0) * sc;
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    const jit = () => (Math.random() * 2 - 1) * 1.5;
    this.strokes = [];
    this.maskEls = [];
    this.edgeEls = [];
    this.total = 0;
    for (const raw0 of raws) {
      const raw = raw0.map(([x, y]) => [x - mx, y - my] as [number, number]);
      // 抖动：隔几个点取一个随机偏移再连起来，像手画的（±1.5 px）
      let jx = jit();
      let jy = jit();
      const pts = raw.map(([x, y], i) => {
        if (i % 4 === 0) {
          jx = jx * 0.5 + jit() * 0.5;
          jy = jy * 0.5 + jit() * 0.5;
        }
        return [x * sc + jx, y * sc + jy] as [number, number];
      });
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const len = Math.max(1, cum[cum.length - 1]);
      const dd = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
      for (const [g, list] of [
        [this.maskLines, this.maskEls],
        [this.edgeLines, this.edgeEls],
      ] as const) {
        const el = document.createElementNS(SVG, 'path');
        el.setAttribute('d', dd);
        el.setAttribute('stroke-dasharray', `${(len + 2).toFixed(1)} ${(len + 2).toFixed(1)}`);
        el.setAttribute('stroke-dashoffset', (len + 2).toFixed(1));
        g.appendChild(el);
        list.push(el);
      }
      this.strokes.push({ pts, len, cum });
      this.total += len;
    }
  }

  /** 雾长出来：0.35 s 里 scale 0.6 → 1、透明 → 满（先快后慢）；u = 0～1 */
  grow(u: number) {
    const e = 1 - (1 - clamp01(u)) ** 3;
    const b = this.box;
    // 减少动态：不缩放，只 150 ms 淡入（u 按 0.35 s 走，这里换算成 0.15 s）
    if (this.reduced) {
      this.el.style.transform = `translate3d(${b.l}px, ${b.t}px, 0)`;
      this.el.style.opacity = clamp01((u * 0.35) / 0.15).toFixed(3);
      return;
    }
    this.el.style.transform = `translate3d(${b.l}px, ${b.t}px, 0) scale(${(0.6 + 0.4 * e).toFixed(3)})`;
    this.el.style.opacity = e.toFixed(3);
  }

  /** 笔顺画到 u（0～1，按长度）：返回这一刻线头在哪（页面 px）和是不是在两笔之间抬着笔 */
  draw(u: number): { x: number; y: number } {
    let want = clamp01(u) * this.total;
    let head: [number, number] = this.strokes[0]?.pts[0] ?? [0, 0];
    for (let k = 0; k < this.strokes.length; k++) {
      const s = this.strokes[k];
      const got = Math.min(s.len, Math.max(0, want));
      const off = (s.len + 2 - got).toFixed(1);
      this.maskEls[k].setAttribute('stroke-dashoffset', off);
      this.edgeEls[k].setAttribute('stroke-dashoffset', off);
      if (want > 0) head = this.at(s, got);
      want -= s.len;
    }
    // 线头的奶油软点（直径 6、羽化 3）：画着的时候在线头上
    this.pen.setAttribute('cx', head[0].toFixed(1));
    this.pen.setAttribute('cy', head[1].toFixed(1));
    if (u > 0 && u < 1) this.pen.setAttribute('opacity', '1');
    const b = this.box;
    return { x: b.l + this.w / 2 + head[0], y: b.t + this.h / 2 + head[1] };
  }
  /** 软点放到页面 (x, y)（画之前从爪子走到第 1 笔、画完走回爪子：产品 knock-v2-scope 只按不画的两条） */
  penAt(x: number, y: number) {
    const b = this.box;
    this.pen.setAttribute('cx', (x - b.l - this.w / 2).toFixed(1));
    this.pen.setAttribute('cy', (y - b.t - this.h / 2).toFixed(1));
    this.pen.setAttribute('opacity', '1');
  }
  /** 减少动态：图整幅 200 ms 淡入（擦开的线和两边的边一起）；v = 0 → 1 */
  picFade(v: number) {
    const k = clamp01(v);
    this.maskLines.setAttribute('stroke-opacity', k.toFixed(3));
    this.edgeLines.style.opacity = k.toFixed(3);
  }
  /** 画完软点淡掉（150 ms）：v = 1 → 0 */
  penFade(v: number) {
    this.pen.setAttribute('opacity', clamp01(v).toFixed(3));
  }

  /** 下一笔的起点（页面 px）：两笔之间手挪过去 */
  strokeStart(k: number) {
    const s = this.strokes[k];
    const b = this.box;
    return s ? { x: b.l + this.w / 2 + s.pts[0][0], y: b.t + this.h / 2 + s.pts[0][1] } : null;
  }
  /** 按长度算的每一笔从哪到哪（0～1） */
  strokeSpans() {
    let acc = 0;
    return this.strokes.map((s) => {
      const a = acc / this.total;
      acc += s.len;
      return [a, acc / this.total] as [number, number];
    });
  }

  private at(s: Stroke, d: number): [number, number] {
    for (let i = 1; i < s.pts.length; i++) {
      if (s.cum[i] >= d) {
        const f = (d - s.cum[i - 1]) / Math.max(1e-6, s.cum[i] - s.cum[i - 1]);
        return [s.pts[i - 1][0] + (s.pts[i][0] - s.pts[i - 1][0]) * f, s.pts[i - 1][1] + (s.pts[i][1] - s.pts[i - 1][1]) * f];
      }
    }
    return s.pts[s.pts.length - 1];
  }

  /** 线上均匀挑 n 个点（页面 px）：星星从这些地方冒 */
  linePoints(n: number) {
    const out: { x: number; y: number }[] = [];
    const b = this.box;
    for (let i = 0; i < n; i++) {
      let want = ((i + 0.5) / n) * this.total;
      for (const s of this.strokes) {
        if (want <= s.len) {
          const p = this.at(s, want);
          out.push({ x: b.l + this.w / 2 + p[0], y: b.t + this.h / 2 + p[1] });
          break;
        }
        want -= s.len;
      }
    }
    return out;
  }

  /** 擦：从 (x, y)（页面 px）一圈圈往外清，u = 0～1（250 ms） */
  wipe(x: number, y: number, u: number) {
    // 减少动态：200 ms 整片淡出（u 按 250 ms 走）
    if (this.reduced) return this.fade(1 - (u * 0.25) / 0.2);
    const b = this.box;
    const lx = x - (b.l + this.w / 2);
    const ly = y - (b.t + this.h / 2);
    const far = Math.max(...[
      [-this.w / 2, -this.h / 2],
      [this.w / 2, -this.h / 2],
      [-this.w / 2, this.h / 2],
      [this.w / 2, this.h / 2],
    ].map(([cx, cy]) => Math.hypot(cx - lx, cy - ly)));
    this.wipeDot.setAttribute('cx', lx.toFixed(1));
    this.wipeDot.setAttribute('cy', ly.toFixed(1));
    this.wipeDot.setAttribute('r', (far * 1.05 * clamp01(u)).toFixed(1));
    // 纸纹跟着淡（它不在 mask 里）
    (this.el.firstChild as HTMLElement).style.opacity = (0.08 * (1 - clamp01(u))).toFixed(3);
  }

  /** 整片淡掉（自己散 600 ms、被打断 0.6 s）：v = 1 → 0 */
  fade(v: number) {
    this.el.style.opacity = clamp01(v).toFixed(3);
  }

  /**
   * 擦掉的星星（照 15.6 修好四角星：奶油白、细长凹边四角、下垫 walnut，不用金色五角）：
   * 屏幕 px 14 / 12 / 10 / 8 / 8，每颗隔 50 ms 弹出（0 → 1.15 → 1、转 20°），往外飘 12～24 px，500 ms 淡完
   */
  sparks(parent: HTMLElement, pts: { x: number; y: number }[], night: boolean) {
    const sizes = [14, 12, 10, 8, 8];
    const b = this.box;
    const cx = (b.l + b.r) / 2;
    const cy = (b.t + b.b) / 2;
    const fill = night ? '#f3e6cf' : CREAM;
    const dpath = 'M0 -10 Q2.2 -2.2 7.2 0 Q2.2 2.2 0 10 Q-2.2 2.2 -7.2 0 Q-2.2 -2.2 0 -10 Z';
    this.stars.forEach((s) => s.remove());
    this.stars = pts.slice(0, 5).map((p, i) => {
      const s = sizes[i];
      const el = document.createElement('div');
      // 往外（离雾中心）、偏左右和斜上飘，不往下（脸、名字牌多在下面）
      let a = Math.atan2(p.y - cy, p.x - cx);
      if (Math.sin(a) > 0.3) a = Math.atan2(-Math.abs(Math.sin(a)) * 0.5, Math.cos(a) || 1);
      const dist = 12 + Math.random() * 12;
      el.dataset.dx = String(Math.cos(a) * dist);
      el.dataset.dy = String(Math.sin(a) * dist);
      el.dataset.delay = String(i * 0.05);
      Object.assign(el.style, { position: 'absolute', left: `${p.x - s / 2}px`, top: `${p.y - s / 2}px`, width: `${s}px`, height: `${s}px`, pointerEvents: 'none', transform: 'scale(0)', willChange: 'transform, opacity' });
      el.innerHTML = `<svg width="${s}" height="${s}" viewBox="-10 -10 20 20" style="overflow:visible"><path d="${dpath}" fill="rgba(122,74,42,0.35)" transform="translate(1 1)"/><path d="${dpath}" fill="${fill}"/></svg>`;
      parent.appendChild(el);
      return el;
    });
  }
  /** 星星走到 t 秒（从擦开始算）；都淡完返回 true */
  tickSparks(t: number, night: boolean) {
    let live = false;
    for (const el of this.stars) {
      const u = t - Number(el.dataset.delay);
      if (u < 0) {
        el.style.opacity = '0';
        live = true;
        continue;
      }
      // 减少动态：150 淡入 + 停 200 + 300 淡出 = 650 ms（设计总监 15.8 第 7 节；测试员 c9e：淡出只有 150）
      if (u >= (this.reduced ? 0.65 : 0.5)) {
        el.style.opacity = '0';
        continue;
      }
      live = true;
      const sc = u < 0.08 ? (u / 0.08) * 1.15 : u < 0.12 ? 1.15 - ((u - 0.08) / 0.04) * 0.15 : 1;
      const f = 1 - (1 - u / 0.5) ** 2;
      if (this.reduced) {
        // 原地 150 ms 淡入 → 停 200 ms → 300 ms 淡出（不飘、不转、不缩放）
        el.style.transform = 'none';
        el.style.opacity = ((u < 0.15 ? u / 0.15 : u < 0.35 ? 1 : 1 - (u - 0.35) / 0.3) * (night ? 0.85 : 1)).toFixed(3);
        continue;
      }
      el.style.transform = `translate3d(${(Number(el.dataset.dx) * f).toFixed(1)}px, ${(Number(el.dataset.dy) * f).toFixed(1)}px, 0) scale(${sc.toFixed(3)}) rotate(${(20 * Math.min(1, u / 0.12)).toFixed(1)}deg)`;
      el.style.opacity = ((u < 0.25 ? 1 : 1 - (u - 0.25) / 0.25) * (night ? 0.85 : 1)).toFixed(3);
    }
    return !live;
  }

  /** 收起来（留着下次用） */
  hide() {
    this.el.style.display = 'none';
    this.stars.forEach((s) => s.remove());
    this.stars = [];
  }
}

// ------------------------------------------------------------ 哈气画画的流程（v2；KnockShow 按需 import() 这个模块，架构师候选 8 技术关）
const FOG_STEPS: [string, number][] = [
  ['fog-hah', 0.35],
  // 笔尖从爪子走到第 1 笔 0.15 + 画 1.35 + 走回爪子 0.2
  ['fog-draw', 1.7],
  ['fog-wait', 99],
];
/** 雾出来满 4 s 自己淡掉（600 ms） */
const FOG_LIFE = 4;
const PEN_GO = 0.15;
const PEN_DRAW = 1.35;
const PEN_BACK = 0.2;
/** 小图 ≥ 20 px 才算跟着画，再小就是按着轻轻挪（设计总监 15.8 c9c） */
const TRACE_MIN = 20;
const FOG_PICS: FogPic[] = ['star', 'smile', 'heart'];

export type FogCtx = {
  host: KnockHost;
  /** 页面最上面那一层（和裂纹共用） */
  layer(): HTMLElement;
  say(l: KnockLine): void;
  /** 演完 / 擦掉 / 自己散 / 被打断：交回 KnockShow 收尾 */
  end(how: KnockHow): void;
};

export class FogRun {
  private t = 0;
  private step = -1;
  private stepT = 0;
  private fog: FogArt | null = null;
  /** 雾：哪只手画（1 右 / −1 左）、雾出来的时刻、擦的起点和时刻、自己散的时刻、被打断的时刻 */
  private fogSide: 1 | -1 = 1;
  private fogBorn = -1;
  private wipeAt: { x: number; y: number; t: number } | null = null;
  private fadeAt = -1;
  private stopAt = -1;
  /** 手的角：这一帧解出来的、开演时的、采样起步的 */
  private aim: { x: number; z: number } | null = null;
  private aimFrom: { x: number; z: number } | null = null;
  private aimSeed: { x: number; z: number } | null = null;
  /** 爪子画小图的那个正方形（页面 px，中心 + 边长）；边长 < 12 只按不画（设计总监 15.8 c9a 第 2 次改） */
  private mini: { x: number; y: number; s: number; ax: number; az: number; depth: number } | null = null;
  /** 测试看：雾中心往下挪了几成雾高 */
  private fogDrop = 0;
  /** 雾在屏幕哪一侧（1 右 / −1 左）：把笔尖换算成“朝右手那边”给 plush 转头、挪瞳孔 */
  private fogDir = 1;
  private faceAt = { x: 0, y: 0 };
  /** 测试看：爪子尖离它该在的点（小图上）多少 px */
  private pawErr = 0;
  private pawTo: { x: number; y: number } | null = null;
  /** 笔尖软点在哪（页面 px）、画之前从哪出发（爪子尖）、画完那一点 */
  private penPt: { x: number; y: number } | null = null;
  private penFrom: { x: number; y: number } | null = null;
  private penEnd: { x: number; y: number } | null = null;
  private lastPic: FogPic | null = null;
  private readonly _v = new THREE.Vector3();

  constructor(private c: FogCtx) {}

  /** 开演（place 成功以后） */
  begin() {
    this.t = 0;
    this.step = -1;
    this.stopAt = -1;
    this.next();
  }

  private next() {
    this.step++;
    this.stepT = 0;
    if (this.step >= FOG_STEPS.length) return this.c.end('self');
    this.c.host.pet?.setGag(FOG_STEPS[this.step][0]);
  }

  /** 中途收掉 / 点了别处：雾出来了就 0.6 s 淡掉，还没出来直接收 */
  stop(how: 'other' | 'lost') {
    if (this.stopAt >= 0 || this.wipeAt || this.fadeAt >= 0) return;
    if (this.fogBorn < 0) return this.c.end(how);
    this.stopAt = this.t;
    const pet = this.c.host.pet;
    pet?.setArmAim(null);
    pet?.setFogGaze(null);
    pet?.setGag('');
  }

  /** 点助手也算擦（从雾中心擦开）；雾还没出来不算 */
  touchPet() {
    const f = this.fog;
    if (f && this.fogBorn >= 0 && !this.wipeAt && this.fadeAt < 0 && this.stopAt < 0) this.startWipe((f.box.l + f.box.r) / 2, (f.box.t + f.box.b) / 2);
  }

  /** KnockShow.end 时：收起雾（留着下次用）、放开手和眼睛 */
  reset() {
    this.fog?.hide();
    this.fogBorn = -1;
    this.wipeAt = null;
    this.fadeAt = -1;
    this.stopAt = -1;
    this.aim = this.aimFrom = this.aimSeed = null;
    this.mini = null;
    this.pawTo = null;
    this.penPt = this.penFrom = this.penEnd = null;
    this.c.host.pet?.setArmAim(null);
    this.c.host.pet?.setFogGaze(null);
  }

  /** 测试员记日志用 */
  info() {
    const f = this.fog && this.fogBorn >= 0 ? this.fog : null;
    const m = this.mini;
    return {
      state: this.stopAt >= 0 ? 'fix' : 'show',
      step: this.step >= 0 ? FOG_STEPS[this.step]?.[0] ?? '' : '',
      stepT: +this.stepT.toFixed(3),
      fog: f
        ? {
            box: { l: Math.round(f.box.l), t: Math.round(f.box.t), r: Math.round(f.box.r), b: Math.round(f.box.b) },
            side: this.fogSide,
            age: +(this.t - this.fogBorn).toFixed(3),
            pawErr: +this.pawErr.toFixed(1),
            pawTo: this.pawTo && { x: Math.round(this.pawTo.x), y: Math.round(this.pawTo.y) },
            mini: m && { x: Math.round(m.x), y: Math.round(m.y), s: +m.s.toFixed(1), press: m.s < TRACE_MIN, depth: +m.depth.toFixed(1) },
            pen: this.penPt && { x: Math.round(this.penPt.x), y: Math.round(this.penPt.y) },
            aim: this.aim && { x: +this.aim.x.toFixed(3), z: +this.aim.z.toFixed(3) },
            drop: this.fogDrop,
            pic: this.lastPic,
            wiping: !!this.wipeAt,
            fading: this.fadeAt >= 0 || this.stopAt >= 0,
          }
        : null,
    };
  }

  /**
   * 雾放在头的一侧、脸的高度（STYLE 15.8 第 2 节）：宽 1.8 个头宽且 ≤ 屏宽 1/4；雾边压进头轮廓 ≤ 头宽 15%；
   * 离名字牌、按钮、hud ≥ 12 px，离屏幕边 ≥ 16；先试离得近的那只手那侧，不行换另一侧；都不行返回 false（这次出裂纹）
   */
  place() {
    const t0 = import.meta.env.DEV ? performance.now() : 0;
    const pet = this.c.host.pet;
    const pb = this.c.host.petBox();
    if (!pet || !pb) return false;
    // 只在屋里出雾：院子里头小（头宽 59 px，图只有 47.6 px、爪子按进 3.7 px，测试员 c9e），院子里一律裂纹（项目经理 01-02）
    if (!pet.inRoom) return false;
    // 头（脸）的中心和真的头宽：3D 助手把头的球投到屏幕上量（测试员 c9a：按身子框 0.62 估成 58 px，实际 84～86，雾压上了脸）；
    // 插画形象没有 3D 头，按身子框估（中心从头顶往下 28%、宽 0.9）
    let hx = (pb.l + pb.r) / 2;
    let hy = pb.t + (pb.b - pb.t) * 0.28;
    let headW = (pb.r - pb.l) * 0.9;
    const hb = pet.headBall();
    if (hb) {
      const [cx0, cy0] = this.c.host.toPage(hb.c);
      const [ex, ey] = this.c.host.toPage(hb.edge);
      hx = cx0;
      hy = cy0;
      headW = 2 * Math.hypot(ex - cx0, ey - cy0);
    }
    // 宽 1.8 个头宽、≤ 屏宽 1/4；不到 1.6 个头宽就这次不出雾（设计总监 c9a：硬下限）
    const W = Math.min(window.innerWidth / 4, headW * 1.8);
    if (W < headW * 1.6) return false;
    // 高取 0.73～0.75 个宽：上下各留 12 px + 半个线宽 + 抖动以后，星星、笑脸还能画到 ≥ 76 px（测试员 c9b）
    const H = W * (0.73 + Math.random() * 0.02);
    const blocks = this.c.host.blocks();
    this.faceAt = { x: hx, y: hy };
    // 两只手各在屏幕哪一侧（平伸到敲屏幕那个姿势时爪子尖的 x）
    // 屏幕左右两侧都试（测试员 c9c：按“敲屏幕姿势时爪子在哪边”定侧，两只爪子都算在左边，右边一次没用上）；
    // 每一侧用平伸时爪子尖更往那一侧的那只手画
    const px = ([1, -1] as const).map((side) => this.c.host.toPage(pet.pawAt(side, 0, side * (Math.PI / 2), this._v))[0] - hx);
    const sides: { side: 1 | -1; dir: number }[] = ([1, -1] as const).map((dir) => ({ side: dir * px[0] >= dir * px[1] ? 1 : -1, dir }));
    // 先试右手那只在的那一侧
    if (px[0] < 0) sides.reverse();
    // 画的那只手离雾近：先试右手那侧，再试左手那侧（哪侧放得下用哪侧）
    for (const { side, dir } of sides) {
      // 雾的近边不压进头：脸盘几乎占满头的正面，哈的时候头还往雾那边转 26°，压进去脸就进雾了（测试员 c9a：脸上雾点 13～740）；
      // 近边离头边 4 px（15.8 允许压进 ≤ 15%，0 在范围里）
      const cx = hx + dir * (headW / 2 + 4 + W / 2);
      // 雾中心最多往下挪 0.3 个雾高，让雾最宽的地方落到肩膀高度、爪子够得着（上沿仍高过眼睛）；挑爪子画的正方形最大的那个高度
      const reach = this.reachDisk(side);
      let best: { cy: number; drop: number; sq: ReturnType<FogRun['miniSquare']> | null } | null = null;
      for (const drop of [0, 0.1, 0.2, 0.3]) {
        const cy = hy + drop * H;
        const box = { l: cx - W / 2, r: cx + W / 2, t: cy - H / 2, b: cy + H / 2 };
        if (box.l < 16 || box.t < 16 || box.r > window.innerWidth - 16 || box.b > window.innerHeight - 16) continue;
        // 离名字牌 / 便签 ≥ 12 px，再加名字牌上下浮动的 4 px（测试员 c9f：放的时候 12，1 s 后牌子飘到 9～10；项目经理 01-02 12 + 4）
        const M = 12 + 4;
        if (blocks.some((q) => box.l - M < q.r && box.r + M > q.l && box.t - M < q.b && box.b + M > q.t)) continue;
        const sq = reach ? this.miniSquare(cx, cy, W, H, reach) : null;
        // 大 2 px 以上才往下挪（能不挪就不挪）
        // 正方形大 2 px 以上才往下挪；都是只按的，按得深的优先
        const score = (q: typeof sq) => (q ? q.s * 10 + Math.min(q.depth, 12) : -1);
        if (!best || score(sq) > score(best.sq) + 20 || (best.sq && sq && best.sq.s === 0 && sq.s === 0 && sq.depth > best.sq.depth + 1)) best = { cy, drop, sq };
      }
      if (!best) continue;
      const cy = best.cy;
      if (import.meta.env.DEV) {
        // 放的那一刻离名字牌 / 便签 / 要躲的东西最近多少（测试员拿来和截图时量的对）
        const B = { l: cx - W / 2, r: cx + W / 2, t: cy - H / 2, b: cy + H / 2 };
        const gap = blocks.length ? Math.round(Math.min(...blocks.map((q) => Math.max(q.l - B.r, B.l - q.r, q.t - B.b, B.t - q.b)))) : null;
        console.warn('T:fog-place ' + JSON.stringify({ dir, side, box: [B.l, B.t, B.r, B.b].map(Math.round), gap, n: blocks.length, ms: +(performance.now() - t0).toFixed(2) }));
      }
      this.fogDrop = best.drop;
      this.mini = best.sq;
      this.fogDir = dir;
      this.fogSide = side;
      pet.setFogSide(side);
      this.fog ??= new FogArt(this.c.layer());
      // 三个图里挑，不连着两次同一个
      const pool = FOG_PICS.filter((p) => p !== this.lastPic);
      const pic = pool[Math.floor(Math.random() * pool.length)];
      this.lastPic = pic;
      this.fog.nearSide = -dir;
      this.fog.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.fog.setup(cx, cy, Math.round(W), Math.round(H), pic, this.c.host.night());
      this.fogBorn = -1;
      this.wipeAt = null;
      this.fadeAt = -1;
      this.aim = null;
      this.aimFrom = pet.armRot(side);
      // 反着解从采样到的、离正方形中心最近的关节角起步（不然从垂着的手起步容易卡在限幅上）
      this.aimSeed = this.mini ? { x: this.mini.ax, z: this.mini.az } : null;
      return true;
    }
    return false;
  }

  /**
   * 那只手爪子尖够得着的范围（页面 px）：肩膀投影 + 半径（胳膊朝下 / 朝上 / 朝外平伸三个尖求出来，打 0.85 折留给关节限幅和透视）。
   * 插画形象手不跟着画，给 null
   */
  private reachDisk(side: 1 | -1) {
    const pet = this.c.host.pet;
    if (!pet || !pet.canAim) return null;
    // 按关节的范围把爪子尖真能到的点采一遍（测试员 c9b：当成肩膀周围一整个圆，圆里的点很多够不着，按的点差 18～24 px）
    const pts: { x: number; y: number; ax: number; az: number }[] = [];
    for (let i = 0; i <= 24; i++) {
      const ax = -3.2 + (4 * i) / 24;
      for (let j = 0; j <= 24; j++) {
        const az = side * ((3.1 * j) / 24);
        const [x, y] = this.c.host.toPage(pet.pawAt(side, ax, az, this._v));
        pts.push({ x, y, ax, az });
      }
    }
    return pts;
  }

  /**
   * 既在雾里 ≥ 6 px（雾按椭圆、鼓包往里算 7%）、又在爪子够得着的圆里的最大正方形（两个都是凸的，四个角都在里面就整个在里面）；
   * 中心按 2 px 格子找、边长二分；一个都没有给 null
   */
  private miniSquare(cx: number, cy: number, W: number, H: number, pts: { x: number; y: number; ax: number; az: number }[]) {
    const a = (W / 2) * 0.93;
    const b = (H / 2) * 0.93;
    // 离雾边多深（近似：椭圆上按法向量的 px）
    const depth = (x: number, y: number) => (1 - Math.hypot((x - cx) / a, (y - cy) / b)) * Math.min(a, b);
    const ok = pts.filter((p) => depth(p.x, p.y) >= 6);
    if (!ok.length) {
      // 一个都按不进 6 px：按最深的那一点（测试员会报深度）
      let deep = pts[0];
      for (const p of pts) if (depth(p.x, p.y) > depth(deep.x, deep.y)) deep = p;
      return { x: deep.x, y: deep.y, s: 0, ax: deep.ax, az: deep.az, depth: depth(deep.x, deep.y) };
    }
    // 够得着又在雾里的点：手臂两个关节角连续变，爪子尖在屏幕上扫出的是一整片（近似凸），采样点之间也够得着。
    // 用这些点的凸包当“够得着”的区域，在里面找最大的正方形（测试员 c9c：原来按 2 px 格子铺点，采样间隔 5～8 px，格子连不成片，正方形全是 0，只好只按）
    const pts2 = ok.map((p) => [p.x, p.y] as [number, number]).sort((u, v) => u[0] - v[0] || u[1] - v[1]);
    const cross = (o: [number, number], p: [number, number], q: [number, number]) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
    const lo: [number, number][] = [];
    for (const p of pts2) {
      while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    const up: [number, number][] = [];
    for (let i = pts2.length - 1; i >= 0; i--) {
      const p = pts2[i];
      while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
      up.push(p);
    }
    const hull = lo.slice(0, -1).concat(up.slice(0, -1));
    // 凸包逆时针：点在每条边的左边（或边上）就在里面；凸包往里收 3 px，留给身子前倾、呼吸带来的小挪动
    const inHull = (x: number, y: number) => {
      if (hull.length < 3) return false;
      for (let i = 0; i < hull.length; i++) {
        const p = hull[i];
        const q = hull[(i + 1) % hull.length];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        if (cross(p, q, [x, y]) / len < 3) return false;
      }
      return true;
    };
    const inside = (x: number, y: number) => inHull(x, y) && depth(x, y) >= 6;
    const fits = (x: number, y: number, h: number) => inside(x - h, y - h) && inside(x + h, y - h) && inside(x - h, y + h) && inside(x + h, y + h);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of hull) {
      x0 = Math.min(x0, p[0]);
      y0 = Math.min(y0, p[1]);
      x1 = Math.max(x1, p[0]);
      y1 = Math.max(y1, p[1]);
    }
    let bs = 0;
    let x = ok[0].x;
    let y = ok[0].y;
    for (let yy = y0; yy <= y1; yy += 2)
      for (let xx = x0; xx <= x1; xx += 2) {
        if (!inside(xx, yy) || fits(xx, yy, bs / 2 + 0.5) === false) continue;
        let a2 = bs / 2;
        let b2 = Math.min(30, (x1 - x0) / 2, (y1 - y0) / 2);
        for (let it = 0; it < 7; it++) {
          const m = (a2 + b2) / 2;
          if (fits(xx, yy, m)) a2 = m;
          else b2 = m;
        }
        if (a2 * 2 > bs) {
          bs = a2 * 2;
          x = xx;
          y = yy;
        }
      }
    const s = bs;
    // 起步的关节角：离正方形中心最近的采样点
    let near = ok[0];
    for (const p of ok) if ((p.x - x) ** 2 + (p.y - y) ** 2 < (near.x - x) ** 2 + (near.y - y) ** 2) near = p;
    return { x, y, s, ax: near.ax, az: near.az, depth: depth(x, y) };
  }

  /**
   * 线头（页面 px）→ 爪子这一刻该在哪：在爪子够得着、又在雾里 ≥ 6 px 的那块正方形里，跟着笔尖同一个位置挪。
   * 正方形 ≥ 20 px 就是“跟着画小图”；猫头鹰只有几 px，就是按着轻轻挪（产品：不死按着）；一点空都没有就按在最深那一点不动
   */
  private pawTarget(head: { x: number; y: number }) {
    const m = this.mini;
    const f = this.fog;
    if (!m || !f) return null;
    // 只按不画：按下去就不动（项目经理 01-02：够得着又在雾里的只有 6～12 px 一条，看不出在跟笔尖，产品“轻轻挪”那条免掉）
    if (m.s < TRACE_MIN) return { x: m.x, y: m.y };
    const k = m.s / Math.max(1, f.picW, f.picH);
    const pc = { x: (f.box.l + f.box.r) / 2, y: (f.box.t + f.box.b) / 2 };
    let dx = (head.x - pc.x) * k;
    let dy = (head.y - pc.y) * k;
    // 只按不画时离按下的点 ≤ 8 px（设计总监 15.8 定稿）
    const d = Math.hypot(dx, dy);
    if (m.s < TRACE_MIN && d > 8) {
      dx *= 8 / d;
      dy *= 8 / d;
    }
    const want = { x: m.x + dx, y: m.y + dy };
    // 每帧挪 ≤ 1.5 px，不跳、不弹（两笔之间笔尖跳到下一笔的头，爪子慢慢挪过去）
    const from = this.pawTo;
    if (!from || m.s >= TRACE_MIN) return want;
    const step = Math.hypot(want.x - from.x, want.y - from.y);
    return step <= 1.5 ? want : { x: from.x + ((want.x - from.x) * 1.5) / step, y: from.y + ((want.y - from.y) * 1.5) / step };
  }

  /** 头和眼睛跟着笔尖（奶油软点）：以脸中心为原点，按雾宽归一到 −1～1（plush 里头转 ≤ 10°、瞳孔 ≤ 眼半径 30%） */
  private gazeAt(p: { x: number; y: number } | null) {
    const pet = this.c.host.pet;
    if (!pet) return;
    if (!p || !this.fog) return pet.setFogGaze(null);
    // 笔尖总在雾那一侧：朝雾先转 6 成，笔尖在图里左右再 ±4 成（按半个图宽归一；测试员 c9b：按脸归一一直顶在 10°，像转过去就停住）
    const f = this.fog;
    const fx = (f.box.l + f.box.r) / 2;
    const fy = (f.box.t + f.box.b) / 2;
    const u = Math.max(-1, Math.min(1, (p.x - fx) / Math.max(1, f.picW / 2)));
    const v = Math.max(-1, Math.min(1, (p.y - fy) / Math.max(1, f.picH / 2)));
    // 右手在屏幕哪一侧：画的那只手（fogSide）在雾那一侧（fogDir）
    const rSide = this.fogSide === 1 ? this.fogDir : -this.fogDir;
    const sx = this.fogDir * (0.6 + 0.4 * u * this.fogDir);
    // 瞳孔上下左右都跟着笔尖（设计总监 c9c：只往左右挪、一直贴上限，像扭头看旁边）：以图中心为原点，合起来 ≤ 1
    let px = u;
    let py = v;
    const r = Math.hypot(px, py);
    if (r > 1) {
      px /= r;
      py /= r;
    }
    pet.setFogGaze({ x: Math.max(-1, Math.min(1, sx * rSide)), y: v, px: px * rSide, py });
  }

  /** 爪子尖现在在页面哪（按这一帧解出来的手角；没解过就用正方形中心） */
  private pawPage() {
    const pet = this.c.host.pet;
    if (pet && this.aim && pet.canAim) {
      const [x, y] = this.c.host.toPage(pet.pawAt(this.fogSide, this.aim.x, this.aim.z, this._v));
      return { x, y };
    }
    const m = this.mini;
    return m ? { x: m.x, y: m.y } : { x: (this.fog!.box.l + this.fog!.box.r) / 2, y: (this.fog!.box.t + this.fog!.box.b) / 2 };
  }

  /** 反着解手的角：让爪子尖落在页面 (tx, ty)；高斯–牛顿 3 步、差分求导，从上一帧的解起步 */
  private solveArm(tx: number, ty: number) {
    const pet = this.c.host.pet;
    if (!pet || !pet.canAim) return null;
    const side = this.fogSide;
    let { x, z } = this.aim ?? this.aimSeed ?? this.aimFrom ?? pet.armRot(side);
    const f = (ax: number, az: number) => this.c.host.toPage(pet.pawAt(side, ax, az, this._v));
    const h = 0.02;
    for (let it = 0; it < 5; it++) {
      const [px, py] = f(x, z);
      const ex = tx - px;
      const ey = ty - py;
      if (ex * ex + ey * ey < 1) break;
      const [ax, ay] = f(x + h, z);
      const [bx, by] = f(x, z + h);
      const j11 = (ax - px) / h;
      const j21 = (ay - py) / h;
      const j12 = (bx - px) / h;
      const j22 = (by - py) / h;
      const det = j11 * j22 - j12 * j21;
      if (Math.abs(det) < 1e-3) break;
      let dx = (j22 * ex - j12 * ey) / det;
      let dz = (-j21 * ex + j11 * ey) / det;
      const m = Math.hypot(dx, dz);
      if (m > 0.4) {
        dx *= 0.4 / m;
        dz *= 0.4 / m;
      }
      x = Math.min(0.8, Math.max(-3.2, x + dx));
      z = side === 1 ? Math.min(3.1, Math.max(0, z + dz)) : Math.min(0, Math.max(-3.1, z + dz));
    }
    const [px, py] = f(x, z);
    this.pawErr = Math.hypot(tx - px, ty - py);
    return { x, z };
  }

  /** 每帧（KnockShow.update 转过来）：演、擦、自己散、被打断淡掉 */
  tick(dt: number) {
    this.t += dt;
    const fog = this.fog;
    const pet = this.c.host.pet;
    if (!fog || !pet) return this.c.end('lost');
    // 被打断：雾 0.6 s 淡掉，不出星，助手不演了
    if (this.stopAt >= 0) {
      fog.fade(1 - (this.t - this.stopAt) / 0.6);
      if (this.t - this.stopAt >= 0.6) this.c.end('other');
      return;
    }
    // 擦：250 ms 清完 + 星星淡完（第 5 颗 0.2 s 弹出、500 ms）、转回正脸，才算完
    if (this.wipeAt) {
      const u = (this.t - this.wipeAt.t) / 0.25;
      fog.wipe(this.wipeAt.x, this.wipeAt.y, u);
      const done = fog.tickSparks(this.t - this.wipeAt.t, this.c.host.night());
      if (u >= 1 && done && this.t - this.wipeAt.t >= 0.5) this.c.end('wiped');
      return;
    }
    // 自己散：600 ms 淡掉，不出星
    if (this.fadeAt >= 0) {
      fog.fade(1 - (this.t - this.fadeAt) / 0.6);
      if (this.t - this.fadeAt >= 0.6) this.c.end('faded');
      return;
    }
    const before = this.stepT;
    this.stepT += dt;
    const [key, dur] = FOG_STEPS[this.step];
    if (key === 'fog-hah') {
      if (before === 0) this.c.say('hah');
      if (this.fogBorn < 0) this.fogBorn = this.t;
      fog.grow(this.stepT / 0.35);
      // 手从现在的角慢慢抬到小图第 1 笔起点的角（下一格开始就跟着线头）
      const st = fog.strokeStart(0);
      const tg = st ? this.pawTarget(st) : null;
      const sol = tg ? this.solveArm(tg.x, tg.y) : null;
      if (sol && this.aimFrom) {
        const k = Math.min(1, this.stepT / dur);
        const e = k * k * (3 - 2 * k);
        pet.setArmAim({ side: this.fogSide, x: this.aimFrom.x + (sol.x - this.aimFrom.x) * e, z: this.aimFrom.z + (sol.z - this.aimFrom.z) * e });
        this.aim = sol;
      }
    } else if (key === 'fog-draw') {
      fog.grow(1);
      // 减少动态：图整幅出、笔尖不走，爪子按着不动（设计总监 15.8 第 7 节）
      if (fog.reduced) {
        fog.draw(1);
        fog.picFade(this.stepT / 0.2);
        fog.penFade(0);
        this.penPt = null;
        this.gazeAt(null);
        if (this.stepT >= dur) pet.setArmAim(null);
        if (this.stepT >= dur) this.next();
        return;
      }
      const T = this.stepT;
      // 笔尖：先从爪子尖走到第 1 笔的头（不出线）→ 按笔顺画 → 画完走回爪子尖（产品 knock-v2-scope：看得出画是爪子弄出来的）
      const ease = (k: number) => k * k * (3 - 2 * k);
      let head: { x: number; y: number };
      let lead: { x: number; y: number };
      if (T < PEN_GO) {
        this.penFrom ??= this.pawPage();
        const st = fog.strokeStart(0) ?? this.penFrom;
        fog.draw(0);
        const k = ease(T / PEN_GO);
        head = { x: this.penFrom.x + (st.x - this.penFrom.x) * k, y: this.penFrom.y + (st.y - this.penFrom.y) * k };
        fog.penAt(head.x, head.y);
        lead = head;
      } else if (T < PEN_GO + PEN_DRAW) {
        head = fog.draw((T - PEN_GO) / PEN_DRAW);
        this.penEnd = head;
        lead = head;
      } else {
        const end = this.penEnd ?? fog.draw(1);
        fog.draw(1);
        const to = this.pawPage();
        const k = ease(Math.min(1, (T - PEN_GO - PEN_DRAW) / PEN_BACK));
        head = { x: end.x + (to.x - end.x) * k, y: end.y + (to.y - end.y) * k };
        fog.penAt(head.x, head.y);
        lead = head;
      }
      this.penPt = head;
      // 爪子跟着笔尖在自己那块里挪：笔尖走它就走、停它就停（走过去、走回来两段也跟，设计总监 15.8：起停差 ≤ 2 帧）
      const tg = this.pawTarget(lead);
      const sol = tg ? this.solveArm(tg.x, tg.y) : null;
      this.pawTo = tg;
      if (sol) {
        this.aim = sol;
        pet.setArmAim({ side: this.fogSide, ...sol });
      }
      this.gazeAt(head);
      if (this.stepT >= dur) {
        // 画完手放下、转回正脸看孩子；笔尖的软点 150 ms 淡掉（在 fog-wait 里）
        pet.setArmAim(null);
        this.gazeAt(null);
      }
    } else if (key === 'fog-wait') {
      // 减少动态没有笔尖，不闪（测试员 c9e：进 fog-wait 跳到 0.889 再淡）
      fog.penFade(fog.reduced ? 0 : 1 - this.stepT / 0.15);
      if (this.t - this.fogBorn >= FOG_LIFE) {
        this.fadeAt = this.t;
        this.c.say('here');
        return;
      }
    }
    if (this.stepT >= dur) this.next();
  }

  private startWipe(x: number, y: number) {
    const fog = this.fog;
    if (!fog) return;
    this.wipeAt = { x, y, t: this.t };
    this.c.host.pet?.setArmAim(null);
    this.c.host.pet?.setFogGaze(null);
    this.c.host.pet?.setGag('knock-yay');
    fog.sparks(this.c.layer(), fog.linePoints(4 + Math.floor(Math.random() * 2)), this.c.host.night());
    this.c.say('wiped');
  }

  pointer(e: PointerEvent) {
    const fog = this.fog;
    if (!fog || this.wipeAt || this.fadeAt >= 0 || this.stopAt >= 0) return;
    // 点助手交给场景（它发 tap 事件，useHelper 调 touchPet → 从雾中心擦）
    const f = fog.box;
    const padX = Math.max(0, (44 - (f.r - f.l)) / 2);
    const padY = Math.max(0, (44 - (f.b - f.t)) / 2);
    const inFog = this.fogBorn >= 0 && e.clientX >= f.l - padX && e.clientX <= f.r + padX && e.clientY >= f.t - padY && e.clientY <= f.b + padY;
    const b = this.c.host.petBox();
    if (b && e.clientX >= b.l && e.clientX <= b.r && e.clientY >= b.t && e.clientY <= b.b) {
      // 点助手也算擦，按下那一刻就从雾中心擦（走场景的单击要等 320 ms 看是不是双击，会超过 0.3 s：测试员 c9a 读代码）；这一下不再交给场景
      if (this.fogBorn >= 0) {
        e.stopPropagation();
        e.preventDefault();
        this.startWipe((f.l + f.r) / 2, (f.t + f.b) / 2);
      }
      return;
    }
    // 点雾（雾的外框，至少 44 pt）：从点的地方擦开，这一下不往下传
    if (inFog) {
      e.stopPropagation();
      e.preventDefault();
      return this.startWipe(e.clientX, e.clientY);
    }
    this.stop('other');
  }
}
