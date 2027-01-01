import * as THREE from 'three-stage';
import { PAPER_LIGHT, PaperPost, enableSoftShadows, fitShadow, hinge, paperLights, paperMaterial, paperTextures, setPrintScale, windSway, type Hinge, type PaperTextures } from '../vendor/papercraft/paperkit-3d.js';
import * as P2 from '../vendor/papercraft/paperkit-2d.js';
import { prof } from '@/utils/frameProf';

/**
 * 3D 纸艺舞台（2026-12-09）：故事课的场景画成一片铺满画面的纸地，上面立着一张张有厚度的纸卡和纸偶，
 * 隔着微距镜头看（移轴虚化、软影子、纸纹）。纸的材质、灯光、镜头用 papercraft 工具包（vendor/papercraft，MIT）。
 *
 * 和工具包自带的 harness 不同：画布放进给定的元素里、跟着元素大小走、能销毁；镜头由故事脚本指挥（换景、跟着说话的人），
 * 角色能走过去、跳一下、说话时晃动，能点中纸片，画面没在动时降到每秒 20 帧（iPad 省电），太卡自动降画质。
 * 不依赖 Vue：StageView.vue 把它接到讲课控制器上。
 *
 * 坐标：x 向右，z 向近处（镜头在 +z 那边往远处看），y 向上；1 个单位约是纸偶身高的 1/4。
 */

/** 纸片没跳时在屏幕上的框（CSS px，hopCap 借调用方算好的） */
type RestBox = { x: number; top: number; foot: number; hw: number };

export interface Shot {
  /** 镜头对着的点 */
  target: [number, number, number];
  /** 离那个点多远 */
  dist: number;
  /** 俯视角（度）：40～55，太低会看到地纸的尽头 */
  pitch: number;
  /** 绕竖轴转多少度（0 = 从近处往远处看） */
  yaw?: number;
}
export interface Bounds {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
/** printGround 的画笔：在地纸上画（像素坐标；X(x) / Z(z) 把世界坐标换成像素） */
export interface GroundTools {
  g: CanvasRenderingContext2D;
  W: number;
  H: number;
  ppu: number;
  X: (x: number) => number;
  Z: (z: number) => number;
  rnd: () => number;
  /** 三种大小的水彩晕染 */
  washes: (cols: string[]) => void;
  /** 撕纸边的一块（跑道、草坪、小路……） */
  torn: (pts: [number, number][], fill: string, fringe?: string) => void;
  line: (pts: [number, number][], w: number, col: string) => void;
}
export interface PieceOpts {
  id?: string;
  x: number;
  z: number;
  /** 朝向（弧度，0 = 正面朝 +z）；不写就大致面向镜头 */
  yaw?: number;
  /** 立起来有多高：弹簧快慢、名字牌、找一找的字放在多高 */
  height: number;
  /** 风吹着摆（0～1） */
  sway?: number;
  /** 能点 */
  pick?: boolean;
  /** 纸偶走路时摆腿：walked 走了多远，gait 0 站着～1 迈步 */
  stride?: (walked: number, gait: number) => void;
  /** 一开始藏着（不跟着一起立起来，show 时才出场） */
  hidden?: boolean;
  /** 能打开的（翻盖）：k 0 合着～1 打开，引擎用纸的弹簧推着它 */
  open?: (k: number) => void;
  /** 人物（纸偶、人物卡）：提醒光圈按纸片底边量；不是人物的按贴图看得见的底边量（STYLE 13.10） */
  figure?: boolean;
}

interface Walk {
  fx: number;
  fz: number;
  tx: number;
  tz: number;
  t: number;
  dur: number;
  legs: boolean;
  done: () => void;
}

export class Piece {
  readonly id: string;
  readonly h: Hinge;
  readonly node: THREE.Object3D;
  x: number;
  z: number;
  /** 站着时的朝向 */
  yaw: number;
  heading: number;
  headingGoal: number;
  height: number;
  /** 卡片半宽（世界单位，做的时候量一次）：在画面上占多宽 */
  halfW = 0.5;
  /** 卡片在自己坐标里的包围盒（不对称的东西：国旗旗杆在一边、旗面挂在杆顶伸到另一边） */
  lbox = new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.1), new THREE.Vector3(0.5, 1, 0.1));
  /** 挡住要点的纸片时淡掉（1 → 0.3，200 ms） */
  fade = 1;
  fadeGoal = 1;
  sway: number;
  pick: boolean;
  figure = false;
  stride?: (walked: number, gait: number) => void;
  /** 该不该看得见（show / hide 的目标） */
  shown: boolean;
  walk: Walk | null = null;
  walked = 0;
  gait = 0;
  hopT = -1;
  hopY = 0;
  /** 这次跳多高（世界单位）：后面还有一排纸片时限高，见 hopCap */
  hopAmp = 0.9;
  talk = false;
  order = 0;
  open?: (k: number) => void;
  openK = 0;
  openV = 0;
  openGoal = 0;
  constructor(id: string, h: Hinge, node: THREE.Object3D, o: PieceOpts, yaw: number) {
    this.id = id;
    this.h = h;
    this.node = node;
    this.x = o.x;
    this.z = o.z;
    this.yaw = this.heading = this.headingGoal = yaw;
    this.height = o.height;
    this.sway = o.sway ?? 0;
    this.pick = !!o.pick;
    this.stride = o.stride;
    this.shown = !o.hidden;
    this.open = o.open;
  }
}

const DEG = Math.PI / 180;
const REF = 16 / 9;
const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 镜头按 16:9 设计；别的形状保住短边（横屏 4:3 两边少看一点，竖屏把镜头竖过来再拉近一点） */
function lensFor(fov: number, a: number, closer = 1.33) {
  const z = a < 1 ? Math.min(1 / a, Math.max(1, closer) ** (Math.log(1 / a) / Math.log(REF))) : 1;
  const ty0 = Math.tan((fov / 2) * DEG);
  const ty = a >= 1 ? ty0 : ty0 / a / z;
  return { fovY: (2 * Math.atan(ty)) / DEG, tall: ty / ty0, mag: z };
}

/** 画质档：0 原样；1 降分辨率；2 再降、虚化少采样、影子贴图减半 */
const TIERS = [
  { pr: 2, taps: 40, shadow: 4096 },
  { pr: 1.5, taps: 40, shadow: 4096 },
  { pr: 1, taps: 24, shadow: 2048 },
];

export interface EngineOpts {
  /** 地纸的底色（也是画面外的颜色） */
  ground: string;
  /** 地纸铺多大：要盖过所有镜头看得到的地方 */
  bounds: Bounds;
  /** 开场镜头 */
  shot: Shot;
  /** 所有会用到的镜头（只在这些镜头看得到的地方摆东西：inView） */
  shots?: Shot[];
  fov?: number;
  /** 纸的颜色（冷色调的世界用偏冷的纸） */
  stock?: string;
  light?: Record<string, unknown>;
  lens?: Record<string, unknown>;
  /** 纸偶身高（风吹的幅度按它算） */
  heroHeight?: number;
  /** 纸声：size 0～1，up 立起来 / 倒下 */
  onFlap?: (size: number, up: boolean) => void;
}

export class StageEngine {
  readonly THREE = THREE;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly paper: PaperTextures;
  readonly bounds: Bounds;
  readonly pieces: Piece[] = [];
  readonly byId = new Map<string, Piece>();
  /** 印刷精度（工具包的 setPrintScale）：镜头越近印得越细 */
  readonly printK: number;
  time = 0;
  private host: HTMLElement;
  private o: EngineOpts;
  private fov: number;
  private post: PaperPost | null = null;
  private lights: ReturnType<typeof paperLights> | null = null;
  private cur = { target: new THREE.Vector3(), dist: 30, pitch: 47, yaw: 0 };
  private goal = { target: new THREE.Vector3(), dist: 30, pitch: 47, yaw: 0 };
  private camSpeed = 2.6;
  private shadowAt = new THREE.Vector3();
  private focusGoal = new THREE.Vector3();
  private steps: ((t: number, dt: number) => void)[] = [];
  private frameHooks: (() => void)[] = [];
  private ro: ResizeObserver | null = null;
  private last = 0;
  private sinceRender = 0;
  private tier = 0;
  private samples: number[] = [];
  private tierAt = 0;
  private started = false;
  private disposed = false;
  private rings = new Map<string, THREE.Mesh>();
  private ringGeo = new THREE.RingGeometry(0.78, 1, 48);
  private lean = P2.rng(7);
  private turn = P2.rng(11);
  private seq = 0;
  private refCams: THREE.PerspectiveCamera[] = [];
  private ray = new THREE.Raycaster();
  private v = new THREE.Vector3();

  constructor(host: HTMLElement, o: EngineOpts) {
    this.host = host;
    this.o = o;
    this.bounds = o.bounds;
    this.fov = o.fov ?? 26;
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.BasicShadowMap; // 工具包的软影子补丁读的是原始深度
    Object.assign(r.domElement.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', touchAction: 'none' });
    host.appendChild(r.domElement);
    this.renderer = r;
    this.scene.background = new THREE.Color(o.ground);
    this.camera = new THREE.PerspectiveCamera(this.fov, 16 / 9, 5, 600);
    this.setShot(o.shot, true);
    this.placeCamera();
    this.focusGoal.copy(this.cur.target);
    // 印刷精度：按 1080 像素短边、开场镜头的距离算（工具包的做法），iPad 上最多 2 倍
    this.printK = Math.min(2, Math.max(1, 1080 / (2 * o.shot.dist * Math.tan((this.fov / 2) * DEG)) / 35.4));
    setPrintScale(this.printK);
    this.paper = paperTextures(r, { color: o.stock ?? '#f7f0e2', seed: 4, unitsPerTile: 5, fibres: 1.5, mottle: 0.08, normalStrength: 3 });
    for (const s of o.shots ?? [o.shot]) {
      const c = new THREE.PerspectiveCamera(this.fov, REF, 5, 600);
      this.place(c, new THREE.Vector3(...s.target), s.dist, s.pitch, s.yaw ?? 0);
      this.refCams.push(c);
    }
  }

  // ---------------------------------------------------------------- 地纸
  /** 地纸：一整张比画面大得多的纸，draw 在上面画（跑道、草坪、小路……），再把纸纹乘进去 */
  printGround(draw: (t: GroundTools) => void, { ppu = 22, seed = 20 } = {}) {
    const G = this.bounds;
    const gw = G.x1 - G.x0;
    const gd = G.z1 - G.z0;
    const W = Math.round(gw * ppu);
    const H = Math.round(gd * ppu);
    const rnd = P2.rng(seed);
    // iPad 的显存有限：地纸最多约 6000 万像素
    const k = Math.min(this.printK, 16000 / Math.max(W, H), Math.sqrt(6e7 / (W * H)));
    const c = document.createElement('canvas');
    c.width = Math.round(W * k);
    c.height = Math.round(H * k);
    const g = c.getContext('2d')!;
    g.setTransform(k, 0, 0, k, 0, 0);
    const X = (x: number) => (x - G.x0) * ppu;
    const Z = (z: number) => (z - G.z0) * ppu;
    g.fillStyle = this.o.ground;
    g.fillRect(0, 0, W, H);
    const washes = (cols: string[]) => {
      const scales: [number, number, number, number][] = [
        [60, 180, 460, 0.3],
        [200, 50, 150, 0.2],
        [700, 10, 34, 0.12],
      ];
      for (const [n, r0, r1, a] of scales)
        for (let i = 0; i < n; i++) {
          const x = rnd() * W;
          const y = rnd() * H;
          const r = r0 + rnd() * (r1 - r0);
          const col = cols[Math.floor(rnd() * cols.length)];
          const gr = g.createRadialGradient(x, y, 0, x, y, r);
          gr.addColorStop(0, P2.rgba(col, a * 0.6));
          gr.addColorStop(0.78, P2.rgba(col, a));
          gr.addColorStop(0.9, P2.rgba(P2.shade(col, -0.15), a * 1.2));
          gr.addColorStop(1, P2.rgba(col, 0));
          g.fillStyle = gr;
          g.fillRect(x - r, y - r, 2 * r, 2 * r);
        }
    };
    const torn = (pts: [number, number][], fill: string, fringe = 'rgba(255,248,230,0.7)') => {
      const out: [number, number][] = [];
      for (let i = 0; i < pts.length; i++) {
        const [x0, z0] = pts[i];
        const [x1, z1] = pts[(i + 1) % pts.length];
        const L = Math.hypot(x1 - x0, z1 - z0);
        const n = Math.max(1, Math.ceil(L / 0.18));
        for (let s = 0; s < n; s++) {
          const t = s / n;
          const j = (rnd() - 0.5) * 0.12 + Math.sin((x0 + z0 + t * L) * 1.7) * 0.05;
          out.push([x0 + (x1 - x0) * t + j, z0 + (z1 - z0) * t + j]);
        }
      }
      g.beginPath();
      out.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
      g.closePath();
      g.fillStyle = fill;
      g.fill();
      g.strokeStyle = fringe; // 撕开的纸边那一圈白毛边
      g.lineWidth = 0.15 * ppu;
      g.stroke();
    };
    const line = (pts: [number, number][], w: number, col: string) => {
      g.strokeStyle = col;
      g.lineWidth = w * ppu;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
      g.stroke();
    };
    draw({ g, W, H, ppu, X, Z, rnd, washes, torn, line });
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = g.createPattern(this.paper.sheet, 'repeat')!;
    g.fillRect(0, 0, W, H);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const nrm = this.paper.normalMap.clone();
    nrm.repeat.set(gw / 5, gd / 5);
    nrm.needsUpdate = true;
    const mat = paperMaterial({ map: tex, normalMap: nrm, normalScale: 0.9 });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(gw, gd), mat);
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.set((G.x0 + G.x1) / 2, 0, (G.z0 + G.z1) / 2);
    sheet.receiveShadow = true;
    const far = this.paper.map.clone();
    far.repeat.set(160, 160);
    far.needsUpdate = true;
    const beyond = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), paperMaterial({ color: this.o.ground, map: far }));
    beyond.rotation.x = -Math.PI / 2;
    beyond.position.y = -0.02;
    beyond.receiveShadow = true;
    this.scene.add(sheet, beyond);
  }

  // ---------------------------------------------------------------- 纸片
  /** 面向镜头的朝向（按要去的镜头算） */
  faceYaw(x: number, z: number) {
    const c = this.goalPos();
    return Math.atan2(c.x - x, c.z - z);
  }
  /**
   * 和镜头正面平行的朝向（卡片横边和镜头右方向平行），加 ±jitter 度随机扭。
   * 一排翻盖、一排 3 个以上要点的纸片用（设计总监 STYLE 13.10：朝镜头那个点转身 + ±10° 随机扭，两头斜到 16～21°，字也斜）
   */
  planeYaw(jitterDeg: number) {
    return this.goal.yaw * DEG + (this.turn() - 0.5) * 2 * jitterDeg * DEG;
  }
  /** 立一张纸卡（或一个纸偶、一座纸房子）：先平躺在地上，rise / show 时立起来 */
  piece(node: THREE.Object3D, o: PieceOpts): Piece {
    const id = o.id || `p${++this.seq}`;
    const yaw = o.yaw ?? this.faceYaw(o.x, o.z) + (this.turn() - 0.5) * 2 * 10 * DEG;
    const size = Math.min(1, o.height / 12); // 越大的纸片立得越慢
    const h = hinge(node, { at: new THREE.Vector3(o.x, 0.02 + (o.z - this.bounds.z0) * 0.0006, o.z), yaw, open: 0, size, rest: (this.lean() - 0.5) * 0.07 });
    const p = new Piece(id, h, node, o, yaw);
    p.figure = !!o.figure;
    const bb = new THREE.Box3().setFromObject(node);
    if (!bb.isEmpty()) p.halfW = Math.max(0.1, (bb.max.x - bb.min.x) / 2);
    // 自己坐标里的左右边：每块网格的包围盒换到 node 的坐标里合起来（测试 12-24：国旗的签放到右侧还盖住旗面）
    node.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
    const lb = new THREE.Box3();
    const m4 = new THREE.Matrix4();
    node.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      lb.union(m.geometry.boundingBox!.clone().applyMatrix4(m4.multiplyMatrices(inv, m.matrixWorld)));
    });
    if (!lb.isEmpty()) {
      // 会转的部分（国旗在自己的转轴上飘）左右、前后各多留一点
      lb.expandByVector(this.v.set(0.1, 0, 0.3));
      p.lbox.copy(lb);
    } else p.lbox.set(this.v.set(-p.halfW, 0, -0.1), this._f.set(p.halfW, o.height, 0.1));
    p.order = (this.bounds.z1 - 13 - o.z) / 5 + this.lean() * 0.4; // 近处的压在上面，先立起来
    h.group.userData.pieceId = id;
    h.group.visible = !o.hidden;
    if (!o.pick) this.fadeReady(node);
    this.scene.add(h.group);
    this.pieces.push(p);
    this.byId.set(id, p);
    return p;
  }
  /** 拿掉一张纸片，释放它的显存 */
  remove(id: string) {
    const p = this.byId.get(id);
    if (!p) return;
    this.byId.delete(id);
    this.pieces.splice(this.pieces.indexOf(p), 1);
    this.focus(Array.from(this.rings.keys()).filter((k) => k !== id));
    this.scene.remove(p.h.group);
    const keep = new Set<THREE.Texture>([this.paper.map, this.paper.normalMap]);
    p.h.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry?.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const mm = mat as THREE.MeshLambertMaterial;
        for (const t of [mm.map, mm.normalMap, mm.alphaMap, mm.emissiveMap]) if (t && !keep.has(t)) t.dispose();
        mat.dispose();
      }
    });
  }
  /** 一起立起来（近处的先）：等到最后一张差不多立好 */
  async rise(list = this.pieces.filter((p) => p.shown), stagger = 0.09) {
    if (!list.length) return;
    const min = Math.min(...list.map((p) => p.order));
    let maxDelay = 0;
    for (const p of list) {
      const d = 0.1 + (p.order - min) * stagger;
      maxDelay = Math.max(maxDelay, d);
      p.shown = true;
      p.h.group.visible = true;
      p.h.set(1, d);
    }
    this.o.onFlap?.(0.6, true);
    await sleep((maxDelay + 0.7) * 1000);
  }
  /** 一起倒下去（和立起来的顺序相反，快一倍） */
  async fall(list = this.pieces.filter((p) => p.shown), stagger = 0.045) {
    if (!list.length) return;
    const max = Math.max(...list.map((p) => p.order));
    let maxDelay = 0;
    for (const p of list) {
      const d = (max - p.order) * stagger;
      maxDelay = Math.max(maxDelay, d);
      p.shown = false;
      p.h.set(0, d);
    }
    this.o.onFlap?.(0.55, false);
    await sleep((maxDelay + 0.55) * 1000);
  }
  /** 出场 / 退场 */
  async show(id: string, on: boolean) {
    const p = this.byId.get(id);
    if (!p || p.shown === on) return;
    p.shown = on;
    if (on) p.h.group.visible = true;
    p.h.set(on ? 1 : 0, 0);
    this.o.onFlap?.(0.35, on);
    await sleep(on ? 650 : 450);
  }
  /** 一下子立好 / 藏起来（往回跳步时） */
  setShownNow(id: string, on: boolean) {
    const p = this.byId.get(id);
    if (!p) return;
    p.shown = on;
    p.h.reset(on ? 1 : 0);
    p.h.group.visible = on;
  }
  /** 一下子挪到 (x, z) */
  placeNow(id: string, x: number, z: number) {
    const p = this.byId.get(id);
    if (!p) return;
    p.walk?.done();
    p.walk = null;
    p.x = x;
    p.z = z;
    p.h.group.position.x = x;
    p.h.group.position.z = z;
    p.gait = 0;
    p.stride?.(p.walked, 0);
    p.heading = p.headingGoal = p.yaw;
    p.h.group.rotation.y = p.yaw;
  }
  /**
   * 走过去（legs：迈腿走；不迈腿就是滑过去：车、纸船）。
   * 纸偶只有正面和背面两张图：往旁边走时身子只侧过去一点（像纸偶戏里横着挪），往远处走时转过去露出背面
   */
  walkTo(id: string, x: number, z: number, ms = 1400, legs = true) {
    const p = this.byId.get(id);
    if (!p) return Promise.resolve();
    p.walk?.done();
    if (Math.hypot(x - p.x, z - p.z) < 0.05 || ms <= 0) {
      this.placeNow(id, x, z);
      return Promise.resolve();
    }
    return new Promise<void>((done) => {
      p.walk = { fx: p.x, fz: p.z, tx: x, tz: z, t: 0, dur: ms / 1000, legs, done };
      const face = this.faceYaw(p.x, p.z);
      const rel = wrapA(Math.atan2(x - p.x, z - p.z) - face);
      const lim = 0.6;
      p.headingGoal = Math.abs(rel) <= Math.PI / 2 ? face + Math.max(-lim, Math.min(lim, rel)) : face + Math.PI + Math.max(-lim, Math.min(lim, wrapA(rel - Math.PI)));
    });
  }
  /** 跳一下 */
  /** 打开 / 合上翻盖；instant 直接摆到位 */
  setOpen(id: string, on: boolean, instant = false) {
    const p = this.byId.get(id);
    if (!p?.open) return;
    p.openGoal = on ? 1 : 0;
    if (instant) {
      p.openK = p.openGoal;
      p.openV = 0;
      p.open(p.openK);
    }
  }
  hop(id: string) {
    const p = this.byId.get(id);
    if (!p || !p.shown) return Promise.resolve();
    p.hopAmp = this.hopCap(p);
    p.hopT = 0;
    return sleep(650);
  }
  /**
   * 跳多高（设计总监 数一数第 3 轮）：后面（屏幕上方）还有一排纸片时，签跟着跳会压到后排的花——
   * 屏幕上抬高 = clamp(不算跳时到后排的空当 − 48, 8, 原高度)，48 = 签离头顶 8 + 签高 34 + 留 6。签照样跟着跳
   */
  /** 这件头顶那一摞（名字牌 + 三个点）静止时上沿离上方 hud（没有就离 topMin）多少 CSS px（StageView 给；undefined = 头顶没名字牌，不限） */
  hopRoom?: (id: string, b: RestBox) => number | undefined;
  private hopCap(p: Piece, rest?: ReadonlyMap<string, RestBox>) {
    // rest：调用方已经算好的没跳时的框（名字牌重选时一次算全页，免得每个目标再把全页 box 一遍，测试员 68ea755：重选 16 ms）
    const boxOf = (id: string) => (rest ? (rest.get(id) ?? null) : this.box(id, false));
    const b = boxOf(p.id);
    if (!b) return 0.9;
    let gap = Infinity;
    for (const q of this.pieces) {
      if (q === p || !q.pick || !q.shown) continue;
      const c = boxOf(q.id);
      // 在后面（脚底比它高 20 以上）、左右和签（宽约 45）对得上
      if (!c || c.foot >= b.foot - 20 || Math.abs(c.x - b.x) > c.hw + 23) continue;
      gap = Math.min(gap, b.top - c.foot);
    }
    const full = this.liftPx(p, 0.9);
    if (full <= 0) return 0.9;
    let cap = full;
    if (gap !== Infinity) cap = Math.min(cap, Math.max(8, gap - 48));
    // 头顶有名字牌：名字牌（连说话的三个点）跳到最高不进上方 hud（设计总监 01-01 第 2 轮：1024 数一数小红跳起来名字牌离书名条只剩 6）
    const g = this.hopRoom?.(p.id, b);
    if (g !== undefined) {
      // 说话时身子还上下点（最高 0.06）：按点到最高那一下算；b 里带着这一刻点头的高度，先扣回来（测试员 df01611：说话的人多抬 1～4 px）
      const n = (p.talk ? this.liftPx(p, 0.06) : 0) - this.liftPx(p, p.node.position.y);
      // 设计总监 01-02 第 5 轮（STYLE 13.10）：跳高 = min(原来, max(8, g − 12 − n))，硬线 ≤ g − 4 − n；不到 4 就不往上跳（说话只点头）
      // 说话的人多留 2（设计总监 01-02 第 6 轮：说话时还左右晃，实测差 1～2 px）
      cap = Math.min(cap, Math.max(8, g - (p.talk ? 14 : 12) - n), g - 4 - n);
      if (cap < 4) return 0;
    }
    return (0.9 * cap) / full;
  }
  /**
   * 纸片（不算跳）往上抬 dy 世界单位，头顶在屏幕上走多少 CSS px。按头顶算：名字牌、字牌、三个点都跟着头顶摆，
   * 透视下头顶比脚底走得多（测试员 4d1212c：按脚底算少 25%～35%，规则上离 hud 刚好 12 的实际只剩 1～9）。
   * 头顶 = 脚底 + 身高（不管现在立没立起来，藏着的也能算）
   */
  private liftPx(p: Piece, dy: number) {
    p.node.localToWorld(this._f.set(0, 0, 0));
    this._f.y += p.height - p.hopY;
    this.v.copy(this._f).project(this.camera);
    const y0 = this.v.y;
    this.v.copy(this._f);
    this.v.y += dy;
    this.v.project(this.camera);
    return ((this.v.y - y0) / 2) * this.ch;
  }
  /** 这张纸片跳到最高时在屏幕上抬多少 CSS px（签夹边按跳到最高那一刻算） */
  hopPx(id: string) {
    const p = this.byId.get(id);
    return p && p.h.group.visible ? this.liftPx(p, p.hopAmp) : 0;
  }
  /**
   * 这张纸片如果现在跳，跳到最高在屏幕上抬多少 CSS px（按 hopCap 算，结果是确定的）：名字牌预留字牌位置时用
   * （架构师 01-01：hopPx 读运行中的 hopAmp，第一次跳之前是 0，两次重选会算得不一样）
   */
  hopPeakPx(id: string, rest?: ReadonlyMap<string, RestBox>) {
    const p = this.byId.get(id);
    // 传了 rest（名字牌预留）：藏着、稍后出来的也按规则算（它在 rest 里就是按立好的样子算过的）
    return p && (p.h.group.visible || rest?.has(id)) ? this.liftPx(p, this.hopCap(p, rest)) : 0;
  }
  /** 谁在说话：轻轻晃（'' = 没人说） */
  setTalk(id: string) {
    for (const p of this.pieces) p.talk = p.id === id && !!id;
    const p = id ? this.byId.get(id) : null;
    if (p) this.focusGoal.set(p.x, p.height * 0.75, p.z);
    else this.focusGoal.copy(this.goal.target);
  }
  /**
   * 要点 / 要数的纸片被离镜头更近的布景（前景虚化的树、灌木）挡住：那几件布景淡到 0.3（设计总监 数一数第 2 轮）。
   * 占位框 = 纸片框 + 头上数字签和小手（8 + 34 + 48）、外扩 12。传空数组全部淡回 1。instant：减少动态时直接换
   */
  fadeCover(ids: string[], instant = false) {
    const zone = ids
      .map((id) => {
        const b = this.box(id);
        const p = this.byId.get(id);
        if (!b || !p) return null;
        const hw = Math.max(b.hw, 24);
        return { l: b.x - hw - 12, r: b.x + hw + 12, t: b.top - 8 - 34 - 48 - 12, b: b.foot + 12, d: this.camera.position.distanceTo(p.h.group.position) };
      })
      .filter((z): z is NonNullable<typeof z> => !!z);
    for (const p of this.pieces) {
      if (p.pick) continue;
      let goal = 1;
      if (zone.length && p.h.group.visible) {
        const b = this.box(p.id);
        const d = this.camera.position.distanceTo(p.h.group.position);
        if (b && zone.some((z) => d < z.d && b.x - b.hw < z.r && z.l < b.x + b.hw && b.top < z.b && z.t < b.foot)) goal = 0.3;
      }
      if (goal === p.fadeGoal) continue;
      p.fadeGoal = goal;
      if (instant) this.stepFade(p, 1);
    }
  }
  private stepFade(p: Piece, dt: number) {
    const s = Math.sign(p.fadeGoal - p.fade);
    p.fade += s * (dt / 0.2) * 0.7;
    if ((s > 0 && p.fade > p.fadeGoal) || (s < 0 && p.fade < p.fadeGoal)) p.fade = p.fadeGoal;
    p.node.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        const k = this.fadeKeep(mat);
        // 布景一做出来就是 transparent（见 fadeReady），这里只改数值、不重建程序；
        // 卡片抠边用 alphaTest 0.42：透明度乘上去低于门槛整块被丢掉（测试 12-24：淡到 0.3 整棵树不见了），门槛跟着一起降
        // 卡片正反两层叠起来：每层 a，看到的 1 − (1 − a)² = fade（测试 12-24：每层 0.3 叠出来看着约 0.5）
        const a = p.fade >= 1 ? 1 : 1 - Math.sqrt(1 - p.fade);
        mat.opacity = k.opacity * a;
        if (k.alphaTest > 0) mat.alphaTest = k.alphaTest * a;
      }
    });
  }
  /** 记下材质原来的透明度、抠边门槛 */
  private fadeKeep(mat: THREE.Material) {
    if (!mat.userData.fadeKeep) mat.userData.fadeKeep = { transparent: mat.transparent, opacity: mat.opacity, alphaTest: mat.alphaTest, depthWrite: mat.depthWrite };
    return mat.userData.fadeKeep as { transparent: boolean; opacity: number; alphaTest: number; depthWrite: boolean };
  }
  /**
   * 布景（不能点的）一做出来就画成 transparent（不透明度还是 1，看起来一样）：淡掉时只改 opacity，不用当场重建着色器
   * （架构师 12-23：运行中改 transparent 要重编，第一次淡掉卡住主线程——云端 12～17 s，iPad 估 0.1～0.3 s；摆页预编在云端没编中）。
   * 双面的（卡片中间那层）只画一遍，不拆正反两遍
   */
  private fadeReady(node: THREE.Object3D) {
    node.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        this.fadeKeep(mat);
        if (mat.side === THREE.DoubleSide) mat.forceSinglePass = true;
        if (!mat.transparent) {
          mat.transparent = true;
          mat.needsUpdate = true;
        }
      }
    });
  }
  /** 提醒孩子看这几样：脚下一圈光，一闪一闪 */
  focus(ids: string[]) {
    for (const [id, m] of this.rings) {
      if (ids.includes(id)) continue;
      this.scene.remove(m);
      (m.material as THREE.Material).dispose();
      this.rings.delete(id);
      this.ringHW.delete(id);
      this.ringShape.delete(id);
      this.ringC.delete(id);
    }
    for (const id of ids) {
      const p = this.byId.get(id);
      if (!p || this.rings.has(id)) continue;
      // 照样做深度测试（花挡在光圈前面），排在布景（都是 transparent，见 fadeReady）之前画、写深度：
      // 淡掉的树后画、按 0.3 盖在光圈上，光圈透得出来；后面的布景也盖不到它（测试 12-24：画在最上面时压到要提醒的那朵花）
      const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.8 }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = -1;
      this.scene.add(m);
      this.rings.set(id, m);
      const vb = p.figure ? null : this.visibleBase(p);
      this.ringHW.set(id, vb ? vb.hw : this.baseHalfWidth(p));
      if (vb) this.ringC.set(id, { dx: vb.cx - p.x, dz: vb.cz - p.z, ux: vb.ux, uz: vb.uz, e0: vb.e0.clone().sub(this.v.set(p.x, 0, p.z)), e1: vb.e1.clone().sub(this.v.set(p.x, 0, p.z)) });
      else this.ringC.delete(id);
    }
  }
  /** 每个光圈对应的纸片底边半宽（世界单位，立好、合上量） */
  private ringHW = new Map<string, number>();
  /** 光圈的椭圆：左右半径 rx、前后半径 rz（世界单位），px = 每像素多少世界单位，at = 上次量的时间（0.25 s 量一次，镜头还在挪） */
  private ringShape = new Map<string, { rx: number; rz: number; px: number; at: number }>();
  /** 光圈中心相对纸片位置的偏移（卡片看得见的底边中点：透明边一边宽一边窄时不居中，测试员光圈第 1 轮 k1 偏 7.3 px） */
  private ringC = new Map<string, { dx: number; dz: number; ux: number; uz: number; e0: THREE.Vector3; e1: THREE.Vector3 }>();
  /**
   * 卡片贴图底边看得见的左右（0～1，最低一行不透明往上约 4%，不透明 ≥ 0.5；测试员光圈第 2 轮：按 4%、阈值 40 量，圆角和软边算进去宽了 2～7 px）：建卡时 paperkit imageCard 顺手从已经读过的像素算好挂在画布上（canvas.__span），这里只读属性，
   * 绝不在光圈 / focus 时再读像素（测试员光圈探针第 3 轮：进页第一次出光圈，读回贴图卡死 12～29 s；架构师 12-28 改法 C）。
   * 没挂的（不是 imageCard 建的）返回 null，调用处按整块网格 [0, 1]；开发服务器记一笔 T:span-miss
   */
  private texSpan(img: CanvasImageSource & { width: number; height: number }): [number, number] | null {
    const s = (img as { __span?: [number, number] | null }).__span;
    if (s !== undefined) return s;
    if (import.meta.env.DEV && !this.spanMissed.has(img)) {
      this.spanMissed.add(img);
      console.warn('T:span-miss ' + JSON.stringify({ w: img.width, h: img.height, kind: (img as object).constructor?.name }));
    }
    return null;
  }
  private spanMissed = new WeakSet<object>();
  /**
   * 卡片、道具立好合上时看得见的底边（世界）：贴近地面的那几块网格，按贴图底边不透明的范围取左右端点
   * （测试员光圈第 1 轮：按网格算，透明边和圆角让圈每边多露 2～18 px）。没贴图的网格按整块算
   */
  private visibleBase(p: Piece): { hw: number; cx: number; cz: number; ux: number; uz: number; e0: THREE.Vector3; e1: THREE.Vector3 } | null {
    if (import.meta.env.DEV) this.probe.vb++;
    const piv = p.h.pivot;
    const rx = piv.rotation.x;
    piv.rotation.x = p.h.rest;
    if (p.open) p.open(0);
    p.h.group.updateWorldMatrix(true, true);
    this.visibleBox(p.node);
    const floor = this._bb.min.y;
    const tol = Math.max(0.05, (this._bb.max.y - this._bb.min.y) * 0.05);
    // 只量朝着镜头的那几层（背面那层左右是镜像的，合起来就对称了：测试员光圈第 2、3 轮圈心不跟着看得见的底边走）
    let ends: THREE.Vector3[] = [];
    let axis: THREE.Vector3 | null = null;
    // 只要离镜头最近的那一层（几层叠着，后面的在屏幕上窄、往画面中间靠：测试员光圈第 5 轮 k1 拿到的是靠后的一层，偏 6.7）
    let nearD = Infinity;
    const nrm = new THREE.Vector3();
    const at = new THREE.Vector3();
    p.node.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      this._bb2.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
      if (this._bb2.min.y > floor + tol) return;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshBasicMaterial | undefined;
      const img = mat?.map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
      if (!img || !img.width || !img.height) return;
      m.getWorldPosition(at);
      const camD = at.distanceTo(this.camera.position);
      nrm.set(0, 0, 1).transformDirection(m.matrixWorld);
      if (nrm.dot(at.sub(this.camera.position).negate().normalize()) < 0.2) return;
      if (camD > nearD - 1e-4) return;
      nearD = camD;
      const gb = m.geometry.boundingBox!;
      const [u0, u1] = this.texSpan(img) ?? [0, 1];
      const zc = (gb.min.z + gb.max.z) / 2;
      const a = new THREE.Vector3(gb.min.x + u0 * (gb.max.x - gb.min.x), gb.min.y, zc).applyMatrix4(m.matrixWorld);
      const b = new THREE.Vector3(gb.min.x + u1 * (gb.max.x - gb.min.x), gb.min.y, zc).applyMatrix4(m.matrixWorld);
      axis = new THREE.Vector3(1, 0, 0).transformDirection(m.matrixWorld).setY(0);
      if (axis.lengthSq() < 1e-6) axis = null;
      else axis.normalize();
      ends = [a, b];
    });
    if (p.open) p.open(p.openK);
    piv.rotation.x = rx;
    p.h.group.updateWorldMatrix(true, true);
    const ax = axis as THREE.Vector3 | null;
    if (!ends.length || !ax) return null;
    // 底边沿着卡片自己的左右方向量（镜头斜着看时按世界 x 量会窄、圈心往画面中间偏：测试员光圈第 3 轮）
    const o0 = ends[0];
    let t0 = Infinity;
    let t1 = -Infinity;
    let zs = 0;
    let e0 = o0;
    let e1 = o0;
    for (const e of ends) {
      const tt = (e.x - o0.x) * ax.x + (e.z - o0.z) * ax.z;
      if (tt < t0) {
        t0 = tt;
        e0 = e;
      }
      if (tt > t1) {
        t1 = tt;
        e1 = e;
      }
      zs += e.z - o0.z - tt * ax.z;
    }
    if (t1 <= t0) return null;
    const tm = (t0 + t1) / 2;
    const off = zs / ends.length;
    return { hw: (t1 - t0) / 2, cx: o0.x + ax.x * tm, cz: o0.z + ax.z * tm + off, ux: ax.x, uz: ax.z, e0: e0.clone(), e1: e1.clone() };
  }
  /** 世界里地面上的点 → 画布上的 CSS 像素 */
  private groundPx(x: number, z: number) {
    this.v.set(x, 0, z).project(this.camera);
    return { x: ((this.v.x + 1) / 2) * this.cw, y: ((1 - this.v.y) / 2) * this.ch };
  }
  /**
   * 光圈贴着脚（设计总监 STYLE 13.10，12-26 关 2）：两头露出底边外 8～24 px（取 14，一闪一闪 ±4 px）；
   * 前后半径 ≤ 左右的 0.6、屏幕上圈高 ≤ 圈宽 0.45；离别的纸片（人物、卡片、道具，不算布景）看得见的轮廓 ≥ 8 px，放不下先压扁、再把两头收到 8
   */
  private ringFit(id: string, p: Piece, t: number) {
    const old = this.ringShape.get(id);
    // 一帧最多重算一个光圈（到期的轮到下一帧）：几个光圈同一帧到期会凑成一个尖子（测试员光圈帧耗时：10 个光圈每 15 帧 step 3.5～11 ms）
    if (old && (t - old.at < 0.25 || this.fitAt === t)) return old;
    if (old) this.fitAt = t;
    // 测试看的：这次真重算花了多久、量了几片 visibleBase、缓存命中几片（测试员光圈帧耗时第 2 轮探针，开发服务器才记）
    const pr = this.probe;
    const pr0 = import.meta.env.DEV ? { at: performance.now(), vb: pr.vb, hit: pr.hit, miss: pr.miss } : null;
    const hw = Math.max(0.05, this.ringHW.get(id) ?? p.halfW);
    // 圈的长轴顺着卡片底边（人物按世界 x），中心在看得见的底边中点
    const oc = this.ringC.get(id);
    let cx = p.x + (oc?.dx ?? 0);
    let cz = p.z + (oc?.dz ?? 0);
    const ux = oc?.ux ?? 1;
    const uz = oc?.uz ?? 0;
    const at = (a: number, b: number) => this.groundPx(cx + ux * a - uz * b, cz + uz * a + ux * b);
    const a = at(-1, 0);
    const b = at(1, 0);
    const px = 2 / Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    // 卡片：按屏幕像素对——正面底边两头投到屏幕上，圈心在地上左右挪到对准两头的中点，两头各露 16 px
    // （测试员光圈第 4 轮：卡片有厚度，圈心在厚度正中、看得见的是最前面那一面，透视下偏向画面中间 2～7 px；按世界单位留，1024 上少）
    let rx = hw + 14 * px;
    let half = -1;
    if (oc) {
      const s0 = this.groundPx(p.x + oc.e0.x, p.z + oc.e0.z);
      const s1 = this.groundPx(p.x + oc.e1.x, p.z + oc.e1.z);
      const mx = (s0.x + s1.x) / 2;
      for (let i = 0; i < 2; i++) {
        const c = this.groundPx(cx, cz);
        const k = (mx - c.x) * px * (Math.sign(b.x - a.x) || 1);
        cx += ux * k;
        cz += uz * k;
      }
      half = Math.hypot(s1.x - s0.x, s1.y - s0.y) / 2;
      rx = (half + 16) * px;
      oc.dx = cx - p.x;
      oc.dz = cz - p.z;
    }
    let rz = rx * 0.6;
    const tall = () => {
      const f = at(0, rz);
      const k = at(0, -rz);
      return Math.abs(f.y - k.y) / Math.max(1e-6, (2 * rx) / px);
    };
    if (tall() > 0.45) rz *= 0.45 / tall();
    // 邻居在屏幕上的框（看得见的轮廓），量一次
    const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
    for (const q of this.pieces) {
      if (q === p || !q.shown || !q.h.group.visible || q.fade < 0.5 || !(q.pick || q.stride)) continue;
      // 卡片、道具的左右按看得见的底边收（网格盒子比看得见的宽：测试员光圈第 2 轮 k2、k3 实际离 14 还被当成碰到）
      const qb = q.figure ? null : this.baseOf(q);
      this.visibleBox(q.node);
      if (this._bb.isEmpty()) continue;
      if (qb) {
        const w = qb.hw * Math.abs(qb.ux) + 0.05;
        this._bb.min.x = Math.max(this._bb.min.x, qb.cx - w);
        this._bb.max.x = Math.min(this._bb.max.x, qb.cx + w);
      }
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        this.v.set(i & 1 ? this._bb.max.x : this._bb.min.x, i & 2 ? this._bb.max.y : this._bb.min.y, i & 4 ? this._bb.max.z : this._bb.min.z).project(this.camera);
        const sx = ((this.v.x + 1) / 2) * this.cw;
        const sy = ((1 - this.v.y) / 2) * this.ch;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
      // 留 10（量的框和看得见的轮廓差一点：测试员光圈第 1 轮 k1 离 k2 只有 7.5）
      boxes.push({ x0: x0 - 10, x1: x1 + 10, y0: y0 - 10, y1: y1 + 10 });
    }
    const hits = () => {
      if (!boxes.length) return false;
      for (let i = 0; i < 24; i++) {
        const an = (i / 24) * Math.PI * 2;
        // 一闪一闪最大时（+4 px）也不碰
        const q = at(Math.cos(an) * (rx + 4 * px), Math.sin(an) * (rz + 4 * px * 0.6));
        if (boxes.some((r) => q.x > r.x0 && q.x < r.x1 && q.y > r.y0 && q.y < r.y1)) return true;
      }
      return false;
    };
    // 最扁压到前后 0.35（再扁像一条线）；还碰到前排就让前排人物挡住那一段（设计总监 12-28 STYLE 13.10）
    for (let i = 0; i < 6 && hits() && rz > rx * 0.35; i++) rz = Math.max(rx * 0.35, rz * 0.8);
    // 收两头：平常 12，一闪最小时也有 8（测试员光圈第 1 轮：收到 8 再闪就只剩 4）
    // 挤着时留 14：闪 −3 以后还有 11，再差 1～2 px 也 ≥ 8（测试员光圈第 5 轮：留 12 差 0.1～1.1）
    if (hits()) rx = half >= 0 ? (half + 14) * px : hw + 14 * px;
    // 第一次量：几个光圈同一帧建的，下次重算的时间按第几个错开（架构师 12-28：不然 10 个一起到期，5197 S 页一帧 8.4 ms）
    let due = t;
    if (!old) {
      const ids = [...this.rings.keys()];
      const N = Math.max(1, ids.length);
      due = t - 0.25 + ((Math.max(0, ids.indexOf(id)) + 1) * 0.25) / N;
    }
    const out = { rx, rz, px, at: due };
    this.ringShape.set(id, out);
    if (pr0) {
      pr.fits.push({ id, t: +t.toFixed(3), ms: +(performance.now() - pr0.at).toFixed(3), vb: pr.vb - pr0.vb, hit: pr.hit - pr0.hit, miss: pr.miss - pr0.miss, first: !old });
      if (pr.fits.length > 400) pr.fits.shift();
    }
    return out;
  }
  /**
   * 测试看的（测试员光圈帧耗时第 2 轮探针，只在开发服务器上记）：fits 每次 ringFit 真重算；vb / hit / miss 累计 visibleBase 量了几次、baseOf 命中 / 没命中；
   * last 上一次 step 分段（纸片那一圈 / 光圈那一圈 / steps 每个 fn / 镜头）ms；slow 超过 50 ms 的 step 分段（最多留 50 个）
   */
  probe = {
    fits: [] as { id: string; t: number; ms: number; vb: number; hit: number; miss: number; first: boolean }[],
    vb: 0,
    hit: 0,
    miss: 0,
    last: null as { t: number; total: number; pieces: number; rings: number; fns: number[]; cam: number } | null,
    slow: [] as { t: number; total: number; pieces: number; rings: number; fns: number[]; cam: number }[],
  };
  /** 这一帧已经重算过一个光圈（t 是这一帧的时间） */
  private fitAt = -1;
  /** visibleBase 按纸片存：纸片没挪、没转、显隐没变就不再量（量一次要临时改姿势、两遍整棵 updateWorldMatrix，架构师 12-28） */
  private baseMemo = new WeakMap<Piece, { key: string; v: { hw: number; cx: number; cz: number; ux: number; uz: number; e0: THREE.Vector3; e1: THREE.Vector3 } | null }>();
  private baseOf(q: Piece) {
    const e = q.h.group.matrixWorld.elements;
    let key = q.h.group.visible ? '1' : '0';
    for (let i = 0; i < 16; i++) key += ',' + e[i].toFixed(3);
    const m = this.baseMemo.get(q);
    if (m && m.key === key) {
      if (import.meta.env.DEV) this.probe.hit++;
      return m.v;
    }
    if (import.meta.env.DEV) this.probe.miss++;
    const v = this.visibleBase(q);
    this.baseMemo.set(q, { key, v });
    return v;
  }
  /** 纸片立好、合上时底边的一半宽（光圈要比它宽：设计总监 c5 第 8 轮，圈比翻盖窄只剩一个“U”露在下面） */
  private baseHalfWidth(p: Piece) {
    const piv = p.h.pivot;
    const rx = piv.rotation.x;
    piv.rotation.x = p.h.rest;
    if (p.open) p.open(0);
    p.h.group.updateWorldMatrix(true, true);
    this.visibleBox(p.node);
    if (p.open) p.open(p.openK);
    piv.rotation.x = rx;
    p.h.group.updateWorldMatrix(true, true);
    if (this._bb.isEmpty()) return 0;
    return Math.max(this._bb.max.x - this._bb.min.x, this._bb.max.z - this._bb.min.z) / 2;
  }
  /** 点在屏幕 (clientX, clientY)：点中了哪张能点的纸片（没点正就找附近 60 像素以内最近的，小手指点不准） */
  pickAt(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    const cand = this.pieces.filter((p) => p.pick && p.shown && p.h.p > 0.5);
    this.ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const hits = this.ray.intersectObjects(
      cand.map((p) => p.h.group),
      true,
    );
    for (const hit of hits) {
      for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (o.userData.pieceId) return o.userData.pieceId as string;
    }
    let best: string | null = null;
    let bestD = 60;
    for (const p of cand) {
      const s = this.project(p.id, 0.5);
      if (!s) continue;
      const d = Math.hypot(s.x - (clientX - rect.left), s.y - (clientY - rect.top));
      if (d < bestD) {
        bestD = d;
        best = p.id;
      }
    }
    return best;
  }
  /** 纸片上某个高度（k × 身高）在画面上的位置（相对画布左上角，CSS 像素）；在镜头后面返回 null */
  project(id: string, k = 1.05): { x: number; y: number } | null {
    const p = this.byId.get(id);
    if (!p || !p.h.group.visible) return null;
    // 纸片自己坐标里 (0, 高 × k, 0) 换到世界：立起程度、风吹的歪、往后靠、跳都算在里面（原来按 h.p 乘高，布景的 h.p 是 0、跳的高度还多算了一遍）
    // p.height 是缩过的世界高度，node 自己也缩了（fitScale）：换回 node 自己坐标里的高度，不然缩了的页头顶算低了（设计总监 12-25：1024 下名字牌压住头发 / 天线约 15 px）
    p.node.localToWorld(this.v.set(0, (p.height / (p.node.scale.y || 1)) * k, 0)).project(this.camera);
    if (this.v.z > 1) return null;
    // 用 resize 时记下的画布大小（每帧每个标记都读 clientWidth 会和写样式交替、逼浏览器重排，架构师 12-23）
    return { x: ((this.v.x + 1) / 2) * this.cw, y: ((1 - this.v.y) / 2) * this.ch };
  }

  /**
   * 纸片在画面上占的框（CSS px）：x 中线、top 头顶、foot 脚底、hw 半宽。数字签、小手按它摆（设计总监 数一数第 1 轮）
   */
  box(id: string, hop = true): { x: number; top: number; foot: number; hw: number; l: number; r: number } | null {
    const p = this.byId.get(id);
    if (!p || !p.h.group.visible) return null;
    // 脚底、头顶都按纸片现在真的样子（立起程度、歪、跳）换到世界；hop = false 去掉跳的高度（小手按没跳时选边）
    const dy = hop ? 0 : -p.hopY;
    p.node.localToWorld(this._f.set(0, 0, 0));
    this._f.y += dy;
    this.v.copy(this._f).project(this.camera);
    if (this.v.z > 1) return null;
    const x = ((this.v.x + 1) / 2) * this.cw;
    const foot = ((1 - this.v.y) / 2) * this.ch;
    p.node.localToWorld(this.v.set(0, p.height / (p.node.scale.y || 1), 0));
    this.v.y += dy;
    this.v.project(this.camera);
    const top = Math.min(foot, ((1 - this.v.y) / 2) * this.ch);
    // 半宽：沿镜头的右方向挪 halfW 投过去
    this._r.setFromMatrixColumn(this.camera.matrixWorld, 0).multiplyScalar(p.halfW);
    this.v.copy(this._f).add(this._r).project(this.camera);
    const hw = Math.abs(((this.v.x + 1) / 2) * this.cw - x);
    // 真的左右边（l / r）：卡片自己坐标里包围盒的 8 个角投过去（测试 12-24：国旗旗面在杆顶，按脚底那一层量短了约 27）
    let l = x - hw;
    let r = x + hw;
    const bb = p.lbox;
    for (let i = 0; i < 8; i++) {
      p.node.localToWorld(this.v.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z));
      this.v.y += dy;
      this.v.project(this.camera);
      const sx = ((this.v.x + 1) / 2) * this.cw;
      if (sx < l) l = sx;
      if (sx > r) r = sx;
    }
    return { x, top, foot, hw, l, r };
  }
  /**
   * 翻盖翻到最开时整个在画面上占的框（CSS px，连翻起来的盖子），合着的也按翻开算；不是翻盖 / 看不见返回 null。
   * 名字牌进页就按它选好位置，翻开前后不换（设计总监 12-25 第 4 轮）
   * 名字牌躲翻开的盖子用（测试 12-25：上沿转轴的盖子翻起来垫在后排“小明”名字牌底下）
   */
  openRect(id: string): { l: number; t: number; r: number; b: number } | null {
    const p = this.byId.get(id);
    if (!p || !p.open || !p.h.group.visible) return null;
    // 按立好、翻到最开的样子量（测试 12-25 35960df：刚点开时盖子才转了一点，框还小，名字牌就留在了脚下、随后被盖子压住；
    // 9a02c34：进页时纸片还平躺着，平躺的盖子翻开是朝天竖起来的一大块，挡住后排头顶那档）
    const piv = p.h.pivot;
    const rx = piv.rotation.x;
    piv.rotation.x = p.h.rest;
    p.open(1);
    p.h.group.updateWorldMatrix(true, true);
    this._bb.setFromObject(p.node);
    p.open(p.openK);
    piv.rotation.x = rx;
    p.h.group.updateWorldMatrix(true, true);
    if (this._bb.isEmpty()) return null;
    let l = Infinity;
    let t = Infinity;
    let r = -Infinity;
    let b = -Infinity;
    for (let i = 0; i < 8; i++) {
      this.v.set(i & 1 ? this._bb.max.x : this._bb.min.x, i & 2 ? this._bb.max.y : this._bb.min.y, i & 4 ? this._bb.max.z : this._bb.min.z).project(this.camera);
      const sx = ((this.v.x + 1) / 2) * this.cw;
      const sy = ((1 - this.v.y) / 2) * this.ch;
      l = Math.min(l, sx);
      r = Math.max(r, sx);
      t = Math.min(t, sy);
      b = Math.max(b, sy);
    }
    return { l, t, r, b };
  }
  private _bb = new THREE.Box3();
  private _bb2 = new THREE.Box3();
  /** 只算看得见的部分的框（setFromObject 连藏着的子件也算）→ this._bb */
  private visibleBox(node: THREE.Object3D) {
    this._bb.makeEmpty();
    node.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      this._bb2.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
      this._bb.union(this._bb2);
    });
  }
  /**
   * 按立好、没跳的样子算 box（藏着、还在立的也算）：名字牌提前给这一页稍后出来的纸片留位置，一页选一次
   * （测试员 48c9034：第 1 页四张卡一张一张出来，名字牌先按前一两张选、后两张出来又换到头顶，正好在任务刚开始时）
   */
  boxStood(id: string) {
    const p = this.byId.get(id);
    if (!p) return null;
    if (p.h.group.visible && p.h.p >= 0.97) return this.box(id, false);
    const piv = p.h.pivot;
    const rx = piv.rotation.x;
    const vis = p.h.group.visible;
    piv.rotation.x = p.h.rest;
    p.h.group.visible = true;
    p.h.group.updateWorldMatrix(true, true);
    const b = this.box(id, false);
    p.h.group.visible = vis;
    piv.rotation.x = rx;
    p.h.group.updateWorldMatrix(true, true);
    return b;
  }
  /** 纸片立起来几成（0 平躺 ～ 1 立好）；看不见 / 没有返回 1。名字牌等全立好再选位置 */
  standing(id: string) {
    const p = this.byId.get(id);
    if (!p || !p.h.group.visible) return 1;
    return p.h.p;
  }
  private _r = new THREE.Vector3();
  private _f = new THREE.Vector3();
  /** (x, z) 在不在某个镜头的画面里（margin 留边，y 按多高的东西算）：只在看得到的地方摆东西 */
  inView(x: number, z: number, m = 0.12, y = 1) {
    return this.refCams.some((c) => {
      this.v.set(x, y, z).project(c);
      return Math.abs(this.v.x) < 1 + 2 * m && this.v.y > -1 - m && this.v.y < 1 + m && this.v.z < 1;
    });
  }
  /** 地面上屏幕位置 (sx, sy)（-1～1）对应的点，按开场镜头（16:9）：沿画面下边放大的虚化前景 */
  groundAt(sx: number, sy: number) {
    const c = this.refCams[0];
    this.ray.setFromCamera(new THREE.Vector2(sx, sy), c);
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : null;
  }
  /** 每帧调用（旗子飘、水波……） */
  onStep(fn: (t: number, dt: number) => void) {
    this.steps.push(fn);
  }
  /** 每次画完一帧调用（StageView 摆名字牌、气泡） */
  onFrame(fn: () => void) {
    this.frameHooks.push(fn);
  }

  // ---------------------------------------------------------------- 镜头
  /** 换镜头（instant：一下子切过去；不然慢慢移过去） */
  setShot(s: Shot, instant = false) {
    this.goal.target.set(...s.target);
    this.goal.dist = s.dist;
    this.goal.pitch = s.pitch;
    this.goal.yaw = s.yaw ?? 0;
    this.focusGoal.copy(this.goal.target);
    if (instant) {
      this.cur.target.copy(this.goal.target);
      this.cur.dist = s.dist;
      this.cur.pitch = s.pitch;
      this.cur.yaw = this.goal.yaw;
    }
  }
  /**
   * 镜头 s 停好时（按现在的画面比例），地面上一点在屏幕上的横向位置（−1 左边 ～ 1 右边）；right 是屏幕往右对应的地面方向。
   * director 摆一页的纸片前用它把纸片收进镜头（fitFor）
   */
  shotView(s: Shot) {
    const cam = (this.fitCam ??= new THREE.PerspectiveCamera());
    cam.fov = this.camera.fov;
    cam.aspect = this.camera.aspect;
    cam.near = this.camera.near;
    cam.far = this.camera.far;
    cam.updateProjectionMatrix();
    this.place(cam, new THREE.Vector3(...s.target), s.dist, s.pitch, s.yaw ?? 0);
    const r = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    r.y = 0;
    r.normalize();
    const v = new THREE.Vector3();
    return {
      ndcX: (x: number, z: number) => v.set(x, 0, z).project(cam).x,
      ndcY: (x: number, z: number) => v.set(x, 0, z).project(cam).y,
      right: [r.x, r.z] as [number, number],
    };
  }
  private fitCam: THREE.PerspectiveCamera | null = null;
  /**
   * 这些纸片现在的样子（立着、合着）按镜头 s 停好时在画面上的左右边（CSS px）。director 量回正用：
   * 不用真镜头——换页时镜头慢慢移过去，云端一秒才几帧，移过去要好几秒（测试 12-25 4d42382：1024 第 2 页按还没移到的镜头量，整排推出画 265 px）
   */
  extentIn(ids: string[], s: Shot, at?: Map<string, [number, number]>): { l: number; r: number } | null {
    this.shotView(s);
    const cam = this.fitCam!;
    let l = Infinity;
    let r = -Infinity;
    for (const id of ids) {
      const p = this.byId.get(id);
      // 给了 at：按摆到那里量（进页前量：新纸片还没立起来、可能还藏着，留下的还没走到）
      const to = at?.get(id);
      if (!p || (!to && !p.h.group.visible)) continue;
      const gp = p.h.group.position;
      const [gx, gz] = [gp.x, gp.z];
      if (to) [gp.x, gp.z] = to;
      // 按立好、合上的样子量（候选 5，设计总监第 6 轮：回正按合上量）：还没立起来平躺着、或盖子翻开了都会量宽
      // （42c60a8 第 1 页量出 l -6、实际 138；第 2 页量进了翻开的盖子）。量完马上摆回去，不会画出来
      const piv = p.h.pivot;
      const rx = piv.rotation.x;
      piv.rotation.x = p.h.rest;
      if (p.open) p.open(0);
      p.h.group.updateWorldMatrix(true, true);
      this.visibleBox(p.node);
      if (p.open) p.open(p.openK);
      piv.rotation.x = rx;
      [gp.x, gp.z] = [gx, gz];
      p.h.group.updateWorldMatrix(true, true);
      if (this._bb.isEmpty()) continue;
      for (let i = 0; i < 8; i++) {
        this.v.set(i & 1 ? this._bb.max.x : this._bb.min.x, i & 2 ? this._bb.max.y : this._bb.min.y, i & 4 ? this._bb.max.z : this._bb.min.z).project(cam);
        const sx = ((this.v.x + 1) / 2) * this.viewW;
        l = Math.min(l, sx);
        r = Math.max(r, sx);
      }
    }
    return Number.isFinite(l) && Number.isFinite(r) ? { l, r } : null;
  }
  private goalPos() {
    const { target: t, dist, pitch, yaw } = this.goal;
    const y = yaw * DEG;
    const p = pitch * DEG;
    return new THREE.Vector3(t.x + Math.sin(y) * Math.cos(p) * dist, t.y + Math.sin(p) * dist, t.z + Math.cos(y) * Math.cos(p) * dist);
  }
  private place(cam: THREE.PerspectiveCamera, t: THREE.Vector3, dist: number, pitchDeg: number, yawDeg: number) {
    const y = yawDeg * DEG;
    const p = pitchDeg * DEG;
    cam.position.set(t.x + Math.sin(y) * Math.cos(p) * dist, t.y + Math.sin(p) * dist, t.z + Math.cos(y) * Math.cos(p) * dist);
    cam.lookAt(t);
    cam.updateMatrixWorld();
  }
  private placeCamera() {
    const c = this.cur;
    // 镜头轻轻飘一点，像手持微距
    this.place(this.camera, c.target, c.dist, c.pitch + Math.sin(this.time * 0.17) * 0.3, c.yaw + Math.sin(this.time * 0.21) * 0.5);
  }

  // ---------------------------------------------------------------- 开始、每帧、画质
  /** 灯光、镜头后期都准备好，开始画（场景摆好以后调一次） */
  start() {
    if (this.started) return;
    this.started = true;
    const L = {
      keyDir: [-0.8, 0.95, 0.55],
      key: '#ffdcb2',
      keyIntensity: 3.0,
      fill: '#f2dcc2',
      fillIntensity: 0.8,
      fillDir: [0.45, 0.5, 1.0],
      sky: '#fff0da',
      ground: '#b39a78',
      skyIntensity: 0.42,
      shadowExtent: 50,
      distance: 100,
      mapSize: TIERS[0].shadow,
      leak: '#a0602c',
      softness: 0.26,
      maxPenumbra: 1.4,
      ...this.o.light,
    } as Record<string, unknown> & { leak: string; softness: number; maxPenumbra: number };
    this.lights = paperLights(this.scene, { ...L, target: this.cur.target.clone() });
    PAPER_LIGHT.leak.value.set(L.leak);
    enableSoftShadows(this.lights.key, { softness: L.softness, maxPenumbra: L.maxPenumbra });
    this.shadowAt.copy(this.cur.target);
    fitShadow(this.lights, this.shadowAt);
    this.post = new PaperPost(this.renderer, this.scene, this.camera, {
      haze: '#d8bf8e',
      hazeStart: 34,
      hazeEnd: 95,
      hazeAmount: 0.3,
      focusBand: 0.3,
      ramp: 0.3,
      maxBlur: 18,
      tint: [1.03, 0.985, 0.98],
      saturation: 0.96,
      greenDesat: 0.3,
      exposure: 0.82,
      contrast: 1.18,
      vignette: 0.03,
      ...this.o.lens,
    });
    this.post.focus.copy(this.focusGoal);
    // 暖身光圈（架构师 ARCH 5.2，计量第 1 轮：数一数“等点”第一次出提醒光圈时当场编着色器，正卡在提醒孩子那一刻）：
    // 和 focus() 的光圈同一种材质，不写颜色、不写深度，跟第一帧一起画进 PaperPost 自己的画布（renderer.compile 编的不是那一份），画完就摘
    const warm = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.8, colorWrite: false, depthWrite: false }));
    warm.rotation.x = -Math.PI / 2;
    warm.renderOrder = -1;
    warm.frustumCulled = false;
    this.scene.add(warm);
    this.warmRing = warm;
    this.warmMat = warm.material as THREE.Material;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.host);
    this.resize();
    this.last = performance.now();
    this.renderer.setAnimationLoop(this.loop);
  }
  /** 画布的 CSS 大小（resize 时记下，project 用） */
  private cw = 2;
  private ch = 2;
  /** 画布 CSS 高（还没量过就现量） */
  get viewH() {
    return this.ch > 2 ? this.ch : Math.max(2, this.host.clientHeight);
  }
  get viewW() {
    return this.cw > 2 ? this.cw : Math.max(2, this.host.clientWidth);
  }
  /** 镜头停到这一页的镜头了吗（换页时慢慢移过去） */
  camSettled() {
    const c = this.cur;
    const g = this.goal;
    return c.target.distanceTo(g.target) < 0.02 && Math.abs(c.dist - g.dist) < 0.02 && Math.abs(c.pitch - g.pitch) < 0.05 && Math.abs(c.yaw - g.yaw) < 0.05;
  }
  private resize() {
    if (this.disposed || !this.post) return;
    const w = Math.max(2, this.host.clientWidth);
    const h = Math.max(2, this.host.clientHeight);
    this.cw = w;
    this.ch = h;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, TIERS[this.tier].pr));
    this.renderer.setSize(w, h, false);
    const L = lensFor(this.fov, w / h);
    this.camera.aspect = w / h;
    this.camera.fov = L.fovY;
    this.camera.updateProjectionMatrix();
    this.post.setSize(w, h);
    this.post.bandScale = 1 / L.tall;
    this.post.magnify = L.mag;
    this.sinceRender = 1;
  }
  private setTier(t: number, avg = 0) {
    if (t === this.tier || t >= TIERS.length || !this.post || !this.lights) return;
    if (import.meta.env.DEV) this.tierLog.push({ time: +performance.now().toFixed(0), from: this.tier, to: t, avg });
    this.tier = t;
    const T = TIERS[t];
    this.post.o.taps = T.taps;
    const sh = this.lights.key.shadow;
    if (sh.mapSize.x !== T.shadow) {
      sh.mapSize.set(T.shadow, T.shadow);
      sh.map?.dispose();
      (sh as unknown as { map: unknown }).map = null;
    }
    this.resize();
  }
  /** 有东西在动（纸片在立 / 倒、有人在走、镜头在移、在说话、在提醒）：每帧都画；不然每秒画 20 帧（风吹、旗子飘） */
  private busy() {
    if (this.rings.size) return true;
    for (const p of this.pieces) if (p.fade !== p.fadeGoal || p.walk || p.hopT >= 0 || p.talk || p.h.pending || Math.abs(p.h.p - p.h.open) > 0.003 || (p.open && (Math.abs(p.openK - p.openGoal) > 0.002 || Math.abs(p.openV) > 0.01))) return true;
    const c = this.cur;
    const g = this.goal;
    return c.target.distanceTo(g.target) > 0.01 || Math.abs(c.dist - g.dist) > 0.01 || Math.abs(c.pitch - g.pitch) > 0.01 || Math.abs(c.yaw - g.yaw) > 0.01;
  }
  private loop = (now: number) => {
    const raw = (now - this.last) / 1000;
    const dt = Math.min(0.05, Math.max(0, raw));
    this.last = now;
    this.step(dt);
    const busy = this.busy();
    this.sinceRender += dt;
    if (!busy && this.sinceRender < 1 / 20) return;
    if (busy && this.sinceRender < 0.1) this.measure(raw);
    this.sinceRender = 0;
    this.render();
  };
  /** 连续每帧都画的时候量一量：平均慢于每秒 34 帧就降一档画质（3 秒内不连降） */
  private measure(dt: number) {
    if (dt <= 0 || dt > 0.25) return;
    this.samples.push(dt);
    if (this.samples.length < 60) return;
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    this.samples = [];
    if (avg > 1 / 34 && this.time - this.tierAt > 3) {
      this.tierAt = this.time;
      this.setTier(this.tier + 1, +avg.toFixed(4));
    }
  }
  private step(dt: number) {
    this.time += dt;
    const t = this.time;
    const hh = this.o.heroHeight ?? 3.8;
    // 测试看的：step 分段计时（开发服务器才量，生产构建整段折掉）
    const P = import.meta.env.DEV;
    const s0 = P ? performance.now() : 0;
    for (const p of this.pieces) {
      if (p.fade !== p.fadeGoal) this.stepFade(p, dt);
      p.h.update(dt);
      p.h.sway = p.sway ? windSway(t, p.x, p.z, { amp: 1.6 * p.sway, heroHeight: hh }) : 0;
      if (!p.shown && p.h.p < 0.02 && !p.h.pending) p.h.group.visible = false;
      const w = p.walk;
      if (w) {
        w.t += dt;
        const u = Math.min(1, w.t / w.dur);
        const e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
        const nx = w.fx + (w.tx - w.fx) * e;
        const nz = w.fz + (w.tz - w.fz) * e;
        p.walked += Math.hypot(nx - p.x, nz - p.z);
        p.x = nx;
        p.z = nz;
        p.h.group.position.x = nx;
        p.h.group.position.z = nz;
        if (u >= 1) {
          p.walk = null;
          p.yaw = this.faceYaw(nx, nz) + (this.turn() - 0.5) * 0.3;
          p.headingGoal = p.yaw;
          w.done();
        }
      }
      if (p.stride) {
        const want = p.walk?.legs ? 1 : 0;
        p.gait += (want - p.gait) * (1 - Math.exp(-dt * 10));
        if (p.gait > 0.002 || want) p.stride(p.walked, p.gait);
      }
      if (Math.abs(wrapA(p.headingGoal - p.heading)) > 1e-4) {
        p.heading = wrapA(p.heading + wrapA(p.headingGoal - p.heading) * (1 - Math.exp(-dt * 8)));
        p.h.group.rotation.y = p.heading;
      }
      if (p.hopT >= 0) {
        p.hopT += dt;
        const k = p.hopT;
        const a = p.hopAmp / 0.9;
        p.hopY = (k < 0.5 ? Math.sin((Math.PI * k) / 0.5) * 0.9 : k < 0.65 ? Math.sin((Math.PI * (k - 0.5)) / 0.15) * 0.12 : 0) * a;
        if (k >= 0.65) p.hopT = -1;
        p.h.group.position.y = 0.02 + (p.z - this.bounds.z0) * 0.0006 + p.hopY;
      }
      // 翻盖：纸的弹簧（打开时冲过头一点再停住，合上时少晃）
      if (p.open && (Math.abs(p.openK - p.openGoal) > 1e-4 || Math.abs(p.openV) > 1e-3)) {
        const opening = p.openGoal > 0.5;
        const kS = opening ? 70 : 90;
        const kD = opening ? 9 : 15;
        for (let i = 0, n = Math.ceil(dt / 0.008); i < n; i++) {
          const h = dt / n;
          p.openV += (kS * (p.openGoal - p.openK) - kD * p.openV) * h;
          p.openK += p.openV * h;
        }
        if (Math.abs(p.openK - p.openGoal) < 1e-4 && Math.abs(p.openV) < 1e-3) {
          p.openK = p.openGoal;
          p.openV = 0;
        }
        p.open(p.openK);
      }
      // 说话：身子轻轻左右晃、上下点
      const n = p.node;
      if (p.talk) {
        n.rotation.z = Math.sin(t * 9) * 0.035;
        n.position.y = Math.abs(Math.sin(t * 9)) * 0.06;
      } else if (n.rotation.z || n.position.y) {
        n.rotation.z *= 0.8;
        n.position.y *= 0.8;
        if (Math.abs(n.rotation.z) < 1e-4) n.rotation.z = n.position.y = 0;
      }
      if (p.talk) this.focusGoal.set(p.x, p.height * 0.75, p.z);
    }
    const s1 = P ? performance.now() : 0;
    // 提醒的光圈跟着纸片走
    for (const [id, m] of this.rings) {
      const p = this.byId.get(id);
      if (!p) continue;
      // 贴着脚的扁椭圆，一闪一闪 ±4 px（不按比例放大，宽卡片两头也守住 8～24 px：STYLE 13.10）
      const f = this.ringFit(id, p, t);
      const d = Math.sin(t * 5) * 3 * f.px;
      // 圈本身是 0.78～1 的环：外沿对准算好的大小
      m.scale.set(f.rx + d, f.rz + d * 0.6, 1);
      const oc = this.ringC.get(id);
      m.position.set(p.x + (oc?.dx ?? 0), 0.05, p.z + (oc?.dz ?? 0));
      // 长轴顺着卡片底边：躺平以后几何的 x 轴落在 (cos θ, 0, −sin θ)
      m.rotation.set(-Math.PI / 2, 0, Math.atan2(-(oc?.uz ?? 0), oc?.ux ?? 1));
      (m.material as THREE.MeshBasicMaterial).opacity = 0.72 + Math.sin(t * 5) * 0.22;
      m.visible = p.h.group.visible;
    }
    const s2 = P ? performance.now() : 0;
    const fns: number[] | null = P ? [] : null;
    for (const fn of this.steps) {
      const a = P ? performance.now() : 0;
      fn(t, dt);
      if (fns) fns.push(+(performance.now() - a).toFixed(3));
    }
    const s3 = P ? performance.now() : 0;
    // 镜头：慢慢移向要去的镜头
    const k = 1 - Math.exp(-dt * this.camSpeed);
    const c = this.cur;
    const g = this.goal;
    c.target.lerp(g.target, k);
    c.dist += (g.dist - c.dist) * k;
    c.pitch += (g.pitch - c.pitch) * k;
    c.yaw += (g.yaw - c.yaw) * k;
    this.placeCamera();
    if (this.lights && c.target.distanceTo(this.shadowAt) > 2) {
      this.shadowAt.copy(c.target);
      fitShadow(this.lights, this.shadowAt);
    }
    if (this.post) this.post.focus.lerp(this.focusGoal, 1 - Math.exp(-dt * 4));
    if (fns) {
      const s4 = performance.now();
      const seg = { t: +t.toFixed(3), total: +(s4 - s0).toFixed(3), pieces: +(s1 - s0).toFixed(3), rings: +(s2 - s1).toFixed(3), fns, cam: +(s4 - s3).toFixed(3) };
      this.probe.last = seg;
      if (seg.total > 50 && this.probe.slow.length < 50) this.probe.slow.push(seg);
    }
  }
  private render() {
    if (!this.post) return;
    const D = import.meta.env.DEV && prof.on;
    let m = D ? performance.now() : 0;
    this.post.render(this.time);
    if (D) m = prof.lap('post', m);
    for (const fn of this.frameHooks) fn();
    if (D) prof.lap('hooks', m);
    if (this.warmRing) {
      // 只摘网格、材质留着到 dispose（测试 12-25 计量第 2 轮：画完就 dispose，three 跟着把刚编好的程序删了，等点时还是现编）
      this.scene.remove(this.warmRing);
      this.warmRing = null;
    }
    // 开发服务器：画过 3 帧以后着色器程序变多，说明有东西在动画中途现编（测试员全程查 T:program+）
    if (import.meta.env.DEV) {
      const n = this.renderer.info.programs?.length ?? 0;
      if (++this.drawn > 3 && n > this.programs) console.warn('T:program+', JSON.stringify({ from: this.programs, to: n, t: Math.round(this.time * 1000) / 1000 }));
      this.programs = n;
    }
  }
  private warmRing: THREE.Mesh | null = null;
  private warmMat: THREE.Material | null = null;
  private drawn = 0;
  private programs = 0;
  /** 计量用（ARCH 5.1）：降档记录 { 时间, 从, 到, 当时的平均帧时间 } */
  tierLog: { time: number; from: number; to: number; avg: number }[] = [];
  /** 快进 sec 秒并画一帧（测试截图用：不等真实时间） */
  advance(sec: number, fps = 30) {
    const n = Math.max(1, Math.round(sec * fps));
    for (let i = 0; i < n; i++) this.step(sec / n);
    this.render();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.ro?.disconnect();
    for (const id of Array.from(this.byId.keys())) this.remove(id);
    this.focus([]);
    this.warmMat?.dispose();
    this.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry?.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const mm = mat as THREE.MeshLambertMaterial;
        mm.map?.dispose();
        mm.normalMap?.dispose();
        mat.dispose();
      }
    });
    this.ringGeo.dispose();
    this.paper.map.dispose();
    this.paper.normalMap.dispose();
    this.lights?.key.shadow.map?.dispose();
    this.post?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
