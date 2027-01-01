import { sfxDoor, unlockFx } from '@/book/fx-sound';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SLOTS, styleOf, type Dyn, type Slot } from './catalog';
import { canvasTex, label, rbox } from './kit';
import { artHit, artSolidPoint, buildArtCard, maskBox, tintArtCard, updateArtCard } from './artCard';
import { FLOORS, HALF, HOUSES, WALLS, YARDS, type Layout, type Pos, type Theme } from './layout';
import { Ambience } from './ambience';
import { prof } from '@/utils/frameProf';
import { PetActor, ROOM_SPOT } from './PetActor';
import { buildFacade, buildHouse, buildPetHouse, buildYard, GROUND, PET_DOOR } from './yard';
import { brace, vine, woodTex } from './cozy';
import { KnockShow, type KnockOpts, type Rect as KnockRect } from './knock';
import { BallPlay, ROLL_K, type BallOpts } from './ball';
import { NapShow, napTest, type NapOpts } from './nap';
import { LieShow, lieTest, type LieHow, type LieOpts } from './lie';
import { RoomFx } from './fx';
import { playOn } from './trial';

/**
 * 3D 书屋场景（three.js），铺满整个屏幕：左边是房子，右边是院子，院子里有学习助手的小屋。
 *   平时看到的是房子外面（墙、门窗、屋顶）；点房子“进屋”：墙沉下去、屋顶飘走、镜头推近，看到剖开的房间，家具才能点；setInside(false) 出门
 *   平时：点家具 → onPick；点助手 → onPet（点一下 / 双击戳一戳 / 按住拎起来 / 来回摸）；拖空白处小幅转动，双指 / 滚轮缩放
 *   换款式：屋里点没功能的摆设 / 墙 / 地板，或长按家具不挪就松手，onStyleTap；在外面长按房子换外观
 *   挪位置：屋里长按家具拖着走，onMoved
 */

const WALL_H = 5.6;
const YAW0 = Math.PI / 4;
/** 镜头对着的地方：房子和院子的中间 */
const TARGET = new THREE.Vector3(4.2, 0.6, -0.4);
/** 进屋后镜头对着房间中间、推近一些 */
const INSIDE_TARGET = new THREE.Vector3(0.2, 1.0, 0.2);
const INSIDE_ZOOM = 1.45;
/**
 * 镜头往下看的角度（度）：越小越平视。外面 28°（原来 35.5° 偏俯视；2026-12-06 用户试过定 28），进屋多 6°（太平了看不到地板）。
 * 试效果：地址上加 ?pitch=20（外面的角度，屋里自动多 6°），比如 /kid/?pitch=20#/
 */
const PITCH_OUT = (() => {
  const q = Number(new URLSearchParams(location.search).get('pitch'));
  return (Number.isFinite(q) && q >= 8 && q <= 60 ? q : 28) * (Math.PI / 180);
})();
const PITCH_IN = PITCH_OUT + 6 * (Math.PI / 180);

/** 暖木架子（见 timber）：墙顶 top、横梁高 BEAM_H、木撑半径 BRACE_R；木柱中心和半边宽 */
const TOP = WALL_H - 0.3;
const BEAM_H = 0.42;
const BRACE_R = 1.05;
const IN = -HALF + 0.24;
const POST_HALF = 0.2;
const POSTS = [
  { x: IN, z: IN },
  { x: HALF - 0.2, z: IN },
  { x: IN, z: HALF - 0.2 },
];
/** 沿墙方向，两头木柱的内侧面（木撑从这里起） */
const POST_LO = IN + POST_HALF;
const POST_HI = HALF - 0.4;
/** 压到木柱了：从靠墙的那边推到屋里那边（ox / oz 哪个陷得浅往哪个方向推） */
function clearPosts(x: number, z: number, hw: number, hd: number) {
  for (const q of POSTS) {
    const ox = hw + POST_HALF - Math.abs(x - q.x);
    const oz = hd + POST_HALF - Math.abs(z - q.z);
    if (ox <= 0 || oz <= 0) continue;
    if (ox < oz) x = q.x - Math.sign(q.x) * (hw + POST_HALF + 0.001);
    else z = q.z - Math.sign(q.z) * (hd + POST_HALF + 0.001);
  }
  return { x, z };
}
const hitsPost = (x: number, z: number, hw: number, hd: number) => POSTS.some((q) => Math.abs(x - q.x) < hw + POST_HALF && Math.abs(z - q.z) < hd + POST_HALF);

export type Pick = { kind: 'slot'; id: string } | { kind: 'wall' | 'floor' | 'house' | 'yard' | 'pet' | 'note' };
/** 屏幕上的位置（相对页面，弹出款式框用） */
export type At = { x: number; y: number };
export type PetEvent =
  | { type: 'tap' | 'poke'; part: 'head' | 'belly' | 'foot' }
  | { type: 'grab'; caught: boolean }
  | { type: 'drop'; fling: boolean }
  | { type: 'land'; bounces: number }
  | { type: 'pat' }
  /** 这个形象第一次以插画出现（试用开关后面） */
  | { type: 'art'; kind: string };

interface Node {
  slot: Slot;
  style: string;
  night: boolean;
  obj: THREE.Group;
  /** 用的是插画（artCard） */
  art?: boolean;
  tag?: THREE.Sprite;
  /** 左墙挂件的名字牌：挂件各个角（世界坐标）和名字牌的中心，每帧按镜头算抬多高（进出门镜头俯角会变） */
  tagWall?: { corners: THREE.Vector3[]; c: THREE.Vector3; top: number };
  light?: THREE.PointLight;
}

export interface SceneEvents {
  /** 点了有功能的家具（书桌 → 课本……） */
  onPick?: (slot: Slot) => void;
  /** 装扮时点了什么（家具 / 墙 / 地板 / 房子），at 是点的位置 */
  onSelect?: (p: Pick | null, at?: At) => void;
  /** 平时点了没有功能的摆设（台灯、地毯……）：弹出它的款式 */
  onStyleTap?: (p: Pick, at: At) => void;
  /** 点了书桌上的便签纸“今日任务” */
  onNote?: () => void;
  /** 长按挪完了一件家具 */
  onMoved?: (id: string, pos: Pos) => void;
  onPet?: (e: PetEvent) => void;
  /** 平时点到助手以外的地方（界面用来收起助手的菜单） */
  onTapOther?: () => void;
  /**
   * 孩子把球正冲着没在玩球的助手点（夹角 < 35°，球在它脚边）：busy = 助手在演别的不能打断。
   * 能接就给一份玩球的回调（接住踢回、顺势传球），不能接（睡懒觉、敲屏幕……）在里面让它缩一下说一句、返回 null（产品 12-29）
   */
  onBallAtPet?: (busy: boolean) => BallOpts | null;
  /** 小特效现在能不能出（没开菜单 / 卡片 / 聊天；产品：书屋在显示时才出，回来不补放） */
  fxOk?: () => boolean;
  /** 进屋 / 出门了 */
  onInside?: (inside: boolean) => void;
  /** 每画一帧（界面跟着更新气泡位置） */
  onFrame?: () => void;
}

type FreeRect = { x0: number; x1: number; z0: number; z1: number };
/** 往前走着量的那串距离（和老写法 `for (d = step; d <= max; d += step)` 一样累加，浮点一位不差） */
const marchSeqs = new Map<number, Float64Array>();
const marchSeq = (step: number, max: number) => {
  const k = step * 1e4 + max;
  let a = marchSeqs.get(k);
  if (!a) {
    const xs: number[] = [];
    for (let d = step; d <= max; d += step) xs.push(d);
    a = Float64Array.from(xs);
    marchSeqs.set(k, a);
  }
  return a;
};
/**
 * 落在开区间 (lo, hi) 里、序号 < first 的采样点逐个用原来的判法验（q 为 null 时验墙 |x| > m 或 |z| > m），
 * 返回头一个真挡住的序号（没有就还是 first）。不建闭包、不分配，一次调用几十次也不添垃圾
 */
const firstHit = (D: Float64Array, first: number, lo: number, hi: number, fx: number, fz: number, ux: number, uz: number, q: FreeRect | null, m: number) => {
  if (!(hi > lo)) return first;
  const EPS = 1e-9;
  let a = 0;
  let b = first;
  while (a < b) {
    const c = (a + b) >> 1;
    if (D[c] > lo - EPS) b = c;
    else a = c + 1;
  }
  for (let k = a; k < first && D[k] < hi + EPS; k++) {
    const x = fx + ux * D[k];
    const z = fz + uz * D[k];
    if (q ? x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1 : Math.abs(x) > m || Math.abs(z) > m) return k;
  }
  return first;
};
/**
 * 从 from 顺着 (ux, uz) 往前，按 step 一步一步量，碰到挡板（开区间）或出了 ±m 之前最后一个空的距离（一步都没空是 0）。
 * 和老写法“每一步扫一遍全部挡板”结果一样（架构师 12-29 改法：每个挡板先算出顺着这条线落在里面的那段距离，
 * 只验那段里头几个采样点；云端 stuck 那帧 kickDirs 14 次 7.2 ms，钱都花在 60 步 × 40 多个框上）。本机随机 20 万次和老写法 0 处不同
 */
const freeAlong = (from: { x: number; z: number }, ux: number, uz: number, rects: readonly FreeRect[], m: number, step: number, max: number) => {
  const D = marchSeq(step, max);
  const fx = from.x;
  const fz = from.z;
  const ax = Math.abs(ux) < 1e-12;
  const az = Math.abs(uz) < 1e-12;
  let first = D.length;
  // 墙：一条轴上 −m < x < m 那段以外都挡
  for (let i = 0; i < 2; i++) {
    const f = i ? fz : fx;
    const u = i ? uz : ux;
    if (i ? az : ax) {
      if (!(f > -m && f < m)) first = firstHit(D, first, -Infinity, Infinity, fx, fz, ux, uz, null, m);
      continue;
    }
    const t0 = (-m - f) / u;
    const t1 = (m - f) / u;
    first = firstHit(D, first, -Infinity, Math.min(t0, t1), fx, fz, ux, uz, null, m);
    first = firstHit(D, first, Math.max(t0, t1), Infinity, fx, fz, ux, uz, null, m);
  }
  for (let i = 0; i < rects.length && first > 0; i++) {
    const q = rects[i];
    let lo = -Infinity;
    let hi = Infinity;
    if (ax) {
      if (!(fx > q.x0 && fx < q.x1)) continue;
    } else {
      const t0 = (q.x0 - fx) / ux;
      const t1 = (q.x1 - fx) / ux;
      lo = Math.min(t0, t1);
      hi = Math.max(t0, t1);
    }
    if (az) {
      if (!(fz > q.z0 && fz < q.z1)) continue;
    } else {
      const t0 = (q.z0 - fz) / uz;
      const t1 = (q.z1 - fz) / uz;
      lo = Math.max(lo, Math.min(t0, t1));
      hi = Math.min(hi, Math.max(t0, t1));
    }
    first = firstHit(D, first, lo, hi, fx, fz, ux, uz, q, m);
  }
  return first === 0 ? 0 : D[first - 1];
};
/** 开发服务器上头 200 次新老两种都算一遍比对，不一样打 T:free-diff（架构师：等价替换要兜底） */
// 连续两轮云端 0 条，默认不比（比对本身在离球近开始那帧多花 1～2 ms：架构师 12-29），URL 带 ?freediff=1 才比
let freeChecks = import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('freediff') ? 0 : 200;
const freeAlongChecked = (from: { x: number; z: number }, ux: number, uz: number, rects: readonly FreeRect[], m: number, step: number, max: number) => {
  const f = freeAlong(from, ux, uz, rects, m, step, max);
  if (import.meta.env.DEV && freeChecks < 200) {
    freeChecks++;
    let old = 0;
    for (let d = step; d <= max; d += step) {
      const x = from.x + ux * d;
      const z = from.z + uz * d;
      if (Math.abs(x) > m || Math.abs(z) > m || rects.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1)) break;
      old = d;
    }
    if (old !== f) console.warn('T:free-diff', JSON.stringify({ from, ux, uz, m, step, max, old, f, n: rects.length }));
  }
  return f;
};

export class RoomScene {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera;
  private host: HTMLElement;
  private ev: SceneEvents;
  private nodes = new Map<string, Node>();
  /** 读不出来的插画（换回 3D 积木，不再试） */
  private artFailed = new Set<string>();
  private shell = new THREE.Group();
  private house: THREE.Group | null = null;
  private yard: THREE.Group | null = null;
  private petHouse: THREE.Group | null = null;
  /** 房子外面那层（墙、门窗、屋顶）；open 0 = 关着（平时），1 = 打开（进屋了） */
  private facade: THREE.Group | null = null;
  private open = 0;
  private openTarget = 0;
  private look = TARGET.clone();
  private zoomBase = 1;
  private pitch = PITCH_OUT;
  /** 能不能换款式、挪家具（右上角的锁；默认锁着，免得随便一碰就弹出款式框） */
  private editable = false;
  /** 被踢的皮球：在地上滚、弹 */
  /** byPet：助手踢的（停下不记位置）；skipPet：刚踢出去还挨着助手，离开前不算撞到它 */
  private roll: {
    n: Node;
    /** 孩子点的球陷在挡板里、按 kickOut 挑的方向出来：出来之前不按挡板弹 */
    escape?: boolean;
    vx: number;
    vz: number;
    vy: number;
    y: number;
    x: number;
    z: number;
    bumped: boolean;
    byPet?: boolean;
    skipPet?: boolean;
    /** 撞过一次走着的助手了（一次滚只算一次） */
    walkHit?: boolean;
    /** 方向是替孩子挑的（兜里的球滚出来）：撞上助手不“哎哟”（产品 12-29：反应只留给孩子自己往它身上点） */
    quiet?: boolean;
    fresh?: boolean;
    /** 测试看的：孩子点出去的头 3 帧，每小步走了哪支（C 接住清零 / E 陷着出来 / F 空 / X 只弹 x / Z 只弹 z / B 两个都反） */
    probe?: { f: number; s: string };
    /** 接球：从 v0 起 T 秒匀减速到 0 */
    brake?: { vx: number; vz: number; T: number; t: number };
  } | null = null;
  private facadeShadow = true;
  /** 关着门（在院子里）：地上的插画家具藏起来。卡片按最近的角放，靠墙的（床）会伸出外墙，院子里看得见（测试 12-22 第 3 轮） */
  private artShut = false;
  /** 进出房子时助手跟着 */
  private petFollows = true;
  private floorMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  private wallMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  private outerMat = new THREE.MeshStandardMaterial({ roughness: 0.9, color: '#f6e7cf' });
  private hemi = new THREE.HemisphereLight(0xffffff, 0xd9c6a5, 1.1);
  private sun = new THREE.DirectionalLight(0xffffff, 1.6);
  private layout: Layout | null = null;
  private dyn: Dyn = { badges: [], works: [], night: false };
  private petName = '小智';
  // 镜头固定不转（用户要求画面不转动、不缩放）
  private readonly yaw = YAW0;
  private raf = 0;
  private clock = new THREE.Clock();
  private last = 0;
  private ro: ResizeObserver;
  private ray = new THREE.Raycaster();
  private selected: Pick | null = null;
  private ring: THREE.Mesh;
  private pointers = new Map<number, { x: number; y: number }>();
  private down: { x: number; y: number; t: number; hit: Hit | null; moved: boolean; holdTimer: number; rub: number[]; lastX: number } | null = null;
  /** 长按拿起来、正在挪的家具；off 是手指和家具位置的差（拿起时不跳） */
  private moving: { n: Node; off: THREE.Vector3; pos: Pos; from: Pos; sx: number; sy: number; dragged: boolean } | null = null;
  private hoverTag: string | null = null;
  private hoverAt = 0;
  /** 拎着助手时最近的地面位置（算松手速度，快就甩出去） */
  private trail: { x: number; z: number; sx: number; sy: number; t: number }[] = [];
  private envTex: THREE.Texture | null = null;
  private reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  /** 外面的天：天空、太阳月亮、云、落叶雪花、萤火虫 */
  private amb = new Ambience(TARGET, this.reduced);
  pet: PetActor | null = null;
  private petTapAt = 0;
  private petTapTimer = 0;
  private hoverRub: { x: number; dir: number; turns: number; t: number } = { x: 0, dir: 0, turns: 0, t: 0 };
  private vignette = document.createElement('div');

  constructor(host: HTMLElement, ev: SceneEvents = {}) {
    this.host = host;
    this.ev = ev;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // 阴影按需画（架构师 ARCH 5.2）：在动的那几帧每帧画，其余 3 帧画 1 次；改了布置、灯光、形象时 markShadow()
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // 透明物体的先后：和 three 默认一样，只是插画助手用 sortPet 算好的 userData.sortZ（别的东西没有这个值，顺序不变）
    this.renderer.setTransparentSort((a, b) => {
      if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
      if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
      const za = (a.object.userData.sortZ as number | undefined) ?? a.z;
      const zb = (b.object.userData.sortZ as number | undefined) ?? b.z;
      return za !== zb ? zb - za : a.id - b.id;
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.touchAction = 'none';
    // 画面四角一圈很淡的暖色暗角（像图1 那样暖暖的、中间亮），不挡点击
    this.vignette.style.cssText = 'position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse 75% 70% at 50% 48%, rgba(0,0,0,0) 55%, rgba(120,62,20,0.22) 100%)';
    host.appendChild(this.vignette);

    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 300);
    this.scene.add(this.hemi, this.sun, this.sun.target, this.shell, this.amb.group);
    // 柔和的环境光照（一间虚拟的白房间反射过来的光）：圆角、软陶质感更立体，不再是一块块平涂的颜色
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.envTex;
    this.amb.setPixelRatio(this.renderer.getPixelRatio());
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -15;
    sc.right = sc.top = 15;
    sc.near = 1;
    sc.far = 60;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.03;
    this.sun.target.position.copy(TARGET);
    this.buildShell();

    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 40), new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.visible = false;
    this.ring.renderOrder = 9;
    this.scene.add(this.ring);

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.loop();
  }

  // ---------------------------------------------------------------- 房间：地板、两面墙（里面贴墙纸，外面是房子外墙）
  private buildShell() {
    const edge = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + 0.3, 0.3, HALF * 2 + 0.3), [edge('#c99a62'), edge('#c99a62'), this.floorMat, edge('#b8864f'), edge('#d9aa70'), edge('#b8864f')]);
    floor.position.set(0, -0.15, 0);
    floor.receiveShadow = true;
    floor.userData.part = 'floor';
    const top = edge('#fffaf0');
    const back = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + 0.3, WALL_H, 0.3), [this.outerMat, this.outerMat, top, this.outerMat, this.wallMat, this.outerMat]);
    back.position.set(0, WALL_H / 2 - 0.3, -HALF - 0.15);
    back.receiveShadow = true;
    back.castShadow = true;
    back.userData.part = 'wall';
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.3, WALL_H, HALF * 2 + 0.6), [this.wallMat, this.outerMat, top, this.outerMat, this.outerMat, this.outerMat]);
    left.position.set(-HALF - 0.15, WALL_H / 2 - 0.3, -0.15);
    left.receiveShadow = true;
    left.castShadow = true;
    left.userData.part = 'wall';
    const skirtMat = new THREE.MeshStandardMaterial({ color: '#a8703f', roughness: 0.8, map: woodTex([6, 1], { horizontal: true }) });
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2, 0.25, 0.06), skirtMat);
    s1.position.set(0, 0.125, -HALF + 0.03);
    const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.25, HALF * 2), skirtMat);
    s2.position.set(-HALF + 0.03, 0.125, 0);
    s1.userData.part = s2.userData.part = 'wall';
    this.shell.add(floor, back, left, s1, s2, this.timber());
  }

  /**
   * 暖木小屋的木头架子（图1 那种弧形木梁）：两面墙顶上一根粗横梁、墙角和两头各一根木柱、柱子和横梁之间弯弯的木撑；
   * 横梁上爬着藤蔓，有几处垂下来。都算“墙”（点了换墙纸）。
   */
  private timber() {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: '#9a6438', roughness: 0.75, map: woodTex([1, 4]) });
    const beamWood = new THREE.MeshStandardMaterial({ color: '#9a6438', roughness: 0.75, map: woodTex([8, 1], { horizontal: true }) });
    const top = TOP;
    const bh = BEAM_H;
    const by = top - bh / 2;
    const bottom = top - bh;
    const zIn = IN;
    const xIn = IN;
    // 横梁：左墙沿 z 一整根；后墙的从左墙横梁的里侧开始（墙角不叠两层，免得闪）
    const bx0 = xIn + 0.24;
    const bx1 = HALF + 0.1;
    g.add(rbox(bx1 - bx0, bh, 0.48, beamWood, (bx0 + bx1) / 2, by, zIn, 0.08), rbox(0.48, bh, HALF * 2 + 0.2, beamWood, xIn, by, 0.1, 0.08));
    // 木柱：墙角一根、后墙右头一根、左墙前头一根；只顶进横梁一点（柱顶不和横梁顶面重在一起）
    const ph = bottom + 0.02;
    g.add(...POSTS.map((q) => rbox(POST_HALF * 2, ph, POST_HALF * 2, wood, q.x, ph / 2, q.z, 0.06)));
    // 弧形木撑：后墙在 XY 平面，左墙转 90°（转过去以后本地的 -x 朝 +z）
    const R = BRACE_R;
    const onBack = (x: number, dir: 1 | -1) => {
      const b = brace(R, wood, dir);
      b.position.set(x, bottom, zIn);
      return b;
    };
    const onLeft = (z: number, dir: 1 | -1) => {
      const b = brace(R, wood, dir);
      b.rotation.y = Math.PI / 2;
      b.position.set(xIn, bottom, z);
      return b;
    };
    g.add(onBack(POST_LO, 1), onBack(POST_HI, -1), onLeft(POST_LO, -1), onLeft(POST_HI, 1));
    // 藤蔓：沿着横梁爬，三处垂下来（避开窗户、荣誉墙、作品架的中间）
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const vy = top + 0.02;
    g.add(
      vine([V(-HALF + 0.6, vy, zIn + 0.1), V(-3.2, vy - 0.1, zIn + 0.22), V(-1.2, vy, zIn + 0.18), V(-0.6, vy - 0.5, zIn + 0.3), V(-0.5, vy - 1.1, zIn + 0.26)], 1),
      vine([V(1.6, vy, zIn + 0.15), V(2.4, vy - 0.15, zIn + 0.25), V(3.6, vy - 0.05, zIn + 0.2), V(4.4, vy - 0.7, zIn + 0.3), V(4.5, vy - 1.6, zIn + 0.3)], 2),
      vine([V(xIn + 0.1, vy, -HALF + 0.8), V(xIn + 0.22, vy - 0.1, -2.4), V(xIn + 0.3, vy - 0.6, -0.6), V(xIn + 0.28, vy - 1.2, -0.4)], 3),
      vine([V(xIn + 0.15, vy, 3.4), V(xIn + 0.25, vy - 0.08, 4.4)], 4),
    );
    g.traverse((o) => (o.userData.part = 'wall'));
    return g;
  }

  // ---------------------------------------------------------------- 款式
  /** 墙纸 / 地板的贴图：插画花样用图（不能换颜色），读不出来、或者是画出来的花样就现画 */
  private setThemeTex(mat: THREE.MeshStandardMaterial, t: Theme, color: string, repeat: [number, number]) {
    mat.userData.theme = t.id;
    mat.map?.dispose();
    mat.map = canvasTex(256, 256, color && !t.img ? t.paint(color) : t.draw, repeat);
    mat.needsUpdate = true;
    if (!t.img) return;
    new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}${t.img}`, (tex) => {
      if (mat.userData.theme !== t.id) return tex.dispose(); // 图还没到又换了花样
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat[0], repeat[1]);
      mat.map?.dispose();
      mat.map = tex;
      mat.needsUpdate = true;
    });
  }

  /** 下一帧一定重画阴影图（布置、灯光、形象、门面投影变了） */
  markShadow() {
    this.shadowDirty = true;
  }
  /**
   * 预编着色器（架构师 ARCH 5.2，计量第 1 轮：进屋时开门动画中途现编 12 个、最长 6.6 s）：
   * compileAsync 连看不见的（屋里的家具）也编。第一帧画完后编一次；换家具、房子、灯光、形象后等 300 ms 再编
   */
  private warmSoon(ms = 300) {
    clearTimeout(this.warmTimer);
    this.warmBusy = true;
    this.warmTimer = window.setTimeout(() => {
      this.warmTimer = 0;
      if (this.gone) return;
      if (import.meta.env.DEV) this.devNameMaterials();
      const jobs: Promise<unknown>[] = [this.renderer.compileAsync(this.scene, this.camera).catch(() => undefined)];
      // 再按开门过程中、开好以后的样子各编一遍：开门会让地上的家具（灯挂在上面）露出来、外墙藏起来、不再投影，
      // three 只数看得见的灯，上面那遍是按关着门 0 盏编的。直接把门摆到半开 / 全开（applyOpen），编完马上摆回去，
      // compileAsync 收灯、挑程序是同步做完的，不会画出来。
      // （测试 12-25：只露灯的上级、后来把藏着的全露出来，开门都还新编 3 个——全露会把所有灯都点上，盏数和真开门时的 2 盏对不上）
      const saved = this.open;
      try {
        for (const k of saved < 0.5 ? [0.5, 1] : [0]) {
          this.open = k;
          this.applyOpen();
          this.scene.updateMatrixWorld();
          jobs.push(this.renderer.compileAsync(this.scene, this.camera).catch(() => undefined));
        }
      } finally {
        this.open = saved;
        this.applyOpen();
      }
      // 画阴影图用的 three 内部深度材质 compileAsync 编不到，下一帧真画一次（warmShadow）——等上面编完再画
      //（架构师 12-29：马上真画会把还没编完的程序当场同步编完；支持并行编译的浏览器上这样才真在后台）
      void Promise.all(jobs).then(() => {
        if (this.gone) return;
        this.shadowWarm = true;
        this.warmHitSoon();
        this.primeSoon();
      });
    }, ms);
  }
  /**
   * 把建好的程序挨个“用一遍”（架构师 12-29，进屋第 3 轮探针：卡住的都是早建好、第一次用才等链接的程序——藏着的名字牌、刚露出来的家具）：
   * 没有并行编译扩展时 compileAsync 不等链接，第一次 getUniforms / getAttributes 才等。空闲时每次 1 个，和看不看得见、镜头无关
   */
  private primed = new WeakSet<object>();
  private primeQ: { getUniforms: () => unknown; getAttributes: () => unknown }[] = [];
  private primeT0 = 0;
  private primeN = 0;
  /** 预编 / 挨个用程序还没跑完（一开始就算没跑完：第一次 warmSoon 之前点门也先同步跑） */
  private warmBusy = true;
  private primeFill() {
    for (const p of (this.renderer.info.programs ?? []) as unknown as { getUniforms: () => unknown; getAttributes: () => unknown }[]) {
      if (this.primed.has(p) || this.primeQ.includes(p)) continue;
      this.primeQ.push(p);
    }
  }
  private primeOne() {
    const p = this.primeQ.shift();
    if (!p) return;
    this.primed.add(p);
    try {
      p.getUniforms();
      p.getAttributes();
    } catch {
      /* 程序已经释放 */
    }
    this.primeN++;
  }
  private primeRunning = false;
  private primeLast = 0;
  private primeMax = 0;
  private primeSum = 0;
  private lastDownAt = 0;
  /** 编完把还没用过的程序排进队，之后在 rAF 里一个一个用（primeTick） */
  private primeSoon() {
    this.primeFill();
    if (!this.primeQ.length) {
      if (!this.primeRunning && !this.warmTimer) this.warmBusy = false;
      return;
    }
    if (!this.primeRunning) {
      this.primeRunning = true;
      this.primeT0 = performance.now();
      this.primeN = this.primeMax = this.primeSum = 0;
    }
  }
  /**
   * 每次正常画完以后最多用 1 个程序，两次之间至少隔 250 ms；孩子正在点、门在动、球在滚 / 在玩球、敲屏幕 / 睡觉在演就跳过，下次再试
   * （架构师 12-29：Safari 多半没有 requestIdleCallback，退到 setTimeout 会把几十个挤在头几秒、每 30 ms 顿一下，正好是孩子刚进书屋助手在走的时候）
   */
  private primeTick() {
    if (!this.primeRunning) return;
    const now = performance.now();
    if (!this.primeQ.length) {
      if (import.meta.env.DEV) console.warn('T:prime-done', JSON.stringify({ n: this.primeN, max: Math.round(this.primeMax), sum: Math.round(this.primeSum), ms: Math.round(now - this.primeT0) }));
      this.primeRunning = false;
      this.primeT0 = 0;
      if (!this.warmTimer) this.warmBusy = false;
      return;
    }
    if (now - this.primeLast < 250) return;
    if (this.down || now - this.lastDownAt < 300) return;
    if (this.open !== this.openTarget || this.roll || this.moving || this.ballPlay?.active || this.knockShow?.active || this.napShow?.active) return;
    const t0 = performance.now();
    this.primeOne();
    const ms = performance.now() - t0;
    this.primeMax = Math.max(this.primeMax, ms);
    this.primeSum += ms;
    this.primeLast = performance.now();
    if (import.meta.env.DEV) console.warn('T:prime', JSON.stringify({ ms: Math.round(ms * 10) / 10, left: this.primeQ.length }));
  }
  /**
   * 进屋时预编 / 用程序还没跑完（孩子在院子里待得短，架构师 12-29）：先同步跑完——编门全开那一份，再把剩下的程序全部用一遍，
   * 然后才开始门的动画：卡顿落在点门那一下，不在动画中间
   */
  private warmNow() {
    if (!this.warmBusy) return;
    clearTimeout(this.warmTimer);
    this.warmTimer = 0;
    const saved = this.open;
    try {
      this.open = 1;
      this.applyOpen();
      this.scene.updateMatrixWorld();
      this.renderer.compile(this.scene, this.camera);
    } finally {
      this.open = saved;
      this.applyOpen();
      this.scene.updateMatrixWorld();
    }
    this.primeFill();
    while (this.primeQ.length) this.primeOne();
    this.primeRunning = false;
    // 阴影深度程序 renderer.compile 建不到：下一帧在 rAF 里、正常画之前真画一次（warmShadow），那一帧门先不动（见 step 里开门那段）
    this.shadowWarm = true;
    this.warmBusy = false;
    if (import.meta.env.DEV) console.warn('T:warm-now', JSON.stringify({ n: this.primeN }));
  }
  /**
   * 进屋、换布置后空闲时把射线热起来（架构师 ARCH 7：点球第一下 10～11.5 ms，tDown 4.5～6.1——three 射线第一次测到网格才现算包围球 / 盒，
   * hit() 对整个场景递归，第一下全算上；射线代码也还没被 JIT 优化）：补算包围球 / 盒，再从画布中心空打一次 hit()
   */
  private warmHitSoon() {
    const run = () => {
      if (this.gone) return;
      this.scene.traverse((o) => {
        const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
        if (!g?.isBufferGeometry) return;
        if (!g.boundingSphere) g.computeBoundingSphere();
        if (!g.boundingBox) g.computeBoundingBox();
      });
      const r = this.renderer.domElement.getBoundingClientRect();
      if (r.width > 0) this.hit({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
      // 特效贴图空闲时先画好、传上显卡（测试员 fx1：第一次出反光 3.2～4.8 ms）
      this.fxx()?.warm(this.renderer);
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 2000 });
    else window.setTimeout(run, 500);
  }
  /** 测试看的：场景里还没算包围球的几何体有几个（点下去那一下前数，修好应为 0） */
  private noSphere() {
    let n = 0;
    this.scene.traverse((o) => {
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (g?.isBufferGeometry && !g.boundingSphere) n++;
    });
    return n;
  }
  private warmTimer = 0;
  private shadowWarm = false;
  private _vp = new THREE.Vector4();
  /**
   * 预编阴影那一遍（架构师 ARCH 7，c5-r20 定 (c)）：同一帧正常画之前，把门摆到半开（门开着就摆到关上）让落地灯露出来，
   * 1×1 的 scissor / viewport 带着阴影图画一次——阴影那一遍按开门时的灯数拿到深度程序，主画面只画 1 个像素（下面正常画会整块清掉重画，不闪）。
   * 不把灯一直留在场景里：那样院子里每个像素多算 2 盏灯，GPU 多约 8%（测试 c5-r20 gpuSync 1.078）
   */
  /**
   * 架构师 12-29（entry2 / r3 探针）：门半开真画一次，只为阴影深度那套内部材质；第一次用才等链接的程序交给 primeSoon 挨个用一遍
   */
  private warmShadow() {
    this.shadowWarm = false;
    const r = this.renderer;
    const saved = this.open;
    r.getViewport(this._vp);
    try {
      // 只留门半开那一次：阴影深度那套内部材质 compileAsync 建不到；别的程序靠 primeSoon 挨个用一遍（架构师 12-29：门全开那次和关视锥剔除删掉）
      this.open = saved < 0.5 ? 0.5 : 0;
      this.applyOpen();
      this.scene.updateMatrixWorld();
      r.setScissorTest(true);
      r.setScissor(0, 0, 1, 1);
      r.setViewport(0, 0, 1, 1);
      r.shadowMap.needsUpdate = true;
      r.render(this.scene, this.camera);
    } finally {
      r.setScissorTest(false);
      r.setViewport(this._vp);
      this.open = saved;
      this.applyOpen();
      this.scene.updateMatrixWorld();
      // 这一帧的阴影图刚按半开画过：正常画要按现在的样子重画
      r.shadowMap.needsUpdate = true;
      this.markShadow();
    }
  }
  /** 上次暖完以后看到的程序数 */
  private progN = 0;
  private progBefore: Set<string> | null = null;
  private progNames() {
    // 整条 cacheKey 比（测试 12-25：截到前 120 个字比，新程序只在后面不一样，全被当成旧的，列出来是空的）
    return (this.renderer.info.programs ?? []).map((p) => `${p.name}|${String((p as unknown as { cacheKey?: string }).cacheKey ?? '')}`);
  }
  /** 开发服务器（架构师 12-29）：每个程序第一次拿 uniforms（= 真用、链接做完）时打 T:prog-first，修好后进屋到进屋后 10 s 应没有 */
  private progFirstSeen = new WeakSet<object>();
  private devEnterT = 0;
  private devSeen: Set<string> | null = null;
  /**
   * 探针（架构师 / 项目经理 12-29，进屋第 3 轮只量不改）：给没名字的材质起开发用的名字（名字不进程序的 cacheKey，不会多编），
   * T:prog-first 就看得出是谁（slot:id / tag:id / facade / house / yard / pet / fx / 其他按类型）
   */
  private devNameMaterials() {
    // 生产包里整段去掉（定号清单第 5 项：测试钩子不进生产包）
    if (!import.meta.env.DEV) return;
    const owner = new Map<THREE.Object3D, string>();
    for (const [id, n] of this.nodes) {
      owner.set(n.obj, `slot:${id}`);
      if (n.tag) owner.set(n.tag, `tag:${id}`);
    }
    if (this.facade) owner.set(this.facade, 'facade');
    if (this.house) owner.set(this.house, 'house');
    if (this.yard) owner.set(this.yard, 'yard');
    if (this.petHouse) owner.set(this.petHouse, 'petHouse');
    owner.set(this.ring, 'ring');
    owner.set(this.amb.group, 'amb');
    // 助手分开记（项目经理 12-29：这轮也改了助手的脚，要看清卡顿是屋里的东西还是助手带来的）
    if (this.pet) owner.set(this.pet.group, 'pet');
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      let who = '';
      for (let p: THREE.Object3D | null = o; p && !who; p = p.parent) who = owner.get(p) ?? '';
      if (!who) {
        for (let p: THREE.Object3D | null = o; p && !who; p = p.parent) if (p.name) who = p.name;
      }
      const tag = `${who || o.parent?.type || 'scene'}/${o.type}${o.name ? ':' + o.name : ''}`;
      for (const x of Array.isArray(m) ? m : [m]) if (!x.name) x.name = tag;
    });
  }
  /** 探针：现在看得见的网格 / Sprite（进屋那一刻记一份，卡住那帧再比） */
  private devVisible() {
    const out = new Set<string>();
    if (!import.meta.env.DEV) return out;
    this.scene.traverseVisible((o) => {
      if ((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite) {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[];
        out.add(`${o.uuid.slice(0, 6)}|${(Array.isArray(m) ? m[0] : m)?.name || o.type}`);
      }
    });
    return out;
  }
  private progFirstWatch() {
    if (!import.meta.env.DEV) return;
    const progs = (this.renderer.info.programs ?? []) as unknown as { name: string; type?: string; cacheKey?: string; getUniforms: () => unknown }[];
    for (const p of progs) {
      // 已经挨个用过的不包（包上以后第一次调用只是拿缓存，会打一条几乎 0 ms 的假 T:prog-first）
      if (this.progFirstSeen.has(p) || this.primed.has(p)) continue;
      this.progFirstSeen.add(p);
      const q = p;
      const orig = q.getUniforms;
      let first = true;
      const self = this;
      q.getUniforms = function (this: unknown) {
        if (!first) return orig.call(this);
        first = false;
        const t0 = performance.now();
        const u = orig.call(this);
        const ms = Math.round((performance.now() - t0) * 10) / 10;
        // 和最像的已有程序比 cacheKey：哪几段不一样（段号:旧→新）
        const parts = String(q.cacheKey ?? '').split(',');
        let best: string[] | null = null;
        let bestD = Infinity;
        for (const o of (self.renderer.info.programs ?? []) as unknown as { cacheKey?: string }[]) {
          if (o === (q as unknown) || !o.cacheKey) continue;
          const op = o.cacheKey.split(',');
          let d = Math.abs(op.length - parts.length);
          for (let i = 0; i < Math.min(op.length, parts.length); i++) if (op[i] !== parts[i]) d++;
          if (d < bestD) [best, bestD] = [op, d];
        }
        const diff = best ? parts.map((v, i) => (best![i] === v ? null : `${i}:${best![i] ?? '∅'}→${v}`)).filter(Boolean).slice(0, 12) : [];
        const since = self.devEnterT ? Math.round(performance.now() - self.devEnterT) : -1;
        // 进屋后 12 s 内：列出进屋以后才看得见的东西
        let shown: string[] = [];
        if (self.devSeen && since >= 0 && since < 12000) {
          const now = self.devVisible();
          shown = [...now].filter((k) => !self.devSeen!.has(k)).slice(0, 20);
        }
        // 不到 1 ms 的是读缓存（这帧刚编、下一帧才包上，架构师 12-29：不打）
        if (ms < 1) return u;
        console.warn('T:prog-first', JSON.stringify({ name: q.name, type: q.type, ms, t: Math.round(performance.now()), sinceEnter: since, diff, shown }));
        return u;
      };
    }
  }
  private progWatch() {
    if (!import.meta.env.DEV) return;
    if (!this.progBefore || this.open !== this.openTarget) return;
    const old = [...this.progBefore];
    const added = this.progNames()
      .filter((n) => !this.progBefore!.has(n))
      .map((n) => {
        // 和同名的旧程序里最像的那个比：列出 key 里（逗号分段）不一样的段
        const [name, key] = [n.slice(0, n.indexOf('|')), n.slice(n.indexOf('|') + 1)];
        const parts = key.split(',');
        let best: string[] | null = null;
        let bestDiff = Infinity;
        for (const o of old) {
          if (!o.startsWith(name + '|')) continue;
          const op = o.slice(name.length + 1).split(',');
          let d = Math.abs(op.length - parts.length);
          for (let i = 0; i < Math.min(op.length, parts.length); i++) if (op[i] !== parts[i]) d++;
          if (d < bestDiff) [best, bestDiff] = [op, d];
        }
        const diff = best ? parts.map((v, i) => (best![i] === v ? null : `${i}:${best![i] ?? '∅'}→${v}`)).filter(Boolean) : ['(没有同名旧程序)'];
        return { name, len: key.length, diff: diff.slice(0, 12) };
      });
    console.warn('T:prog-diff', JSON.stringify({ inside: this.openTarget === 1, added }));
    this.progBefore = null;
  }
  private warmed = false;
  private gone = false;
  private shadowDirty = true;
  private shadowTick = 0;
  /** 计量用（devRun）：auto 按需（默认）；every 每帧画（改前的样子）；frozen 一直不画 */
  shadowMode: 'auto' | 'every' | 'frozen' = 'auto';
  setLayout(l: Layout) {
    this.markShadow();
    if (this.warmed) this.warmSoon();
    const prev = this.layout;
    this.layout = { ...l, styles: { ...l.styles }, pos: { ...l.pos } };
    this.layoutChanged();
    if (!prev || prev.wall !== l.wall || prev.wallColor !== l.wallColor) {
      const t = WALLS.find((w) => w.id === l.wall) ?? WALLS[0];
      this.setThemeTex(this.wallMat, t, l.wallColor, [3, 2.2]);
    }
    if (!prev || prev.floor !== l.floor || prev.floorColor !== l.floorColor) {
      const t = FLOORS.find((w) => w.id === l.floor) ?? FLOORS[0];
      this.setThemeTex(this.floorMat, t, l.floorColor, [2.5, 2.5]);
      // 插画地板压暗一点，和墙拉开（设计总监 12-21：墙 Y 216、地板 207，只差 10）
      this.floorMat.color.setScalar(t.img ? 0.93 : 1);
    }
    if (!prev || prev.house !== l.house) this.rebuildHouse();
    if (!prev || prev.yard !== l.yard) {
      if (this.yard) this.disposeObj(this.yard);
      this.yard = buildYard(YARDS.find((y) => y.id === l.yard) ?? YARDS[0]);
      this.yard.traverse((o) => ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).receiveShadow = true), (o as THREE.Mesh).isMesh && !o.userData.ground && ((o as THREE.Mesh).castShadow = true)));
      this.scene.add(this.yard);
    }
    this.dyn.night = l.light === 'night';
    this.applyLight();
    this.amb.set(l.light, YARDS.find((y) => y.id === l.yard) ?? YARDS[0]);
    for (const slot of SLOTS) {
      const style = styleOf(slot, l.styles[slot.id]).id;
      const n = this.nodes.get(slot.id);
      // 夜里会变样子的（窗外、台灯、星星灯）切换昼夜时也要重搭
      const nightDep = !!slot.glow || slot.id === 'window';
      if (n && n.style === style && (!nightDep || n.night === this.dyn.night)) {
        if (this.moving?.n !== n) this.place(n); // 位置可能变了（长按挪过、恢复默认、别的设备同步来的）
        continue;
      }
      if (n) this.removeNode(slot.id);
      this.addNode(slot, style);
    }
    this.updateRing();
  }

  private rebuildHouse() {
    const h = HOUSES.find((x) => x.id === this.layout?.house) ?? HOUSES[0];
    this.outerMat.color.set(h.outer);
    if (this.house) this.disposeObj(this.house);
    if (this.petHouse) this.disposeObj(this.petHouse);
    if (this.facade) this.disposeObj(this.facade);
    this.house = buildHouse(h);
    this.facade = buildFacade(h);
    this.scene.add(this.facade);
    this.facadeShadow = true;
    this.petHouse = buildPetHouse(h, this.petName);
    for (const g of [this.house, this.petHouse])
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.castShadow = m.receiveShadow = true;
      });
    this.scene.add(this.house, this.petHouse);
    // 新的房子、小屋都建好了再摆开合、上灯光（小屋窗户夜里才会亮）
    this.applyOpen();
    this.applyLight();
  }

  /** 勋章 / 作品变了：重搭荣誉墙和作品架 */
  setDyn(d: Partial<Dyn>) {
    this.markShadow();
    if (this.warmed) this.warmSoon();
    Object.assign(this.dyn, d);
    for (const id of ['honor', 'works']) {
      const n = this.nodes.get(id);
      if (!n) continue;
      this.removeNode(id);
      this.addNode(n.slot, n.style);
    }
  }

  private addNode(slot: Slot, style: string) {
    const def = styleOf(slot, style);
    // 插画家具：图读不出来（还没传、网络断了）就换回 3D 积木
    const art = !!def.art && !this.artFailed.has(def.art.src);
    const obj = art
      ? buildArtCard(def.art!, () => {
          this.artFailed.add(def.art!.src);
          if (this.nodes.get(slot.id)?.obj === obj) {
            this.removeNode(slot.id);
            this.addNode(slot, style);
          }
        }, (tex) => {
          // 图回来了：先传上显卡，再按“有贴图”的样子预编一次（架构师 12-29：进屋那一帧现编 3 个程序 + 传 23 张图 4.4～5.8 s，
          // 关着门时卡片藏着不画，程序数不变就不会重新预编；warmSoon 防抖，20 张图陆续回来只在最后一张后 300 ms 编一次）
          if (this.gone) return;
          this.renderer.initTexture(tex);
          this.warmSoon(300);
        })
      : def.build(this.dyn);
    // 叠在插画上会变的东西（勋章、作品、钟的指针、宝箱上的字母块）：自己摆位置，卡片每帧转向时不动它们
    if (art)
      def.extra?.(this.dyn).forEach((o) => {
        o.userData.artKeep = true;
        obj.add(o);
      });
    obj.traverse((o) => {
      o.userData.slot = slot.id;
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        // 插画自己画了软阴影，不投影也不接影子
        m.castShadow = !art && slot.place !== 'flat';
        m.receiveShadow = !art;
      }
    });
    if (art) tintArtCard(obj, this.layout?.light ?? 'day', !!slot.glow);
    if (art && slot.place === 'floor') obj.visible = !this.artShut;
    const n: Node = { slot, style, night: this.dyn.night, obj, art };
    if (slot.label) {
      n.tag = label(slot.label);
      // 名字牌只在屋里显示，第一次显示才传贴图：先传上（架构师 12-29，entry1 进屋那帧贴图 +7）
      if (n.tag.material.map) this.renderer.initTexture(n.tag.material.map);
      n.tag.userData.base = new THREE.Vector2(n.tag.scale.x, n.tag.scale.y);
      this.scene.add(n.tag);
    }
    if (slot.glow) {
      n.light = new THREE.PointLight(slot.glow.color, 0, 7, 1.6);
      n.light.position.y = slot.glow.y;
      obj.add(n.light);
    }
    this.scene.add(obj);
    this.nodes.set(slot.id, n);
    this.layoutChanged();
    this.place(n);
    this.applyGlow(n);
  }

  private removeNode(id: string) {
    const n = this.nodes.get(id);
    if (!n) return;
    if (n.tag) {
      this.scene.remove(n.tag);
      n.tag.material.map?.dispose();
      n.tag.material.dispose();
    }
    this.disposeObj(n.obj);
    this.nodes.delete(id);
    this.layoutChanged();
  }

  private disposeObj(o: THREE.Object3D) {
    o.removeFromParent();
    o.traverse((x) => {
      const m = x as THREE.Mesh;
      if (!m.isMesh && !(x as THREE.Sprite).isSprite) return;
      // 精灵（Sprite）共用同一份几何体，只释放材质和贴图
      if (m.isMesh) m.geometry.dispose();
      if ((x as THREE.InstancedMesh).isInstancedMesh) (x as THREE.InstancedMesh).dispose();
      (Array.isArray(m.material) ? m.material : [m.material]).forEach((mt) => {
        (mt as THREE.MeshStandardMaterial).map?.dispose();
        mt.dispose();
      });
    });
  }

  /** 这件家具现在在哪：长按挪过的用布局里存的，没挪过用默认位置 */
  private posOf(slot: Slot): Pos {
    const p = this.layout?.pos?.[slot.id];
    if (!p) return { x: slot.x, z: slot.z, y: slot.y };
    // 存的位置也收在房间里（别的设备同步来的、旧数据、以后改了家具尺寸）
    const n = this.nodes.get(slot.id);
    return n ? this.clampPos(n, new THREE.Vector3(p.x, p.y ?? slot.y ?? 3, p.z)) : p;
  }

  /** 插画家具的卡片正对镜头（镜头进屋时会往下转，每帧跟着转） */
  private updateArt(n: Node) {
    const s = n.slot;
    if (s.place === 'wall') updateArtCard(n.obj, this.camera, 0, 0);
    else updateArtCard(n.obj, this.camera, s.w, s.d);
  }

  private place(n: Node, at: Pos = this.posOf(n.slot), lift = 0) {
    const { slot, obj } = n;
    if (slot.place === 'wall') {
      const y = at.y ?? slot.y ?? 3;
      if (slot.wall === 'left') {
        obj.position.set(-HALF + lift, y, at.z);
        obj.rotation.set(0, Math.PI / 2, 0);
      } else {
        obj.position.set(at.x, y, -HALF + lift);
        obj.rotation.set(0, 0, 0);
      }
    } else {
      obj.position.set(at.x, (slot.place === 'flat' ? 0.005 : 0) + lift, at.z);
      obj.rotation.set(0, ((slot.rot ?? 0) * Math.PI) / 2, 0);
    }
    if (n.art) this.updateArt(n);
    if (n.tag) {
      // 名字牌按家具本身的高度放：浮着的字母块（bob）不算（不然宝箱的名字牌飘到地毯中间去）
      const box = new THREE.Box3();
      obj.updateMatrixWorld(true);
      let floatTop = -Infinity;
      // 左墙在画面里往右上斜：挂件右边的角在屏幕上比中间高。记下各个角，按“屏幕上最高的那个角”算名字牌高度（作品架挂 4 件时最右边的画框被名字牌压住，测试 12-22 第 5 轮）
      const corners: THREE.Vector3[] = [];
      obj.traverse((c) => {
        if (slot.wall !== 'left' || !(c as THREE.Mesh).isMesh) return;
        const b = new THREE.Box3().setFromObject(c, true);
        for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) corners.push(new THREE.Vector3(x, y, z));
      });
      obj.traverse((c) => {
        if (c.userData.bob !== undefined) floatTop = Math.max(floatTop, obj.position.y + 1.54 + c.scale.y / 2); // 浮动的最高处（不按这一帧的位置）
        else if ((c as THREE.Mesh).isMesh) box.expandByObject(c, true);
      });
      // 浮着的字母块只在上面让开，名字牌不盖住它们（box 测试第 2 轮）
      const top = Math.max(box.isEmpty() ? obj.position.y + 1 : box.max.y, floatTop);
      // 插画卡片：名字牌在图的最高点上面（updateArtCard 算好的）
      const artTop = n.art ? (obj.userData.artTop as THREE.Vector3 | undefined) : undefined;
      if (artTop) n.tag.position.copy(artTop);
      else if (slot.place === 'wall' && slot.wall === 'left') {
        n.tagWall = { corners, c: new THREE.Vector3(obj.position.x + 0.3, top, obj.position.z), top };
        this.placeWallTag(n);
      } // 左墙在画面里往右上斜，挂件右上角比中间高：名字牌再抬（测试 12-22 第 2 轮：“荣誉墙”截掉板子右上角）
      else n.tag.position.set(obj.position.x, Math.min(top + 0.55, WALL_H + 0.2), obj.position.z + (slot.place === 'wall' ? 0.3 : 0));
    }
  }

  // ---------------------------------------------------------------- 助手
  /** 放助手进院子（形象、名字） */
  /** 换助手：kind 是毛绒形象，image 是家长上传的自定义形象（有就做成纸片立牌） */
  setPet(kind: string, name: string, image = '') {
    this.markShadow();
    if (this.warmed) this.warmSoon();
    if (name !== this.petName) {
      this.petName = name;
      if (this.layout) this.rebuildHouse();
    }
    if (this.pet) {
      this.pet.setKind(kind);
      this.pet.setImage(image);
      return;
    }
    try {
      this.pet = new PetActor(kind);
      // 屋里拐角走弧：弧上每点离家具 ≥ 身体半径 0.45 + 0.1 H（设计总监走路第 13 轮）
      this.pet.stopHereOk = () => {
        const p = this.pet;
        // 踢球走向站位时说话（“传给我！”）不停下：停了就接不上球（测试员 c7h W2：说话期间在 go 里站了 22 s）
        if (this.ballPlay?.active) return false;
        return !p || !p.inRoom || this.stopOk(p.where());
      };
      this.pet.arcFree = (pts) => {
        const rects = this.blockers(0.45 + 0.19);
        return pts.every((p) => this.roomFree(p.x, p.z, rects));
      };
      this.pet.addTo(this.scene);
      this.pet.setImage(image);
      this.pet.setLight(this.layout?.light ?? 'day');
      if (this.petFollows && this.inside) this.pet.placeInRoom();
      this.pet.onArt = (kind) => this.ev.onPet?.({ type: 'art', kind });
      this.pet.onLand = (l) => {
        if (!l.caught) this.ev.onPet?.({ type: 'land', bounces: l.bounces });
      };
    } catch (e) {
      console.warn('[pet]', (e as Error).message);
      this.pet = null;
    }
  }

  /** 助手头顶在屏幕上的位置（像素，相对画布左上角）；在小屋里时返回小屋 */
  petScreen() {
    if (!this.pet) return null;
    const v = this.pet.inside ? new THREE.Vector3(11.6, GROUND + 3.0, -3.8) : this.pet.headWorld();
    v.project(this.camera);
    const r = this.renderer.domElement;
    return { x: ((v.x + 1) / 2) * r.clientWidth, y: ((1 - v.y) / 2) * r.clientHeight, inside: this.pet.inside };
  }

  /** 世界坐标 → 画布上的 CSS 像素（相对画布左上角） */
  private _cv = new THREE.Vector3();
  private toCanvas = (v: THREE.Vector3, out: THREE.Vector2) => {
    const p = this._cv.copy(v).project(this.camera);
    const r = this.renderer.domElement;
    out.set(((p.x + 1) / 2) * r.clientWidth, ((1 - p.y) / 2) * r.clientHeight);
  };
  /**
   * 助手这一帧在画布上的包围盒（CSS 像素）：插画按卡片上不透明部分，3D 按含毛、耳羽、翅膀、脚的网格；
   * 在小屋里、家长上传的形象立牌、还没读完图时 null（萤火虫照常）
   */
  private petShield() {
    const pet = this.pet;
    if (!pet || pet.inside) return null;
    const card = pet.artCard;
    if (card) {
      const box = maskBox(card.userData.artSrc as string | undefined);
      if (!box) return null;
      card.updateWorldMatrix(true, false); // 连父级一起更新（测试 12-25：包围盒晚一帧）
      const geo = card.geometry as THREE.PlaneGeometry;
      const W = geo.parameters.width;
      const H = geo.parameters.height;
      const o = new THREE.Vector2();
      let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
      for (const [u, v] of [[box.u0, box.v0], [box.u1, box.v0], [box.u0, box.v1], [box.u1, box.v1]]) {
        this.toCanvas(card.localToWorld(this._sv.set((u - 0.5) * W, (0.5 - v) * H, 0)), o);
        l = Math.min(l, o.x); r = Math.max(r, o.x); t = Math.min(t, o.y); b = Math.max(b, o.y);
      }
      return { l, t, r, b, up: 8, down: 4 }; // 插画猫头鹰：耳朵尖在上、脚尖在下露出椭圆，上沿多放 8、下沿多放 4（设计总监 12-25 第 2 轮兜底，7 个姿势剪影都在椭圆里 ≥ 0.6R）
    }
    // 上传的立牌：纸板是实心长方形，椭圆要把四个角也包进去——外接椭圆（半轴 ×√2，四角正好在椭圆上）。
    // 先按外接做，大小交设计总监看截图定（测试 12-25 计量第 1 轮）
    const up = pet.uploadRect(this.toCanvas);
    if (up) {
      const ex = ((up.r - up.l) * (Math.SQRT2 - 1)) / 2;
      const ey = ((up.b - up.t) * (Math.SQRT2 - 1)) / 2;
      return { l: up.l - ex, t: up.t - ey, r: up.r + ex, b: up.b + ey };
    }
    return pet.plushRoot ? pet.modelRect(this.toCanvas) : null;
  }

  // ---------------------------------------------------------------- 助手在屋里自己玩
  /** 正在晃的家具（被助手碰了一下） */
  private wobbles: { n: Node; t: number }[] = [];
  /** 屋里地上挡路的家具（地毯这种平铺的能踩），已经加上助手身体的半径 */
  /**
   * 家具挡板，按帧缓存（同一帧同样的 R / skip 只建一次：开始玩球那一下 ballWhy 和 start 各建一遍、卡住那帧建 34 次，架构师 12-28 改法 B）。
   * 返回的数组大家共用，不要改它（ballRects 先复制再加）
   */
  private rectMemo = new Map<string, { x0: number; x1: number; z0: number; z1: number }[]>();
  private rectFrame = -1;
  /** 家具加、删、挪、换布置：按帧缓存的挡板和“球看不看得见”作废（同一帧里改了布置马上找路也不会拿旧的） */
  private layoutChanged() {
    this.rectFrame = -1;
    this.seenKey = '';
    this.stopMemo = null;
    this.dirsMemo.clear();
  }
  private rectTick() {
    if (this.rectFrame === this.frameNo) return;
    this.rectFrame = this.frameNo;
    this.rectMemo.clear();
  }
  private blockers(R = 0.45, skip = '') {
    this.rectTick();
    const key = `b${R}|${skip}`;
    const hit = this.rectMemo.get(key);
    if (hit) return hit;
    const PD = import.meta.env.DEV && prof.on;
    if (PD) this.pc.rects++;
    const m0 = PD ? performance.now() : 0;
    const out: { x0: number; x1: number; z0: number; z1: number }[] = [];
    this.rectMemo.set(key, out);
    this.nodes.forEach((n) => {
      const s = n.slot;
      if (s.place !== 'floor' || s.id === skip) return;
      // 皮球按它真在的地方挡（助手踢过的不记位置，posOf 还是孩子放的地方：测试员皮球第 1 轮，原处留了个看不见的挡板）
      const p = n.style === 'ball' ? { x: n.obj.position.x, z: n.obj.position.z } : this.posOf(s);
      const odd = (s.rot ?? 0) % 2 === 1;
      const hw = (odd ? s.d : s.w) / 2 + R;
      const hd = (odd ? s.w : s.d) / 2 + R;
      out.push({ x0: p.x - hw, x1: p.x + hw, z0: p.z - hd, z1: p.z + hd });
    });
    if (PD) prof.lap('rects', m0);
    return out;
  }
  private roomFree(x: number, z: number, rects = this.blockers()) {
    const m = HALF - 0.6;
    return Math.abs(x) <= m && Math.abs(z) <= m && !rects.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
  }
  /** 从 a 直着走到 b 不撞家具（不会绕路，所以只挑走得过去的地方） */
  private roomPath(a: { x: number; z: number }, b: { x: number; z: number }, rects = this.blockers()) {
    for (let i = 1; i <= 16; i++) {
      const k = i / 16;
      if (!this.roomFree(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k, rects)) return false;
    }
    return true;
  }
  /**
   * 助手在屋里自己玩：walk 随便走走；play 走到空地 / 地毯上玩；mischief 走到一件家具旁边碰它一下（家具晃一晃）。
   * 走到了调 then（mischief 带上碰的是哪件）；走不了（不在屋里、正忙、没有能去的地方）返回 false
   */
  petRoam(kind: 'walk' | 'play' | 'mischief' | 'lie', then?: (slot?: Slot) => void) {
    const pet = this.pet;
    if (!pet || !pet.inRoom || pet.busy || this.open < 0.95 || this.moving) return false;
    const from = pet.where();
    const rects = this.blockers();
    if (kind === 'mischief') {
      // 地上的家具，和挂得不高、够得着的墙上摆设（时钟、窗户太高，碰不到）
      const list = [...this.nodes.values()]
        .filter((n) => n.obj.visible && (n.slot.place === 'floor' || (n.slot.place === 'wall' && (this.posOf(n.slot).y ?? n.slot.y ?? 3) <= 2.2)))
        .sort(() => Math.random() - 0.5);
      for (const n of list) {
        const s = n.slot;
        const p = this.posOf(s);
        let to: { x: number; z: number };
        if (s.place === 'wall') {
          // 挂墙的：站到它下面、离墙一点
          to = s.wall === 'left' ? { x: -HALF + 1, z: p.z } : { x: p.x, z: -HALF + 1 };
        } else {
          // 地上的：站到它朝屋子中间那一边
          const odd = (s.rot ?? 0) % 2 === 1;
          const hw = (odd ? s.d : s.w) / 2 + 0.55;
          const hd = (odd ? s.w : s.d) / 2 + 0.55;
          const dx = -p.x;
          const dz = -p.z;
          to = Math.abs(dx) / hw > Math.abs(dz) / hd ? { x: p.x + Math.sign(dx || 1) * hw, z: p.z } : { x: p.x, z: p.z + Math.sign(dz || 1) * hd };
        }
        if (!this.roomFree(to.x, to.z, rects) || !this.roomPath(from, to, rects)) continue;
        return pet.roomWalk([to], () => {
          if (this.nodes.get(s.id) !== n) return then?.();
          this.wobble(n);
          then?.(s);
        });
      }
      return false;
    }
    // 玩：地毯上最好，没有就找块空地
    const rug = kind === 'play' || kind === 'lie' ? [...this.nodes.values()].find((n) => n.slot.place === 'flat' && n.obj.visible) : undefined;
    const away = this.blockers(0.6);
    let scene: ReturnType<RoomScene['stopScene']> | null = null;
    // 躺：地毯上多找几次、铺满整块地毯找（候选 7 已知问题：默认摆法下单词宝箱名字牌压在地毯中间，中间 ±0.6 里几乎躺不下，“地毯上晒晒太阳～”难得出现）
    const onRug = rug ? (kind === 'lie' ? 20 : 10) : 0;
    const rugR = rug && kind === 'lie' ? Math.max(0.6, Math.min(rug.slot.w, rug.slot.d) / 2 - 0.3) : 0.6;
    // 躺多找几次（测试员 c8a：离家具 0.1 H 以后 30 次里 42% 一个地方都找不到；地板格子能躺的还有 94 / 320）
    const tries = kind === 'lie' ? 60 : 30;
    const last = this.lastLie;
    const nearLast = (to: { x: number; z: number }) => !!last && Math.hypot(to.x - last.x, to.z - last.z) < 1;
    let spare: { x: number; z: number } | null = null;
    // 到了停的地方会差一点（测试员 c8d：终点 (−0.7, 3.8) 停在 (−0.653, 3.804)，差 0.05，边上的格子点走到了却躺不下，14 次里 3 次）：
    // 挑点时终点四周 ±0.07 也都要躺得下
    const lieFits = (to: { x: number; z: number }) => {
      if (!this.lieSide(to)) return false;
      const D = 0.07;
      for (const [dx, dz] of [[D, D], [D, -D], [-D, D], [-D, -D]]) if (!this.lieSide({ x: to.x + dx, z: to.z + dz })) return false;
      return !!this.lieSide(to);
    };
    for (let i = 0; i < tries; i++) {
      const c = rug && i < onRug ? this.posOf(rug.slot) : { x: 0, z: 0 };
      const r = rug && i < onRug ? rugR : HALF - 0.8;
      const to = { x: c.x + (Math.random() * 2 - 1) * r, z: c.z + (Math.random() * 2 - 1) * r };
      if (Math.hypot(to.x - from.x, to.z - from.z) < 1.2) continue;
      if (!this.roomFree(to.x, to.z, rects) || !this.roomPath(from, to, rects)) continue;
      // 停下的地方别挡家具、名字牌、便签（设计总监 / 产品 12-23；走路经过不算）
      if (!this.roomFree(to.x, to.z, away) || !this.stopOk(to, null, (scene ??= this.stopScene()))) continue;
      // 去躺：到了那里至少一头躺得下（测试员 c7e：随便走到的点两头都压名字牌，走过去了却不躺）
      if (kind === 'lie' && !lieFits(to)) continue;
      if (kind === 'lie' && nearLast(to)) {
        spare ??= to;
        continue;
      }
      return pet.roomWalk([to], () => then?.());
    }
    // 躺：随便挑没挑到，按 0.5 的格子打乱了挨个试（测试员 c8b：离家具 0.1 H 以后能躺的格子只剩旧的 46%，挑 60 次还有 15% 找不到）；
    // 先筛便宜的（到得了的空地、停得下、躺得下），走得过去（roomPath）最多试 20 个
    if (kind === 'lie') {
      const cells: { x: number; z: number }[] = [];
      for (let x = -HALF + 0.8; x <= HALF - 0.8; x += 0.5) for (let z = -HALF + 0.8; z <= HALF - 0.8; z += 0.5) cells.push({ x, z });
      for (let i = cells.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cells[i], cells[j]] = [cells[j], cells[i]];
      }
      let paths = 0;
      for (const to of cells) {
        if (Math.hypot(to.x - from.x, to.z - from.z) < 1.2) continue;
        if (!this.roomFree(to.x, to.z, rects) || !this.roomFree(to.x, to.z, away)) continue;
        if (!this.stopOk(to, null, (scene ??= this.stopScene())) || !lieFits(to)) continue;
        if (paths++ >= 20) break;
        if (!this.roomPath(from, to, rects)) continue;
        if (nearLast(to)) {
          spare ??= to;
          continue;
        }
        return pet.roomWalk([to], () => then?.());
      }
    }
    if (spare) {
      const to = spare;
      return pet.roomWalk([to], () => then?.());
    }
    return false;
  }
  /**
   * 助手停在 to 合不合适（设计总监 / 产品 12-23）：屏幕上的身体框
   *   和任何有名字牌的家具的插画框重叠 ≤ 那件家具框的 10%；离名字牌 ≥ 12 px；盖住书桌便签 ≤ 1/3
   * （脚离家具 ≥ 0.6 单位由调用的地方用 blockers(0.6) 管）
   */
  /**
   * stopOk 要用、和候选点无关的东西：画布框、家具 / 名字牌 / 便签在屏幕上的框。petSettle 开头算一次传给每个候选点
   * （架构师 候选 3 可以等 b：原来 96 个候选点 × 20 件家具都重投一遍、每次都重读 getBoundingClientRect）
   */
  /** 同一帧里镜头、家具、名字牌都不动：按帧号 + 助手在不在屋里缓存（架构师 12-29：离球远开始时 nearPoint 最多 240 次 ballNearOk，每次都现量 getBoundingClientRect、投全部家具） */
  private dirsFrame = -1;
  private dirsMemo = new Map<string, { dx: number; dz: number; free: number }[]>();
  private stopMemo: { key: string; v: ReturnType<RoomScene['stopSceneNow']> } | null = null;
  private stopScene() {
    const key = `${this.frameNo}|${this.pet?.inRoom ? 1 : 0}`;
    if (this.stopMemo?.key === key) return this.stopMemo.v;
    const v = this.stopSceneNow();
    this.stopMemo = { key, v };
    return v;
  }
  private stopSceneNow() {
    if (import.meta.env.DEV && prof.on) prof.count('stopScene');
    const cam = this.camera;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ppu = r.height / ((cam.top - cam.bottom) / cam.zoom);
    const page = (v: THREE.Vector3) => {
      const p = v.project(cam);
      return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height];
    };
    const furn: { l: number; t: number; r: number; b: number }[] = [];
    /** 没有名字牌的落地家具（床等）：只给躺一躺挑地方用 */
    const decor: { l: number; t: number; r: number; b: number }[] = [];
    let tags: { l: number; t: number; r: number; b: number }[] = [];
    let note: { l: number; t: number; r: number; b: number } | null = null;
    if (this.pet?.inRoom) {
      tags = this.tagRects();
      note = this.noteRect();
      const box = new THREE.Box3();
      const v = new THREE.Vector3();
      for (const n of this.nodes.values()) {
        if (!n.obj.visible) continue;
        const tagged = !!n.tag?.visible;
        if (!tagged && (n.slot.place !== 'floor' || n.style === 'ball')) continue;
        const q = { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity };
        const add = (w: THREE.Vector3) => {
          const [x, y] = page(w);
          q.l = Math.min(q.l, x);
          q.r = Math.max(q.r, x);
          q.t = Math.min(q.t, y);
          q.b = Math.max(q.b, y);
        };
        // 插画卡片：按卡片四个角（正对镜头的平面，用轴对齐包围盒会大一圈）；不是插画的按包围盒
        const card = n.obj.children.find((c) => c.userData.artCard) as THREE.Mesh | undefined;
        const geo = card?.geometry as THREE.PlaneGeometry | undefined;
        if (card && geo?.parameters?.width) {
          card.updateMatrixWorld();
          const { width: w, height: h } = geo.parameters;
          for (const [u, vv] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) add(card.localToWorld(v.set(u * w, vv * h, 0)));
        } else {
          box.setFromObject(n.obj);
          if (box.isEmpty()) continue;
          for (let i = 0; i < 8; i++) add(v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
        }
        (tagged ? furn : decor).push(q);
      }
    }
    return { r, ppu, page, furn, decor, tags, note };
  }
  stopOk(to: { x: number; z: number }, avoid?: { l: number; t: number; r: number; b: number } | null, scene = this.stopScene()) {
    const pet = this.pet;
    if (!pet) return true;
    const room = pet.inRoom;
    const { r, ppu, page } = scene;
    const y0 = pet.group.position.y;
    const [fx, fy] = page(new THREE.Vector3(to.x, y0, to.z));
    const [, hy] = page(new THREE.Vector3(to.x, y0 + pet.height, to.z));
    const half = (pet.height * ppu * 0.75) / 2;
    const body = { l: fx - half, r: fx + half, t: hy, b: fy };
    const area = (q: { l: number; t: number; r: number; b: number }) => Math.max(0, q.r - q.l) * Math.max(0, q.b - q.t);
    const cut = (a: typeof body, b: typeof body) => area({ l: Math.max(a.l, b.l), r: Math.min(a.r, b.r), t: Math.max(a.t, b.t), b: Math.min(a.b, b.b) });
    // 整只在画面里：头顶、脚底（含影子）离屏幕四边 ≥ 16（设计总监 第 9 条第 3 轮：门口停点脚出了画面）；走路经过不管
    const shadowB = body.b + pet.height * ppu * 0.08;
    if (body.l < r.left + 16 || body.r > r.right - 16 || body.t < r.top + 16 || shadowB > r.bottom - 16) return false;
    // 菜单这种盖在场景上面的东西（Room.vue 传进来）
    if (avoid && cut(body, avoid) > 0) return false;
    if (!room) return true;
    const grown = { l: body.l - 12, r: body.r + 12, t: body.t - 12, b: body.b + 12 };
    if (scene.tags.some((q) => cut(grown, q) > 0)) return false;
    for (const q of scene.furn) if (cut(body, q) > 0.1 * area(q)) return false;
    const note = scene.note;
    if (note && cut(body, note) > area(note) / 3) return false;
    return true;
  }
  /**
   * 停下 / 放下 / 落地后站的地方不合适（stopOk）：就近走到合适的地方（设计总监 / 产品 12-23：放下后让开名字牌、
   * 菜单盖住往外走、门口停点整只在画面里）。找不到就不动，直到助手换了地方再试（不每秒白算一遍）
   */
  private settleMiss: { x: number; z: number } | null = null;
  /** 最近一次 petSettle 的结果（测试员记日志用）：busy 正忙 / ok 站得好 / moved 挪了 / near 菜单盖住时退一步挪到离开菜单的地方 / none 找不到 */
  lastSettle = '';
  petSettle(avoid?: { l: number; t: number; r: number; b: number } | null) {
    if (import.meta.env.DEV && prof.on) {
      const m = performance.now();
      prof.count('settle');
      try {
        return this.petSettleRun(avoid);
      } finally {
        prof.lap('petSettle', m);
      }
    }
    return this.petSettleRun(avoid);
  }
  private petSettleRun(avoid?: { l: number; t: number; r: number; b: number } | null) {
    const pet = this.pet;
    if (!pet || pet.busy || pet.inside || (pet.roomBound && !pet.inRoom) || this.moving) return (this.lastSettle = 'busy'), false;
    if (pet.inRoom && this.open < 0.95) return (this.lastSettle = 'busy'), false;
    const from = pet.where();
    const scene = this.stopScene();
    if (this.stopOk(from, avoid, scene)) return (this.lastSettle = 'ok'), false;
    if (!avoid && this.settleMiss && Math.hypot(this.settleMiss.x - from.x, this.settleMiss.z - from.z) < 0.05) return (this.lastSettle = 'none'), false;
    const rects = pet.inRoom ? this.blockers() : [];
    const away = pet.inRoom ? this.blockers(0.6) : [];
    // 菜单这种大框：半径 3 以内常找不到样样都合适的，找远一点；还找不到就退一步，只要走得到、离开菜单、在画面里（测试 12-23：菜单盖住不走开）
    let near: { x: number; z: number } | null = null;
    for (const d of avoid ? [0.8, 1.2, 1.7, 2.3, 3, 4, 5, 6] : [0.8, 1.2, 1.7, 2.3, 3]) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const to = { x: from.x + Math.cos(a) * d, z: from.z + Math.sin(a) * d };
        if (pet.inRoom && (!this.roomFree(to.x, to.z, away) || !this.roomPath(from, to, rects))) continue;
        if (!this.stopOk(to, avoid, scene)) {
          if (avoid && !near && this.clearOf(to, avoid)) near = to;
          continue;
        }
        if (pet.inRoom ? pet.roomWalk([to]) : pet.yardWalk(to)) {
          this.settleMiss = null;
          this.lastSettle = 'moved';
          return true;
        }
      }
    }
    if (near && (pet.inRoom ? pet.roomWalk([near]) : pet.yardWalk(near))) {
      this.lastSettle = 'near';
      return true;
    }
    this.settleMiss = from;
    this.lastSettle = 'none';
    return false;
  }
  /** 站在 to 时身体框离开 rect、整只在画面里（不管家具、名字牌） */
  private clearOf(to: { x: number; z: number }, rect: { l: number; t: number; r: number; b: number }) {
    const pet = this.pet;
    if (!pet) return false;
    const cam = this.camera;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ppu = r.height / ((cam.top - cam.bottom) / cam.zoom);
    const page = (v: THREE.Vector3) => {
      const p = v.project(cam);
      return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height];
    };
    const y0 = pet.group.position.y;
    const [fx, fy] = page(new THREE.Vector3(to.x, y0, to.z));
    const [, hy] = page(new THREE.Vector3(to.x, y0 + pet.height, to.z));
    const half = (pet.height * ppu * 0.75) / 2;
    const b = { l: fx - half, r: fx + half, t: hy, b: fy };
    if (b.l < r.left + 16 || b.r > r.right - 16 || b.t < r.top + 16 || b.b > r.bottom - 16) return false;
    return b.r <= rect.l || b.l >= rect.r || b.b <= rect.t || b.t >= rect.b;
  }
  /** 每秒看一次：站着不动的助手站得不合适就挪（放下、落地、走到门口迎接之后都走这里） */
  private settleAt = 0;
  private stillSince = 0;
  private stillAt: { x: number; z: number } | null = null;
  private settleOff = false;
  private checkSettle(t: number) {
    if (this.settleOff) return;
    const pet = this.pet;
    if (!pet || pet.busy || pet.inside) {
      this.stillAt = null;
      return;
    }
    const p = pet.where();
    if (!this.stillAt || Math.hypot(this.stillAt.x - p.x, this.stillAt.z - p.z) > 0.02) {
      this.stillAt = p;
      this.stillSince = t;
      return;
    }
    // 站定 0.6 秒以后、每秒最多看一次
    if (t - this.stillSince < 0.6 || t - this.settleAt < 1) return;
    this.settleAt = t;
    this.petSettle();
  }
  wobble(n: Node) {
    if (this.roll?.n === n || this.moving?.n === n) return;
    this.wobbles = this.wobbles.filter((w) => w.n !== n);
    this.wobbles.push({ n, t: 0 });
  }

  /** 踢皮球：从点的那一边往外踢，边滚边弹，碰到墙、家具弹回来，停下的地方记下来 */
  private kick(n: Node, at: THREE.Vector3) {
    if (this.roll || this.moving) return;
    // 从球现在真在的地方踢（助手踢过的球不记位置，摆的位置和球不在一起）
    const p = { x: n.obj.position.x, z: n.obj.position.z };
    let dx = p.x - at.x;
    let dz = p.z - at.z;
    let d = Math.hypot(dx, dz);
    // 点在正上方：顺着镜头往里踢
    if (d < 0.08) {
      dx = -Math.sin(this.yaw);
      dz = -Math.cos(this.yaw);
      d = 1;
    }
    const a = Math.atan2(dz / d, dx / d) + (Math.random() - 0.5) * 0.6;
    let v = 4 + Math.random() * 2.5;
    let ux = Math.cos(a);
    let uz = Math.sin(a);
    let vy = 3.5;
    // 球停在助手脚边（它身体圈 0.7 里，刚玩完常这样）：孩子点出去的球离开它 0.9 以前不算接住、不算撞上（测试员 kickOut 探针轮：第一小步就被“接住”清零）。
    // 往它身上去的（点的方向和“球 → 助手”夹角 < 90°）按产品 12-28：< 35° 当它接住踢回来（反过来、0.6 速度，算一次传球），35°～90° 顺着身体圈切线拐开（0.85 速度）
    const pw = this.pet?.inRoom ? this.pet.where() : null;
    const pd = pw ? Math.hypot(p.x - pw.x, p.z - pw.z) : -1;
    const atFeet = !!pw && pd < 0.7;
    let back = false;
    if (pw && atFeet && pd > 1e-3) {
      const wx = (pw.x - p.x) / pd;
      const wz = (pw.z - p.z) / pd;
      const dot = ux * wx + uz * wz;
      if (dot > Math.cos((35 * Math.PI) / 180)) {
        ux = -ux;
        uz = -uz;
        v *= 0.6;
        back = true;
      } else if (dot > 0) {
        const s = -wz * ux + wx * uz >= 0 ? 1 : -1;
        ux = -wz * s;
        uz = wx * s;
        v *= 0.85;
      }
    }
    // 球贴着家具 / 墙 / 挡板、往里点：当出脚那一下已经撞上，照撞墙那样弹开；空地上点手感不变
    // （产品 12-28：孩子点了一定要看得见动；测试员方案 C 第 11、12 轮：往书桌里推，原地颠 0.05）
    const out = this.kickOut(n, p, ux, uz);
    const escape = !!out?.inside && out.k > 0;
    if (out) {
      ux = out.x;
      uz = out.z;
      v *= out.k;
      if (out.k === 0) vy = 4.5;
    }
    // 球在助手从哪儿都够不着的兜里（电视 / 角落植物那片）：弹开方向优先朝兜口，一下滚到兜外它够得着的地方（产品 12-29 定 ②：
    // 测试员 8fa2e3a 孩子点了两下还在兜里，“点了等于没动”）。离孩子点的方向最近的那个先试；都不行照上面的
    let quiet = false;
    if (!back) {
      const esc = this.pocketOut(n, p, ux, uz);
      quiet = !!esc;
      if (esc) {
        ux = esc.x;
        uz = esc.z;
        v = esc.v;
        vy = 3.5;
      }
    }
    // 正冲着脚边的助手点：它接得住就当接住——球先不动，等它出脚碰到球再踢回去（测试员 5d9f66a：球在孩子点的那一帧就反着滚走，
    // 出脚 0.3 s 后才到，碰球缝 0.14～0.35）。闲着 / 溜达中的接住后开始传球；在演别的（睡懒觉、敲屏幕开演、被拎着……）只出声说一句，球照样反着滚走（产品 12-29 定 A）
    if (back && v > 0.3) {
      const bp = this.ballPlayer();
      const pet = this.pet;
      // 走着的不算忙；敲屏幕还在走去前面、没开演：当走着的助手（收掉敲屏幕，陪着玩；设计总监 12-29）
      if (this.lieShow?.active) this.lieShow.stop('ball');
      const busy = !pet || pet.held || pet.flying || pet.following || this.napping || (!!this.knockShow?.active && !this.knockShow.walking);
      const idle = bp.active ? null : this.ev.onBallAtPet?.(busy) ?? null;
      if (idle && this.knockShow?.walking) this.knockShow.stop('other');
      if (idle) pet?.stopWalk(true);
      if (bp.kickBack(idle, { dx: ux, dz: uz, v })) {
        if (import.meta.env.DEV) bp.note(`tap:pre d${pd.toFixed(2)}${atFeet ? '/inPet' : ''}/back/held ${bp.probe()}`);
        return;
      }
    }
    // 球的子物体挪到球心上的一个支点里，转的时候绕球心转
    // 插画卡片（皮球是 ART.ball）不进支点、不转：平面卡片一转就侧过去看不见了（测试员皮球第 2 轮），只平移
    if (!n.art && !n.obj.userData.pivot) {
      const pivot = new THREE.Group();
      pivot.position.y = 0.32;
      [...n.obj.children].forEach((c) => {
        c.position.y -= 0.32;
        pivot.add(c);
      });
      pivot.userData.slot = n.slot.id;
      n.obj.add(pivot);
      n.obj.userData.pivot = pivot;
    }
    this.wobbles = this.wobbles.filter((w) => w.n !== n);
    this.roll = { n, x: p.x, z: p.z, y: 0, vx: ux * v, vz: uz * v, vy, bumped: false, escape, skipPet: atFeet, quiet, probe: { f: 0, s: '' } };
    // 孩子点球踢出：碰球点（球朝孩子那侧）出反光，不画在球上（STYLE 15.6）
    if (v > 0.3) this.fxSpark(p, ux, uz, v);
    // 测试看的（测试员 kickOut 第 2 轮探针）：点球前后助手离球多远、起点在不在它 0.7 的身体圈里、球在什么状态
    if (import.meta.env.DEV) this.ballPlay?.note(`tap:pre d${pd.toFixed(2)}${atFeet ? '/inPet' : ''}/skip${atFeet ? 1 : 0}${back ? '/back' : ''} ${this.ballPlay.probe()}`);
    // 助手在玩、或刚玩完 10 s 内：孩子踢了就是传球（正冲着它点、它接住的上面已经交出去了）
    if (!back) this.ballPlay?.childKick();
    if (import.meta.env.DEV) this.ballPlay?.note(`tap:post ${this.ballPlay.probe()}`);
  }
  /**
   * 孩子点球的方向 0.3 以内就撞（或球已经陷在挡板里）：给弹开的方向和留几成速度（产品 12-28）。
   * 往里推的那一半反过来乘 0.7、顺着边的不变；弹回去走不出 0.8 就在 16 个方向里挑空地 ≥ 0.8、最靠近反弹方向的；
   * 球陷在挡板里挑最快出去的方向；哪儿都不到 0.3 原地跳一下（k = 0）。不用弹返回 null
   */
  private kickOut(n: Node, p: { x: number; z: number }, ux: number, uz: number): { x: number; z: number; k: number; inside?: boolean } | null {
    const all = this.ballRects(n);
    const own = this.blockers(0.34, n.slot.id).length + 1 + POSTS.length;
    // 球已经在窄缝的填块里：和 stepRoll 一样不挡缝（不然缝两边是家具、顺着缝又长，四面都“堵死”只能原地跳：测试员 kickOut 第 1 轮）
    const inGap = all.slice(own).some((q) => p.x > q.x0 && p.x < q.x1 && p.z > q.z0 && p.z < q.z1);
    const rects = inGap ? all.slice(0, own) : all;
    const m = HALF - 0.4;
    const blocked = (x: number, z: number) => Math.abs(x) > m || Math.abs(z) > m || rects.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1);
    // 测试看的：每次点球记一笔走了哪条（diag 里 kick:*），在哪些挡块里
    const tag = (why: string, r: { x: number; z: number; k: number; inside?: boolean } | null) => {
      const hit = rects.map((q, i) => (p.x > q.x0 && p.x < q.x1 && p.z > q.z0 && p.z < q.z1 ? i : -1)).filter((i) => i >= 0);
      if (import.meta.env.DEV) this.ballPlayer().note(`kick:${why}@${p.x.toFixed(2)},${p.z.toFixed(2)}${inGap ? '/gap' : ''}${hit.length ? '/in' + hit.join('.') + 'of' + rects.length : ''}${r ? `>${r.x.toFixed(2)},${r.z.toFixed(2)}x${r.k}` : ''}`);
      return r;
    };
    const ray = (dx: number, dz: number) => freeAlongChecked(p, dx, dz, rects, m, 0.05, 1.5);
    // 弹开时别弹向助手（它身边 2 以内）：离它方向 60° 以内的不挑（测试员 382d762：slot 第 1 下、corner 第 2 下弹开方向和“球→助手”只差约 20°，
    // 被它接住，只挪了 0.11 / 0.41）。孩子往前点、前面空地够的照常滚过去（传球就是朝它踢）
    const pw = this.pet?.inRoom ? this.pet.where() : null;
    const pd = pw ? Math.hypot(pw.x - p.x, pw.z - p.z) : Infinity;
    // 按这条线离它身子圆心够不够远判（≥ 0.75），不按角度：离得越近要偏得越开（测试员 5d9f66a：slot 第 2 下差 75° 还擦到 0.7 的圈，只滚 0.73）
    const toPet = (x: number, z: number) => {
      if (!pw || pd >= 2.5) return false;
      const t = x * (pw.x - p.x) + z * (pw.z - p.z);
      return t > 0 && Math.abs(x * (pw.z - p.z) - z * (pw.x - p.x)) < 0.75;
    };
    const dirs = Array.from({ length: 16 }, (_, i) => ({ x: Math.cos((i / 16) * Math.PI * 2), z: Math.sin((i / 16) * Math.PI * 2) }));
    if (blocked(p.x, p.z)) {
      // 陷在挡板里：挑走几步就出去、出去以后空地够的方向
      let best: { x: number; z: number } | null = null;
      let bd = Infinity;
      for (const u of dirs) {
        let d = 0.05;
        while (d <= 1.2 && blocked(p.x + u.x * d, p.z + u.z * d)) d += 0.05;
        if (d > 1.2) continue;
        const score = d - (u.x * -ux + u.z * -uz) * 0.1;
        if (score < bd) {
          bd = score;
          best = u;
        }
      }
      return tag('in', best ? { ...best, k: 0.7, inside: true } : { x: ux, z: uz, k: 0 });
    }
    // 往前空地够滚 0.8 才算空地（原来 0.3：离家具 0.3～0.4 往里点判成空地，撞回来被助手接住；缝口点了只挪 0.18。产品 PRODUCT 188 行“至少滚 0.8”，测试员 e63333b）
    const NEAR = 0.8;
    if (ray(ux, uz) >= NEAR) return tag(inGap ? 'gapfree' : 'free', null);
    let rx = ux;
    let rz = uz;
    if (Math.abs(ux) > 0.05 && ray(Math.sign(ux), 0) < NEAR) rx = -ux * 0.7;
    if (Math.abs(uz) > 0.05 && ray(0, Math.sign(uz)) < NEAR) rz = -uz * 0.7;
    // 斜着顶在角上（两条轴单看都空）：整个反过来
    if (rx === ux && rz === uz) {
      rx = -ux * 0.7;
      rz = -uz * 0.7;
    }
    const L = Math.hypot(rx, rz) || 1;
    rx /= L;
    rz /= L;
    if (!toPet(rx, rz) && ray(rx, rz) >= 0.8) return tag('bounce', { x: rx, z: rz, k: 0.7 });
    let best: { x: number; z: number } | null = null;
    let bs = -Infinity;
    for (const u of dirs) {
      if (toPet(u.x, u.z) || ray(u.x, u.z) < 0.8) continue;
      const s = u.x * rx + u.z * rz;
      if (s > bs) {
        bs = s;
        best = u;
      }
    }
    if (best) return tag('pick', { ...best, k: 0.7 });
    // 夹在角里：空地最长的方向够 0.3 就往那滚，不然原地跳一下
    let far = 0;
    for (const u of dirs) {
      const f = toPet(u.x, u.z) ? 0 : ray(u.x, u.z);
      if (f > far) {
        far = f;
        best = u;
      }
    }
    return tag(far >= 0.3 ? 'corner' : 'hop', far >= 0.3 && best ? { ...best, k: 0.5 } : { x: ux, z: uz, k: 0 });
  }
  private stepRoll(dt: number) {
    const r = this.roll!;
    const n = r.n;
    if (this.nodes.get(n.slot.id) !== n || this.moving?.n === n) {
      this.roll = null;
      return;
    }
    if (r.fresh) {
      r.fresh = false;
      return;
    }
    // 接球：匀减速，T 秒停下（不按地面阻力慢慢滚，也不瞬停）
    if (r.brake) {
      const bk = r.brake;
      bk.t += dt;
      const k = Math.max(0, 1 - bk.t / bk.T);
      r.vx = bk.vx * k;
      r.vz = bk.vz * k;
      if (k === 0) r.vx = r.vz = 0;
    }
    // 离墙的距离和 clampPos 一样（停下来再收一次时不会跳）
    const s = n.slot;
    const odd = (s.rot ?? 0) % 2 === 1;
    const mx = HALF - ((odd ? s.d : s.w) / 2 + 0.05);
    const mz = HALF - ((odd ? s.w : s.d) / 2 + 0.05);
    // 家具和墙之间的窄缝也挡（产品 12-27）；球已经在缝里就不挡缝（不然卡在里面来回弹）
    let rects = this.ballRects(n, mx, mz);
    const base = this.blockers(0.34, n.slot.id);
    if (rects.slice(base.length + 1 + POSTS.length).some((q) => r.x > q.x0 && r.x < q.x1 && r.z > q.z0 && r.z < q.z1)) rects = base;
    // 传球时球滚到助手身边：算接住（停在脚边），不当墙弹回去（测试员皮球第 11 轮：孩子朝助手踢，弹回 2.4 停到宝箱后面）
    const catching = !!this.ballPlay?.catching && !r.byPet;
    // 助手：在屋里站着的话它也挡球（碰到弹回来，它会“哎哟”一下）
    const pet = this.pet?.inRoom ? this.pet.where() : null;
    // 助手刚踢出去的球还挨着它：离开 0.9 以前不算撞
    if (r.skipPet && (!pet || Math.hypot(r.x - pet.x, r.z - pet.z) > 0.9)) r.skipPet = false;
    const hitsPet = (x: number, z: number) => !!pet && !r.skipPet && Math.hypot(x - pet.x, z - pet.z) < 0.7;
    // 助手进屋站的地方也当挡板（和 clampPos 的“空出来”一样），停下时不会被推走
    const hw = (odd ? s.d : s.w) / 2 + 0.05;
    const hd = (odd ? s.w : s.d) / 2 + 0.05;
    const spot = (x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x - ROOM_SPOT.x) - hw), Math.max(0, Math.abs(z - ROOM_SPOT.z) - hd)) < 0.75;
    const free = (x: number, z: number) => Math.abs(x) <= mx && Math.abs(z) <= mz && !rects.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1) && !hitsPet(x, z) && !spot(x, z) && !hitsPost(x, z, hw, hd);
    // 分几小步走，快的时候也不穿过家具
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const h = dt / steps;
      const nx = r.x + r.vx * h;
      const nz = r.z + r.vz * h;
      // 孩子点的球陷在挡板里（停在家具边的避让圈里）：先让它照 kickOut 挑的方向出来，出来了再按挡板弹（不然四面都“撞”、原地颠：测试员方案 C 第 12 轮）
      if (r.escape) {
        if (free(r.x, r.z)) r.escape = false;
        else if (!hitsPet(nx, nz) && Math.abs(nx) <= mx && Math.abs(nz) <= mz) {
          r.x = nx;
          r.z = nz;
          if (r.probe) r.probe.s += 'E';
          continue;
        }
      }
      // 孩子踢的球撞上正在走、还没站好的助手：不停死，往它外侧弹回 0.3 倍速（滚 0.2～0.5 停），撞上时 < 1 就停在脚边；
      // 助手缩一下再去停球传回（产品 PRODUCT 189 行）。闲着溜达的被撞上也一样陪着玩（12-29 定 A），在演别的照老样子弹开“哎哟”
      // 迎面对走时助手这一帧先迈了一步，球现在的位置已经在它圈里：只要还在往它身上滚就算撞上（测试员 382d762 B5：0.718 → 下一帧当撞墙弹回）
      // 先于下面“哎哟”那段判（测试员 5d9f66a：同一小步两段都成立，又说“踩到我的脚啦”又缩一下）；它正迎上去接球（catching）的照接
      if (!r.byPet && pet && !catching && !r.walkHit && hitsPet(nx, nz) && r.vx * (pet.x - r.x) + r.vz * (pet.z - r.z) > 0 && this.pet!.walking) {
        r.walkHit = true;
        const bp = this.ballPlayer();
        const p0 = this.pet!;
        const busy = p0.held || p0.flying || p0.following || this.napping || (!!this.knockShow?.active && !this.knockShow.walking);
        const idle = bp.active ? null : this.ev.onBallAtPet?.(busy) ?? null;
        if (idle && this.knockShow?.walking) this.knockShow.stop('other');
        if (bp.bumpWalk(idle)) {
          const el = Math.hypot(r.x - pet.x, r.z - pet.z) || 1;
          let ex = (r.x - pet.x) / el;
          let ez = (r.z - pet.z) / el;
          const sp = Math.hypot(r.vx, r.vz);
          let vo = sp < 1 ? 0 : Math.min(0.8, Math.max(0.32, sp * 0.3));
          // 外侧滚不出 0.5 就往两边偏着找（±35°、±70°），都不行就停在脚边：弹到沙发边要先拉出来，撞上到踢回用了 6.6 s（测试员 382d762 slot 第 3 下，线 ≤ 1.2 s）
          if (vo > 0) {
            const need = (vo / 1.6) + 0.05;
            let ok = false;
            for (const a of [0, 0.6, -0.6, 1.2, -1.2]) {
              const c = Math.cos(a);
              const sn = Math.sin(a);
              const dx = ex * c - ez * sn;
              const dz = ex * sn + ez * c;
              if (freeAlong({ x: r.x, z: r.z }, dx, dz, rects, Math.min(mx, mz), 0.05, 1.5) >= need) {
                ex = dx;
                ez = dz;
                ok = true;
                break;
              }
            }
            if (!ok) vo = 0;
          }
          r.vx = ex * vo;
          r.vz = ez * vo;
          r.bumped = true;
          // 从它身体圈边上往外滚：离开 0.9 以前不再算撞（不然下一小步又判撞、来回弹）
          r.skipPet = true;
          if (r.probe) r.probe.s += 'W';
          break;
        }
      }
      // 玩皮球时撞到它不“哎哟”
      // 兜里替孩子挑的方向滚着，它走过来挡在路上：不说踩到脚那组（测试员 3bf64cc slot：0.76 s 后冒“脚底板最怕痒了”盖掉“球卡住啦”）
      if (!r.bumped && !r.quiet && !this.ballPlay?.active && hitsPet(nx, nz) && !hitsPet(r.x, r.z) && Math.hypot(r.vx, r.vz) > 1) {
        r.bumped = true;
        this.ev.onPet?.({ type: 'poke', part: 'foot' });
      }
      // 接球：按迎上去那只脚离球多远停（缝 −0.03～+0.08 取 +0.02），不按离它身子中心固定 0.7（测试员 3bf64cc：快球停早 +0.122、慢球压进脚里 −0.084）；
      // 脚够不着的（球从另一侧来）照身子圈 0.45 停
      if (catching && pet && !r.skipPet) {
        const dn = Math.hypot(nx - pet.x, nz - pet.z);
        if (dn < 0.9) {
          const g1 = this.pet!.footGap(this._gapV.set(nx, 0.32, nz), 0.32);
          if (dn < 0.45 || (g1 !== null && g1 <= 0.02)) {
            const g0 = this.pet!.footGap(this._gapV.set(r.x, 0.32, r.z), 0.32);
            const f = dn >= 0.45 && g0 !== null && g1 !== null && g0 > g1 ? THREE.MathUtils.clamp((g0 - 0.02) / (g0 - g1), 0, 1) : 0;
            r.x += (nx - r.x) * f;
            r.z += (nz - r.z) * f;
            r.vx = r.vz = 0;
            if (r.probe) r.probe.s += 'C';
            break;
          }
          if (dn < 0.7) {
            r.x = nx;
            r.z = nz;
            continue;
          }
        }
      }
      const br = free(nx, nz) ? 'F' : free(r.x, nz) ? 'X' : free(nx, r.z) ? 'Z' : 'B';
      if (r.probe) r.probe.s += br;
      if (br === 'F') {
        r.x = nx;
        r.z = nz;
      } else if (br === 'X') {
        r.vx = -r.vx * 0.7;
        r.z = nz;
      } else if (br === 'Z') {
        r.vz = -r.vz * 0.7;
        r.x = nx;
      } else {
        r.vx = -r.vx * 0.7;
        r.vz = -r.vz * 0.7;
      }
    }
    // 弹：重力、落地弹起来一点点
    r.vy -= 18 * dt;
    r.y += r.vy * dt;
    if (r.y <= 0) {
      r.y = 0;
      r.vy = Math.abs(r.vy) > 1.2 ? -r.vy * 0.5 : 0;
    }
    // 地上滚的时候慢慢停下
    const k = Math.max(0, 1 - (r.y > 0 ? 0.3 : 1.6) * dt);
    r.vx *= k;
    r.vz *= k;
    if (r.probe) {
      if (import.meta.env.DEV) this.ballPlay?.note(`roll:${r.probe.f} ${r.probe.s} v${r.vx.toFixed(2)},${r.vz.toFixed(2)}${catching ? '/catch' : ''}${r.escape ? '/esc' : ''}`);
      r.probe.s = '';
      if (++r.probe.f >= 3) r.probe = undefined;
    }
    const speed = Math.hypot(r.vx, r.vz);
    n.obj.position.set(r.x, r.y, r.z);
    const pivot = n.obj.userData.pivot as THREE.Object3D | undefined;
    if (pivot && speed > 0.001) {
      // 往前滚：绕着和速度垂直的水平轴转（支点的父物体转过方向，先把轴换到它的坐标里）
      const axis = new THREE.Vector3(r.vz, 0, -r.vx).normalize().applyQuaternion(n.obj.quaternion.clone().invert());
      pivot.rotateOnWorldAxis(axis, (speed * dt) / 0.32);
    }
    if (n.tag) n.tag.visible = false;
    if (speed < 0.12 && r.y === 0 && r.vy === 0) {
      this.roll = null;
      // 存的和摆的一样：按 clampPos 收一次（助手站的地方要空着）
      const pos = this.clampPos(n, new THREE.Vector3(r.x, 0, r.z));
      this.place(n, pos);
      // 助手踢的不记位置（PRODUCT 12-22：尊重孩子摆的位置），下次进屋还在孩子放的地方
      if (r.byPet) return;
      if (this.layout) this.layout.pos = { ...this.layout.pos, [n.slot.id]: pos };
      this.layoutChanged();
      this.ev.onMoved?.(n.slot.id, pos);
    }
  }

  /** 被碰到的家具晃一晃再停（一秒多），晃的时候不改存下来的位置 */
  private stepWobbles(dt: number) {
    this.wobbles = this.wobbles.filter((w) => {
      w.t += dt;
      const n = w.n;
      if (this.moving?.n === n || this.nodes.get(n.slot.id) !== n) return false;
      const done = w.t > 1.3;
      const a = done ? 0 : Math.sin(w.t * 22) * 0.07 * (1 - w.t / 1.3);
      const base = n.slot.place === 'wall' ? (n.slot.wall === 'left' ? Math.PI / 2 : 0) : ((n.slot.rot ?? 0) * Math.PI) / 2;
      n.obj.rotation.set(0, base, 0);
      // 挂墙的左右摆，地上的前后晃
      if (n.slot.place === 'wall') n.obj.rotation.z = a;
      else n.obj.rotateX(a);
      return !done;
    });
  }

  // ---------------------------------------------------------------- 灯光
  private applyLight() {
    this.markShadow();
    if (this.warmed) this.warmSoon();
    const mode = this.layout?.light ?? 'day';
    const T = TARGET;
    if (mode === 'day') {
      this.hemi.color.set(0xfff1dc);
      this.hemi.groundColor.set(0xc99a6a);
      this.hemi.intensity = 1.1;
      this.sun.color.set(0xffe2b4);
      this.sun.intensity = 1.8;
      this.sun.position.set(T.x + 6, 16, T.z + 10);
    } else if (mode === 'dusk') {
      this.hemi.color.set(0xffd2a8);
      this.hemi.groundColor.set(0xa47a5a);
      this.hemi.intensity = 0.9;
      this.sun.color.set(0xff9a5a);
      this.sun.intensity = 1.5;
      this.sun.position.set(T.x + 14, 7, T.z + 4);
    } else {
      this.hemi.color.set(0x7a86c9);
      this.hemi.groundColor.set(0x2c2a44);
      this.hemi.intensity = 0.55;
      this.sun.color.set(0x8fa2ff);
      this.sun.intensity = 0.35;
      this.sun.position.set(T.x + 4, 14, T.z + 10);
    }
    this.nodes.forEach((n) => {
      this.applyGlow(n);
      if (n.art) tintArtCard(n.obj, mode, !!n.slot.glow);
    });
    this.scene.environmentIntensity = mode === 'night' ? 0.12 : mode === 'dusk' ? 0.22 : 0.3;
    this.pet?.setLight(mode);
    // 房子窗户：傍晚、夜里亮（屋里开着灯）
    const glass = this.facade?.userData.glass as THREE.MeshStandardMaterial | undefined;
    const glow = mode === 'night' ? 0.9 : mode === 'dusk' ? 0.35 : 0;
    if (glass) glass.emissiveIntensity = glow;
    const glass2 = this.facade?.userData.glass2 as THREE.MeshStandardMaterial | undefined;
    if (glass2) glass2.emissiveIntensity = glow;
    // 助手小屋的窗户夜里亮
    this.petHouse?.traverse((o) => {
      if (o.userData.petWindow) ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = mode === 'night' ? 1 : 0;
    });
  }

  private applyGlow(n: Node) {
    if (!n.light || !n.slot.glow) return;
    const mode = this.layout?.light ?? 'day';
    // 落地灯灯罩傍晚、夜里自己发光（设计总监 12-21：墙上一片暖光，灯罩却像关着）
    n.obj.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!o.userData.shade || !m?.emissive) return;
      m.emissive.set('#ffd98a');
      m.emissiveIntensity = mode === 'night' ? 0.6 : mode === 'dusk' ? 0.3 : 0;
    });
    n.light.intensity = mode === 'night' ? n.slot.glow.intensity * 2.2 : mode === 'dusk' ? n.slot.glow.intensity * 0.8 : 0;
  }


  // ---------------------------------------------------------------- 进屋 / 出门
  /** 助手跟不跟着进出房子；改了马上生效（在屋里打开就进来，关掉就回院子） */
  setPetFollow(on: boolean) {
    this.petFollows = on;
    if (!this.pet) return;
    if (on && this.inside) this.pet.enterRoom();
    else if (!on) this.pet.leaveRoom();
  }
  get inside() {
    return this.openTarget === 1;
  }
  /** 打开 / 锁住换款式和挪家具 */
  setEditable(on: boolean) {
    this.editable = on;
    if (!on && this.moving) this.endMove({ clientX: 0, clientY: 0 }, true);
  }
  /** instant：不播动画，直接到位（从别的页面回来时还在屋里） */
  setInside(on: boolean, instant = false) {
    const t = on ? 1 : 0;
    if (t === this.openTarget) return;
    if (!on) this.lieShow?.stop('lost');
    // 点下去那一刻先出声（产品 12-29：要换场景、要等一会儿的地方按下就要有声音；架构师：放在 warmNow 之前，主线程卡着也响）
    if (on && !instant && this.fxOn) {
      unlockFx();
      sfxDoor();
      if (import.meta.env.DEV) console.warn('T:sfx-door', JSON.stringify({ t: Math.round(performance.now()) }));
    }
    if (on && !instant) this.warmNow();
    // 开发服务器：记下开门前有哪些着色器程序，开完门打 T:prog-diff 列出新编的（测试 12-25：warm 后开门还多 12 个，要找出是哪些）
    if (import.meta.env.DEV) {
      this.progBefore = new Set(this.progNames());
      if (on) {
        this.devEnterT = performance.now();
        this.devSeen = this.devVisible();
      }
    }
    this.openTarget = t;
    // 出屋 / 进屋：助手踢走的球回到孩子放的地方（不记位置的那种）
    if (!this.roll) {
      // 门关着时屋里的插画家具是藏着的（ballNode 只认看得见的）：门先摆到全开再找球、查够不够得着，查完摆回去，不画出来
      // （测试员方案 C 第 10 轮：从屋外进屋拿到的球是 null，挪球和“回到孩子放的地方”整段都没跑）
      const saved = this.open;
      this.open = 1;
      this.applyOpen();
      this.scene.updateMatrixWorld();
      try {
        const b = this.ballNode();
        if (b) {
          let p = this.posOf(b.slot);
          // 存档里球在家具和墙的窄缝里：挪到缝口外面（产品 12-27）
          const o = this.outOfGap(b, p);
          if (o) p = { ...p, x: o.x, z: o.z };
          const q = on ? this.ballReachSpot(b, p) : null;
          if (q) p = { ...p, x: q.x, z: q.z };
          if (Math.hypot(b.obj.position.x - p.x, b.obj.position.z - p.z) > 0.01) this.place(b, p);
        } else if (on) this.enterNote = 'enter:no-ball';
      } finally {
        this.open = saved;
        this.applyOpen();
        this.scene.updateMatrixWorld();
      }
    }
    // 助手跟着进出（可以在助手菜单里关掉）
    if (this.petFollows && this.pet) {
      // 还在睡：2 秒后自己醒、喊一句再跟进屋（产品：睡着不挡孩子做任何事）
      if (on && this.napShow?.enter(() => this.openTarget === 1 && this.pet?.enterRoom())) {
        /* 等它醒 */
      } else if (on) this.pet.enterRoom();
      else {
        this.napShow?.stop();
        this.pet.leaveRoom();
      }
    }
    if (this.reduced || instant) {
      this.open = t;
      this.applyOpen();
    }
    // 每次进屋重新算“上次躺在哪”（产品 01-01：同一次进屋第 2 次躺换个地方）
    this.lastLie = null;
    this.ev.onInside?.(on);
  }
  /** 这次进屋上次躺的地方（第 2 次躺离它 ≥ 1 单位，找不到才躺回附近） */
  private lastLie: { x: number; z: number } | null = null;
  /** 按 open 摆好外墙和屋顶：墙往下沉进地里，屋顶往上飘、变淡；全打开了就藏起来（也不挡点击） */
  private applyOpen() {
    const f = this.facade;
    if (!f) return;
    const k = this.open;
    const e = k * k * (3 - 2 * k);
    (f.userData.walls as THREE.Group).position.y = -e * 6.2;
    const roof = f.userData.roof as THREE.Group;
    roof.position.y = e * 7;
    roof.rotation.z = e * 0.12;
    for (const m of f.userData.roofMats as THREE.MeshStandardMaterial[]) {
      m.opacity = 1 - e;
      m.depthWrite = e < 0.5;
    }
    f.visible = k < 0.999;
    const shut = k < 0.02;
    if (shut !== this.artShut) {
      this.artShut = shut;
      for (const n of this.nodes.values()) if (n.art && n.slot.place === 'floor') n.obj.visible = !shut;
    }
    // 影子不会跟着变淡：开始打开就不再投影（不然墙和屋顶飘走时地上还有一大块黑影）
    const shadow = e < 0.3;
    if (shadow !== this.facadeShadow) {
      this.markShadow();
      this.facadeShadow = shadow;
      f.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = shadow;
      });
    }
    // 剖开时的两片斜屋檐：关着门时藏起来，免得戳出四坡屋顶
    for (const o of (this.house?.userData.slopes as THREE.Object3D[] | undefined) ?? []) o.visible = k > 0.6;
    this.look.lerpVectors(TARGET, INSIDE_TARGET, e);
    this.zoomBase = 1 + (INSIDE_ZOOM - 1) * e;
    this.pitch = PITCH_OUT + (PITCH_IN - PITCH_OUT) * e;
  }

  select(p: Pick | null, at?: At) {
    this.selected = p;
    this.updateRing();
    this.ev.onSelect?.(p, at);
  }

  private updateRing() {
    const p = this.selected;
    const n = p?.kind === 'slot' ? this.nodes.get(p.id) : null;
    if (!n) {
      this.ring.visible = false;
      return;
    }
    const s = n.slot;
    this.ring.visible = true;
    if (s.place === 'wall') {
      this.ring.scale.setScalar(Math.max(s.w, s.h ?? 1) * 0.55);
      if (s.wall === 'left') {
        this.ring.position.set(-HALF + 0.05, n.obj.position.y, n.obj.position.z);
        this.ring.rotation.set(0, Math.PI / 2, 0);
      } else {
        this.ring.position.set(n.obj.position.x, n.obj.position.y, -HALF + 0.05);
        this.ring.rotation.set(0, 0, 0);
      }
    } else {
      const odd = (s.rot ?? 0) % 2 === 1;
      this.ring.scale.setScalar(Math.max(odd ? s.d : s.w, odd ? s.w : s.d) * 0.55 + 0.1);
      this.ring.position.set(n.obj.position.x, 0.03, n.obj.position.z);
      this.ring.rotation.set(-Math.PI / 2, 0, 0);
    }
  }

  // ---------------------------------------------------------------- 镜头：房子和院子铺满屏幕
  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    const aspect = w / h;
    // 房子 + 院子在屏幕上大约 22 宽、17 高（墙角最高，院子前角最低，所以中心往上挪一点）：
    // 哪边紧按哪边算；地面铺得很大，四周不会露底
    // 左边屋檐伸得最远（屏幕上约 -12.9），院子右后角约 +10.8：水平中心往左挪 1、半宽至少 12.2
    const view = Math.max(9, 12.2 / aspect);
    const up = 1.2;
    const left = -1;
    this.camera.left = -view * aspect + left;
    this.camera.right = view * aspect + left;
    this.camera.top = view + up;
    this.camera.bottom = -view + up;
    this.camera.updateProjectionMatrix();
  }

  private placeCamera() {
    const r = 40;
    const pitch = this.pitch;
    let T = this.look;
    // 测试拍走路小片：镜头跟着助手、拉近（testZoom）
    if (this.testZoomK && this.pet) {
      const w = this.testZoomAt ?? this.pet.where();
      T = this._zoomT.set(w.x, this.look.y, w.z);
    }
    this.camera.position.set(T.x + Math.sin(this.yaw) * Math.cos(pitch) * r, T.y + Math.sin(pitch) * r, T.z + Math.cos(this.yaw) * Math.cos(pitch) * r);
    this.camera.lookAt(T);
    this.amb.setView(this.yaw, pitch);
    this.camera.zoom = this.zoomBase * (this.testZoomK || 1);
    this.camera.updateProjectionMatrix();
  }
  private testZoomK = 0;
  private testZoomAt: { x: number; z: number } | null = null;
  private _zoomT = new THREE.Vector3();
  /**
   * 测试用（逐帧拍走路小片）：放大 k 倍；给了 (x, z) 镜头固定对着那里（设计总监 c5：跟着走地面会动，看不出脚滑不滑），
   * 不给就跟着助手；null 恢复
   */
  testZoom(k: number | null, x?: number, z?: number) {
    this.testZoomK = k ?? 0;
    this.testZoomAt = k && typeof x === 'number' && typeof z === 'number' ? { x, z } : null;
    this.markShadow();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    if (document.hidden) return;
    const t = this.clock.getElapsedTime();
    const dt = Math.min(0.1, t - this.last);
    this.last = t;
    this.frame(t, dt);
  };

  /**
   * 一帧：真实循环和计量连跑（devRun，ARCH 5.1）都走这里。draw=false 只跑 JS 不画图。
   * 打点只在开发服务器上、prof.on 时（生产构建整段折掉）
   */
  frame(t: number, dt: number, draw = true, after?: () => void) {
    // 一帧一个号：ballSeen / blockers / ballRects 按帧缓存（架构师 12-28 改法 B）
    this.frameNo++;
    const D = import.meta.env.DEV && prof.on;
    let m = D ? performance.now() : 0;
    // 这一帧有东西在动（开门、晃、滚、挪家具、助手在走 / 被拖 / 飞）：阴影每帧画；不然 3 帧画 1 次（站着的小动作、钟、转的东西）
    const live = this.open !== this.openTarget || this.wobbles.length > 0 || !!this.roll || !!this.moving || !!this.pet?.busy;
    if (this.shadowMode === 'frozen') this.renderer.shadowMap.needsUpdate = false;
    else if (this.shadowMode === 'every' || live || this.shadowDirty || ++this.shadowTick >= 3) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
      this.shadowTick = 0;
    }
    // 阴影那一遍还没画（warmShadow 在这一帧正常画之前做，会编阴影深度程序）：门先不动，等它画完下一帧再开——
    // 卡顿落在点门那一下，不在开门动画里（测试员 r4：刚打开就进，开门第一帧又卡 1.2～1.4 s，新编 3 个 MeshDepthMaterial）
    if (this.open !== this.openTarget && !this.shadowWarm) {
      this.open += Math.sign(this.openTarget - this.open) * Math.min(Math.abs(this.openTarget - this.open), dt * 0.9);
      this.applyOpen();
    }
    // 家具的名字牌：进屋了才显示
    const tags = this.open > 0.95;
    this.placeCamera();
    this.nodes.forEach((n) => {
      if (n.art) this.updateArt(n);
      n.obj.children.forEach((c) => {
        if (c.userData.clockHand) c.rotation.z = -clockAngle(c.userData.clockHand);
        if (c.userData.bob !== undefined) c.position.y = 1.44 + (c.userData.bob % 2) * 0.1 + (this.reduced ? 0 : Math.sin(t * 2 + c.userData.bob) * 0.05);
      });
      n.obj.traverse((c) => {
        if (c.userData.spin) c.rotation.y = t * 0.6;
      });
      if (n.tag) {
        n.tag.visible = tags;
        // 插画家具：镜头进屋往下转时图的最高点跟着变，名字牌跟着走
        const artTop = n.art ? (n.obj.userData.artTop as THREE.Vector3 | undefined) : undefined;
        if (artTop) n.tag.position.copy(artTop);
        else if (n.tagWall) this.placeWallTag(n);
        const base = n.tag.userData.base as THREE.Vector2;
        const k = this.hoverTag === n.slot.id ? 1.15 : 1;
        n.tag.scale.set(base.x * k, base.y * k, 1);
        n.tag.center.set(0.5, 0.5 + Math.sin(t * 2 + n.obj.position.x) * 0.06);
      }
    });
    if (D) m = prof.lap('camNodes', m);
    if (this.pet) this.pet.update(dt, this.camera);
    // 三种互动各自多久（套在 pet 里：测试员 / 架构师 默认打开前帧耗时一轮，开始玩球那一帧 pet ≤ 4 ms、path ≤ 2 ms、射线 ≤ 32）
    let mi = D ? performance.now() : 0;
    this.knockShow?.update(dt);
    if (D) mi = prof.lap('knockUpd', mi);
    this.ballPlay?.update(dt);
    this.stepBallHint(dt);
    if (D) mi = prof.lap('ballUpd', mi);
    this.napShow?.update(dt);
    this.lieShow?.update(dt);
    this.stepFx(dt);
    if (D) prof.lap('napUpd', mi);
    if (D) m = prof.lap('pet', m);
    if (this.wobbles.length) this.stepWobbles(dt);
    if (this.roll) this.stepRoll(dt);
    if (D) m = prof.lap('move', m);
    // 雪别落在助手脸上：告诉飘落层助手在哪（y 从院子地面算）
    if (this.pet) {
      const h = this.pet.headWorld();
      this.amb.setPet({ x: h.x, z: h.z, y: h.y - 2.4 - GROUND });
    } else this.amb.setPet(null);
    // 萤火虫在助手那块淡掉：只在有萤火虫时量助手在屏幕上的包围盒
    if (this.amb.hasFlies) this.amb.setShield(this.petShield(), this.toCanvas);
    if (D) m = prof.lap('petShield', m);
    this.amb.update(dt, t);
    if (this.ring.visible) (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.6 + Math.sin(t * 5) * 0.3;
    if (D) m = prof.lap('amb', m);
    this.sortPet();
    if (D) m = prof.lap(this.pet?.artParts ? 'sortPet' : 'sortPlush', m);
    this.checkSettle(t);
    if (D) m = prof.lap('checkSettle', m);
    if (draw) {
      // 只在真画图的帧数阴影（测试 12-25：draw:false 时 three 不清 needsUpdate，按“这帧为 true”数会每帧都算）
      // compileAsync 建好的程序在第一次真用之前包上（画完再包就漏了这一帧）
      if (import.meta.env.DEV) this.progFirstWatch();
      if (this.shadowWarm) this.warmShadow();
      if (D && this.renderer.shadowMap.needsUpdate) prof.count('shadowDraw');
      this.renderer.render(this.scene, this.camera);
      this.primeTick();
      if (import.meta.env.DEV) this.progWatch();
      if (!this.warmed) {
        this.warmed = true;
        this.warmSoon(0);
      } else {
        // 程序数变了（贴图晚到换了 define、新加的东西）就再暖一遍：屋外画出来的是 0 盏点光源的版本，
        // 开门要的 2 盏版本没编（测试 12-25 35960df：warm 后开门还新编 3 个，只差点光源盏数）。
        // 暖完那遍会再加几个，下一帧再触发一次，什么也不缺就不会再变
        const n = this.renderer.info.programs?.length ?? 0;
        if (n !== this.progN) {
          this.progN = n;
          this.warmSoon(500);
        }
      }
      if (D) {
        m = prof.lap('render', m);
        const info = this.renderer.info;
        prof.val('calls', info.render.calls);
        prof.val('tris', info.render.triangles);
        prof.val('programs', info.programs?.length ?? 0);
      }
    }
    this.ev.onFrame?.();
    if (D) {
      // 这一帧点了几次射线、找了几次路 / 方向、建了几次挡板（val 留最大的一帧）
      const c = this.pc;
      prof.val('rays', c.rays);
      prof.val('seen', c.seen);
      prof.val('routes', c.route);
      prof.val('dirs', c.dirs);
      prof.val('rects', c.rects);
      c.rays = c.seen = c.route = c.dirs = c.rects = 0;
    }
    if (D) prof.lap('onFrame', m);
    after?.(); // 计量：等 GPU 画完（gpuSync）记在这一帧里
    if (D) prof.endFrame();
  }

  // ---------------------------------------------------------------- 手势
  private ndc(e: { clientX: number; clientY: number }) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  /** 点到了什么：家具的名字牌 / 家具 / 助手 / 墙 / 地板 / 房子 / 院子 */
  private hit(e: { clientX: number; clientY: number }): Hit | null {
    if (import.meta.env.DEV && prof.on) this.pc.rays++;
    this.ray.setFromCamera(this.ndc(e), this.camera);
    const tags = [...this.nodes.values()].filter((n) => n.tag?.visible).map((n) => n.tag!) as THREE.Object3D[];
    const tagHit = this.ray.intersectObjects(tags, false)[0];
    if (tagHit) for (const n of this.nodes.values()) if (n.tag === tagHit.object) return { pick: { kind: 'slot', id: n.slot.id }, point: tagHit.point };
    const objs: THREE.Object3D[] = [...[...this.nodes.values()].map((n) => n.obj), this.shell];
    if (this.pet && !this.pet.inside) objs.push(this.pet.group);
    if (this.house) objs.push(this.house);
    if (this.facade?.visible) objs.push(this.facade);
    if (this.petHouse) objs.push(this.petHouse);
    if (this.yard) objs.push(this.yard);
    const hits = this.ray.intersectObjects(objs, true);
    for (const h of hits) {
      const o = h.object;
      // 插画卡片：透明的地方不算点到
      if (o.userData.artCard && !artHit(o, h.uv)) continue;
      if (this.pet?.owns(o)) {
        // 藏起来的毛绒模型（插画在用时）、地上的影子不算点到
        if (!this.pet.hittable(o)) continue;
        return { pick: { kind: 'pet' }, point: h.point };
      }
      // 书桌上的便签“今日任务”
      if (o.userData.note && this.inside) return { pick: { kind: 'note' }, point: h.point };
      // 还在外面：点到房子（外墙、屋顶、地基、屋里露出来的东西）就是要进屋
      if (!this.inside && (o.userData.part === 'facade' || o.userData.part === 'house' || o.userData.part === 'wall' || o.userData.part === 'floor' || o.userData.slot)) return { pick: { kind: 'house' }, point: h.point, enter: true };
      const sid = o.userData.slot as string | undefined;
      if (sid) {
        // 平时地毯不挡上面的东西
        if (this.nodes.get(sid)?.slot.place === 'flat' && hits.some((x) => this.pet?.owns(x.object) || (x.object.userData.slot && this.nodes.get(x.object.userData.slot)?.slot.place !== 'flat'))) continue;
        return { pick: { kind: 'slot', id: sid }, point: h.point };
      }
      const part = o.userData.part as string | undefined;
      // 在屋里：点到院子里的东西（树、篱笆、花、助手的小屋）才出门；点到空草地不算（点家具没点准时别误出门）
      if (this.inside && (part === 'pethouse' || (part === 'yard' && !o.userData.ground))) return { pick: { kind: 'yard' }, point: h.point, exit: true };
      if (part === 'pethouse') return { pick: { kind: 'pet' }, point: h.point, house: true };
      if (part === 'wall' || part === 'floor' || part === 'house' || part === 'yard') return { pick: { kind: part }, point: h.point };
    }
    return null;
  }

  /** 指针落在外面地面上的哪一点 */
  private onGround(e: { clientX: number; clientY: number }) {
    this.ray.setFromCamera(this.ndc(e), this.camera);
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND), p) ? p : null;
  }

  private canvasXY(e: { clientX: number; clientY: number }) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onDown = (e: PointerEvent) => {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    // 第二根手指：不缩放（画面固定），只取消这次点击
    if (this.pointers.size === 2) {
      if (this.down) {
        clearTimeout(this.down.holdTimer);
        this.down.hit = null;
        this.down.moved = true;
      }
      return;
    }
    // 测试看的（开发服务器 prof.on）：孩子按下那一下的射线（测试员 2ea25e0：点球那下有 3.6～6.6 ms 不在 tOther / tKick 里）
    if (import.meta.env.DEV && prof.on) prof.val('noSphere', this.noSphere());
    const m0 = import.meta.env.DEV && prof.on ? performance.now() : 0;
    const hit = this.hit(e);
    if (m0) prof.lap('tDown', m0);
    const g = this.onGround(e);
    if (g) this.pet?.setFollowPoint(g.x, g.z);
    const d = { x: e.clientX, y: e.clientY, t: performance.now(), hit, moved: false, holdTimer: 0, rub: [] as number[], lastX: e.clientX };
    // 按住助手不动一小会儿 → 拎起来；飞在空中时一按就接住
    if (hit?.pick.kind === 'pet' && !hit.house && this.pet) {
      const take = () => {
        const r = this.pet?.grab();
        if (!r || !this.pet) return;
        const xy = this.canvasXY(e);
        this.pet.dragTo(this.pet.where().x, this.pet.where().z, xy.x, xy.y);
        this.trail = [];
        this.ev.onPet?.({ type: 'grab', caught: r === 'caught' });
      };
      if (this.pet.flying) take();
      else
        d.holdTimer = window.setTimeout(() => {
          if (this.down === d && !d.moved) take();
        }, 380);
    }
    // 在屋里按住一件家具不动一小会儿 → 拿起来：拖着走就是挪位置，不动就松手是换款式（开了锁才行）
    if (hit?.pick.kind === 'slot' && this.editable && this.inside && this.open > 0.95) {
      const n = this.nodes.get(hit.pick.id);
      if (n)
        d.holdTimer = window.setTimeout(() => {
          if (this.down === d && !d.moved && this.editable && this.inside && this.open > 0.95) this.startMove(n, e);
        }, 450);
    }
    // 在外面按住房子 → 换房子外观（点一下才是进屋；开了锁才行）
    if (hit?.enter && this.editable) {
      d.holdTimer = window.setTimeout(() => {
        if (this.down !== d || d.moved || !this.editable || this.inside) return;
        d.moved = true;
        this.ev.onStyleTap?.({ kind: 'house' }, { x: e.clientX, y: e.clientY });
      }, 500);
    }
    this.down = d;
    this.lastDownAt = performance.now();
  };

  private onMove = (e: PointerEvent) => {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = this.onGround(e);
    if (g) this.pet?.setFollowPoint(g.x, g.z);
    this.updateLook(e);
    const d = this.down;
    if (!d) {
      if (e.pointerType === 'mouse' && performance.now() - this.hoverAt > 50) {
        this.hoverAt = performance.now();
        const h = this.hit(e);
        const slot = h?.pick.kind === 'slot' ? this.nodes.get(h.pick.id)?.slot : null;
        this.hoverTag = slot?.feature ? slot.id : null;
        this.renderer.domElement.style.cursor = slot || h?.pick.kind === 'pet' || h?.enter || h?.exit ? 'pointer' : 'default';
        // 鼠标在助手身上来回摸
        if (h?.pick.kind === 'pet' && !h.house) this.rub(e.clientX);
      }
      return;
    }
    if (this.pointers.size === 2) return;
    if (this.moving) return this.moveTo(e);
    // 拎着助手
    if (this.pet?.held) {
      if (g) {
        const xy = this.canvasXY(e);
        this.pet.dragTo(g.x, g.z, xy.x, xy.y);
        const t = performance.now();
        this.trail = [...this.trail.filter((p) => t - p.t < 200), { x: g.x, z: g.z, sx: e.clientX, sy: e.clientY, t }];
      }
      return;
    }
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.hypot(dx, dy) > 8) {
      if (!d.moved) clearTimeout(d.holdTimer);
      d.moved = true;
    }
    if (!d.moved) return;
    // 手指在助手身上来回划 → 摸摸
    if (d.hit?.pick.kind === 'pet' && !d.hit.house) {
      this.rub(e.clientX);
      return;
    }
    // 画面不跟着手指转（3D 但视角固定）
  };

  /** 来回摸：方向变 3 次算摸了一下 */
  private rub(x: number) {
    const r = this.hoverRub;
    const now = performance.now();
    if (now - r.t > 900) {
      r.turns = 0;
      r.dir = 0;
    }
    r.t = now;
    const dx = x - r.x;
    if (Math.abs(dx) < 6) return;
    const dir = Math.sign(dx);
    if (r.dir && dir !== r.dir) r.turns++;
    r.dir = dir;
    r.x = x;
    if (r.turns >= 3) {
      r.turns = 0;
      this.ev.onPet?.({ type: 'pat' });
    }
  }

  private updateLook(e: PointerEvent) {
    if (!this.pet) return;
    const s = this.petScreen();
    if (!s) return;
    const xy = this.canvasXY(e);
    const r = this.renderer.domElement;
    this.pet.look = { x: Math.max(-1, Math.min(1, ((xy.x - s.x) / r.clientWidth) * 3)), y: Math.max(-1, Math.min(1, ((xy.y - s.y) / r.clientHeight) * 3)) };
  }

  private onUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    const d = this.down;
    if (this.pointers.size > 0) return;
    this.down = null;
    if (!d) return;
    clearTimeout(d.holdTimer);
    // 系统抢走了手势（从边上滑出、来通知）：拿起来没挪的放回去，不弹款式框（坐标常常是 0,0）
    if (this.moving) return this.endMove(e, e.type === 'pointercancel');
    if (this.pet?.held) {
      const t = performance.now();
      const recent = this.trail.filter((p) => t - p.t < 120);
      let vx = 0;
      let vz = 0;
      let fast = false;
      if (!this.reduced && recent.length >= 2) {
        const a = recent[0];
        const b = recent[recent.length - 1];
        const ms = Math.max(16, b.t - a.t);
        vx = ((b.x - a.x) / ms) * 1000;
        vz = ((b.z - a.z) / ms) * 1000;
        // 手指在屏幕上的速度（像素 / 毫秒），门槛和 frontadmin 一样
        fast = Math.hypot(b.sx - a.sx, b.sy - a.sy) / ms > 0.9;
      }
      this.trail = [];
      this.ev.onPet?.({ type: 'drop', fling: this.pet.drop(vx, vz, fast) === 'fling' });
      return;
    }
    if (d.moved) return;
    const hit = d.hit;
    const at = { x: e.clientX, y: e.clientY };
    {
      const m0 = import.meta.env.DEV && prof.on ? performance.now() : 0;
      if (!hit || hit.pick.kind !== 'pet') this.ev.onTapOther?.();
      if (m0) prof.lap('tOther', m0);
    }
    if (!hit) return;
    if (hit.enter) return this.setInside(true);
    if (hit.exit) return this.setInside(false);
    if (hit.pick.kind === 'note') return this.ev.onNote?.();
    if (hit.pick.kind === 'slot') {
      const n = this.nodes.get(hit.pick.id);
      // 有功能的进功能；开了锁：摆设弹出款式；锁着：皮球踢一脚，别的摆设晃一晃
      if (n?.slot.feature) this.ev.onPick?.(n.slot);
      else if (n && this.editable) this.ev.onStyleTap?.(hit.pick, at);
      else if (n && n.style === 'ball' && this.inside) {
        // 测试看的（开发服务器 prof.on）：孩子直接点球走这条（tapBallAt 只在气泡盖住球时走；测试员帧耗时第 5 轮：tKick 一次没记到）
        const m0 = import.meta.env.DEV && prof.on ? performance.now() : 0;
        this.kick(n, hit.point);
        if (m0) prof.lap('tKick', m0);
      } else if (n && this.inside && n.slot.place !== 'flat') this.wobble(n);
    } else if ((hit.pick.kind === 'wall' || hit.pick.kind === 'floor' || hit.pick.kind === 'house') && this.inside && this.editable) {
      // 屋里点墙 / 地板 / 房子边上：换墙纸、地板、外观
      this.ev.onStyleTap?.(hit.pick, at);
    } else if (hit.pick.kind === 'pet' && this.pet) {
      // 点小屋 = 叫它出来；点它：单击 / 双击戳一戳
      if (hit.house) {
        if (this.pet.inside) this.ev.onPet?.({ type: 'tap', part: 'head' });
        return;
      }
      const part = this.pet.partAt(hit.point.y);
      const now = performance.now();
      if (now - this.petTapAt < 320) {
        clearTimeout(this.petTapTimer);
        this.petTapAt = 0;
        this.ev.onPet?.({ type: 'poke', part });
      } else {
        this.petTapAt = now;
        this.petTapTimer = window.setTimeout(() => this.ev.onPet?.({ type: 'tap', part }), 320);
      }
    }
  };

  /** 滚轮不缩放：只拦住，免得页面跟着滚 */
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
  };

  // ---------------------------------------------------------------- 长按挪家具
  /** 手指落在这件家具能挪动的那个面上的哪一点：地上的在地板上，挂墙的在它那面墙上 */
  private planePoint(n: Node, e: { clientX: number; clientY: number }) {
    this.ray.setFromCamera(this.ndc(e), this.camera);
    const s = n.slot;
    const plane =
      s.place !== 'wall'
        ? new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
        : s.wall === 'left'
          ? new THREE.Plane(new THREE.Vector3(1, 0, 0), HALF)
          : new THREE.Plane(new THREE.Vector3(0, 0, 1), HALF);
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(plane, p) ? p : null;
  }

  /** 不出房间：地上的整件留在地板里，挂墙的留在墙面上 */
  private clampPos(n: Node, p: THREE.Vector3): Pos {
    const s = n.slot;
    const lim = (v: number, half: number) => Math.max(-HALF + half, Math.min(HALF - half, v));
    if (s.place === 'wall') {
      const h = s.h ?? 1;
      // 顶上让开木横梁、两头让开木柱（见 timber）
      const u = s.wall === 'left' ? lim(p.z, s.w / 2 + 0.45) : lim(p.x, s.w / 2 + 0.45);
      // 弧形木撑：离柱子 t 远的地方，弧的下沿在 (横梁底 - R) + √(R² - (R - t)²)（再让开木头的粗细）
      const d = Math.min(u - s.w / 2 - POST_LO, POST_HI - (u + s.w / 2));
      let yMax = TOP - BEAM_H - 0.08 - h / 2;
      if (d < BRACE_R) {
        const t = Math.max(0, d);
        yMax = Math.min(yMax, TOP - BEAM_H - BRACE_R + Math.sqrt(BRACE_R * BRACE_R - (BRACE_R - t) ** 2) - 0.16 - h / 2);
      }
      const y = Math.max(h / 2 + 0.4, Math.min(yMax, p.y));
      return s.wall === 'left' ? { x: s.x, z: u, y } : { x: u, z: s.z, y };
    }
    const odd = (s.rot ?? 0) % 2 === 1;
    const hw = (odd ? s.d : s.w) / 2 + 0.05;
    const hd = (odd ? s.w : s.d) / 2 + 0.05;
    let x = lim(p.x, hw);
    let z = lim(p.z, hd);
    // 助手进屋站的地方空出来（地毯这种平铺的可以垫在脚下）：压到了就往外推
    if (s.place === 'floor') {
      const keep = 0.75;
      const clear = (cx: number, cz: number) => Math.hypot(Math.max(0, Math.abs(cx - ROOM_SPOT.x) - hw), Math.max(0, Math.abs(cz - ROOM_SPOT.z) - hd)) >= keep - 0.001;
      if (!clear(x, z)) {
        // 上下左右四个方向推开，撞墙收回来以后还空着的里面挑挪得最少的
        const tries = [
          { x: ROOM_SPOT.x - hw - keep, z },
          { x: ROOM_SPOT.x + hw + keep, z },
          { x, z: ROOM_SPOT.z - hd - keep },
          { x, z: ROOM_SPOT.z + hd + keep },
        ]
          .map((c) => ({ x: lim(c.x, hw), z: lim(c.z, hd) }))
          .filter((c) => clear(c.x, c.z))
          .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
        if (tries[0]) ({ x, z } = tries[0]);
      }
      ({ x, z } = clearPosts(x, z, hw, hd));
    }
    return { x, z };
  }

  private startMove(n: Node, e: { clientX: number; clientY: number }) {
    const p = this.planePoint(n, e);
    if (!p) return;
    const now = this.posOf(n.slot);
    const base = new THREE.Vector3(now.x, now.y ?? n.slot.y ?? 0, now.z);
    if (n.slot.place !== 'wall') base.y = 0;
    this.moving = { n, off: base.sub(p), pos: now, from: now, sx: e.clientX, sy: e.clientY, dragged: false };
    if (this.down) this.down.moved = true; // 松手时不算点击
    this.place(n, now, 0.18);
    this.selected = { kind: 'slot', id: n.slot.id };
    this.updateRing();
    this.renderer.domElement.style.cursor = 'grabbing';
  }

  private moveTo(e: { clientX: number; clientY: number }) {
    const m = this.moving!;
    if (!m.dragged && Math.hypot(e.clientX - m.sx, e.clientY - m.sy) < 10) return;
    m.dragged = true;
    const p = this.planePoint(m.n, e);
    if (!p) return;
    m.pos = this.clampPos(m.n, p.add(m.off));
    this.place(m.n, m.pos, 0.18);
    this.updateRing();
  }

  private endMove(e: { clientX: number; clientY: number }, cancelled = false) {
    const m = this.moving!;
    this.moving = null;
    this.renderer.domElement.style.cursor = 'default';
    this.select(null);
    // 拿起来没挪就松手：放回原处，弹出它的款式（有功能的家具也能这样换样子）
    if (!m.dragged) {
      this.place(m.n, m.from);
      if (cancelled) return;
      this.ev.onStyleTap?.({ kind: 'slot', id: m.n.slot.id }, { x: e.clientX, y: e.clientY });
      return;
    }
    if (this.layout) this.layout.pos = { ...this.layout.pos, [m.n.slot.id]: m.pos };
    this.layoutChanged();
    this.place(m.n, m.pos);
    this.ev.onMoved?.(m.n.slot.id, m.pos);
  }

  // ---------------------------------------------------------------- 敲屏幕（第 2 块 ①，knock.ts）
  private knockShow: KnockShow | null = null;
  private knockAvoid: KnockRect[] = [];
  get knocking() {
    return !!this.knockShow?.active;
  }
  /**
   * 走到离镜头近的地方敲屏幕（设计总监 3.3 第 1 格：地板最靠近孩子的那一带、屏幕下半、离边 ≥ 16、不压名字牌和 hud）：
   * avoid 是 hud 的字和按钮（Room.vue 量），裂纹中心离它们 ≥ 半径 + 12。找不到地方就不演，返回 false
   */
  knock(avoid: KnockRect[], opts: KnockOpts) {
    const pet = this.pet;
    if (!pet || pet.busy || pet.inside || (pet.roomBound && !pet.inRoom) || this.moving) return false;
    // 进门、出门的动画还没走完不演
    if ((pet.inRoom && this.open < 0.95) || this.open !== this.openTarget) return false;
    // 测试看的（开发服务器 prof.on）：每页第一次敲屏幕开始那一下 9～12 ms，哪步贵（测试员帧耗时第 5 轮，架构师：先量不改）
    const PD = import.meta.env.DEV && prof.on;
    let m0 = PD ? performance.now() : 0;
    const to = this.knockSpot(avoid);
    if (PD) m0 = prof.lap('qSpot', m0);
    if (!to) return false;
    // 换了形象 pet 会换：按现在的取
    const self = this;
    const fresh = !this.knockShow;
    this.knockShow ??= new KnockShow({
      get pet() {
        return self.pet;
      },
      toPage: (v) => this.toPage(v),
      petBox: () => this.petBox(),
      night: () => this.dyn.night,
      stage: () => this.host,
      // 雾不盖：名字牌、便签、hud 的字和按钮
      // 名字牌现量（不用按帧缓存的 stopScene：测试员 c9e 右边的雾离“单词宝箱”牌只有 9 px，放的时候拿到的牌框不是这一刻的）
      blocks: () => {
        const note = this.pet?.inRoom ? this.noteRect() : null;
        return [...(this.pet?.inRoom ? this.tagRects() : []), ...(note ? [note] : []), ...this.knockAvoid];
      },
    });
    this.knockAvoid = avoid;
    if (PD && fresh) m0 = prof.lap('qNew', m0);
    const ok = this.knockShow.start((arrive) => (pet.inRoom ? pet.roomWalk([to], arrive) : pet.yardWalk(to, arrive)), opts);
    if (PD) prof.lap('qWalk', m0);
    return ok;
  }
  /** 收掉正在演的敲屏幕（菜单打开、聊天、拖家具……）：裂纹 0.6 s 内淡掉 */
  stopKnock() {
    this.knockShow?.stop('other');
  }
  // ---------------------------------------------------------------- 自己玩皮球（第 2 块 ②，ball.ts）
  // ---------------------------------------------------------------- 睡懒觉（第 2 块 ③，nap.ts）
  private napShow: NapShow | null = null;
  /** 睡着或正在醒：点它不弹菜单 */
  get napping() {
    return !!this.napShow?.active;
  }
  /** 打开书屋那一刻在院子小屋门口的垫子上坐着睡（不在屋里才睡） */
  startNap(opts: NapOpts) {
    const pet = this.pet;
    if (!pet || pet.inRoom || this.inside || this.openTarget !== 0) return false;
    const self = this;
    this.napShow ??= new NapShow({
      get pet() {
        return self.pet;
      },
    });
    // 门口往院子这边一点（小屋门口的小垫子），看得见、不在小屋里
    return this.napShow.start({ x: PET_DOOR.x, z: PET_DOOR.z + 0.5 }, opts);
  }
  /** 点 / 戳 / 摸它：算一下；睡着或正在醒返回 true（不弹菜单） */
  napTap() {
    return !!this.napShow?.tap();
  }
  napHeld() {
    this.napShow?.held();
  }
  napInfo() {
    return this.napShow?.info() ?? null;
  }
  /** 测试用：缩短 8 s 重来 / 60 s 自己醒 / 进屋 2 s */
  get napTest() {
    return napTest;
  }
  // ---------------------------------------------------------------- 屋里躺一躺（lie.ts，产品 helper-talk-1231 A）
  private lieShow: LieShow | null = null;
  /** 躺着或正在躺下 / 起来：点它算叫它起来 */
  get lying() {
    return !!this.lieShow?.active;
  }
  /** 躺完已经站起来、还在转身 / 伸懒腰 */
  get lieStanding() {
    return !!this.lieShow?.standing;
  }
  /** 正躺平着（不在过渡里）：这时可以讲小知识 */
  get lyingFlat() {
    return !!this.lieShow?.lying;
  }
  /** 在屋里站着、没在走的时候原地躺下（useHelper 先让它走到地毯上） */
  startLie(opts: LieOpts) {
    const pet = this.pet;
    if (!pet || !pet.inRoom || pet.busy || !this.inside) return false;
    const self = this;
    this.lieShow ??= new LieShow({
      get pet() {
        return self.pet;
      },
    });
    const pick = this.lieSide();
    if (!pick) return false;
    const ok = this.lieShow.start(opts, pick.face, pick.side);
    if (ok) this.lastLie = pet.where();
    return ok;
  }
  /**
   * 横着躺往哪头（设计总监 15.7）：身子长轴顺着屏幕横向（朝向和镜头垂直），头朝离最近名字牌远的那头；
   * 躺下的身子离名字牌 ≥ 12 px、整只离屏幕四边 ≥ 16、头顶留得出一个气泡（约 100 px）。两头都不行就不躺
   */
  lieSide(spot?: { x: number; z: number }) {
    const pet = this.pet;
    if (!pet) return null;
    const sc = this.stopScene();
    const { r, ppu, page, tags } = sc;
    // 床没有名字牌，也要算（测试员 c7i：c72d22e 没生效，头还是枕在床头上，床不在 furn 里）
    const furn = [...sc.furn, ...sc.decor];
    // 皮球当时在哪也算（设计总监 01-01 c8c：头边顶着个球看着挤，孩子点球会点到助手）；躺下以后球滚过来照“球冲过来”起身
    const ball = this.ballNode();
    if (ball) {
      const bb = new THREE.Box3().setFromObject(ball.obj);
      if (!bb.isEmpty()) {
        const q = { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity };
        const v = new THREE.Vector3();
        for (let i = 0; i < 8; i++) {
          const [x, y] = page(v.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z));
          q.l = Math.min(q.l, x);
          q.r = Math.max(q.r, x);
          q.t = Math.min(q.t, y);
          q.b = Math.max(q.b, y);
        }
        furn.push(q);
      }
    }
    const H = pet.height;
    const y0 = pet.group.position.y;
    const at = spot ?? pet.where();
    const CAMA = Math.PI / 4;
    const rects = this.blockers();
    let best: { face: number; side: number; d: number } | null = null;
    const why: string[] = [];
    for (const side of [1, -1]) {
      const face = CAMA + (side * Math.PI) / 2;
      // 后仰：头在朝向的背后、离脚约 0.85 H；躺着整只高约 0.5 H
      const hx = at.x - Math.sin(face) * 0.85 * H;
      const hz = at.z - Math.cos(face) * 0.85 * H;
      // 躺下去的地方是空地：头、腰两处不进家具、不出墙
      if (!this.roomFree(hx, hz, rects) || !this.roomFree((hx + at.x) / 2, (hz + at.z) / 2, rects)) {
        why.push(`${side}:floor`);
        continue;
      }
      const pts = [
        page(new THREE.Vector3(at.x, y0, at.z)),
        page(new THREE.Vector3(at.x, y0 + 0.4 * H, at.z)),
        page(new THREE.Vector3(hx, y0, hz)),
        page(new THREE.Vector3(hx, y0 + 0.55 * H, hz)),
      ];
      // 按真躺下的身子量过的边（测试员 c8b 11 次：原来 6 点 + 两边 0.2 H 时头那头多 +33 px、脚那头 +17～21 px，上边少 15～17 px、下边少 22～24 px；1 Hs = 125.5 px）：
      // 头那头留 0.23 H、脚那头收 0.03 H（脚那个点本身就比真身子往外约 8 px），上边再高 0.15 H、下边再往下 0.2 H，每边比量到的多 2～6 px
      // （测试员 c8c 更正：c8b 把头脚标反了，b03a2b6 头那头没包住 8～11 px、脚那头多 17～18 px）
      const u = H * ppu;
      const headLeft = pts[3][0] < pts[0][0];
      const xl = Math.min(...pts.map((p) => p[0]));
      const xr = Math.max(...pts.map((p) => p[0]));
      const body = {
        l: xl - (headLeft ? 0.23 : -0.03) * u,
        r: xr + (headLeft ? -0.03 : 0.23) * u,
        t: Math.min(...pts.map((p) => p[1])) - 0.15 * u,
        b: Math.max(...pts.map((p) => p[1])) + 0.2 * u,
      };
      if (body.l < r.left + 16 || body.r > r.right - 16 || body.t < r.top + 16 || body.b > r.bottom - 16) {
        why.push(`${side}:frame`);
        continue;
      }
      const g = { l: body.l - 12, r: body.r + 12, t: body.t - 12, b: body.b + 12 };
      if (tags.some((q) => g.l < q.r && g.r > q.l && g.t < q.b && g.b > q.t)) {
        why.push(`${side}:tag`);
        continue;
      }
      // 躺着的身子离家具卡片 ≥ 0.1 H（屏幕上，设计总监 15.7 final-b 下一版条：别挤着躺；原来只管叠住 ≤ 1 成——测试员 c7c 床卡片盖住 3530 px²、c7g 头枕在床头上叠 34%）
      const gap = 0.1 * H * ppu;
      if (furn.some((q) => body.l - gap < q.r && body.r + gap > q.l && body.t - gap < q.b && body.b + gap > q.t)) {
        why.push(`${side}:near`);
        continue;
      }
      const [px, py] = pts[3];
      if (py - 100 < r.top + 16) {
        why.push(`${side}:bubble`);
        continue;
      }
      const d = tags.length ? Math.min(...tags.map((q) => Math.hypot(px - (q.l + q.r) / 2, py - (q.t + q.b) / 2))) : 1e9;
      if (!best || d > best.d) best = { face, side, d };
    }
    this.lieWhy = best ? `side ${best.side}` : why.join(' ');
    return best;
  }
  /** 测试用：上一次挑躺哪头的结果（为什么两头都不行） */
  lieWhy = '';
  /** 助手站在地毯上（“地毯上晒晒太阳”那句只在地毯上说） */
  petOnRug() {
    const pet = this.pet;
    const rug = [...this.nodes.values()].find((n) => n.slot.place === 'flat' && n.obj.visible);
    if (!pet || !rug) return false;
    const p = this.posOf(rug.slot);
    const odd = (rug.slot.rot ?? 0) % 2 === 1;
    const hw = (odd ? rug.slot.d : rug.slot.w) / 2;
    const hd = (odd ? rug.slot.w : rug.slot.d) / 2;
    const at = pet.where();
    return Math.abs(at.x - p.x) <= hw && Math.abs(at.z - p.z) <= hd;
  }
  /** 点 / 戳 / 摸它：一下就起来；在躺返回 true */
  lieTap() {
    return !!this.lieShow?.tap();
  }
  lieStop(how: LieHow = 'lost') {
    this.lieShow?.stop(how);
  }
  lieInfo() {
    return this.lieShow?.info() ?? null;
  }
  /** 测试用：躺多久 */
  get lieTest() {
    return lieTest;
  }

  private ballPlay: BallPlay | null = null;
  get balling() {
    return !!this.ballPlay?.active;
  }
  /** 屋里摆着的皮球（玩具那一格是皮球、看得见） */
  private ballNode() {
    for (const n of this.nodes.values()) if (n.style === 'ball' && n.obj.visible) return n;
    return null;
  }
  get hasBall() {
    return !!this.ballNode();
  }
  /** 开始自己玩皮球：只在屋里、有皮球、助手站着、没在挪家具 */
  playBall(opts: BallOpts) {
    const pet = this.pet;
    if (!pet || !pet.inRoom || pet.busy || this.moving || this.roll || this.open < 0.95 || this.open !== this.openTarget || !this.ballNode()) return false;
    if (!(import.meta.env.DEV && prof.on)) return this.ballPlayer().start(opts);
    const m = performance.now();
    const ok = this.ballPlayer().start(opts);
    prof.lap('ballStart', m);
    return ok;
  }
  private ballPlayer() {
    const self = this;
    return (this.ballPlay ??= new BallPlay({
      get pet() {
        return self.pet;
      },
      // 球真在哪（滚着按滚的位置，停着按物体位置；助手踢过的不记位置，posOf 还是孩子放的地方）
      ball: () => {
        const n = this.ballNode();
        if (!n) return null;
        if (this.roll?.n === n) return { x: this.roll.x, z: this.roll.z };
        return { x: n.obj.position.x, z: n.obj.position.z };
      },
      rolling: () => !!this.roll,
      rollSpeed: () => (this.roll ? Math.hypot(this.roll.vx, this.roll.vz) : 0),
      ballVel: () => (this.roll && this.roll.n === this.ballNode() ? { x: this.roll.vx, z: this.roll.vz } : null),
      brake: (T) => {
        const r = this.roll;
        if (r && !r.brake) r.brake = { vx: r.vx, vz: r.vz, T: Math.max(0.05, T), t: 0 };
      },
      // 地上滚每秒少 1.6 倍速度：还能滚 v / 1.6；按屋子边收（撞墙会弹回来，估个大概）
      ballStop: () => {
        const n = this.ballNode();
        if (!n) return null;
        const r = this.roll;
        if (!r || r.n !== n) return { x: n.obj.position.x, z: n.obj.position.z };
        const m = HALF - 0.4;
        return { x: Math.max(-m, Math.min(m, r.x + r.vx * ROLL_K)), z: Math.max(-m, Math.min(m, r.z + r.vz * ROLL_K)) };
      },
      camDir: () => ({ x: Math.sin(this.yaw), z: Math.cos(this.yaw) }),
      // 踢的那只脚要往前伸多少（毛绒内部单位）才正好碰到球面：按右脚现在在哪、球在哪量（测试员皮球第 3 轮：站的地方每次不一样，固定伸 0.85 多数够不着）
      pull: (dx, dz, dist) => this.petPull(dx, dz, dist),
      rollFree: (from, dx, dz) => this.rollFree(from, dx, dz),
      kickReach: (dx, dz, up = 0, cap = Infinity) => {
        const pet = this.pet;
        const n = this.ballNode();
        if (!pet || !n) return null;
        // 从右脚站姿原位量（测试员皮球第 10 轮：从当时的脚量，迈小步的偏移后来收回去，5 脚伸进球 0.03～0.14）
        const f = pet.footHomeWorld();
        const s = pet.footScale();
        if (!f || !(s > 1e-4)) return null;
        const b = this.roll?.n === n ? { x: this.roll.x, z: this.roll.z } : { x: n.obj.position.x, z: n.obj.position.z };
        // 脚顺着“右脚 → 球”的方向伸（原来顺着踢的方向，偏了 31°，脚心离球面还差 0.14：测试员皮球第 7 轮）
        // 伸到脚尖碰球面：脚在地面附近，那个高度球的横截面比 0.32 小；再减掉脚尖比脚心往前的那段（测试员皮球第 8 轮：脚伸进球里 0.17～0.22）
        const fy = Math.max(0, Math.min(0.32, f.y + 0.05 + up * 0.3 * s));
        const rAt = Math.sqrt(Math.max(0, 0.32 * 0.32 - (0.32 - fy) ** 2));
        const gap = Math.hypot(b.x - f.x, b.z - f.z) - rAt - pet.toeLen();
        // 多伸 0.08：真碰到球那一帧就起滚（ball.ts 看 footGap），伸到了也不会差一点踢空
        // 拉球不多伸（脚底踩上就拉，多伸会踩进球里：测试员皮球第 13 轮，踩进 0.07～0.095）
        return { reach: Math.max(0, Math.min(1.5, cap / s, (gap + (up || Number.isFinite(cap) ? 0 : 0.08)) / s)), aim: Math.atan2(b.x - f.x, b.z - f.z) };
      },
      kick: (dx, dz, v, push) => {
        if (!(import.meta.env.DEV && prof.on)) return this.petKick(dx, dz, v, push);
        // 助手踢球那帧 pet 6.5～11.7 ms、计数都是 0（测试员 eed29cf）：单量 petKick（架构师 12-28）
        const m = performance.now();
        this.petKick(dx, dz, v, push);
        prof.lap('petKick', m);
      },
      outDir: (dx, dz) => {
        const n = this.ballNode();
        if (!n) return null;
        const o = this.kickOut(n, { x: n.obj.position.x, z: n.obj.position.z }, dx, dz);
        return o ? { dx: o.x, dz: o.z, k: o.k } : { dx, dz, k: 1 };
      },
      placeBall: (x, z) => {
        const n = this.ballNode();
        if (!n || this.roll) return;
        n.obj.position.x = x;
        n.obj.position.z = z;
      },
      footGap: () => {
        const n = this.ballNode();
        if (!this.pet || !n) return null;
        const b = this.roll?.n === n ? { x: this.roll.x, z: this.roll.z } : { x: n.obj.position.x, z: n.obj.position.z };
        return this.pet.footGap(new THREE.Vector3(b.x, 0.32, b.z), 0.32);
      },
      spotOk: (to, from) => this.ballSpotOk(to, from),
      spotRoute: (to, from, ballAt) => {
        if (!(import.meta.env.DEV && prof.on)) return this.ballRoute(to, from, ballAt);
        const m = performance.now();
        const r = this.ballRoute(to, from, ballAt);
        prof.val('path1', performance.now() - m);
        prof.lap('path', m);
        this.pc.route++;
        return r;
      },
      kickSeen: (from, d, mode) => this.dirSeen(from, d.dx, d.dz, d.free, mode),
      standOk: (to) => !!this.pet && this.roomFree(to.x, to.z, this.blockers(0.45, this.ballNode()?.slot.id ?? '')),
      nearOk: (p) => this.ballNearOk(p),
      kickDirs: (from, mode, look) => {
        // 同一帧同一点（量化到 0.01）同样问法只挑一次（测试员帧耗时第 4 轮：stuck 那一下 kickDirs 13～14 次，线 ≤ 4）；
        // 家具加删挪、换布置作废。给出去的是副本，调用的地方排序 / 筛也不碰缓存
        const key = `${this.frameNo}|${mode}|${look === false ? 0 : 1}|${Math.round(from.x * 100)},${Math.round(from.z * 100)}`;
        if (this.dirsFrame !== this.frameNo) {
          this.dirsFrame = this.frameNo;
          this.dirsMemo.clear();
        }
        const hit = this.dirsMemo.get(key);
        if (hit) return hit.slice();
        const D = import.meta.env.DEV && prof.on;
        const m = D ? performance.now() : 0;
        const r = this.kickDirs(from, mode, look);
        if (D) {
          prof.lap('kickDirs', m);
          this.pc.dirs++;
        }
        this.dirsMemo.set(key, r);
        return r.slice();
      },
      height: () => (this.pet ? this.pet.height * this.pet.group.scale.x : 1.9),
      ballPage: () => {
        const n = this.ballNode();
        if (!n) return null;
        const p = this.roll?.n === n ? { x: this.roll.x, z: this.roll.z } : { x: n.obj.position.x, z: n.obj.position.z };
        return this.toPage(new THREE.Vector3(p.x, 0.32, p.z));
      },
    }));
  }
  /**
   * 助手在屋里能从哪儿出发去球那里：进屋站的地方、屋子中间那一圈空地（它平时溜达会走到），在屋里再加上它现在的位置。
   * spotRoute 最多拐一个弯，只从一个点出发会把“得先走到别处再过去”的球也算成够不着（测试员方案 C 第 9 轮：进屋一次都没挪）
   */
  /**
   * 孩子点兜里的球：球现在助手够不着才找；16 个方向按离 (ux, uz) 的夹角从小到大，空地 ≥ 0.8、滚到的地方（空地减 0.2，最多 2.5）
   * 助手够得着的第一个；速度按滚到那儿给（地上滚每秒少 1.6 倍速度）。找不到返回 null
   */
  private pocketOut(n: Node, p: { x: number; z: number }, ux: number, uz: number) {
    const pet = this.pet;
    if (!pet?.inRoom || this.ballPlay?.active) return null;
    const PD = import.meta.env.DEV && prof.on;
    const m0 = PD ? performance.now() : 0;
    try {
      const play = this.ballPlayer();
      const froms = this.ballFroms();
      const ok = (q: { x: number; z: number }) => play.reach(q, pet.where()) || froms.some((f) => play.reach(q, f));
      if (ok(p)) return null;
      const rects = this.ballRects(n);
      const m = HALF - 0.4;
      const base = Math.atan2(uz, ux);
      const order = Array.from({ length: 16 }, (_, i) => base + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 8)).slice(0, 16);
      // 滚的路线离助手身子 < 0.75 的先不选：方向是替孩子挑的，不能挑到它身上（产品 12-29 定 A：测试员 465e57f slot 滚出来撞上它，“哎呀，踩到我的脚啦”）
      const w = pet.where();
      const toPet = (dx: number, dz: number, dist: number) => {
        const t = dx * (w.x - p.x) + dz * (w.z - p.z);
        return t > 0 && t < dist + 0.75 && Math.abs(dx * (w.z - p.z) - dz * (w.x - p.x)) < 0.75;
      };
      let hit: { x: number; z: number; v: number } | null = null;
      for (const a of order) {
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        const free = freeAlongChecked(p, dx, dz, rects, m, 0.05, 3);
        if (free < 0.8) continue;
        const dist = Math.min(2.5, free - 0.2);
        if (hit && toPet(dx, dz, dist)) continue;
        const q = { x: p.x + dx * dist, z: p.z + dz * dist };
        if (!ok(q)) continue;
        const o = { x: dx, z: dz, v: Math.max(1.2, dist * 1.6) };
        if (toPet(dx, dz, dist)) {
          hit = o;
          continue;
        }
        if (import.meta.env.DEV) this.ballPlayer().note(`kick:pocket>${dx.toFixed(2)},${dz.toFixed(2)}x${dist.toFixed(2)}`);
        return o;
      }
      if (hit) {
        if (import.meta.env.DEV) this.ballPlayer().note(`kick:pocket-pet>${hit.x.toFixed(2)},${hit.z.toFixed(2)}`);
        return hit;
      }
      if (import.meta.env.DEV) this.ballPlayer().note(`kick:pocket-none@${p.x.toFixed(2)},${p.z.toFixed(2)}`);
      return null;
    } finally {
      if (PD) prof.lap('kPocket', m0);
    }
  }
  /** 提醒孩子点哪个球：球一胀一缩 3 下（1.2 s），助手说“球卡住啦”时用（产品 12-29：不认字的孩子也知道去点哪个） */
  private ballHint: { n: Node; t: number; s: THREE.Vector3 } | null = null;
  hintBall() {
    const n = this.ballNode();
    if (!n) return;
    if (this.ballHint) this.ballHint.n.obj.scale.copy(this.ballHint.s);
    this.ballHint = { n, t: 0, s: n.obj.scale.clone() };
  }
  private stepBallHint(dt: number) {
    const h = this.ballHint;
    if (!h) return;
    h.t += dt;
    if (h.t >= 1.2 || h.n !== this.ballNode()) {
      h.n.obj.scale.copy(h.s);
      this.ballHint = null;
      return;
    }
    h.n.obj.scale.copy(h.s).multiplyScalar(1 + 0.12 * Math.abs(Math.sin((h.t * Math.PI) / 0.4)));
  }
  private _gapV = new THREE.Vector3();
  // ---------------------------------------------------------------- 小特效 v1（STYLE 15.6）
  private fx: RoomFx | null = null;
  /** 试玩开关只读一次（架构师：关着时每帧跑 playOn() 要读 URL 和存储） */
  private readonly fxOn = playOn();
  private fxBound: PetActor | null = null;
  private fxx() {
    if (!this.fx && this.fxOn) {
      this.fx = new RoomFx(this.scene, {
        ok: () => !this.gone && document.visibilityState === 'visible' && (this.ev.fxOk?.() ?? true),
        petH: () => this.pet?.worldH ?? 3,
        ppu: () => {
          const c = this.camera;
          const h = this.renderer.domElement.clientHeight || 1;
          return h / ((c.top - c.bottom) / c.zoom);
        },
        camAxes: () => {
          this.camera.updateMatrixWorld();
          const m = this.camera.matrixWorld;
          return { right: new THREE.Vector3().setFromMatrixColumn(m, 0).normalize(), up: new THREE.Vector3().setFromMatrixColumn(m, 1).normalize() };
        },
        light: () => ({ night: (this.layout?.light ?? 'day') === 'night', inside: this.inside }),
      });
    }
    return this.fx;
  }
  private stepFx(dt: number) {
    if (!this.fxOn) return;
    const fx = this.fxx();
    if (!fx) return;
    const pet = this.pet;
    if (pet && this.fxBound !== pet) {
      this.fxBound = pet;
      pet.onFx = (e) => {
        if (e === 'clap') return fx.clap(pet.headWorld());
        // 睡懒觉站起来小跳落地：小云朵（大号烟尘）
        fx.dust(pet.feetWorld(), e === 'wake', e === 'stop');
      };
    }
    if (!(this.ev.fxOk?.() ?? true)) fx.clear();
    fx.update(dt);
  }
  /** 踢中反光：碰球点在球朝脚（踢的反方向）那一侧 0.3、离地 0.3；慢球（滚 < 1 H）只出 1 颗 */
  private fxSpark(p: { x: number; z: number }, dx: number, dz: number, v: number) {
    const fx = this.fxx();
    if (!fx) return;
    const H = this.pet?.worldH ?? 3;
    fx.spark({ x: p.x - dx * 0.34, y: 0.3, z: p.z - dz * 0.34 }, dx, dz, v / 1.6 < H);
  }
  /** 说“哎呀”时的汗滴（敲屏幕糟了等；被球碰到缩一下不出） */
  fxSweat() {
    const fx = this.fxx();
    if (fx && this.pet) fx.sweat(this.pet.headWorld());
  }
  /** 望远镜镜片闪一下反光（今天在星辰学院点亮过新星，回书屋时只闪一次；设计总监 15.5.1 第 6 条）；在屋外看不见就不闪 */
  fxGlintTelescope() {
    const fx = this.fxx();
    const n = this.nodes.get('telescope');
    if (!fx || !n || !this.inside) return false;
    // 镜片玻璃的左上四分之一（插画 438 × 709 上镜片中心约 (75, 90) px；设计总监 12-29：原来在镜筒上方的空处，看不出是镜片）：
    // 按卡片网格自己的坐标算，卡片怎么转向镜头都跟着
    const card = n.obj.children.find((c) => c.userData.artCard) as THREE.Mesh | undefined;
    const def = n.obj.userData.art as { w: number; h: number; ppu: number } | undefined;
    if (!card || !def) return false;
    card.updateMatrixWorld();
    const at = (px: number, py: number) => card.localToWorld(new THREE.Vector3((px - def.w / 2) / def.ppu, (def.h / 2 - py) / def.ppu, 0.02));
    fx.lens(at(56, 66), at(88, 52));
    return true;
  }
  /** 测试看的：现在的特效 */
  fxDebug() {
    return this.fx?.debug() ?? null;
  }
  private ballFroms() {
    const rects = this.blockers();
    const out = [ROOM_SPOT, { x: 0, z: 0 }, { x: 1.5, z: 1.5 }, { x: -1.5, z: 1.5 }, { x: 1.5, z: -1.5 }, { x: -1.5, z: -1.5 }]
      .map((q) => ({ x: q.x, z: q.z }))
      .filter((q) => this.roomFree(q.x, q.z, rects));
    if (this.pet?.inRoom) out.unshift(this.pet.where());
    return out;
  }
  /**
   * 助手现在够不够得着球自己玩（玩球前查原因，PROJECT 第 26 节）：ok 从它现在的地方就行；far 得先走到别处（不说卡住）；
   * stuck 从哪儿都够不着（说“球卡住啦”，diag 记一笔）
   */
  ballReachable(): 'ok' | 'far' | 'stuck' {
    const n = this.ballNode();
    const pet = this.pet;
    if (!n || !pet || !pet.inRoom || this.roll || this.ballPlay?.active) return 'ok';
    const at = { x: n.obj.position.x, z: n.obj.position.z };
    const play = this.ballPlayer();
    if (play.reach(at, pet.where())) return 'ok';
    if (this.ballFroms().some((f) => play.reach(at, f))) return 'far';
    if (import.meta.env.DEV) play.note(`unreachable@${at.x.toFixed(2)},${at.z.toFixed(2)}`);
    return 'stuck';
  }
  /**
   * 进屋时球找不着了才挪（产品 12-29 定 C：孩子放好、踢停的东西不许趁孩子不在挪走；助手够不着它自己想办法拉出来，PRODUCT 185）：
   * 卡进家具里、出了屋子边（镜头外）才挪到最近一处够得着的空地（0.3 一圈往外找，不限远；都够不着就挪到最近的空地）；
   * 掉进缝里的在 outOfGap 先挪到缝口外。只是助手够不着、被家具挡着（孩子能转视角）的留在原处
   */
  private ballReachSpot(n: Node, p: { x: number; z: number }) {
    if (!this.pet) {
      this.enterNote = 'enter:no-pet';
      return null;
    }
    const play = this.ballPlayer();
    const froms = this.ballFroms();
    const ok = (q: { x: number; z: number }) => froms.some((f) => play.reach(q, f, 2));
    // 和玩球前一样看屏幕挡没挡：门先摆到全开（外墙、屋顶藏起来）查完摆回去，不画出来
    // （测试员方案 C 第 8 轮：进屋不看屏幕算够得着、不挪，真玩时看了又够不着）
    const saved = this.open;
    this.open = 1;
    this.applyOpen();
    this.scene.updateMatrixWorld();
    try {
      const rects = this.ballRects(n);
      const m = HALF - 0.4;
      const open = (x: number, z: number) => Math.abs(x) <= m && Math.abs(z) <= m && !rects.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1);
      if (open(p.x, p.z)) {
        if (import.meta.env.DEV) play.note(ok(p) ? 'enter:keep' : 'enter:keep/far');
        return null;
      }
      let near: { x: number; z: number } | null = null;
      for (let r = 0.3; r <= HALF * 2 + 0.01; r += 0.3)
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const q = { x: p.x + Math.sin(a) * r, z: p.z + Math.cos(a) * r };
          if (!open(q.x, q.z)) continue;
          near ??= q;
          if (ok(q)) {
            if (import.meta.env.DEV) play.note(`enter:move@${q.x.toFixed(2)},${q.z.toFixed(2)}`);
            return q;
          }
        }
      if (!import.meta.env.DEV) {
        /* 诊断只在开发服务器上记 */
      } else if (near) play.note(`enter:move-open@${near.x.toFixed(2)},${near.z.toFixed(2)}`);
      else play.note(`enter:none@${p.x.toFixed(2)},${p.z.toFixed(2)}/${froms.length}`);
      return near;
    } finally {
      this.open = saved;
      this.applyOpen();
      this.scene.updateMatrixWorld();
    }
  }
  /** 点在屏幕上的皮球上（助手的气泡盖在球上面时，气泡转过来调）：踢一脚，返回 true（测试员方案 C 第 8 轮：点球点到“球卡住啦”的气泡，开了菜单） */
  tapBallAt(clientX: number, clientY: number) {
    const n = this.ballNode();
    if (!n || !this.inside || this.editable || this.moving) return false;
    // 和点画面一样按射线找：点到的是皮球才踢（气泡是页面上的一层，射线不管它）
    // 测试看的（开发服务器 prof.on）：孩子点球那一下哪步贵（测试员帧耗时第 4 轮：有一下 9.8 ms，没有分项）
    const PD = import.meta.env.DEV && prof.on;
    let m0 = PD ? performance.now() : 0;
    const h = this.hit({ clientX, clientY });
    if (PD) m0 = prof.lap('tHit', m0);
    if (h?.pick.kind !== 'slot' || h.pick.id !== n.slot.id) return false;
    this.ev.onTapOther?.();
    if (PD) m0 = prof.lap('tOther', m0);
    this.kick(n, h.point);
    if (PD) prof.lap('tKick', m0);
    return true;
  }
  stopBall() {
    this.ballPlay?.stop('other');
  }
  ballInfo() {
    return this.ballPlay?.info() ?? (this.enterNote ? { diag: [this.enterNote] } : null);
  }
  /** 测试看的：进屋挪球那一下助手还没建好（没有 ballPlay 可记） */
  private enterNote = '';
  /** 助手踢一脚：贴地滚（不怎么弹），不记位置 */
  private petKick(dx: number, dz: number, v: number, push = 0) {
    const n = this.ballNode();
    if (!n || this.roll || this.moving) return;
    const k = Math.max(-0.1, Math.min(0.15, push));
    const p = { x: n.obj.position.x + dx * k, z: n.obj.position.z + dz * k };
    n.obj.position.x = p.x;
    n.obj.position.z = p.z;
    // 插画卡片（皮球是 ART.ball）不进支点、不转：平面卡片一转就侧过去看不见了（测试员皮球第 2 轮），只平移
    if (!n.art && !n.obj.userData.pivot) {
      const pivot = new THREE.Group();
      pivot.position.y = 0.32;
      [...n.obj.children].forEach((c) => {
        c.position.y -= 0.32;
        pivot.add(c);
      });
      pivot.userData.slot = n.slot.id;
      n.obj.add(pivot);
      n.obj.userData.pivot = pivot;
    }
    this.wobbles = this.wobbles.filter((w) => w.n !== n);
    // fresh：踢到的那一帧只给速度、球不挪（测试员皮球第 13 轮：同一帧就滚出 0.04～0.10，画面上脚和球之间空着一步）
    this.roll = { n, x: p.x, z: p.z, y: 0, vx: dx * v, vz: dz * v, vy: 1.2, bumped: false, byPet: true, skipPet: true, fresh: true };
    this.fxSpark(p, dx, dz, v);
  }
  /**
   * 走到踢球的站位：直着走过去不碰家具、离球 ≥ 0.6 就直着走；不行（站位在球那一边）就从球旁边绕一下：
   * 先走到球左 / 右 1.0 的点再走过去（测试员皮球第 11 轮：第二脚站位在球另一边，直着走离球 0.27，全判不行）
   */
  private ballRoute(to: { x: number; z: number }, start?: { x: number; z: number }, ballAt?: { x: number; z: number }) {
    if (this.ballSpotOk(to, start, ballAt)) return [to];
    const pet = this.pet;
    const n = this.ballNode();
    if (!pet || !n) return null;
    const rects = this.blockers(0.45, n.slot.id);
    if (!this.roomFree(to.x, to.z, rects)) return null;
    const from = start ?? pet.where();
    const b = ballAt ?? (this.roll?.n === n ? { x: this.roll.x, z: this.roll.z } : { x: n.obj.position.x, z: n.obj.position.z });
    const L = Math.hypot(to.x - from.x, to.z - from.z) || 1;
    const px = -(to.z - from.z) / L;
    const pz = (to.x - from.x) / L;
    const far = (a: { x: number; z: number }, c: { x: number; z: number }) => {
      const sx = c.x - a.x;
      const sz = c.z - a.z;
      const L2 = sx * sx + sz * sz;
      const k = L2 > 1e-6 ? Math.max(0, Math.min(1, ((b.x - a.x) * sx + (b.z - a.z) * sz) / L2)) : 0;
      const dd = Math.hypot(a.x + sx * k - b.x, a.z + sz * k - b.z);
      // 走到球边那一段（离终点 ≤ 0.9）离球 ≥ 0.45 就行：站位在球侧面时最近点常在 0.8～0.9（测试员方案 C 第 2 轮）
      // 路上离球心 ≥ 0.7：球半径 0.32 + 脚外沿离身子中线约 0.41，脚和球的缝 ≥ −0.03（设计总监 15.3 final-c：走去踢的路上脚擦进球 −0.086、52 帧）
      return k > 0.92 || dd >= 0.7;
    };
    // 绕的点离球 1.0 / 1.3 / 0.8，左右都试（测试员皮球第 12 轮：一边进了家具、一边第二段离球 0.53）
    for (const [side, r] of [[1, 1.0], [-1, 1.0], [1, 1.3], [-1, 1.3], [1, 0.8], [-1, 0.8]]) {
      const W = { x: b.x + px * side * r, z: b.z + pz * side * r };
      if (!this.roomFree(W.x, W.z, rects) || !this.roomPath(from, W, rects) || !this.roomPath(W, to, rects)) continue;
      if (!far(from, W) || !far(W, to)) continue;
      return [W, to];
    }
    // 绕家具：先走到屋子中间那一带的空地再过去（测试员方案 C 第 4 轮：球进柜子和箱子的拐角，直着走、绕球一个点都穿家具）
    const mids = [0.35, 0.6, 1].map((k) => ({ x: to.x * (1 - k), z: to.z * (1 - k) }));
    mids.push({ x: from.x * 0.5, z: from.z * 0.5 });
    for (const W of mids) {
      if (Math.hypot(W.x - to.x, W.z - to.z) < 0.5) continue;
      if (!this.roomFree(W.x, W.z, rects) || !this.roomPath(from, W, rects) || !this.roomPath(W, to, rects)) continue;
      if (!far(from, W) || !far(W, to)) continue;
      return [W, to];
    }
    return null;
  }
  /** 脚底拉球：贴地滚 dist（不弹），停下的速度 0.12 那段也算上 */
  private petPull(dx: number, dz: number, dist: number) {
    const n = this.ballNode();
    if (!n || this.roll || this.moving) return;
    const v = (dist + 0.075) * 1.6;
    this.wobbles = this.wobbles.filter((w) => w.n !== n);
    this.roll = { n, x: n.obj.position.x, z: n.obj.position.z, y: 0, vx: dx * v, vz: dz * v, vy: 0, bumped: false, byPet: true, skipPet: true };
  }
  /** 球的挡板（家具往外 0.34）加上家具和墙之间的窄缝（球滚进去会被挡住一半、孩子点不着：产品 12-27） */
  private ballRects(n: Node | null | undefined, mx = HALF - 0.37, mz = HALF - 0.37) {
    this.rectTick();
    const key = `r${n?.slot.id ?? ''}|${mx}|${mz}`;
    const memo = this.rectMemo.get(key);
    if (memo) return memo;
    const rects = [...this.blockers(0.34, n?.slot.id ?? '')];
    const furn = rects.length;
    // 助手进屋站的地方（滚球时也当挡板：stepRoll 的 spot）和木柱子，挑方向时也算上（测试员皮球第 11 轮：算出能滚 2.6，走 0.2 就弹回来）
    const s = n?.slot;
    const odd = (s?.rot ?? 0) % 2 === 1;
    const hw = s ? (odd ? s.d : s.w) / 2 + 0.05 : 0.37;
    const hd = s ? (odd ? s.w : s.d) / 2 + 0.05 : 0.37;
    rects.push({ x0: ROOM_SPOT.x - hw - 0.75, x1: ROOM_SPOT.x + hw + 0.75, z0: ROOM_SPOT.z - hd - 0.75, z1: ROOM_SPOT.z + hd + 0.75 });
    for (const q of POSTS) rects.push({ x0: q.x - hw - POST_HALF, x1: q.x + hw + POST_HALF, z0: q.z - hd - POST_HALF, z1: q.z + hd + POST_HALF });
    const G = 0.6;
    const fills: { x0: number; x1: number; z0: number; z1: number }[] = [];
    for (const q of rects) {
      if (q.x0 > -mx && q.x0 + mx < G) fills.push({ x0: -Infinity, x1: q.x0 + 0.01, z0: q.z0, z1: q.z1 });
      if (q.x1 < mx && mx - q.x1 < G) fills.push({ x0: q.x1 - 0.01, x1: Infinity, z0: q.z0, z1: q.z1 });
      if (q.z0 > -mz && q.z0 + mz < G) fills.push({ x0: q.x0, x1: q.x1, z0: -Infinity, z1: q.z0 + 0.01 });
      if (q.z1 < mz && mz - q.z1 < G) fills.push({ x0: q.x0, x1: q.x1, z0: q.z1 - 0.01, z1: Infinity });
    }
    // 两件家具中间的窄缝（< 0.8）也填上：球滚进去孩子从镜头这边踢只会往里走，助手也站不进去，就永远卡住（测试员方案 C 第 6 轮：缝宽 0.64）
    const G2 = 0.8;
    for (let i = 0; i < furn; i++)
      for (let j = i + 1; j < furn; j++) {
        const a = rects[i];
        const b = rects[j];
        const ox0 = Math.max(a.x0, b.x0);
        const ox1 = Math.min(a.x1, b.x1);
        const oz0 = Math.max(a.z0, b.z0);
        const oz1 = Math.min(a.z1, b.z1);
        if (ox1 - ox0 > 0.2) {
          const lo = a.z1 < b.z0 ? a : b;
          const hi = lo === a ? b : a;
          const g = hi.z0 - lo.z1;
          if (g > 0 && g < G2) fills.push({ x0: ox0, x1: ox1, z0: lo.z1 - 0.01, z1: hi.z0 + 0.01 });
        }
        if (oz1 - oz0 > 0.2) {
          const lo = a.x1 < b.x0 ? a : b;
          const hi = lo === a ? b : a;
          const g = hi.x0 - lo.x1;
          if (g > 0 && g < G2) fills.push({ x0: lo.x1 - 0.01, x1: hi.x0 + 0.01, z0: oz0, z1: oz1 });
        }
      }
    // 缓存带上贴墙 / 窄缝的填块（测试员 1862843：原来在加填块前就存了，同一帧第二次起拿到的都不带填块，缝口找不到、球能滚进缝）
    const all = [...rects, ...fills];
    this.rectMemo.set(key, all);
    return all;
  }
  /** 球在家具和墙的窄缝里：挪到缝口外面（进屋时，存档里已经在缝里的） */
  private outOfGap(n: Node, p: { x: number; z: number }) {
    const all = this.ballRects(n);
    const own = this.blockers(0.34, n.slot.id).length;
    const q = all.slice(own + 1 + POSTS.length).find((r) => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1);
    if (!q) return null;
    // 竖着的缝（贴左右墙）沿 z 挪出去，横着的沿 x
    if (!isFinite(q.x0) || !isFinite(q.x1)) return { x: p.x, z: p.z - q.z0 < q.z1 - p.z ? q.z0 - 0.05 : q.z1 + 0.05 };
    if (!isFinite(q.z0) || !isFinite(q.z1)) return { x: p.x - q.x0 < q.x1 - p.x ? q.x0 - 0.05 : q.x1 + 0.05, z: p.z };
    // 两件家具中间的缝：顺着缝长的方向，挪到靠屋子中间的那一头
    if (q.x1 - q.x0 >= q.z1 - q.z0) return { x: Math.abs(q.x0) < Math.abs(q.x1) ? q.x0 - 0.3 : q.x1 + 0.3, z: (q.z0 + q.z1) / 2 };
    return { x: (q.x0 + q.x1) / 2, z: Math.abs(q.z0) < Math.abs(q.z1) ? q.z0 - 0.3 : q.z1 + 0.3 };
  }
  /** 球从 from 顺着 (dx, dz) 能滚多远 */
  private rollFree(from: { x: number; z: number }, dx: number, dz: number) {
    return freeAlongChecked(from, dx, dz, this.ballRects(this.ballNode()), HALF - 0.4, 0.1, 6);
  }
  /** 站到 to 踢球：身体离家具 ≥ 身体半径、在屋里；从现在的地方直着走得过去，路上不穿过球 */
  private ballSpotOk(to: { x: number; z: number }, start?: { x: number; z: number }, ballAt?: { x: number; z: number }) {
    const pet = this.pet;
    const n = this.ballNode();
    if (!pet || !n) return false;
    // 不算皮球自己的挡板（它往外 0.9，站的地方离球才 0.35 H：测试员皮球第 1 轮，11 个方向全站不上去）；路上不穿过球下面单独量
    const rects = this.blockers(0.45, n.slot.id);
    if (!this.roomFree(to.x, to.z, rects)) return false;
    // start：从“靠近点”走过去（离球远时先溜达到那里，产品 12-26 离球远怎么办）
    const from = start ?? pet.where();
    if (!this.roomPath(from, to, rects)) return false;
    const b = ballAt ?? (this.roll?.n === n ? { x: this.roll.x, z: this.roll.z } : { x: n.obj.position.x, z: n.obj.position.z });
    const sx = to.x - from.x;
    const sz = to.z - from.z;
    const L2 = sx * sx + sz * sz;
    const k = L2 > 1e-6 ? Math.max(0, Math.min(1, ((b.x - from.x) * sx + (b.z - from.z) * sz) / L2)) : 0;
    // 走到球后面那一点本身离球 0.35 H + 0.05；路上别的地方离球心 ≥ 0.7（脚和球的缝 ≥ −0.03，设计总监 15.3 final-c）
    const dd = Math.hypot(from.x + sx * k - b.x, from.z + sz * k - b.z);
    return k > 0.92 || dd >= 0.7;
  }
  /**
   * 离球远时先溜达到的“靠近点”P（产品 12-26）：平常溜达能直着走到、停下不挡家具和名字牌，离球 ≥ 0.6，
   * 屏幕上和球左右错开（横着离球 ≥ 0.8，助手不挡球）
   */
  private ballNearOk(p: { x: number; z: number }) {
    const pet = this.pet;
    const n = this.ballNode();
    if (!pet || !n) return false;
    const rects = this.blockers();
    if (!this.roomFree(p.x, p.z, rects) || !this.roomPath(pet.where(), p, rects)) return false;
    if (!this.roomFree(p.x, p.z, this.blockers(0.6, n.slot.id)) || !this.stopOk(p, null, this.stopScene())) return false;
    const b = { x: n.obj.position.x, z: n.obj.position.z };
    if (Math.hypot(p.x - b.x, p.z - b.z) < 0.6) return false;
    const c = { x: Math.sin(this.yaw), z: Math.cos(this.yaw) };
    return Math.abs((p.x - b.x) * c.z - (p.z - b.z) * c.x) >= 0.8;
  }
  /**
   * 从 from（球）往哪踢有空地：16 个方向各往外量能滚多远（不出屋、不碰家具）。
   * 自己玩：不朝镜头（和朝镜头的方向夹角 > 70°）、越空越好；传球：朝镜头这边（夹角 ≤ 55°），停在孩子够得着的前面
   */
  private kickDirs(from: { x: number; z: number }, mode: 'self' | 'pass' | 'any', look = true) {
    const pass = mode !== 'self';
    const n = this.ballNode();
    const rects = this.ballRects(n);
    const m = HALF - 0.4;
    const cam = { x: Math.sin(this.yaw), z: Math.cos(this.yaw) };
    const out: { dx: number; dz: number; free: number; s: number }[] = [];
    // 测试看的（开发服务器 prof.on）：挑方向的钱花在往前走着查框（kMarch）还是看得见（kSeen）（架构师 12-29 探针）
    const PD = import.meta.env.DEV && prof.on;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const toCam = dx * cam.x + dz * cam.z;
      // 自己玩：和朝镜头的方向夹角 60°～107°（横着踢）：> 60° 不朝镜头；< 107° 助手站在球后面时不挡在球和镜头之间（测试员皮球第 3 轮：助手挡住球，点球点到助手）
      // 传回孩子那边：朝镜头 ≤ 78°（原来 ≤ 55°，球贴左墙时站不过去）；any 不限
      // any（传球时先拨出来）：不往远离镜头的方向拨，助手站球后面就挡在球和镜头之间（测试员皮球第 8 轮：拨的时候整个挡住球）
      if (mode === 'pass' ? toCam < 0.2 : mode === 'self' ? toCam > 0.5 || toCam < -0.3 : toCam < -0.3) continue;
      // 0.1 一步量（0.2 一步会跨过家具的角：测试员皮球第 12 轮，一出脚擦到角只滚了 1.72）
      const ray = (ux: number, uz: number) => {
        const m0 = PD ? performance.now() : 0;
        const f = freeAlongChecked(from, ux, uz, rects, m, 0.1, 6);
        if (PD) prof.lap('kMarch', m0);
        return f;
      };
      let free = ray(dx, dz);
      // 传回 / 拨出来：两边偏 0.15 rad 也量，取最小（家具之间的窄缝不算空地：测试员皮球第 15 轮，传回踢进书架旁的空当、孩子再踢就卡住）
      // 只管传回；拨出来（any）本来就是从窄处往外拨，不量两边（测试员皮球第 16 轮：量了两边，球卡在家具中间就拨不出来）
      if (mode === 'pass' && free >= 0.9) free = Math.min(free, ray(Math.cos(a - 0.15), Math.sin(a - 0.15)), ray(Math.cos(a + 0.15), Math.sin(a + 0.15)));
      if (free < (mode === 'any' ? 1.6 : 0.9)) continue;
      if (look && !this.dirSeen(from, dx, dz, free, mode)) continue;
      const H = this.pet ? this.pet.height * this.pet.group.scale.x : 1.9;
      // 空出来够滚 1.5 H 的优先（第二脚往墙角只空 1.0、撞墙弹回，只滚了 0.26 H）
      const roomy = free >= H * 1.5 + 1.2 ? 3 : 0;
      const s = pass ? toCam * 2 + Math.min(free, 3) * 0.3 : roomy + Math.min(free, 4) - Math.abs(toCam) * 0.5 + Math.random() * 0.4;
      out.push({ dx, dz, free, s });
    }
    return out.sort((p, q) => q.s - p.s).map(({ dx, dz, free }) => ({ dx, dz, free }));
  }
  /**
   * 往 (dx, dz) 踢（前面空地 free）停的地方屏幕上看不看得见：停点和停点 0.6 处都不被高家具的插画挡住（测试员皮球第 3 轮：停在床头后面，点球点到床）。
   * 和真踢的远近一样（ball.ts distFor）：传回 free − 0.4，自己玩 free − 1.2（测试员皮球第 10 轮）。
   * 单拿出来给 ball.ts 只对过了别的条件的方向再看（测试员 382d762：一次决定射线 45 根，线 ≤ 32）
   */
  private dirSeen(from: { x: number; z: number }, dx: number, dz: number, free: number, mode: 'self' | 'pass' | 'any') {
    const H = this.pet ? this.pet.height * this.pet.group.scale.x : 1.9;
    const end = Math.max(0.8, Math.min(free - (mode === 'self' ? 1.2 : 0.4), mode === 'pass' ? H * 1.4 : mode === 'any' ? H : H * 2));
    const PD = import.meta.env.DEV && prof.on;
    const s0 = PD ? performance.now() : 0;
    const seen = this.ballSeen(from.x + dx * end, from.z + dz * end) && this.ballSeen(from.x + dx * end * 0.6, from.z + dz * end * 0.6);
    if (PD) prof.lap('kSeen', s0);
    return seen;
  }
  /** 球停在 (x, z) 时屏幕上看不看得见：从镜头往球心那一点看，先碰到的不是别的家具（助手会走开，不算） */
  /** 测试看的：这一帧的射线 / 看得见 / 找路 / 挑方向 / 建挡板次数（开发服务器、prof.on 才数） */
  private pc = { rays: 0, seen: 0, route: 0, dirs: 0, rects: 0 };
  private ballSeen(x: number, z: number) {
    if (import.meta.env.DEV && prof.on) this.pc.seen++;
    // 不走 hit()（对整个场景递归射，云端一次 1～2 ms，开始玩球那一下 16 次：测试员 eed29cf）：只射挡得住的家具和名字牌，
    // 屏幕上框不住这一点的不射，同一帧同一点只看一次（架构师 12-28 改法 A + B）。墙 / 地 / 房子 / 院子 / 助手不再算（墙挡在家具前判看不见，更严）
    this.seenPrep();
    const key = `${Math.round(x / 0.05)},${Math.round(z / 0.05)}`;
    const memo = this.seenMemo.get(key);
    if (memo !== undefined) return memo;
    const P = new THREE.Vector3(x, 0.32, z);
    const [cx, cy] = this.toPage(P);
    const objs: THREE.Object3D[] = [];
    for (const s of this.seenList) if (cx >= s.x0 && cx <= s.x1 && cy >= s.y0 && cy <= s.y1) objs.push(...s.objs);
    let ok = true;
    if (objs.length) {
      if (import.meta.env.DEV && prof.on) this.pc.rays++;
      this.seenRay.setFromCamera(this.ndc({ clientX: cx, clientY: cy }), this.camera);
      // 只算挡在球前面的（球面在球心前 0.32）
      const dBall = P.sub(this.seenRay.ray.origin).dot(this.seenRay.ray.direction) - 0.32;
      for (const h of this.seenRay.intersectObjects(objs, false)) {
        if (h.distance >= dBall) break;
        if (h.object.userData.artCard && !artHit(h.object, h.uv)) continue;
        ok = false;
        break;
      }
    }
    this.seenMemo.set(key, ok);
    return ok;
  }
  private seenRay = new THREE.Raycaster();
  private frameNo = 0;
  private seenKey = '';
  private seenMemo = new Map<string, boolean>();
  /** 挡得住球的家具（地上、不是平铺、不是皮球本身，看得见的网格）和看得见的名字牌，各带屏幕上的框 */
  private seenList: { objs: THREE.Object3D[]; x0: number; x1: number; y0: number; y1: number }[] = [];
  private seenFrame = -1;
  private seenPrep() {
    // 同一点的结果只留这一帧（球、助手会动）；家具的屏幕框按镜头 / 开门 / 画布大小 / 布置（layoutChanged 清 seenKey）缓存，
    // 不按帧重建（测试员 8f68a52：键里带帧号，每帧第一次 ballSeen 重建 3～4.3 ms）
    if (this.seenFrame !== this.frameNo) {
      this.seenFrame = this.frameNo;
      this.seenMemo.clear();
    }
    const cam = this.camera;
    const el = this.renderer.domElement;
    const k = `${this.open}|${this.yaw}|${cam.zoom}|${cam.position.x},${cam.position.y},${cam.position.z}|${el.clientWidth}x${el.clientHeight}`;
    if (k === this.seenKey) return;
    this.seenKey = k;
    this.seenMemo.clear();
    this.seenList = [];
    // 测试看的（开发服务器 prof.on）：家具屏幕框重建多久（测试员帧耗时第 4 轮：kSeen 偶尔尖到 3～6 ms，猜是镜头动过后重建）
    const m0 = import.meta.env.DEV && prof.on ? performance.now() : 0;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ppu = r.height / ((cam.top - cam.bottom) / cam.zoom);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const n of this.nodes.values()) {
      if (n.style === 'ball' || n.slot.place === 'flat') continue;
      if (n.tag?.visible) {
        const [tx, ty] = this.toPage(n.tag.getWorldPosition(v));
        const w = n.tag.scale.x * ppu;
        const h = n.tag.scale.y * ppu;
        this.seenList.push({ objs: [n.tag], x0: tx - w, x1: tx + w, y0: ty - h, y1: ty + h });
      }
      if (!n.obj.visible) continue;
      const objs: THREE.Object3D[] = [];
      n.obj.traverseVisible((o) => {
        if ((o as THREE.Mesh).isMesh) objs.push(o);
      });
      if (!objs.length) continue;
      box.setFromObject(n.obj);
      if (box.isEmpty()) continue;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        const [px, py] = this.toPage(v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
      }
      this.seenList.push({ objs, x0, x1, y0, y1 });
    }
    if (m0) prof.lap('seenPrep', m0);
  }

  /** 测试用：敲屏幕现在演到哪（knock.ts info） */
  knockInfo() {
    return this.knockShow?.info() ?? null;
  }
  /** 孩子点了助手：演着的时候算帮着修，返回 true（这一下不开菜单） */
  knockTouchPet() {
    return !!this.knockShow?.touchPet();
  }
  /** 助手身体在屏幕上的框（和 stopOk 一样按身高估） */
  private petBox(): KnockRect | null {
    const pet = this.pet;
    if (!pet || pet.inside) return null;
    const cam = this.camera;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ppu = r.height / ((cam.top - cam.bottom) / cam.zoom);
    const p = pet.where();
    const y0 = pet.group.position.y;
    const [fx, fy] = this.toPage(new THREE.Vector3(p.x, y0, p.z));
    const [, hy] = this.toPage(new THREE.Vector3(p.x, y0 + pet.height, p.z));
    const half = (pet.height * ppu * 0.75) / 2;
    return { l: fx - half, r: fx + half, t: hy, b: fy };
  }
  /** 敲屏幕的停点：脚在屏幕下半（55%～85%）、左右在中间一带，整只在画面里，裂纹（爪子在脸边）离 hud ≥ 半径 + 12；越靠近镜头、越近越好 */
  private knockSpot(avoid: KnockRect[]) {
    const pet = this.pet;
    if (!pet) return null;
    const from = pet.where();
    const scene = this.stopScene();
    const r = scene.r;
    const rects = pet.inRoom ? this.blockers() : [];
    const away = pet.inRoom ? this.blockers(0.6) : [];
    const short = Math.min(window.innerWidth, window.innerHeight);
    const R = Math.min(150, short * 0.18, Math.max(80, short * 0.16));
    const y0 = pet.group.position.y;
    const span = pet.inRoom ? HALF - 0.8 : 7;
    const cx = pet.inRoom ? 0 : from.x;
    const cz = pet.inRoom ? 0 : from.z;
    // 先只按屏幕上的位置挑出候选、算好分，从分高的往下逐个验（走不走得过去、挡不挡家具、裂纹放不放得下），第一个过的就是：
    // 结果和原来“289 个全验一遍取分最高”一样（同分按原来的先后），验的个数少得多
    // （测试员 382d762：敲屏幕开始那一下 qSpot 2.0～9.5 ms，每页第一次 10.7 超 8 的线）
    const cands: { to: { x: number; z: number }; fx: number; s: number }[] = [];
    const v3 = new THREE.Vector3();
    for (let i = -8; i <= 8; i++) {
      for (let j = -8; j <= 8; j++) {
        const to = { x: cx + (i / 8) * span, z: cz + (j / 8) * span };
        // 用这一帧量好的画布位置投（toPage 每次都现读 getBoundingClientRect）
        const [fx, fy] = scene.page(v3.set(to.x, y0, to.z));
        const v = (fy - r.top) / r.height;
        const u = (fx - r.left) / r.width;
        if (v < 0.55 || v > 0.85 || u < 0.2 || u > 0.8) continue;
        cands.push({ to, fx, s: v - Math.hypot(to.x - from.x, to.z - from.z) * 0.03 });
      }
    }
    cands.sort((p, q) => q.s - p.s);
    for (const { to, fx } of cands) {
      if (pet.inRoom ? !this.roomFree(to.x, to.z, away) || !this.roomPath(from, to, rects) : !pet.yardOk(to)) continue;
      if (!this.stopOk(to, null, scene)) continue;
      // 裂纹大约在脸的高度、身子右边一点
      const [, py] = scene.page(v3.set(to.x, y0 + pet.height * 0.6, to.z));
      const px = fx + R * 0.25;
      if (py - R * 0.5 < r.top || px - R * 0.5 < r.left || px + R * 0.5 > r.right) continue;
      if (avoid.some((q) => Math.max(q.l - px, 0, px - q.r) ** 2 + Math.max(q.t - py, 0, py - q.b) ** 2 < (R + 12) ** 2)) continue;
      return to;
    }
    return null;
  }

  /** 只给测试用（开发服务器上 window.__room）：让助手站到屋里的 (x, z) */
  testPet(x: number, z: number, settle = false) {
    // 测试员故意摆的站位（书架前看前后关系等）：默认不自动挪开；要测“挪开”传 settle = true
    this.settleOff = !settle;
    this.pet?.testPlace(x, z);
  }
  /** 测试用：马上按停点规则挪一次（菜单盖住时 Room.vue 也调） */
  testSettle() {
    this.settleOff = false;
    this.settleMiss = null;
    return this.petSettle();
  }
  /** 测试用：助手正在走的路马上走完（进屋、出门、在屋里溜达） */
  petFinish() {
    this.pet?.testFinish();
  }
  /** 测试用：插画助手摆一个姿势（'A'～'F'、'B.L'；null 恢复），可带手里的东西（'🍎'） */
  petPose(p: 'A' | 'B' | 'B.L' | 'C' | 'D' | 'E' | 'F' | null, prop?: string) {
    this.pet?.testPose(p, prop);
  }
  /** 测试用：助手固定离地多高（看影子；null 恢复） */
  petLift(h: number | null) {
    this.pet?.testLift(h);
  }
  /** 测试用：插画助手在用没有 */
  petArt() {
    return !!this.pet?.artOn;
  }
  /** 测试用：助手头 / 肚子 / 脚在屏幕上的一点（CSS 像素）；'empty' 是插画卡片上透明的地方（不该算点到助手） */
  petPoint(part: 'head' | 'belly' | 'foot' | 'empty'): [number, number] | null {
    const pet = this.pet;
    if (!pet) return null;
    pet.group.updateMatrixWorld(true);
    const card = pet.artCard;
    let v: THREE.Vector3 | null = null;
    if (card) {
      const geo = card.geometry as THREE.PlaneGeometry;
      if (part === 'empty') v = card.localToWorld(new THREE.Vector3(-0.46 * geo.parameters.width, 0.46 * geo.parameters.height, 0));
      else v = artSolidPoint(card, pet.artPartV(part));
    } else {
      const f = pet.headWorld();
      const k = part === 'head' ? 0.8 : part === 'belly' ? 0.45 : 0.06;
      const y0 = f.y - pet.height - 0.25;
      v = new THREE.Vector3(f.x, y0 + (f.y - 0.25 - y0) * k, f.z);
    }
    if (!v) return null;
    v.project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
  }
  /** 左墙挂件的名字牌：放在中间，抬到它在屏幕上比挂件最高的那个角还高（换算回世界高度），再留 0.5 */
  private placeWallTag(n: Node) {
    const w = n.tagWall;
    if (!w || !n.tag) return;
    const up = this._camUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    let hi = -Infinity;
    for (const p of w.corners) hi = Math.max(hi, p.dot(up));
    const lift = Number.isFinite(hi) && up.y > 0.05 ? Math.max(0, (hi - w.c.dot(up)) / up.y) : 0.4;
    n.tag.position.set(w.c.x, w.top + lift + 0.5, w.c.z);
  }
  private _camUp = new THREE.Vector3();
  /**
   * 插画助手和插画家具的前后（测试 12-22：按卡片中心远近排，高的书架中心高、算得近，助手站在书架前却被书架盖住）。
   * 只看屏幕上和助手重叠的家具：从助手脚底往镜头方向（地面上）画一条线，穿过家具占的地 = 家具在前面，助手先画；
   * 否则助手在前面，后画。挂墙的、铺地的永远在助手后面。助手的影子紧挨着身体之前画，零食紧挨着身体之后画。
   * 算出来的是“画的先后”（renderOrder + sortZ），只改助手自己，家具之间的顺序不动
   */
  private sortPet() {
    const pet = this.pet;
    const parts = pet?.artParts;
    // 便签、灯罩和助手的先后：插画助手、3D 助手都要（测试 12-23：3D 助手站书桌旁，便签画在头上）
    this.attachOrder(!!parts || !!pet?.plushRoot);
    if (!pet) return;
    if (!parts) return this.sortPlush(pet);
    const cam = this.camera;
    const { shadow, card, food, front: wing } = parts;
    card.updateMatrixWorld();
    const zOf = (o: THREE.Object3D) => this._sv.setFromMatrixPosition(o.matrixWorld).project(cam).z;
    // 助手在屏幕上的范围（卡片四个角）
    const geo = card.geometry as THREE.PlaneGeometry;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
      const p = card.localToWorld(this._sv.set(u * geo.parameters.width, v * geo.parameters.height, 0)).project(cam);
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    const key = this.petKey(x0, x1, y0, y1, pet.where());
    if (!key) {
      for (const o of [shadow, card, food, wing]) {
        o.renderOrder = 0;
        o.userData.sortZ = undefined; // 不用 delete：每帧删属性会让对象变慢（架构师基线 4）
      }
      // 零食在身体前面，翅膀尖前层再在零食前面
      food.userData.sortZ = zOf(card) - 2e-6;
      wing.userData.sortZ = zOf(card) - 3e-6;
      return;
    }
    card.renderOrder = shadow.renderOrder = food.renderOrder = wing.renderOrder = key[0];
    card.userData.sortZ = key[1];
    shadow.userData.sortZ = key[1] + 2e-6;
    food.userData.sortZ = key[1] - 2e-6;
    wing.userData.sortZ = key[1] - 3e-6;
  }
  /**
   * 助手（插画或 3D）该在哪些插画家具之后画、哪些之前画：x0～y1 是助手在屏幕上的范围（-1～1），foot 是脚底在地上的位置。
   * 没有和助手重叠的家具时返回 null
   */
  private _kb = new THREE.Box3();
  private petKey(x0: number, x1: number, y0: number, y1: number, foot: { x: number; z: number }): [number, number] | null {
    const cam = this.camera;
    const zOf = (o: THREE.Object3D) => this._sv.setFromMatrixPosition(o.matrixWorld).project(cam).z;
    const back = this._sb.set(0, 0, 1).applyQuaternion(cam.quaternion);
    const bl = Math.hypot(back.x, back.z) || 1;
    const bx = back.x / bl, bz = back.z / bl;
    // 画的先后用 [renderOrder, z]：renderOrder 大的后画；同 renderOrder 时 z 小（近）的后画
    type Key = [number, number];
    const later = (a: Key, b: Key) => a[0] !== b[0] ? a[0] > b[0] : a[1] < b[1];
    let front: Key | null = null; // 助手要在这些之后画（取最晚的）
    let behind: Key | null = null; // 助手要在这些之前画（取最早的）
    let frontFloor: Key | null = null; // 只算地上家具的“之后”（和“之前”冲突时丢掉墙上的）
    const box = this._kb; // 每帧都算，复用一个（架构师基线 4）
    for (const n of this.nodes.values()) {
      if (!n.art || !n.obj.visible) continue;
      box.setFromObject(n.obj);
      if (box.isEmpty()) continue;
      // 家具在屏幕上的范围（包围盒 8 个角）
      let fx0 = Infinity, fx1 = -Infinity, fy0 = Infinity, fy1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        const p = this._sv.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(cam);
        fx0 = Math.min(fx0, p.x); fx1 = Math.max(fx1, p.x); fy0 = Math.min(fy0, p.y); fy1 = Math.max(fy1, p.y);
      }
      if (fx1 < x0 || fx0 > x1 || fy1 < y0 || fy0 > y1) continue;
      const s = n.slot;
      let inFront = s.place === 'wall' || s.place === 'flat';
      if (!inFront) {
        const odd = (s.rot ?? 0) % 2 === 1;
        const hw = (odd ? s.d : s.w) / 2;
        const hd = (odd ? s.w : s.d) / 2;
        const cx = n.obj.position.x, cz = n.obj.position.z;
        // 脚底往镜头的射线和占地长方形相交（slab 法）：相交 = 家具挡在助手前面
        let t0 = 0, t1 = Infinity;
        for (const [o, d, lo, hi] of [[foot.x, bx, cx - hw, cx + hw], [foot.z, bz, cz - hd, cz + hd]]) {
          if (Math.abs(d) < 1e-6) {
            if (o < lo || o > hi) t1 = -1;
            continue;
          }
          const a = (lo - o) / d, b = (hi - o) / d;
          t0 = Math.max(t0, Math.min(a, b));
          t1 = Math.min(t1, Math.max(a, b));
        }
        inFront = !(t1 >= t0);
      }
      n.obj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !(m.material as THREE.Material).transparent || !m.visible) return;
        const k: Key = [m.renderOrder, (m.userData.sortZ as number | undefined) ?? zOf(m)];
        if (inFront) {
          if (!front || later(k, front)) front = k;
          if (s.place !== 'wall' && s.place !== 'flat' && (!frontFloor || later(k, frontFloor))) frontFloor = k;
        } else if (!behind || later(behind, k)) behind = k;
      });
    }
    let key: Key | null = null;
    const after = (k: Key): Key => [k[0], k[1] - 1e-5];
    const before = (k: Key): Key => [k[0], k[1] + 1e-5];
    const f = front as Key | null, fl = frontFloor as Key | null, bh = behind as Key | null;
    if (f && (!bh || later(bh, after(f)))) key = after(f);
    else if (fl && (!bh || later(bh, after(fl)))) key = after(fl);
    else if (bh) key = before(bh);
    return key;
  }
  /**
   * 3D 助手和插画家具的前后（测试 12-23：站在书架前被书架卡片盖住半张脸，两次跑结果还不一样）。
   * 插画卡片竖着立、往镜头挪到最近的地面角前面，又不写深度：上半截常比站在前面的助手离镜头更近，按深度比就盖住了助手。
   * 改成和插画助手同一套：3D 助手整只放进透明那一轮（材质 transparent、不透明度还是 1、照样写深度，自己身上的遮挡不变），
   * 按脚底往镜头的射线定它在哪些卡片之后画；卡片不写深度，后画的助手就盖在卡片上面
   */
  private _pb = new THREE.Box3();
  private sortPlush(pet: PetActor) {
    const holder = pet.plushRoot;
    if (!holder) return;
    const cam = this.camera;
    holder.updateMatrixWorld();
    const box = this._pb.makeEmpty();
    holder.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      // 毛的外层壳和最里层形状一样，只量最里层（架构师 12-23）
      if (m.isMesh && !(m.geometry instanceof THREE.PlaneGeometry) && !((m.material as THREE.ShaderMaterial).uniforms?.uShell?.value > 0)) box.expandByObject(m);
    });
    if (box.isEmpty()) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      const p = this._sv.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(cam);
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    const key = this.petKey(x0, x1, y0, y1, pet.where());
    holder.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      // 每帧都看：换装扮（帽子、眼镜）是后加的网格，也要进透明那一轮（架构师 12-23）
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) if (!mat.transparent) mat.transparent = true;
      // 影子（平面）先画、腮红这种贴在身上的小片后画；身体各块之间靠深度
      const shadow = m.geometry instanceof THREE.PlaneGeometry;
      const decal = !shadow && (m.material as THREE.Material).depthWrite === false;
      if (!key) {
        m.renderOrder = 0;
        m.userData.sortZ = undefined; // 不用 delete：每帧删属性会让对象变慢（架构师基线 4）
        return;
      }
      m.renderOrder = key[0];
      m.userData.sortZ = key[1] + (shadow ? 2e-6 : decal ? -1e-6 : 0);
    });
  }
  private _sv = new THREE.Vector3();
  private _sb = new THREE.Vector3();
  /**
   * 便签、灯罩原来是 renderOrder 1（比所有家具都后画，保证盖在自己的书桌上）。插画助手在用时改成和书桌同一层、
   * 紧跟着书桌卡片画：不然助手站在书桌前、椅子后时，便签总画在助手脸上（测试 12-22 第 2 轮 owl-desk-side）。
   * 插画助手不在用时恢复原样（开关关着时和以前完全一样）
   */
  private attachOrder(on: boolean) {
    if (!on && !this.attachMoved) return;
    this.attachMoved = on;
    const cam = this.camera;
    for (const n of this.nodes.values()) {
      if (!n.art) continue;
      const card = n.obj.children.find((c) => c.userData.artCard);
      if (!card) continue;
      let z = 0;
      if (on) {
        card.updateMatrixWorld();
        z = this._sv.setFromMatrixPosition(card.matrixWorld).project(cam).z;
      }
      for (const o of n.obj.children) {
        if (!o.userData.artNote && !o.userData.artShade) continue;
        if (on) {
          o.renderOrder = 0;
          o.userData.sortZ = z - (o.userData.artNote ? 2e-6 : 1e-6);
        } else {
          o.renderOrder = 1;
          o.userData.sortZ = undefined; // 不用 delete：每帧删属性会让对象变慢（架构师基线 4）
        }
      }
    }
  }
  private attachMoved = false;

  /** 世界坐标 → 页面 CSS 像素 */
  private toPage(v: THREE.Vector3): [number, number] {
    const p = v.clone().project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height];
  }
  /**
   * 助手的脸在屏幕上占的长方形（CSS 像素）：气泡指着头顶、不盖脸。插画按图上的头（不算耳羽）；
   * 3D 按身高估（头约占上面 45%、宽约身高的 0.6）；在小屋里时是小屋门上的一点
   */
  petFace(): { l: number; t: number; r: number; b: number; top?: number } | null {
    const pet = this.pet;
    if (!pet) return null;
    if (pet.inside) {
      const [x, y] = this.toPage(new THREE.Vector3(11.6, GROUND + 3.0, -3.8));
      return { l: x, t: y, r: x, b: y };
    }
    const card = pet.artCard;
    const f = pet.artFaceUV();
    if (card && f) {
      card.updateMatrixWorld();
      const geo = card.geometry as THREE.PlaneGeometry;
      const at = (u: number, v: number) => this.toPage(card.localToWorld(new THREE.Vector3((u - 0.5) * geo.parameters.width, (0.5 - v) * geo.parameters.height, 0)));
      const a = at(f.u0, f.v0);
      const b = at(f.u1, f.v1);
      // 头宽按图上最宽处量的，看得见的毛边左右各窄约 5 px：收进去，头侧尖角离毛约 6（测试 12-22 第 3 轮：10～12）
      // top：看得见的最高点（耳羽尖），头顶的尖角对着它（候选复测：按头顶算，尖和耳尖齐平）
      const ev = pet.artEarV();
      const top = ev === null ? undefined : at(0.5, ev)[1];
      return { l: Math.min(a[0], b[0]) + 5, t: Math.min(a[1], b[1]), r: Math.max(a[0], b[0]) - 5, b: Math.max(a[1], b[1]), top };
    }
    const top = pet.headWorld().add(new THREE.Vector3(0, -0.25, 0));
    const [x, y] = this.toPage(top);
    const [, y2] = this.toPage(top.clone().add(new THREE.Vector3(0, -pet.height * 0.45, 0)));
    const half = (y2 - y) * 0.65;
    // 头顶按屏幕上看得见的模型（含毛、耳羽）的最高点（设计总监 放进书屋第 2、3 轮：尖离它 6～8）：
    // 每个网格的包围球投到屏幕上是同样半径的圆，取圆顶最高的；没有网格时用估的身高
    const cam = this.camera;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ppu = r.height / ((cam.top - cam.bottom) / cam.zoom);
    const pv = new THREE.Vector3();
    const toPage = (v: THREE.Vector3, out: THREE.Vector2) => {
      pv.copy(v).project(cam);
      out.set(r.left + ((pv.x + 1) / 2) * r.width, r.top + ((1 - pv.y) / 2) * r.height);
    };
    const D = import.meta.env.DEV && prof.on;
    let m = D ? performance.now() : 0;
    let t = pet.modelTop(toPage, ppu);
    if (D) m = prof.lap('modelTop', m);
    if (!Number.isFinite(t)) t = y;
    const b = Math.max(y2, t + 10);
    // 左右按这一帧投到屏幕上、含毛的脸外沿在尖那一行（头中间 ±8 px）的位置（设计总监 第 9 条第 3 轮）；量不到用估的
    const cy = (t + b) / 2;
    const side = pet.modelSides(toPage, cy - 8, cy + 8, ppu);
    if (D) prof.lap('modelSides', m);
    const ok = Number.isFinite(side.l) && Number.isFinite(side.r) && side.r - side.l > 8;
    return { l: ok ? side.l : x - half, t, r: ok ? side.r : x + half, b, top: t };
  }
  /** 书桌上“今日任务”便签在屏幕上占的长方形（CSS 像素）：任务条贴着它放 */
  noteRect(): { l: number; t: number; r: number; b: number } | null {
    for (const n of this.nodes.values()) {
      if (!n.art) continue;
      const note = n.obj.children.find((c) => c.userData.artNote) as THREE.Mesh | undefined;
      if (!note) continue;
      note.updateMatrixWorld();
      const geo = note.geometry as THREE.PlaneGeometry;
      // 便签贴图四周有一圈透明（画 0.6、能点 0.8），按画出来的 0.6 算
      const s = 0.375;
      const pts = [[-s, -s], [s, -s], [-s, s], [s, s]].map(([u, v]) => this.toPage(note.localToWorld(new THREE.Vector3(u * geo.parameters.width, v * geo.parameters.height, 0))));
      return { l: Math.min(...pts.map((p) => p[0])), t: Math.min(...pts.map((p) => p[1])), r: Math.max(...pts.map((p) => p[0])), b: Math.max(...pts.map((p) => p[1])) };
    }
    return null;
  }

  /** 家具名字牌在屏幕上占的长方形（CSS 像素，相对页面）：助手的气泡躲开它们 */
  tagRects() {
    const cam = this.camera;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ppu = r.height / ((cam.top - cam.bottom) / cam.zoom);
    const out: { l: number; t: number; r: number; b: number }[] = [];
    for (const n of this.nodes.values()) {
      const t = n.tag;
      if (!t?.visible) continue;
      const v = t.position.clone().project(cam);
      const cx = r.left + ((v.x + 1) / 2) * r.width;
      const cy = r.top + ((1 - v.y) / 2) * r.height;
      const w = t.scale.x * ppu;
      const h = t.scale.y * ppu;
      out.push({ l: cx - w * t.center.x, r: cx + w * (1 - t.center.x), t: cy - h * (1 - t.center.y), b: cy + h * t.center.y });
    }
    return out;
  }
  /** 书桌上“今日任务”便签在屏幕上的位置（CSS 像素，相对页面）：任务条贴在它上方 */
  noteScreen(): [number, number] | null {
    for (const [id, n] of this.nodes) {
      const d = n.obj.userData.art as { note?: [number, number] } | undefined;
      if (n.art && d?.note) return this.screenAt(id, d.note[0], d.note[1]);
    }
    return null;
  }
  /** 测试用：插画家具图上 (px, py) 像素在屏幕上的位置（CSS 像素，相对页面） */
  screenAt(id: string, px: number, py: number): [number, number] | null {
    const n = this.nodes.get(id);
    const card = n?.art ? (n.obj.children.find((c) => c.userData.artCard) as THREE.Mesh | undefined) : undefined;
    const def = n?.obj.userData.art as { w: number; h: number } | undefined;
    if (!card || !def) return null;
    n!.obj.updateMatrixWorld(true);
    const geo = card.geometry as THREE.PlaneGeometry;
    const v = card.localToWorld(new THREE.Vector3((px / def.w - 0.5) * geo.parameters.width, (0.5 - py / def.h) * geo.parameters.height, 0));
    v.project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
  }
  /** 插画家具现在用的那张图（选项卡上的小样和屋里那件对得上；设计总监 15.7） */
  artSrcOf(id: string): string | null {
    const card = this.nodes.get(id)?.obj.children.find((c) => c.userData.artCard);
    return (card?.userData.artSrc as string | undefined) ?? null;
  }
  /** 插画家具整张卡片在屏幕上占的长方形（CSS 像素，相对页面）；没有插画、在屋外看不见时 null。助手问“想学哪一个？”时气泡躲开书桌、望远镜，点了以后它们闪 */
  cardRect(id: string): { l: number; t: number; r: number; b: number } | null {
    const n = this.nodes.get(id);
    const def = n?.obj.userData.art as { w: number; h: number } | undefined;
    if (!n || !def || !this.inside) return null;
    const pts = [
      [0, 0],
      [def.w, 0],
      [0, def.h],
      [def.w, def.h],
    ]
      .map(([x, y]) => this.screenAt(id, x, y))
      .filter((p): p is [number, number] => !!p);
    if (pts.length < 4) return null;
    return { l: Math.min(...pts.map((p) => p[0])), t: Math.min(...pts.map((p) => p[1])), r: Math.max(...pts.map((p) => p[0])), b: Math.max(...pts.map((p) => p[1])) };
  }
  /** 测试用：家具在屏幕上一个点得到的位置（CSS 像素，相对页面）；插画家具取图上实心的地方，测试脚本拿它真的点一下 */
  screenOf(id: string): [number, number] | null {
    const n = this.nodes.get(id);
    if (!n) return null;
    n.obj.updateMatrixWorld(true);
    let v: THREE.Vector3 | null = null;
    if (n.art) {
      const card = n.obj.children.find((c) => c.userData.artCard) as THREE.Mesh | undefined;
      // 从图中心偏下找：书桌正中是“今日任务”便签，点到的是便签不是书桌
      if (card) v = artSolidPoint(card, 0.68);
    }
    if (!v) v = new THREE.Box3().setFromObject(n.obj).getCenter(new THREE.Vector3());
    v.project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
  }

  dispose() {
    this.fx?.dispose();
    this.fx = null;
    this.knockShow?.dispose();
    this.ballPlay?.dispose();
    this.napShow?.dispose();
    this.lieShow?.dispose();
    this.gone = true;
    clearTimeout(this.warmTimer);
    cancelAnimationFrame(this.raf);
    clearTimeout(this.petTapTimer);
    if (this.down) clearTimeout(this.down.holdTimer);
    this.ro.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointercancel', this.onUp);
    el.removeEventListener('wheel', this.onWheel);
    [...this.nodes.keys()].forEach((k) => this.removeNode(k));
    this.pet?.dispose();
    this.pet = null;
    this.amb.dispose();
    this.envTex?.dispose();
    this.scene.environment = null;
    for (const g of [this.house, this.petHouse, this.facade, this.yard, this.shell, this.ring]) if (g) this.disposeObj(g);
    for (const m of [this.floorMat, this.wallMat, this.outerMat]) {
      m.map?.dispose();
      m.dispose();
    }
    this.vignette.remove();
    this.renderer.dispose();
    // 马上交还 WebGL 上下文（Safari 同时能开的上下文很少，来回进出书屋会用完）
    this.renderer.forceContextLoss();
    el.remove();
  }
}

interface Hit {
  pick: Pick;
  point: THREE.Vector3;
  /** 点到的是助手的小屋 */
  house?: boolean;
  /** 在外面点到了房子：进屋 */
  enter?: boolean;
  /** 在屋里点到了院子：出门 */
  exit?: boolean;
}

/** 挂钟指针现在该转到的角度（弧度，从 12 点顺时针） */
function clockAngle(which: 'h' | 'm') {
  const d = new Date();
  const m = d.getMinutes() + d.getSeconds() / 60;
  return which === 'm' ? m * (Math.PI / 30) : ((d.getHours() % 12) + m / 60) * (Math.PI / 6);
}
