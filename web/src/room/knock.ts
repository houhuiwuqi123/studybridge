import * as THREE from 'three';

/**
 * 敲屏幕碎玻璃（新主线第 2 块 ①，试玩开关后面）。
 *   玩法：产品 art-work/product/helper-play-1226.md 第四节；分镜、裂纹画风：设计总监 art-work/review/helper-look-1226.md 3.3、第 4 节（STYLE 15.4）；
 *   做法：架构师 ARCH 8.3（画在页面最上面一层 DOM / SVG，不进 three，不读画布、不用模糊）。
 * 时间跟场景的时钟走（RoomScene 每帧调 update）：逐帧拍小片时裂纹和助手的手对得上；一段最多 5 秒，每帧只改几个属性。
 *
 * 流程：走到前面（离镜头近的地板）→ 站定转向镜头 → 好奇地看 0.8 → 轻敲两下 0.8 → 用力一下 0.6（出裂纹）→ 糟了 1.0 → 哈气擦三圈 1.4 → 好啦 0.8
 * 孩子：点裂纹 / 点助手 → 马上修好、说谢谢；点别的 → 裂纹 0.6 s 内收掉，助手停下不演了
 */

export type Rect = { l: number; t: number; r: number; b: number };
export type KnockLine = 'oops' | 'fixed' | 'gentle' | 'thanks' | 'found';
export type KnockHost = {
  pet: {
    setGag(k: string): void;
    readonly settled: boolean;
    readonly held: boolean;
    readonly flying: boolean;
    readonly following: boolean;
    readonly inside: boolean;
    pawWorld(): THREE.Vector3;
    headWorld(): THREE.Vector3;
  } | null;
  toPage(v: THREE.Vector3): [number, number];
  /** 助手身体在屏幕上的框（点到它算“点助手”） */
  petBox(): Rect | null;
  night(): boolean;
  /** 整页“顿一下”用的那层（画布外面那个） */
  stage(): HTMLElement | null;
};
export type KnockOpts = {
  say: (line: KnockLine) => void;
  sfx: (name: 'tap' | 'ding') => void;
  /** 第一次碎屏：修好后多说一句“真的 iPad 可要轻轻点哦” */
  first: boolean;
  done: (how: 'self' | 'crack' | 'pet' | 'other' | 'lost') => void;
};

const CREAM = '#fffaf0';
const BROWN = 'rgba(122,74,42,0.35)';
const SVG = 'http://www.w3.org/2000/svg';
const STEPS: [string, number][] = [
  ['knock-peek', 0.8],
  ['knock-tap', 0.8],
  ['knock-hit', 0.6],
  ['knock-oops', 1.0],
  ['knock-wipe', 1.4],
  ['knock-yay', 0.8],
];
/** 敲到的那一刻（在各自那一格里）：两下轻敲、用力一下 */
const TAPS = [0.08, 0.43];
const HIT = 0.33;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - x) ** 3;

type Seg = { el: SVGPathElement; under: SVGPathElement; len: number; from: number; to: number };
type Group = { el: SVGGElement; fadeAt: number };

export class KnockShow {
  private layer: HTMLDivElement | null = null;
  private opts: KnockOpts | null = null;
  /** go 走到前面；wait 站定后再等一下；show 演；fix 孩子帮着修 / 被打断在收 */
  private state: '' | 'go' | 'wait' | 'show' | 'fix' = '';
  private t = 0;
  private step = 0;
  private stepT = 0;
  private crack: { svg: SVGSVGElement; segs: Seg[]; rings: SVGPathElement[]; dot: SVGGElement; fog: SVGCircleElement; groups: Group[]; x: number; y: number; r: number; born: number } | null = null;
  private fx: { el: Element; t0: number; dur: number; kind: 'ripple' | 'spark' | 'puff' }[] = [];
  private fixHow: 'crack' | 'pet' | 'other' | null = null;
  private fixT = 0;
  private nudgeT = -1;
  private onDown = (e: PointerEvent) => this.pointer(e);

  constructor(private host: KnockHost) {}

  get active() {
    return this.state !== '';
  }

  /** 走到前面去：walk 由 RoomScene 选好停点后调（返回 false = 走不了，不演） */
  start(walk: (arrive: () => void) => boolean, opts: KnockOpts) {
    if (this.state) return false;
    this.opts = opts;
    this.state = 'go';
    if (!walk(() => this.state === 'go' && ((this.state = 'wait'), (this.t = 0)))) {
      this.state = '';
      this.opts = null;
      return false;
    }
    window.addEventListener('pointerdown', this.onDown, true);
    return true;
  }

  /** 中途收掉（菜单打开、离开书屋、被拎起来）：裂纹 0.6 s 内淡掉，助手不演了 */
  stop(how: 'other' | 'lost' = 'other') {
    if (!this.state) return;
    if (this.state === 'go' || this.state === 'wait' || !this.crack) return this.end(how);
    this.beginFix(how === 'lost' ? 'other' : how);
  }

  /** 孩子点了助手（useHelper 收到点助手的事件时调）：演着的时候算“帮着修”，返回 true 表示这一下被敲屏幕用掉了 */
  touchPet() {
    if (this.state !== 'show' && this.state !== 'fix') return false;
    if (this.state === 'show') this.beginFix('pet');
    return true;
  }

  update(dt: number) {
    if (!this.state) return;
    const pet = this.host.pet;
    if (!pet || pet.held || pet.flying || pet.following || pet.inside) return this.stop('lost');
    this.t += dt;
    if (this.state === 'go') return;
    if (this.state === 'wait') {
      // 站定、转好身，脚并好（并脚约 0.3～0.5 s）再开始
      if (!pet.settled) this.t = 0;
      else if (this.t > 0.45) {
        this.state = 'show';
        this.step = -1;
        this.next();
      }
      return;
    }
    this.tickFx();
    if (this.nudgeT >= 0) this.tickNudge(dt);
    if (this.state === 'fix') return this.tickFix(dt);
    // 演
    const before = this.stepT;
    this.stepT += dt;
    const [key, dur] = STEPS[this.step];
    const crossed = (at: number) => before < at && this.stepT >= at;
    if (key === 'knock-tap') {
      for (const at of TAPS) if (crossed(at)) this.tap();
    } else if (key === 'knock-hit') {
      if (crossed(HIT)) this.hit();
    } else if (key === 'knock-oops') {
      if (crossed(0.05)) this.opts?.say('oops');
    } else if (key === 'knock-wipe') {
      if (crossed(0.02)) this.puff();
      // 每擦一圈抹掉一块（150 ms 淡掉），三圈后一点不剩；最后冒 3 颗闪光
      for (let i = 0; i < 3; i++) if (crossed(0.3 + 0.35 * (i + 1) - 0.05)) this.wipe(i);
      if (crossed(1.35)) this.sparks(3);
    } else if (key === 'knock-yay') {
      if (crossed(0.05)) this.opts?.say('fixed');
    }
    this.tickCrack();
    if (this.stepT >= dur) this.next();
  }

  dispose() {
    this.end('lost');
  }

  /** 测试员记日志用：在演哪一格、裂纹中心和半径、爪子尖在屏幕上哪、三块各剩多少 */
  info() {
    const c = this.crack;
    return {
      state: this.state,
      step: this.state === 'show' && this.step >= 0 ? STEPS[this.step]?.[0] ?? '' : '',
      stepT: +this.stepT.toFixed(3),
      paw: this.host.pet ? this.paw().map((v) => Math.round(v)) : null,
      crack: c ? { x: Math.round(c.x), y: Math.round(c.y), r: Math.round(c.r), age: +(this.t - c.born).toFixed(3), left: c.groups.map((g) => +g.el.getAttribute('opacity')!) } : null,
      fx: this.fx.length,
    };
  }

  // ------------------------------------------------------------ 流程
  private next() {
    this.step++;
    this.stepT = 0;
    if (this.step >= STEPS.length) return this.end('self');
    this.host.pet?.setGag(STEPS[this.step][0]);
  }

  private end(how: 'self' | 'crack' | 'pet' | 'other' | 'lost') {
    const opts = this.opts;
    this.state = '';
    this.opts = null;
    this.fixHow = null;
    window.removeEventListener('pointerdown', this.onDown, true);
    this.host.pet?.setGag('');
    this.layer?.remove();
    this.layer = null;
    this.crack = null;
    this.fx = [];
    const st = this.host.stage();
    if (st && this.nudgeT >= 0) st.style.transform = '';
    this.nudgeT = -1;
    // 第一次修好（自己修、孩子帮着修都算）多说一句，不让孩子学着敲（产品第四节第 5 条）
    if ((how === 'self' || how === 'crack' || how === 'pet') && opts?.first) opts.say('gentle');
    opts?.done(how);
  }

  /** 孩子点了裂纹 / 助手 / 别的：裂纹 0.6 s 内收掉；帮着修的话冒闪光、助手欢呼说谢谢 */
  private beginFix(how: 'crack' | 'pet' | 'other') {
    if (this.state === 'fix') return;
    this.state = 'fix';
    this.fixHow = how;
    this.fixT = 0;
    const c = this.crack;
    if (c) for (const g of c.groups) if (g.fadeAt < 0) g.fadeAt = this.t;
    if (how === 'other') {
      // 被打断：不演了，站着（STYLE 2.4 停步）
      this.host.pet?.setGag('');
      return;
    }
    if (c) this.sparks(3);
    this.host.pet?.setGag('knock-yay');
    this.opts?.say(how === 'crack' ? 'thanks' : 'found');
  }

  private tickFix(dt: number) {
    this.fixT += dt;
    this.tickCrack();
    const wait = this.fixHow === 'other' ? 0.6 : 0.8;
    if (this.fixT >= wait) this.end(this.fixHow ?? 'other');
  }

  private pointer(e: PointerEvent) {
    if (this.state !== 'show') return;
    const c = this.crack;
    // 先看点没点到助手：裂纹中心在爪子上，整只助手都在裂纹那一圈里（测试敲屏幕第 1 轮：点助手全被当成点裂纹）
    const b = this.host.petBox();
    if (b && e.clientX >= b.l && e.clientX <= b.r && e.clientY >= b.t && e.clientY <= b.b) return;
    if (c && Math.hypot(e.clientX - c.x, e.clientY - c.y) <= c.r * 0.8) {
      // 点裂纹：这一下给裂纹，不往下传给场景
      e.stopPropagation();
      e.preventDefault();
      return this.beginFix('crack');
    }
    // 点别的：收掉（点助手上面已经交给场景：它发 tap 事件，useHelper 调 touchPet）
    this.beginFix('other');
  }

  // ------------------------------------------------------------ 画面
  private ensureLayer() {
    if (this.layer) return this.layer;
    const d = document.createElement('div');
    d.className = 'knock-layer';
    Object.assign(d.style, { position: 'fixed', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '9000', overflow: 'hidden' });
    d.setAttribute('aria-hidden', 'true');
    document.body.appendChild(d);
    this.layer = d;
    return d;
  }

  private paw(): [number, number] {
    const pet = this.host.pet;
    return pet ? this.host.toPage(pet.pawWorld()) : [0, 0];
  }

  /** 轻敲：爪子尖那一点出一圈奶油色小涟漪（直径 24 → 48、不透明度 0.5 → 0、250 ms）、“咚” */
  private tap() {
    const [x, y] = this.paw();
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', '60');
    svg.setAttribute('height', '60');
    Object.assign(svg.style, { position: 'absolute', left: `${x - 30}px`, top: `${y - 30}px` });
    const c = document.createElementNS(SVG, 'circle');
    c.setAttribute('cx', '30');
    c.setAttribute('cy', '30');
    c.setAttribute('r', '12');
    c.setAttribute('fill', 'none');
    c.setAttribute('stroke', CREAM);
    c.setAttribute('stroke-width', '2.5');
    svg.appendChild(c);
    this.ensureLayer().appendChild(svg);
    this.fx.push({ el: svg, t0: this.t, dur: 0.25, kind: 'ripple' });
    this.opts?.sfx('tap');
  }

  /** 用力一下：出一朵星形裂纹（180 ms 长出来），整页顿一下，“叮” */
  private hit() {
    const [x, y] = this.paw();
    const short = Math.min(window.innerWidth, window.innerHeight);
    // 半径 80～150，且 ≤ 屏幕短边 18%（iPad 竖着 768 → 123）
    const r = Math.min(150, short * 0.18, Math.max(80, short * 0.16));
    this.crack = this.makeCrack(x, y, r);
    this.opts?.sfx('ding');
    this.nudgeT = 0;
  }

  private puff() {
    const c = this.crack;
    const pet = this.host.pet;
    if (!c || !pet) return;
    const [hx, hy] = this.host.toPage(pet.headWorld().add(new THREE.Vector3(0, -0.6, 0)));
    const x = hx + (c.x - hx) * 0.6;
    const y = hy + (c.y - hy) * 0.6;
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', '56');
    svg.setAttribute('height', '40');
    svg.setAttribute('viewBox', '0 0 56 40');
    Object.assign(svg.style, { position: 'absolute', left: `${x - 28}px`, top: `${y - 20}px`, opacity: '0' });
    for (const [cx, cy, rr] of [
      [18, 22, 11],
      [30, 16, 13],
      [40, 24, 10],
    ]) {
      const e = document.createElementNS(SVG, 'circle');
      e.setAttribute('cx', String(cx));
      e.setAttribute('cy', String(cy));
      e.setAttribute('r', String(rr));
      e.setAttribute('fill', CREAM);
      e.setAttribute('stroke', BROWN);
      e.setAttribute('stroke-width', '1');
      svg.appendChild(e);
    }
    this.ensureLayer().appendChild(svg);
    this.fx.push({ el: svg, t0: this.t, dur: 0.45, kind: 'puff' });
  }

  private wipe(i: number) {
    const g = this.crack?.groups[i];
    if (g && g.fadeAt < 0) g.fadeAt = this.t;
  }

  /** 四角闪光（奶油色、暖棕描边），放大一点后淡掉，400 ms */
  private sparks(n: number) {
    const c = this.crack;
    if (!c) return;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i - (n - 1) / 2) * 1.1;
      const d = n === 1 ? 0 : c.r * 0.28;
      const x = c.x + Math.cos(a) * d;
      const y = c.y + Math.sin(a) * d;
      const s = i === 1 ? 26 : 18;
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('width', String(s));
      svg.setAttribute('height', String(s));
      svg.setAttribute('viewBox', '-10 -10 20 20');
      Object.assign(svg.style, { position: 'absolute', left: `${x - s / 2}px`, top: `${y - s / 2}px`, transform: 'scale(0.6)' });
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', 'M0 -9 Q1.6 -1.6 9 0 Q1.6 1.6 0 9 Q-1.6 1.6 -9 0 Q-1.6 -1.6 0 -9 Z');
      p.setAttribute('fill', CREAM);
      p.setAttribute('stroke', BROWN);
      p.setAttribute('stroke-width', '1');
      p.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(p);
      this.ensureLayer().appendChild(svg);
      this.fx.push({ el: svg, t0: this.t, dur: 0.4, kind: 'spark' });
    }
  }

  private tickFx() {
    this.fx = this.fx.filter((f) => {
      const u = (this.t - f.t0) / f.dur;
      const el = f.el as SVGElement;
      if (u >= 1) {
        el.remove();
        return false;
      }
      if (f.kind === 'ripple') {
        const c = el.firstChild as SVGCircleElement;
        c.setAttribute('r', String(12 + 12 * easeOut(u)));
        c.setAttribute('opacity', String(0.5 * (1 - u)));
      } else if (f.kind === 'spark') {
        el.style.transform = `scale(${0.6 + 0.6 * easeOut(Math.min(1, u * 1.6))})`;
        el.style.opacity = String(u < 0.5 ? 1 : 1 - (u - 0.5) * 2);
      } else {
        el.style.opacity = String(Math.sin(Math.PI * u) * 0.75);
        el.style.transform = `translateY(${-6 * u}px) scale(${0.8 + 0.3 * u})`;
      }
      return true;
    });
  }

  /** 整页往下 2 px 再回来，一次、120 ms */
  private tickNudge(dt: number) {
    const st = this.host.stage();
    this.nudgeT += dt;
    const u = this.nudgeT / 0.12;
    if (!st) return;
    if (u >= 1) {
      st.style.transform = '';
      this.nudgeT = -1;
      return;
    }
    st.style.transform = `translateY(${(2 * Math.sin(Math.PI * u)).toFixed(2)}px)`;
  }

  /** 裂纹：长出来（放射线从中心往外、环晚 80 ms、中心点 1.3 → 1）、停着、按块淡掉 */
  private tickCrack() {
    const c = this.crack;
    if (!c) return;
    const age = this.t - c.born;
    const grow = clamp01(age / 0.18);
    for (const s of c.segs) {
      const p = clamp01((easeOut(grow) - s.from) / (s.to - s.from));
      const off = String(s.len * (1 - p));
      s.el.setAttribute('stroke-dashoffset', off);
      s.under.setAttribute('stroke-dashoffset', off);
    }
    const ring = clamp01((age - 0.08) / 0.1);
    for (const r of c.rings) r.setAttribute('opacity', String(ring));
    const dot = clamp01(age / 0.18);
    c.dot.setAttribute('opacity', String(dot));
    c.dot.setAttribute('transform', `scale(${1.3 - 0.3 * dot})`);
    c.fog.setAttribute('opacity', String(dot));
    let left = 0;
    for (const g of c.groups) {
      const u = g.fadeAt < 0 ? 0 : clamp01((this.t - g.fadeAt) / 0.15);
      g.el.setAttribute('opacity', String(1 - u));
      if (u < 1) left++;
    }
    // 最后一块擦掉，中心点和雾一起没
    if (!left) {
      c.dot.setAttribute('opacity', '0');
      c.fog.setAttribute('opacity', '0');
    }
  }

  /**
   * 一朵局部的星形裂纹（STYLE 15.4）：中心小白点 + 柔光；5～7 条放射线，每条软折 2～3 下、长短不一；
   * 35%、70% 处断开的环；线奶油白 0.85、2.5～3 px 往线头收到 1 px、两头圆头，下面偏 (1, 1) 垫 1 px 暖棕；后面一块很淡的雾。
   * 分成 3 块（按角度），擦一圈抹掉一块
   */
  private makeCrack(x: number, y: number, r: number) {
    const size = Math.ceil(r * 2 + 16);
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', `${-size / 2} ${-size / 2} ${size} ${size}`);
    Object.assign(svg.style, { position: 'absolute', left: `${x - size / 2}px`, top: `${y - size / 2}px`, opacity: this.host.night() ? '0.75' : '1', overflow: 'visible' });
    const defs = document.createElementNS(SVG, 'defs');
    const id = `kg${Math.floor(Math.random() * 1e6)}`;
    defs.innerHTML = `<radialGradient id="${id}f"><stop offset="0" stop-color="${CREAM}" stop-opacity="0.10"/><stop offset="1" stop-color="${CREAM}" stop-opacity="0"/></radialGradient><radialGradient id="${id}d"><stop offset="0" stop-color="${CREAM}" stop-opacity="0.9"/><stop offset="1" stop-color="${CREAM}" stop-opacity="0"/></radialGradient>`;
    svg.appendChild(defs);
    const fog = document.createElementNS(SVG, 'circle');
    fog.setAttribute('r', String(r * 0.9));
    fog.setAttribute('fill', `url(#${id}f)`);
    svg.appendChild(fog);
    const groups: Group[] = [0, 1, 2].map(() => {
      const g = document.createElementNS(SVG, 'g');
      svg.appendChild(g);
      return { el: g, fadeAt: -1 };
    });
    const n = 5 + Math.floor(Math.random() * 3);
    const a0 = Math.random() * Math.PI * 2;
    const rays: { a: number; pts: [number, number][]; at: (f: number) => [number, number] }[] = [];
    for (let i = 0; i < n; i++) {
      const a = a0 + ((i + (Math.random() - 0.5) * 0.5) / n) * Math.PI * 2;
      const L = r * (0.6 + Math.random() * 0.4);
      const bends = 2 + Math.floor(Math.random() * 2);
      const pts: [number, number][] = [[Math.cos(a) * 4, Math.sin(a) * 4]];
      for (let k = 1; k <= bends + 1; k++) {
        const f = k / (bends + 1);
        const off = k <= bends ? (Math.random() - 0.5) * 0.16 * L : 0;
        pts.push([Math.cos(a) * L * f - Math.sin(a) * off, Math.sin(a) * L * f + Math.cos(a) * off]);
      }
      // 沿着这条线、离中心 f 倍半径的一点（连环用）
      const at = (f: number): [number, number] => {
        const want = f * r;
        for (let k = 1; k < pts.length; k++) {
          const d0 = Math.hypot(...pts[k - 1]);
          const d1 = Math.hypot(...pts[k]);
          if (d1 >= want) {
            const u = (want - d0) / Math.max(1e-6, d1 - d0);
            return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * u, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * u];
          }
        }
        return pts[pts.length - 1];
      };
      rays.push({ a, pts, at });
    }
    const groupOf = (a: number) => Math.floor((((a - a0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / ((Math.PI * 2) / 3)) % 3;
    const line = (g: SVGGElement, d: string, w: number) => {
      const under = document.createElementNS(SVG, 'path');
      under.setAttribute('d', d);
      under.setAttribute('transform', 'translate(1 1)');
      under.setAttribute('fill', 'none');
      under.setAttribute('stroke', BROWN);
      under.setAttribute('stroke-width', '1');
      under.setAttribute('stroke-linecap', 'round');
      under.setAttribute('stroke-linejoin', 'round');
      const el = document.createElementNS(SVG, 'path');
      el.setAttribute('d', d);
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', CREAM);
      el.setAttribute('stroke-opacity', '0.85');
      el.setAttribute('stroke-width', String(w));
      el.setAttribute('stroke-linecap', 'round');
      el.setAttribute('stroke-linejoin', 'round');
      g.appendChild(under);
      g.appendChild(el);
      return { el, under };
    };
    const segs: Seg[] = [];
    for (const ray of rays) {
      const g = groups[groupOf(ray.a)].el;
      const m = ray.pts.length - 1;
      const total = ray.pts.reduce((s, p, k) => (k ? s + Math.hypot(p[0] - ray.pts[k - 1][0], p[1] - ray.pts[k - 1][1]) : 0), 0);
      let acc = 0;
      for (let k = 1; k <= m; k++) {
        const [p, q] = [ray.pts[k - 1], ray.pts[k]];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        // 往线头收细：3 → 1 px
        const w = 3 - (2 * (k - 1)) / Math.max(1, m - 1);
        const { el, under } = line(g, `M${p[0].toFixed(1)} ${p[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`, w);
        for (const e of [el, under]) {
          e.setAttribute('stroke-dasharray', String(len + 1));
          e.setAttribute('stroke-dashoffset', String(len + 1));
        }
        segs.push({ el, under, len: len + 1, from: acc / total, to: (acc + len) / total });
        acc += len;
      }
    }
    // 断开的环：35%、70% 处，相邻两条放射线之间用短直线连上（不是每格都连）
    const rings: SVGPathElement[] = [];
    for (const f of [0.35, 0.7]) {
      for (let i = 0; i < n; i++) {
        if (Math.random() < 0.4) continue;
        const A = rays[i];
        const B = rays[(i + 1) % n];
        const [p, q] = [A.at(f), B.at(f)];
        const mid: [number, number] = [(p[0] + q[0]) / 2 * 0.96, (p[1] + q[1]) / 2 * 0.96];
        const { el, under } = line(groups[groupOf(A.a)].el, `M${p[0].toFixed(1)} ${p[1].toFixed(1)}L${mid[0].toFixed(1)} ${mid[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`, f < 0.5 ? 2.2 : 1.6);
        el.setAttribute('opacity', '0');
        under.setAttribute('opacity', '0');
        rings.push(el, under);
      }
    }
    // 线上 2～3 个小亮点
    for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) {
      const ray = rays[(i * 2) % n];
      const [px, py] = ray.at(0.45 + i * 0.12);
      const s = document.createElementNS(SVG, 'circle');
      s.setAttribute('cx', px.toFixed(1));
      s.setAttribute('cy', py.toFixed(1));
      s.setAttribute('r', '2.2');
      s.setAttribute('fill', CREAM);
      groups[groupOf(ray.a)].el.appendChild(s);
    }
    // 中心小白点 + 柔光
    const dot = document.createElementNS(SVG, 'g');
    dot.innerHTML = `<circle r="10" fill="url(#${id}d)"/><circle r="3.5" fill="${CREAM}" stroke="${BROWN}" stroke-width="1"/>`;
    dot.setAttribute('opacity', '0');
    svg.appendChild(dot);
    // 整层不接收点击；点没点到裂纹按离中心 ≤ 0.8 倍半径算（pointer 里）
    this.ensureLayer().appendChild(svg);
    return { svg, segs, rings, dot, fog, groups, x, y, r, born: this.t };
  }
}
