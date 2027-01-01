/**
 * 敲屏幕 v2“哈气画画”的画面（STYLE 15.8；做法 ARCH 第 11 节）：
 *   单独一个小 <svg>（≤ 屏宽 1/4），画在页面最上面一层，不进 three；
 *   雾只用 radialGradient（不用 SVG 滤镜、不用 CSS blur）；长出 / 淡掉只改外层的 transform / opacity；
 *   画的线是 mask 里的黑线（把雾擦掉露出后面），用 stroke-dashoffset 按笔顺露出来；两边各一道 1 px 奶油亮边；
 *   擦：mask 里一个黑圆从点的地方长大，250 ms 清完；星星是 ≤ 5 个小元素的 transform / opacity。
 *   整层建一次，收起来 display: none 留着下次用。
 */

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
    const lw = 8 + Math.random();
    const ew = night ? 1 : 1.5;
    this.maskLines.setAttribute('stroke-width', lw.toFixed(1));
    this.edgeLines.setAttribute('stroke-width', (lw + ew * 2).toFixed(1));
    this.edgeLines.setAttribute('stroke', night ? CREAM : '#7a4a2a');
    this.edgeLines.setAttribute('stroke-opacity', night ? '0.25' : '0.22');
    this.maskLines.innerHTML = '';
    this.edgeLines.innerHTML = '';
    this.wipeDot.setAttribute('r', '0');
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
      if (u >= 0.5) {
        el.style.opacity = '0';
        continue;
      }
      live = true;
      const sc = u < 0.08 ? (u / 0.08) * 1.15 : u < 0.12 ? 1.15 - ((u - 0.08) / 0.04) * 0.15 : 1;
      const f = 1 - (1 - u / 0.5) ** 2;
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
