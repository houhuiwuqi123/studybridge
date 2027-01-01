import { prof } from '@/utils/frameProf';
import * as THREE from 'three';
import { FogArt, type FogPic } from './knockFog';

/**
 * 敲屏幕碎玻璃（新主线第 2 块 ①，试玩开关后面）。
 *   玩法：产品 art-work/product/helper-play-1226.md 第四节；分镜、裂纹画风：设计总监 art-work/review/helper-look-1226.md 3.3、第 4 节（STYLE 15.4）；
 *   做法：架构师 ARCH 8.3（画在页面最上面一层 DOM / SVG，不进 three，不读画布、不用模糊）。
 * 时间跟场景的时钟走（RoomScene 每帧调 update）：逐帧拍小片时裂纹和助手的手对得上；一段最多 5 秒，每帧只改几个属性。
 *
 * 流程：走到前面（离镜头近的地板）→ 站定转向镜头 → 好奇地看 0.8 → 轻敲两下 0.8 → 用力一下 0.6（出裂纹）→ 糟了 1.0 → 哈气擦三圈 1.4 → 好啦 0.8
 * 孩子：点裂纹 / 点助手 → 马上修好、说谢谢；点别的 → 裂纹 0.6 s 内收掉，助手停下不演了
 *
 * v2“哈气画画”（候选 9；产品 art-work/product/knock-v2-scope.md、设计总监 STYLE 15.8、架构师 ARCH 11）：和裂纹共用这个状态机和门槛，
 * 走到前面 → 哈 0.35（雾长出来、气泡“哈——”）→ 画 1.35（爪子尖跟着线头，手的角反着解）→ 等（雾出来满 4 s 自己淡掉 600 ms、不出星、说“你在呀！”）；
 * 孩子点雾 / 点助手 → ≤ 0.3 s 开始擦（250 ms 清完）+ 4～5 颗奶油四角闪光、说“嘿嘿，被你擦掉啦！”，闪光淡完、转回正脸才算完。
 * 雾在头的一侧、脸上不盖；两侧都放不下就这次改出裂纹
 */

export type Rect = { l: number; t: number; r: number; b: number };
export type KnockLine = 'oops' | 'fixed' | 'gentle' | 'thanks' | 'found' | 'hah' | 'wiped' | 'here';
export type KnockHow = 'self' | 'crack' | 'pet' | 'other' | 'lost' | 'wiped' | 'faded';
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
    setArmAim(a: { side: 1 | -1; x: number; z: number } | null): void;
    setFogSide(s: 1 | -1): void;
    readonly canAim: boolean;
    pawAt(side: 1 | -1, x: number, z: number, out?: THREE.Vector3): THREE.Vector3;
    headBall(): { c: THREE.Vector3; r: number; edge: THREE.Vector3 } | null;
    armRot(side: 1 | -1): { x: number; z: number };
    setFogGaze(g: { x: number; y: number } | null): void;
  } | null;
  toPage(v: THREE.Vector3): [number, number];
  /** 助手身体在屏幕上的框（点到它算“点助手”） */
  petBox(): Rect | null;
  night(): boolean;
  /** 整页“顿一下”用的那层（画布外面那个） */
  stage(): HTMLElement | null;
  /** 雾不许盖的：名字牌、便签、hud 的字和按钮（页面 px） */
  blocks(): Rect[];
};
export type KnockOpts = {
  say: (line: KnockLine) => void;
  sfx: (name: 'tap' | 'ding') => void;
  /** 第一次碎屏：修好后多说一句“真的 iPad 可要轻轻点哦” */
  first: boolean;
  /** 这次演哪一招（v2 轮流，useHelper 挑）；雾放不下会改成裂纹，done 里给实际演的那招 */
  kind?: 'crack' | 'fog';
  done: (how: KnockHow, kind: 'crack' | 'fog') => void;
};
const FOG_STEPS: [string, number][] = [
  ['fog-hah', 0.35],
  ['fog-draw', 1.35],
  ['fog-wait', 99],
];
/** 雾出来满 4 s 自己淡掉（600 ms） */
const FOG_LIFE = 4;
const FOG_PICS: FogPic[] = ['star', 'smile', 'heart'];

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
  /** 这一次实际演的是哪招 */
  private kind: 'crack' | 'fog' = 'crack';
  private fog: FogArt | null = null;
  /** 雾：哪只手画（1 右 / −1 左）、雾出来的时刻、擦的起点和时刻、自己散的时刻、手的角（反着解的起点） */
  private fogSide: 1 | -1 = 1;
  private fogBorn = -1;
  private wipeAt: { x: number; y: number; t: number } | null = null;
  private fadeAt = -1;
  private aim: { x: number; z: number } | null = null;
  private aimFrom: { x: number; z: number } | null = null;
  private aimSeed: { x: number; z: number } | null = null;
  /** 爪子画小图的那个正方形（页面 px，中心 + 边长）；边长 < 12 只按不画（设计总监 15.8 c9a 第 2 次改） */
  private mini: { x: number; y: number; s: number; ax: number; az: number; depth: number } | null = null;
  /** 测试看：雾中心往下挪了几成雾高、头 / 脸中心 */
  private fogDrop = 0;
  /** 雾在屏幕哪一侧（1 右 / −1 左）：把笔尖换算成“朝右手那边”给 plush 转头、挪瞳孔 */
  private fogDir = 1;
  private faceAt = { x: 0, y: 0 };
  /** 测试看：爪子尖离它该在的点（小图上）多少 px */
  private pawErr = 0;
  private pawTo: { x: number; y: number } | null = null;
  private lastPic: FogPic | null = null;
  private readonly _v = new THREE.Vector3();

  constructor(private host: KnockHost) {}

  /** 还在走去前面、没开演（被球撞上按“撞上走着的助手”办：设计总监 12-29） */
  get walking() {
    return this.state === 'go';
  }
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
    if (this.kind === 'fog' && this.fogBorn >= 0) return this.beginFix(how === 'lost' ? 'other' : how);
    if (this.state === 'go' || this.state === 'wait' || !this.crack) return this.end(how);
    this.beginFix(how === 'lost' ? 'other' : how);
  }

  /** 孩子点了助手（useHelper 收到点助手的事件时调）：演着的时候算“帮着修”，返回 true 表示这一下被敲屏幕用掉了 */
  touchPet() {
    if (this.state !== 'show' && this.state !== 'fix') return false;
    if (this.kind === 'fog') {
      // 点助手也算擦（从雾中心擦开）；雾还没出来（走着、站定）不算
      if (this.state === 'show' && this.fog && this.fogBorn >= 0 && !this.wipeAt && this.fadeAt < 0) this.startWipe((this.fog.box.l + this.fog.box.r) / 2, (this.fog.box.t + this.fog.box.b) / 2);
      return true;
    }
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
        // 哈气画画：雾在头的一侧放得下才演，放不下这次改出裂纹（设计总监 15.8）
        this.kind = this.opts?.kind === 'fog' && this.placeFog() ? 'fog' : 'crack';
        this.next();
      }
      return;
    }
    if (this.kind === 'fog') return this.state === 'fix' ? this.tickFix(dt) : this.tickFog(dt);
    this.tickFx();
    if (this.nudgeT >= 0) this.tickNudge(dt);
    if (this.state === 'fix') return this.tickFix(dt);
    // 演
    const before = this.stepT;
    this.stepT += dt;
    const [key, dur] = STEPS[this.step];
    const crossed = (at: number) => before < at && this.stepT >= at;
    // 测试看的（开发服务器 prof.on）：演的时候哪一步贵（测试员帧耗时第 3 轮：knockUpd 8.2 / 6.0 固定落在两步上）
    const PD = import.meta.env.DEV && prof.on;
    let m0 = PD ? performance.now() : 0;
    const a0 = m0;
    if (key === 'knock-tap') {
      for (const at of TAPS) if (crossed(at)) this.tap();
      if (PD) prof.lap('kTap', a0);
    } else if (key === 'knock-hit') {
      if (crossed(HIT)) this.hit();
      if (PD) prof.lap('kHit', a0);
    } else if (key === 'knock-oops') {
      if (crossed(0.05)) this.opts?.say('oops');
      if (PD) prof.lap('kSay', a0);
    } else if (key === 'knock-wipe') {
      if (crossed(0.02)) this.puff();
      // 每擦一圈抹掉一块（150 ms 淡掉），三圈后一点不剩；最后冒 3 颗闪光
      for (let i = 0; i < 3; i++) if (crossed(0.3 + 0.35 * (i + 1) - 0.05)) this.wipe(i);
      if (crossed(1.35)) this.sparks(3);
      if (PD) prof.lap('kWipe', a0);
    } else if (key === 'knock-yay') {
      if (crossed(0.05)) this.opts?.say('fixed');
      if (PD) prof.lap('kSay', a0);
    }
    if (PD) m0 = prof.lap('kAct', m0);
    this.tickCrack();
    if (PD) m0 = prof.lap('kCrack', m0);
    if (this.stepT >= dur) this.next();
    if (PD) prof.lap('kNext', m0);
  }

  dispose() {
    this.end('lost');
  }

  /** 测试员记日志用：在演哪一格、裂纹中心和半径、爪子尖在屏幕上哪、三块各剩多少 */
  info() {
    const c = this.crack;
    const f = this.fog && this.fogBorn >= 0 ? this.fog : null;
    return {
      kind: this.kind,
      fog: f ? { box: { l: Math.round(f.box.l), t: Math.round(f.box.t), r: Math.round(f.box.r), b: Math.round(f.box.b) }, side: this.fogSide, age: +(this.t - this.fogBorn).toFixed(3), pawErr: +this.pawErr.toFixed(1), pawTo: this.pawTo && { x: Math.round(this.pawTo.x), y: Math.round(this.pawTo.y) }, mini: this.mini && { x: Math.round(this.mini.x), y: Math.round(this.mini.y), s: +this.mini.s.toFixed(1), press: this.mini.s < 12, depth: +this.mini.depth.toFixed(1) }, aim: this.aim && { x: +this.aim.x.toFixed(3), z: +this.aim.z.toFixed(3) }, drop: this.fogDrop, pic: this.lastPic, wiping: !!this.wipeAt, fading: this.fadeAt >= 0 } : null,
      state: this.state,
      step: this.state === 'show' && this.step >= 0 ? (this.kind === 'fog' ? FOG_STEPS : STEPS)[this.step]?.[0] ?? '' : '',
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
    const steps = this.kind === 'fog' ? FOG_STEPS : STEPS;
    if (this.step >= steps.length) return this.end('self');
    this.host.pet?.setGag(steps[this.step][0]);
  }

  private end(how: KnockHow) {
    const opts = this.opts;
    const kind = this.kind;
    this.state = '';
    this.opts = null;
    this.fixHow = null;
    window.removeEventListener('pointerdown', this.onDown, true);
    this.host.pet?.setGag('');
    this.host.pet?.setArmAim(null);
    this.fog?.hide();
    this.fogBorn = -1;
    this.wipeAt = null;
    this.fadeAt = -1;
    this.aim = this.aimFrom = this.aimSeed = null;
    this.mini = null;
    this.pawTo = null;
    this.host.pet?.setFogGaze(null);
    this.kind = 'crack';
    // 雾那层留着下次用（ARCH 11：收起来 display none，不反复新建）；只有裂纹的时候整层拿掉
    if (!this.fog) {
      this.layer?.remove();
      this.layer = null;
    } else this.layer?.querySelectorAll(':scope > svg').forEach((e) => e.remove());
    this.crack = null;
    this.fx = [];
    const st = this.host.stage();
    if (st && this.nudgeT >= 0) st.style.transform = '';
    this.nudgeT = -1;
    // 第一次修好（自己修、孩子帮着修都算）多说一句，不让孩子学着敲（产品第四节第 5 条）
    if (kind === 'crack' && (how === 'self' || how === 'crack' || how === 'pet') && opts?.first) opts.say('gentle');
    opts?.done(how, kind);
  }

  /** 孩子点了裂纹 / 助手 / 别的：裂纹 0.6 s 内收掉；帮着修的话冒闪光、助手欢呼说谢谢 */
  private beginFix(how: 'crack' | 'pet' | 'other') {
    if (this.state === 'fix') return;
    if (this.kind === 'fog') {
      // 被打断：雾 0.6 s 淡掉，不出星，助手不演了
      this.state = 'fix';
      this.fixHow = 'other';
      this.fixT = 0;
      this.host.pet?.setArmAim(null);
      this.host.pet?.setFogGaze(null);
      this.host.pet?.setGag('');
      return;
    }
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
    if (this.kind === 'fog') {
      this.fog?.fade(1 - this.fixT / 0.6);
      if (this.fixT >= 0.6) this.end('other');
      return;
    }
    this.tickCrack();
    const wait = this.fixHow === 'other' ? 0.6 : 0.8;
    if (this.fixT >= wait) this.end(this.fixHow ?? 'other');
  }

  private pointer(e: PointerEvent) {
    if (this.state !== 'show') return;
    if (this.kind === 'fog') return this.fogPointer(e);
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

  /**
   * 擦亮了：3 道“玻璃反光”（STYLE 15.6 + 产品：纯奶油白 #fffaf0、细长凹边四角、不描边不带黄边，不像奖励星；
   * 散开摆、不排成整齐三角）。屏幕 px 14 / 10 / 8，每道隔 60 ms 弹出（0 → 1.15 → 1、转 20°），400 ms 内淡完；夜里 × 0.85、奶油降到 #f3e6cf
   */
  private sparks(n: number) {
    const c = this.crack;
    if (!c) return;
    const night = this.host.night();
    const fill = night ? '#f3e6cf' : '#fffaf0';
    // 散开：角度和远近都错开，不对称
    const spots = [
      [-1.9, 0.34, 14],
      [-0.35, 0.12, 10],
      [0.95, 0.38, 8],
    ];
    for (let i = 0; i < Math.min(n, 3); i++) {
      const [a, dr, s] = spots[i];
      const x = c.x + Math.cos(a) * c.r * dr;
      const y = c.y + Math.sin(a) * c.r * dr;
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('width', String(s));
      svg.setAttribute('height', String(s));
      svg.setAttribute('viewBox', '-10 -10 20 20');
      Object.assign(svg.style, { position: 'absolute', left: `${x - s / 2}px`, top: `${y - s / 2}px`, transform: 'scale(0)', overflow: 'visible' });
      const d = 'M0 -10 Q2.2 -2.2 7.2 0 Q2.2 2.2 0 10 Q-2.2 2.2 -7.2 0 Q-2.2 -2.2 0 -10 Z';
      // 垫 1 px walnut 影（偏 1,1），浅玻璃上也看得出
      const sh = document.createElementNS(SVG, 'path');
      sh.setAttribute('d', d);
      sh.setAttribute('fill', 'rgba(122,74,42,0.35)');
      sh.setAttribute('transform', 'translate(1 1)');
      svg.appendChild(sh);
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', d);
      p.setAttribute('fill', fill);
      svg.appendChild(p);
      this.ensureLayer().appendChild(svg);
      this.fx.push({ el: svg, t0: this.t + i * 0.06, dur: 0.4, kind: 'spark' });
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
        // 还没轮到（每道隔 60 ms）先藏着；0 → 1.15 → 1 用 0.12 s、转 20°，后半段淡完
        const t = this.t - f.t0;
        if (t < 0) {
          el.style.opacity = '0';
          return true;
        }
        const sc = t < 0.08 ? (t / 0.08) * 1.15 : t < 0.12 ? 1.15 - ((t - 0.08) / 0.04) * 0.15 : 1;
        el.style.transform = `scale(${sc}) rotate(${20 * Math.min(1, t / 0.12)}deg)`;
        el.style.opacity = String((u < 0.5 ? 1 : 1 - (u - 0.5) * 2) * (this.host.night() ? 0.85 : 1));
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

  // ------------------------------------------------------------ 哈气画画（v2）
  /**
   * 雾放在头的一侧、脸的高度（STYLE 15.8 第 2 节）：宽 1.8 个头宽且 ≤ 屏宽 1/4；雾边压进头轮廓 ≤ 头宽 15%；
   * 离名字牌、按钮、hud ≥ 12 px，离屏幕边 ≥ 16；先试离得近的那只手那侧，不行换另一侧；都不行返回 false（这次出裂纹）
   */
  private placeFog() {
    const pet = this.host.pet;
    const pb = this.host.petBox();
    if (!pet || !pb) return false;
    // 头（脸）的中心和真的头宽：3D 助手把头的球投到屏幕上量（测试员 c9a：按身子框 0.62 估成 58 px，实际 84～86，雾压上了脸）；
    // 插画形象没有 3D 头，按身子框估（中心从头顶往下 28%、宽 0.9）
    let hx = (pb.l + pb.r) / 2;
    let hy = pb.t + (pb.b - pb.t) * 0.28;
    let headW = (pb.r - pb.l) * 0.9;
    const hb = pet.headBall();
    if (hb) {
      const [cx0, cy0] = this.host.toPage(hb.c);
      const [ex, ey] = this.host.toPage(hb.edge);
      hx = cx0;
      hy = cy0;
      headW = 2 * Math.hypot(ex - cx0, ey - cy0);
    }
    // 宽 1.8 个头宽、≤ 屏宽 1/4；不到 1.6 个头宽就这次不出雾（设计总监 c9a：硬下限）
    const W = Math.min(window.innerWidth / 4, headW * 1.8);
    if (W < headW * 1.6) return false;
    // 高取 0.73～0.75 个宽：上下各留 12 px + 半个线宽 + 抖动以后，星星、笑脸还能画到 ≥ 76 px（测试员 c9b）
    const H = W * (0.73 + Math.random() * 0.02);
    const blocks = this.host.blocks();
    this.faceAt = { x: hx, y: hy };
    // 两只手各在屏幕哪一侧（平伸到敲屏幕那个姿势时爪子尖的 x）
    const sides: { side: 1 | -1; dir: number }[] = ([1, -1] as const).map((side) => {
      const [px] = this.host.toPage(pet.pawAt(side, -1.6, side === 1 ? 1.5 : -1.5, this._v));
      return { side, dir: Math.sign(px - hx) || side };
    });
    // 画的那只手离雾近：先试右手那侧，再试左手那侧（哪侧放得下用哪侧）
    for (const { side, dir } of sides) {
      // 雾的近边不压进头：脸盘几乎占满头的正面，哈的时候头还往雾那边转 26°，压进去脸就进雾了（测试员 c9a：脸上雾点 13～740）；
      // 近边离头边 4 px（15.8 允许压进 ≤ 15%，0 在范围里）
      const cx = hx + dir * (headW / 2 + 4 + W / 2);
      // 雾中心最多往下挪 0.3 个雾高，让雾最宽的地方落到肩膀高度、爪子够得着（上沿仍高过眼睛）；挑爪子画的正方形最大的那个高度
      const reach = this.reachDisk(side);
      let best: { cy: number; drop: number; sq: ReturnType<KnockShow['miniSquare']> | null } | null = null;
      for (const drop of [0, 0.1, 0.2, 0.3]) {
        const cy = hy + drop * H;
        const box = { l: cx - W / 2, r: cx + W / 2, t: cy - H / 2, b: cy + H / 2 };
        if (box.l < 16 || box.t < 16 || box.r > window.innerWidth - 16 || box.b > window.innerHeight - 16) continue;
        if (blocks.some((q) => box.l - 12 < q.r && box.r + 12 > q.l && box.t - 12 < q.b && box.b + 12 > q.t)) continue;
        const sq = reach ? this.miniSquare(cx, cy, W, H, reach) : null;
        // 大 2 px 以上才往下挪（能不挪就不挪）
        // 正方形大 2 px 以上才往下挪；都是只按的，按得深的优先
        const score = (q: typeof sq) => (q ? q.s * 10 + Math.min(q.depth, 12) : -1);
        if (!best || score(sq) > score(best.sq) + 20 || (best.sq && sq && best.sq.s === 0 && sq.s === 0 && sq.depth > best.sq.depth + 1)) best = { cy, drop, sq };
      }
      if (!best) continue;
      const cy = best.cy;
      this.fogDrop = best.drop;
      this.mini = best.sq;
      this.fogDir = dir;
      this.fogSide = side;
      pet.setFogSide(side);
      this.fog ??= new FogArt(this.ensureLayer());
      // 三个图里挑，不连着两次同一个
      const pool = FOG_PICS.filter((p) => p !== this.lastPic);
      const pic = pool[Math.floor(Math.random() * pool.length)];
      this.lastPic = pic;
      this.fog.nearSide = -dir;
      this.fog.setup(cx, cy, Math.round(W), Math.round(H), pic, this.host.night());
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
    const pet = this.host.pet;
    if (!pet || !pet.canAim) return null;
    // 按关节的范围把爪子尖真能到的点采一遍（测试员 c9b：当成肩膀周围一整个圆，圆里的点很多够不着，按的点差 18～24 px）
    const pts: { x: number; y: number; ax: number; az: number }[] = [];
    for (let i = 0; i <= 24; i++) {
      const ax = -3.2 + (4 * i) / 24;
      for (let j = 0; j <= 24; j++) {
        const az = side * ((3.1 * j) / 24);
        const [x, y] = this.host.toPage(pet.pawAt(side, ax, az, this._v));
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
    // 够得着又在雾里的点铺成 2 px 格子（每个采样点周围 3 px 也算，采样间隔约 4～6 px），在格子里找最大的实心正方形
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of ok) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
    const C = 2;
    const nx = Math.ceil((x1 - x0) / C) + 1;
    const ny = Math.ceil((y1 - y0) / C) + 1;
    const grid = new Uint8Array(nx * ny);
    for (const p of ok) {
      const gx = Math.round((p.x - x0) / C);
      const gy = Math.round((p.y - y0) / C);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const ix = gx + dx;
          const iy = gy + dy;
          if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) continue;
          if (depth(x0 + ix * C, y0 + iy * C) >= 6) grid[iy * nx + ix] = 1;
        }
    }
    const dp = new Uint16Array(nx * ny);
    let best = { n: 0, ix: 0, iy: 0 };
    for (let iy = 0; iy < ny; iy++)
      for (let ix = 0; ix < nx; ix++) {
        const k = iy * nx + ix;
        if (!grid[k]) continue;
        dp[k] = ix && iy ? 1 + Math.min(dp[k - 1], dp[k - nx], dp[k - nx - 1]) : 1;
        if (dp[k] > best.n) best = { n: dp[k], ix, iy };
      }
    const s = (best.n - 1) * C;
    const x = x0 + (best.ix - (best.n - 1) / 2) * C;
    const y = y0 + (best.iy - (best.n - 1) / 2) * C;
    // 起步的关节角：离正方形中心最近的采样点
    let near = ok[0];
    for (const p of ok) if ((p.x - x) ** 2 + (p.y - y) ** 2 < (near.x - x) ** 2 + (near.y - y) ** 2) near = p;
    return { x, y, s, ax: near.ax, az: near.az, depth: depth(x, y) };
  }

  /** 线头（页面 px）→ 爪子这一刻该在哪：小图正方形里同一个位置（同起同停同拐）；正方形 < 12 只按在中心不动 */
  private pawTarget(head: { x: number; y: number }) {
    const m = this.mini;
    const f = this.fog;
    if (!m || !f) return null;
    if (m.s < 12) return { x: m.x, y: m.y };
    const k = m.s / Math.max(1, f.picW, f.picH);
    const pc = { x: (f.box.l + f.box.r) / 2, y: (f.box.t + f.box.b) / 2 };
    return { x: m.x + (head.x - pc.x) * k, y: m.y + (head.y - pc.y) * k };
  }

  /** 头和眼睛跟着笔尖（奶油软点）：以脸中心为原点，按雾宽归一到 −1～1（plush 里头转 ≤ 10°、瞳孔 ≤ 眼半径 30%） */
  private gazeAt(p: { x: number; y: number } | null) {
    const pet = this.host.pet;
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
    pet.setFogGaze({ x: Math.max(-1, Math.min(1, sx * rSide)), y: v });
  }

  /** 反着解手的角：让爪子尖落在页面 (tx, ty)；高斯–牛顿 3 步、差分求导，从上一帧的解起步 */
  private solveArm(tx: number, ty: number) {
    const pet = this.host.pet;
    if (!pet || !pet.canAim) return null;
    const side = this.fogSide;
    let { x, z } = this.aim ?? this.aimSeed ?? this.aimFrom ?? pet.armRot(side);
    const f = (ax: number, az: number) => this.host.toPage(pet.pawAt(side, ax, az, this._v));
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

  private tickFog(dt: number) {
    const fog = this.fog;
    const pet = this.host.pet;
    if (!fog || !pet) return this.end('lost');
    // 擦：250 ms 清完 + 星星淡完（第 5 颗 0.2 s 弹出、500 ms）、转回正脸，才算完
    if (this.wipeAt) {
      const u = (this.t - this.wipeAt.t) / 0.25;
      fog.wipe(this.wipeAt.x, this.wipeAt.y, u);
      const done = fog.tickSparks(this.t - this.wipeAt.t, this.host.night());
      if (u >= 1 && done && this.t - this.wipeAt.t >= 0.5) this.end('wiped');
      return;
    }
    // 自己散：600 ms 淡掉，不出星
    if (this.fadeAt >= 0) {
      fog.fade(1 - (this.t - this.fadeAt) / 0.6);
      if (this.t - this.fadeAt >= 0.6) this.end('faded');
      return;
    }
    const before = this.stepT;
    this.stepT += dt;
    const [key, dur] = FOG_STEPS[this.step];
    const crossed = (at: number) => before < at && this.stepT >= at;
    if (key === 'fog-hah') {
      if (before === 0) this.opts?.say('hah');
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
      const u = Math.min(1, this.stepT / dur);
      // 爪子在雾里画同一个小图（同一帧起笔停笔、一起拐）；两笔之间线头跳到下一笔的头，爪子也跟着跳
      const head = fog.draw(u);
      const tg = this.pawTarget(head);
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
      fog.penFade(1 - this.stepT / 0.15);
      if (this.t - this.fogBorn >= FOG_LIFE) {
        this.fadeAt = this.t;
        this.opts?.say('here');
        return;
      }
    }
    if (this.stepT >= dur) this.next();
  }

  private startWipe(x: number, y: number) {
    const fog = this.fog;
    if (!fog) return;
    this.wipeAt = { x, y, t: this.t };
    this.host.pet?.setArmAim(null);
    this.host.pet?.setFogGaze(null);
    this.host.pet?.setGag('knock-yay');
    fog.sparks(this.ensureLayer(), fog.linePoints(4 + Math.floor(Math.random() * 2)), this.host.night());
    this.opts?.say('wiped');
  }

  private fogPointer(e: PointerEvent) {
    const fog = this.fog;
    if (!fog || this.wipeAt || this.fadeAt >= 0) return;
    // 点助手交给场景（它发 tap 事件，useHelper 调 touchPet → 从雾中心擦）
    const f = fog.box;
    const padX = Math.max(0, (44 - (f.r - f.l)) / 2);
    const padY = Math.max(0, (44 - (f.b - f.t)) / 2);
    const inFog = this.fogBorn >= 0 && e.clientX >= f.l - padX && e.clientX <= f.r + padX && e.clientY >= f.t - padY && e.clientY <= f.b + padY;
    const b = this.host.petBox();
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
    this.beginFix('other');
  }

  /**
   * 一朵局部的玻璃裂纹（STYLE 15.4，设计总监第 1 轮：别像蜘蛛网）：
   * - 放射线不均：相邻夹角 30～90°、长 0.5～1.0 r、每条软折 2～3 下，一大半在后段分个小叉（Y 形）；
   * - 不画闭合的环：相邻两条之间随机搭 2～4 段短“桥”（30～75% 处，各不相同）；
   * - 线中心 3 px 往外收到 1 px、圆头，下面偏 (1, 1) 垫 1 px 暖棕；线上 2～3 处短亮光；
   * - 中心一个磨砂敲击点（半径 10～14、奶油 0.5）配 4～6 条很短的碎纹；后面一块很淡的雾；
   * - 只往远离头的那边扇形长（开口约 220°），头（助手框上半、外扩 6 px）里一根线都不进；
   * - 所有颜色封顶奶油色，亮度只靠不透明度叠。分成 3 块（按角度），擦一圈抹掉一块
   */
  private makeCrack(x: number, y: number, r: number) {
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const deg = Math.PI / 180;
    const size = Math.ceil(r * 2 + 16);
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', `${-size / 2} ${-size / 2} ${size} ${size}`);
    Object.assign(svg.style, { position: 'absolute', left: `${x - size / 2}px`, top: `${y - size / 2}px`, opacity: this.host.night() ? '0.75' : '1', overflow: 'visible' });
    const defs = document.createElementNS(SVG, 'defs');
    const id = `kg${Math.floor(Math.random() * 1e6)}`;
    defs.innerHTML = `<radialGradient id="${id}f"><stop offset="0" stop-color="${CREAM}" stop-opacity="0.10"/><stop offset="1" stop-color="${CREAM}" stop-opacity="0"/></radialGradient>`;
    svg.appendChild(defs);

    // 头在哪（相对裂纹中心）：助手框上半、外扩 6 px
    const pb = this.host.petBox();
    const head = pb ? { l: pb.l - 6 - x, r: pb.r + 6 - x, t: pb.t - 6 - y, b: pb.t + (pb.b - pb.t) * 0.5 + 6 - y } : null;
    const inHead = (p: [number, number]) => !!head && p[0] > head.l && p[0] < head.r && p[1] > head.t && p[1] < head.b;
    let away = Math.random() * Math.PI * 2;
    let fan = Math.PI * 2;
    if (head) {
      away = Math.atan2(-(head.t + head.b) / 2, -(head.l + head.r) / 2);
      fan = 220 * deg;
    }
    const fan0 = away - fan / 2;

    const fog = document.createElementNS(SVG, 'circle');
    // 雾往扇形那边挪：盖在头上的那部分不透明度 ≤ 0.03（设计总监第 2 轮）
    fog.setAttribute('cx', (Math.cos(away) * r * 0.45).toFixed(1));
    fog.setAttribute('cy', (Math.sin(away) * r * 0.45).toFixed(1));
    fog.setAttribute('r', String(r * 0.55));
    fog.setAttribute('fill', `url(#${id}f)`);
    svg.appendChild(fog);
    const groups: Group[] = [0, 1, 2].map(() => {
      const g = document.createElementNS(SVG, 'g');
      svg.appendChild(g);
      return { el: g, fadeAt: -1 };
    });
    const groupOf = (a: number) => {
      const u = ((((a - fan0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / fan;
      return Math.max(0, Math.min(2, Math.floor(u * 3)));
    };

    /** 从 p0 沿 a 方向走 L、软折几下的折线；进了头就截在进头前那一点 */
    const bent = (p0: [number, number], a: number, L: number, bends: number) => {
      const pts: [number, number][] = [p0];
      for (let k = 1; k <= bends + 1; k++) {
        const f = k / (bends + 1);
        const off = k <= bends ? rnd(-0.08, 0.08) * L : rnd(-0.04, 0.04) * L;
        pts.push([p0[0] + Math.cos(a) * L * f - Math.sin(a) * off, p0[1] + Math.sin(a) * L * f + Math.cos(a) * off]);
      }
      const out: [number, number][] = [pts[0]];
      for (let k = 1; k < pts.length; k++) {
        const [p, q] = [pts[k - 1], pts[k]];
        let last: [number, number] | null = null;
        for (let u = 0.1; u <= 1.001; u += 0.1) {
          const m: [number, number] = [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
          if (inHead(m)) break;
          last = m;
        }
        if (!last) break;
        out.push(last);
        if (last !== null && Math.hypot(last[0] - q[0], last[1] - q[1]) > 0.5) break;
      }
      return out;
    };

    const line = (g: SVGGElement, d: string, w: number, opacity = 0.85, under = true) => {
      const u = document.createElementNS(SVG, 'path');
      u.setAttribute('d', d);
      u.setAttribute('transform', 'translate(1 1)');
      u.setAttribute('fill', 'none');
      u.setAttribute('stroke', BROWN);
      u.setAttribute('stroke-width', under ? '1' : '0');
      u.setAttribute('stroke-linecap', 'round');
      u.setAttribute('stroke-linejoin', 'round');
      const el = document.createElementNS(SVG, 'path');
      el.setAttribute('d', d);
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', CREAM);
      el.setAttribute('stroke-opacity', String(opacity));
      el.setAttribute('stroke-width', String(w));
      el.setAttribute('stroke-linecap', 'round');
      el.setAttribute('stroke-linejoin', 'round');
      if (under) g.appendChild(u);
      g.appendChild(el);
      return { el, under: u };
    };
    const segs: Seg[] = [];
    /** 一条折线画成一段一段（好按长出来的进度露出来），粗细从 w0 收到 w1 */
    const draw = (g: SVGGElement, pts: [number, number][], w0: number, w1: number, from: number, to: number) => {
      const m = pts.length - 1;
      const total = pts.reduce((s, p, k) => (k ? s + Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]) : 0), 0);
      if (total < 1) return;
      let acc = 0;
      for (let k = 1; k <= m; k++) {
        const [p, q] = [pts[k - 1], pts[k]];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const w = w0 + (w1 - w0) * (acc / total);
        const { el, under } = line(g, `M${p[0].toFixed(1)} ${p[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`, w);
        for (const e of [el, under]) {
          e.setAttribute('stroke-dasharray', String(len + 1));
          e.setAttribute('stroke-dashoffset', String(len + 1));
        }
        segs.push({ el, under, len: len + 1, from: from + (to - from) * (acc / total), to: from + (to - from) * ((acc + len) / total) });
        acc += len;
      }
    };
    /** 折线上离起点 f（按长度比例）那一点和那里的方向 */
    const along = (pts: [number, number][], f: number): { p: [number, number]; a: number } => {
      const total = pts.reduce((s, p, k) => (k ? s + Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]) : 0), 0);
      let want = f * total;
      for (let k = 1; k < pts.length; k++) {
        const [p, q] = [pts[k - 1], pts[k]];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (want <= len || k === pts.length - 1) {
          const u = Math.min(1, want / Math.max(1e-6, len));
          return { p: [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u], a: Math.atan2(q[1] - p[1], q[0] - p[0]) };
        }
        want -= len;
      }
      return { p: pts[pts.length - 1], a: 0 };
    };

    // 放射线：扇形里按 30～90° 不等的间隔取角
    const angs: number[] = [];
    for (let a = fan0 + rnd(0.05, 0.3); a < fan0 + fan - (fan < 6 ? 0.08 : 0.5) && angs.length < 7; a += rnd(30, 90) * deg) angs.push(a);
    const rays: { a: number; pts: [number, number][]; L: number }[] = [];
    for (const a of angs) {
      const L = r * rnd(0.5, 1.0);
      // 从敲击点外沿起头；起头就在头区里的不画（头轮廓外扩 6 px 以内一根线都不进）
      const p0: [number, number] = [Math.cos(a) * 9, Math.sin(a) * 9];
      if (inHead(p0)) continue;
      const pts = bent(p0, a, L, 2 + Math.floor(Math.random() * 2));
      const len = Math.hypot(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      if (len < r * 0.3) continue;
      rays.push({ a, pts, L: len });
      const g = groups[groupOf(a)].el;
      draw(g, pts, 3, 1, 0, 1);
      // Y 形小叉：后段（55～75%）分出去 25～40°、长 0.25～0.4 L
      if (Math.random() < 0.65) {
        const at = along(pts, rnd(0.55, 0.75));
        const side = Math.random() < 0.5 ? -1 : 1;
        const br = bent(at.p, at.a + side * rnd(25, 40) * deg, len * rnd(0.25, 0.4), 1);
        if (br.length > 1) draw(g, br, 1.6, 1, 0.55, 1);
      }
    }
    // 桥：相邻两条之间 2～4 段，各在 30～75% 的不同地方（不连成圈）
    const rings: SVGPathElement[] = [];
    const pairs = rays.slice(0, -1).map((_, i) => i).sort(() => Math.random() - 0.5);
    const nb = Math.min(pairs.length, 2 + Math.floor(Math.random() * 3));
    for (let k = 0; k < nb; k++) {
      const [A, B] = [rays[pairs[k]], rays[pairs[k] + 1]];
      const fa = rnd(0.3, 0.75);
      const fb = Math.min(0.95, fa + rnd(-0.12, 0.12));
      const p = along(A.pts, fa).p;
      const q = along(B.pts, fb).p;
      const mid: [number, number] = [((p[0] + q[0]) / 2) * rnd(0.9, 1.02), ((p[1] + q[1]) / 2) * rnd(0.9, 1.02)];
      if (inHead(mid)) continue;
      const { el, under } = line(groups[groupOf(A.a)].el, `M${p[0].toFixed(1)} ${p[1].toFixed(1)}L${mid[0].toFixed(1)} ${mid[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`, fa < 0.5 ? 1.8 : 1.3);
      el.setAttribute('opacity', '0');
      under.setAttribute('opacity', '0');
      rings.push(el, under);
    }
    // 线上 2～3 处短亮光（顺着线的一小截，奶油色不透明）
    const nh = Math.min(rays.length, 2 + Math.floor(Math.random() * 2));
    for (let i = 0; i < nh; i++) {
      const ray = rays[(i * 2) % rays.length];
      const f = rnd(0.25, 0.55);
      const p = along(ray.pts, f).p;
      const q = along(ray.pts, Math.min(1, f + 7 / ray.L)).p;
      const { el } = line(groups[groupOf(ray.a)].el, `M${p[0].toFixed(1)} ${p[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`, 2.2, 1, false);
      el.setAttribute('opacity', '0');
      rings.push(el);
    }
    // 中心磨砂敲击点 + 4～6 条很短的碎纹；挨着头时点缩到半径 8、靠头那半边不画碎纹（设计总监第 2 轮）
    const dot = document.createElementNS(SVG, 'g');
    const nearHead = !!head && Math.max(head.l, Math.min(0, head.r)) ** 2 + Math.max(head.t, Math.min(0, head.b)) ** 2 < 30 * 30;
    const dr = nearHead ? 8 : rnd(10, 14);
    let micro = '';
    const nm = 4 + Math.floor(Math.random() * 3);
    for (let i = 0; i < nm; i++) {
      const a = head ? away + rnd(-0.5, 0.5) * Math.PI : Math.random() * Math.PI * 2;
      const r0 = rnd(2, dr * 0.5);
      const r1 = dr + rnd(1, 5);
      const p: [number, number] = [Math.cos(a) * r1, Math.sin(a) * r1];
      if (inHead(p)) continue;
      micro += `<path d="M${(Math.cos(a) * r0).toFixed(1)} ${(Math.sin(a) * r0).toFixed(1)}L${p[0].toFixed(1)} ${p[1].toFixed(1)}" stroke="${CREAM}" stroke-opacity="0.85" stroke-width="1" stroke-linecap="round" fill="none"/>`;
    }
    dot.innerHTML = `<circle r="${dr.toFixed(1)}" fill="${CREAM}" fill-opacity="0.5"/><circle r="${dr.toFixed(1)}" fill="none" stroke="${BROWN}" stroke-opacity="0.35" stroke-width="1"/>${micro}`;
    dot.setAttribute('opacity', '0');
    svg.appendChild(dot);
    // 整层不接收点击；点没点到裂纹按离中心 ≤ 0.8 倍半径算（pointer 里，先排除点到助手）
    this.ensureLayer().appendChild(svg);
    return { svg, segs, rings, dot, fog, groups, x, y, r, born: this.t };
  }
}
