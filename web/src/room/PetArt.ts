import * as THREE from 'three';
import { loadMask } from './artCard';

/**
 * 插画助手（试用版，2026-12-22 项目经理排期；方案 art-work/review/helper-illust-spec.md，评审 art-work/review/helper.owl.md）
 *
 * 学习助手从 3D 毛绒换成和书屋家具同一画风的插画：每种形象 6 张姿势图（A 站、B 走、C 欢呼、D 被拎、E 睡、F 满足 / 抱零食）
 * + 往左走的 B.L（边缘光烤在图里，不能翻卡片）。动作由程序做：呼吸、走路蹦、落地压扁、晃、转、被拎摆动、换图时缩一下。
 * 卡片永远正对镜头、竖直立着（高度按镜头俯角 1/cos 拉长，和 artCard 的家具一样），脚底对准站的地方；地上一块程序画的软影子。
 *
 * 试用开关：默认关。地址加 ?helperArt=1 打开（记在本机），?helperArt=0 关掉；测试直接写 localStorage sb-helper-art = 1。
 * 只换已经画好的形象（现在只有 owl）；戴着装扮、用家长上传的自定义形象时还是原来的样子（装扮图集还没画，只许在开关后面这样退回）。
 */

const FLAG = 'sb-helper-art';

/** 试用开关开着没有（地址上的 ?helperArt=1 / 0 顺手记到本机） */
export function helperArtOn() {
  try {
    const q = new URLSearchParams(location.search).get('helperArt') ?? new URLSearchParams(location.hash.split('?')[1] ?? '').get('helperArt');
    if (q === '1') localStorage.setItem(FLAG, '1');
    else if (q === '0') localStorage.removeItem(FLAG);
    return localStorage.getItem(FLAG) === '1';
  } catch {
    return false;
  }
}

export type ArtPose = 'A' | 'B' | 'B.L' | 'C' | 'D' | 'E' | 'F';
const POSES: ArtPose[] = ['A', 'B', 'B.L', 'C', 'D', 'E', 'F'];

interface PoseDef {
  w: number;
  h: number;
  /** 脚底中心（像素） */
  base: [number, number];
  /** 每书屋单位多少像素：(脚底 − 头顶不算耳羽) ÷ 3D 头顶高 1.82 */
  ppu: number;
  headW: number;
  /** 头顶（不算耳羽）、脖子那一行（像素 y） */
  headTop: number;
  neckRow: number;
  /** F：两只翅膀合拢那块的正中、两翅外沿宽、脸盘最低点 */
  hand?: [number, number];
  handW?: number;
  faceBottom?: number;
}

/** art-work/room-illust/helper/owl/owl.<姿势>.art.json（helper.py 生成）抄过来的 */
const DEFS: Record<string, Record<ArtPose, PoseDef>> = {
  owl: {
    A: { w: 732, h: 992, base: [364.6, 984], ppu: 514.84, headW: 660, headTop: 47, neckRow: 418 },
    B: { w: 728, h: 1014, base: [343.5, 1006], ppu: 507.04, headW: 650, headTop: 67, neckRow: 427 },
    'B.L': { w: 728, h: 1014, base: [383.5, 1006], ppu: 507.04, headW: 650, headTop: 67, neckRow: 427 },
    C: { w: 847, h: 1010, base: [416.9, 1001], ppu: 514.84, headW: 660, headTop: 66, neckRow: 425 },
    D: { w: 842, h: 1003, base: [419.3, 996], ppu: 506.26, headW: 649, headTop: 68, neckRow: 383 },
    E: { w: 665, h: 1001, base: [335.5, 993], ppu: 503.14, headW: 645, headTop: 40, neckRow: 420 },
    F: { w: 680, h: 994, base: [339.8, 985], ppu: 517.18, headW: 663, headTop: 48, neckRow: 419, hand: [345, 600], handW: 250, faceBottom: 490 },
  },
};

/** 这个形象画好了没有 */
export const hasArt = (kind: string) => kind in DEFS;

/** 大脑给的状态（PetActor 每帧传进来） */
export interface ArtState {
  mood?: string;
  expr?: string;
  action?: string;
  petted?: boolean;
  walking: boolean;
  /** 往屏幕左边走 */
  left: boolean;
  held: boolean;
  flying: boolean;
  /** 离地多高（被拎、飞） */
  lift: number;
  reduced: boolean;
  /** 手里的小道具（emoji；吃东西时抱在 F 的怀里） */
  prop: string;
  /** 正在说话（气泡开着）：困了也不坐着闭眼说 */
  talking?: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _h = new THREE.Vector3();
const _n = new THREE.Vector3();
const _m = new THREE.Matrix4();
const DEG = Math.PI / 180;

/** 地上的软影子（暖棕 #5a3a26，中间实、往外淡） */
let shadowTex: THREE.Texture | null = null;
function shadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  // 中心到 45% 半径实心，往外 smoothstep 降到 0（设计总监 放进书屋第 1 轮）
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(90,58,38,1)');
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    g.addColorStop(0.45 + 0.55 * t, `rgba(90,58,38,${(1 - t * t * (3 - 2 * t)).toFixed(3)})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  return shadowTex;
}

/** 道具（临时用 emoji 画；道具图集出来后换成图，见 spec 第 5 节） */
function emojiTexture(e: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.font = '100px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // 柔影往右下（设计总监 放进书屋第 3 轮：rgba(90,52,30,0.35)、(2,2) px、模糊 2.5 px，屏幕 CSS px；
  // 画布 128 上看得见的零食约 105 px，屏幕上约 24 px，按 4.4 倍换算）
  ctx.shadowColor = 'rgba(90,52,30,0.35)';
  ctx.shadowOffsetX = 9;
  ctx.shadowOffsetY = 9;
  ctx.shadowBlur = 11;
  ctx.fillText(e, 59, 62);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 影子不透明度（设计总监 放进书屋第 1 轮：0.28 偏淡 → 0.38），颜色跟场景染色一起乘 */
const SHADOW_A = 0.38;
/**
 * 零食画多宽（图上像素）：头宽的 28%（设计总监 放进书屋第 2 轮：26～30%），顶边比脸盘最低点低 ≥ 0.05 个头高，放不下就缩小
 */
function foodPx(d: PoseDef) {
  const headH = d.neckRow - d.headTop;
  let w = d.headW * 0.28;
  if (d.hand && d.faceBottom !== undefined) w = Math.min(w, 2 * (d.hand[1] - d.faceBottom - 0.05 * headH));
  return Math.max(10, w);
}

/**
 * 翅膀尖前层：从 F 图上切下零食下半截那一块（两翅合拢处），盖在零食前面，零食下沿约 30% 藏在翅尖后面，像抱在怀里；
 * 上边 8 px 渐隐，看不出切口（设计总监 放进书屋第 2 轮）。返回贴图和这一块在图上的范围
 */
function frontLayer(img: CanvasImageSource, d: PoseDef) {
  if (!d.hand) return null;
  const w = foodPx(d);
  const x0 = Math.round(d.hand[0] - Math.max(d.handW ?? 0, w) / 2 - 12);
  const x1 = Math.round(d.hand[0] + Math.max(d.handW ?? 0, w) / 2 + 12);
  const y0 = Math.round(d.hand[1] + w * 0.2 - 8);
  const y1 = Math.round(d.hand[1] + w * 0.5 + 10);
  const c = document.createElement('canvas');
  c.width = x1 - x0;
  c.height = y1 - y0;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  ctx.globalCompositeOperation = 'destination-in';
  const g = ctx.createLinearGradient(0, 0, 0, 8);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { tex: t, x0, y0, x1, y1 };
}

/** 图上最上面一行明显不透明（alpha > 128）的像素行；读不了就返回 undefined */
function topRow(img: HTMLImageElement): number | undefined {
  try {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    const step = 4;
    for (let y0 = 0; y0 < c.height; y0 += 32) {
      const data = ctx.getImageData(0, y0, c.width, Math.min(32, c.height - y0)).data;
      for (let i = 3; i < data.length; i += step) if (data[i] > 128) return y0 + Math.floor((i - 3) / step / c.width);
    }
  } catch {
    /* 跨域等读不了 */
  }
  return undefined;
}

const FOODS = ['🍎', '🍪', '🍓', '🍌', '🥕', '🍰'];
const CHEER = new Set(['jump', 'play', 'wave', 'dance', 'nap-stretch']);
const SLEEP = new Set(['doze', 'yawn', 'nap', 'nap-roll', 'nap-rub']);

export class PetArt {
  /** 放进 PetActor.group（跟着站的地方走，不跟着身体转） */
  readonly root = new THREE.Group();
  /** 正对镜头、竖着拉长的那层 */
  private pivot = new THREE.Group();
  /** 动作（转、蹦、压扁）那层：在这层里转，屏幕上看就是正的转 */
  private anim = new THREE.Group();
  readonly card: THREE.Mesh;
  private mat: THREE.MeshBasicMaterial;
  private shadow: THREE.Mesh;
  /** 影子那层：水平方向对着屏幕（长轴是屏幕的左右，不跟着世界 x 轴斜到右下） */
  private shadowHold = new THREE.Group();
  private food: THREE.Mesh;
  private foodMat: THREE.MeshBasicMaterial;
  private foodNow = '';
  /** 翅膀尖前层（F 抱零食时盖在零食前面） */
  private front: THREE.Mesh;
  private frontMat: THREE.MeshBasicMaterial;
  private tex = new Map<ArtPose, THREE.Texture>();
  private defs: Record<ArtPose, PoseDef>;
  pose: ArtPose = 'A';
  /** A 读出来了（之前不显示，PetActor 继续用 3D） */
  ready = false;
  private failed = false;
  private t = 0;
  /** 换图时缩一下（0.96 → 1，150 ms） */
  private swapT = 1;
  /** 落地压扁（120 ms） */
  private landT = 1;
  private wasUp = false;
  /** 一个动作开始的时间（晃、转、欢呼 ≤ 2 秒按这个算） */
  private actKey = '';
  private actT = 0;
  /** 镜头俯角的 cos（卡片竖着要拉长 1 / cos） */
  lift = 1;
  /** 测试用：固定姿势（null = 按状态选） */
  force: ArtPose | null = null;

  constructor(
    readonly kind: string,
    onReady: () => void,
    onFail: () => void,
  ) {
    this.defs = DEFS[kind];
    this.mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, opacity: 0 });
    this.card = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    this.card.userData.artCard = true;
    this.foodMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
    this.food = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.foodMat);
    this.food.visible = false;
    this.food.userData.noHit = true;
    this.frontMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
    this.front = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.frontMat);
    this.front.visible = false;
    this.front.userData.noHit = true;
    this.anim.add(this.card, this.food, this.front);
    this.pivot.add(this.anim);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: SHADOW_A, toneMapped: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.userData.noHit = true;
    this.shadowHold.add(this.shadow);
    this.root.add(this.shadowHold, this.pivot);
    this.root.visible = false;
    const loader = new THREE.TextureLoader();
    for (const p of POSES) {
      const src = `${import.meta.env.BASE_URL}room/helper/${kind}.${p}.webp`;
      loader.load(
        src,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          tex.userData.src = src;
          this.tex.set(p, tex);
          loadMask(src, tex.image as HTMLImageElement);
          if (p === 'F') this.buildFront(tex.image as HTMLImageElement);
          const row = topRow(tex.image as HTMLImageElement);
          if (row !== undefined) this.topRows.set(p, row);
          if (p === 'A' && !this.failed) {
            this.ready = true;
            this.root.visible = true;
            this.show('A');
            onReady();
          }
        },
        undefined,
        () => {
          // A 都读不出来：整只退回 3D；别的姿势读不出来就用 A 代替
          if (p !== 'A') return;
          this.failed = true;
          onFail();
        },
      );
    }
  }

  private buildFront(img: HTMLImageElement) {
    const d = this.defs.F;
    const f = frontLayer(img, d);
    if (!f) return;
    this.frontMat.map = f.tex;
    this.frontMat.needsUpdate = true;
    this.front.scale.set((f.x1 - f.x0) / d.ppu, (f.y1 - f.y0) / d.ppu, 1);
    this.front.position.set(((f.x0 + f.x1) / 2 - d.base[0]) / d.ppu, (d.base[1] - (f.y0 + f.y1) / 2) / d.ppu, 0.03);
  }

  /** 每张姿势图最上面一行不透明的（耳羽尖）：气泡尖角对着它 */
  private topRows = new Map<ArtPose, number>();
  /** 看得见的最高点（耳羽尖）在图上的竖直位置（0 顶、1 底） */
  earV() {
    const d = this.def();
    return (this.topRows.get(this.pose) ?? d.headTop) / d.h;
  }

  private def(p = this.pose) {
    return this.defs[p];
  }

  /** 换图：卡片大小按这张图的宽高和 ppu，脚底点对准原点 */
  private show(p: ArtPose) {
    const tex = this.tex.get(p) ?? this.tex.get('A');
    if (!tex) return;
    if (!this.tex.has(p)) p = 'A';
    const changed = p !== this.pose || this.mat.map !== tex;
    this.pose = p;
    const d = this.def(p);
    this.mat.map = tex;
    this.mat.opacity = 1;
    this.mat.needsUpdate = true;
    this.card.userData.artSrc = tex.userData.src;
    this.card.scale.set(d.w / d.ppu, d.h / d.ppu, 1);
    this.card.position.set((d.w / 2 - d.base[0]) / d.ppu, (d.base[1] - d.h / 2) / d.ppu, 0);
    if (changed) this.swapT = 0;
  }

  /** 按大脑的状态挑一张（产品决定 3：平时站 A，欢呼 ≤ 2 秒，摸 / 喂 / 爱心用 F） */
  private choose(s: ArtState): ArtPose {
    if (this.force) return this.force;
    const a = s.action ?? '';
    if (s.held || s.flying || a === 'spin' || s.expr === 'dizzy') return 'D';
    if (s.walking) return s.left ? 'B.L' : 'B';
    if (SLEEP.has(a)) return 'E';
    if (s.petted || a === 'eat' || a === 'heart' || s.expr === 'love') return 'F';
    // 打招呼、欢呼这类短动作比“困了”优先（测试 12-22：夜里第一次见面闭着眼坐着说“看，我变成画里的样子啦”）
    if ((s.expr === 'laugh' || CHEER.has(a)) && this.t - this.actT < 2) return 'C';
    // 困了坐着睡（E），但说话的时候站着（A）：闭着眼坐着说话不对（测试 12-22 第 2 轮：夜里第一次见面招完手又坐下说完“还是我”）
    if (s.mood === 'sleepy' && !s.talking) return 'E';
    return 'A';
  }

  /** 排前后用：影子、身体卡片、零食（RoomScene 按家具前后给它们定画的先后） */
  parts() {
    return { shadow: this.shadow, card: this.card, food: this.food, front: this.front };
  }

  setTint(c: THREE.Color) {
    this.mat.color.copy(c);
    this.foodMat.color.copy(c);
    this.frontMat.color.copy(c);
    (this.shadow.material as THREE.MeshBasicMaterial).color.copy(c);
  }

  /** 卡片顶上（含耳羽）离脚底多高（世界单位，竖直方向）：气泡、名字跟着它 */
  topHeight() {
    const d = this.def();
    return d.base[1] / d.ppu / this.lift;
  }

  /** 点到的高度（离脚底，世界单位）算头 / 肚子 / 脚：脖子以上是头，最下面 16% 是脚 */
  partAt(dy: number): 'head' | 'belly' | 'foot' {
    const d = this.def();
    const py = d.base[1] - dy * this.lift * d.ppu;
    if (py < d.neckRow) return 'head';
    return py > d.base[1] - 0.16 * (d.base[1] - d.headTop) ? 'foot' : 'belly';
  }

  /** 脸（头那一块）在卡片上的范围（0～1，左上为原点）：气泡不盖脸 */
  faceUV() {
    const d = this.def();
    return { u0: (d.base[0] - d.headW / 2) / d.w, u1: (d.base[0] + d.headW / 2) / d.w, v0: d.headTop / d.h, v1: d.neckRow / d.h };
  }

  /** 测试用：头 / 肚子 / 脚在图上大概的竖直位置（0 顶、1 底） */
  partV(part: 'head' | 'belly' | 'foot') {
    const d = this.def();
    const y = part === 'head' ? (d.headTop + d.neckRow) / 2 : part === 'belly' ? (d.neckRow + d.base[1]) / 2 : d.base[1] - 0.07 * (d.base[1] - d.headTop);
    return y / d.h;
  }

  update(dt: number, camera: THREE.Camera | null, s: ArtState) {
    if (!this.ready) return;
    this.t += dt;
    const t = this.t;
    // 动作换了：记下开始的时间（欢呼 2 秒后回 A、晃 0.6 秒、转 0.6 秒）
    const key = `${s.expr ?? ''}|${s.action ?? ''}`;
    if (key !== this.actKey) {
      this.actKey = key;
      this.actT = t;
    }
    const p = this.choose(s);
    if (p !== this.pose) this.show(p);
    const d = this.def();
    const since = t - this.actT;
    const a = s.action ?? '';
    const calm = s.reduced;

    // ---- 正对镜头、竖着拉长
    if (camera) {
      _r.set(1, 0, 0).applyQuaternion(camera.quaternion);
      _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
      this.lift = Math.max(0.2, _u.y);
      _h.copy(_r).setY(0).normalize();
      _n.crossVectors(_h, UP);
      this.pivot.quaternion.setFromRotationMatrix(_m.makeBasis(_h, UP, _n));
      this.shadowHold.quaternion.copy(this.pivot.quaternion);
      // 卡片放在脚底往镜头挪 0.15 的深度（站在家具前面挡住家具，走到后面被挡住）
      _n.set(0, 0, 1).applyQuaternion(camera.quaternion);
      this.pivot.position.copy(_n).multiplyScalar(0.15);
    }
    this.pivot.scale.set(1, 1 / this.lift, 1);

    // ---- 程序动作（减少动态效果时都停，只换图）
    let hop = 0;
    let rz = 0;
    let sx = 1;
    let sy = 1;
    let px = 0;
    let py = 0;
    const up = s.lift > 0.15;
    if (this.wasUp && !up && !s.held) this.landT = 0;
    this.wasUp = up;
    if (!calm) {
      if (p === 'D' && s.flying) {
        // 甩飞：绕身体中间翻滚
        rz = t * 8;
        const cy = d.base[1] / d.ppu / 2;
        px = cy * Math.sin(rz);
        py = cy * (1 - Math.cos(rz));
      } else if (p === 'D' && s.held) {
        // 被拎：以头顶为轴摆 ±10°
        rz = Math.sin(t * 3) * 10 * DEG;
        const hy = (d.base[1] - d.headTop) / d.ppu;
        px = hy * Math.sin(rz);
        py = hy * (1 - Math.cos(rz));
      } else if (p === 'D' && a === 'spin' && since < 0.6) {
        sx = Math.cos((since / 0.3) * Math.PI * 2);
      } else if (s.walking) {
        hop = Math.abs(Math.sin(t * Math.PI * 2)) * 0.08;
        rz = Math.sin(t * Math.PI * 2) * 3 * DEG;
      } else {
        // 呼吸：以脚为轴，纵向 ±1.5%，0.5 Hz
        sy *= 1 + Math.sin(t * Math.PI) * 0.015;
        if (p === 'C' && a === 'jump') hop = Math.abs(Math.sin((since / 0.6) * Math.PI)) * 0.3;
        if ((a === 'wiggle' || a === 'face') && since < 0.6) rz = Math.sin(since * Math.PI * 8) * 6 * DEG;
        // 嚼：3 Hz 上下压扁
        if (p === 'F' && a === 'eat') sy *= 0.985 + Math.cos(t * Math.PI * 6) * 0.015;
      }
      if (this.landT < 1) {
        this.landT = Math.min(1, this.landT + dt / 0.12);
        const k = 1 - this.landT;
        sy *= 1 - 0.08 * k;
        sx *= 1 + 0.06 * k;
      }
      if (this.swapT < 1) {
        this.swapT = Math.min(1, this.swapT + dt / 0.15);
        const k = 0.96 + 0.04 * this.swapT;
        sx *= k;
        sy *= k;
      }
    } else {
      this.landT = this.swapT = 1;
    }
    this.anim.position.set(px, py + hop, 0);
    this.anim.rotation.z = rz;
    this.anim.scale.set(sx, sy, 1);

    // ---- 抱零食（F）：食物中心对准两只翅膀合拢那块，宽 = min(handW × 0.9, 头宽 × 30%)，顶边比脸盘最低点低 ≥ 0.05 个头高
    const food = p === 'F' && d.hand && FOODS.includes(s.prop) ? s.prop : '';
    if (food !== this.foodNow) {
      this.foodNow = food;
      this.foodMat.map?.dispose();
      this.foodMat.map = food ? emojiTexture(food) : null;
      this.foodMat.needsUpdate = true;
    }
    this.food.visible = !!food;
    this.front.visible = !!food && !!this.frontMat.map;
    if (food && d.hand) {
      // emoji 在画布里四周有留白，实际看得见的约占 0.82：放大回去，让看得见的宽 = 头宽 28%（测试 12-22 第 3 轮：只有 21～25%）
      const w = foodPx(d) / d.ppu / 0.82;
      this.food.scale.set(w, w, 1);
      this.food.position.set((d.hand[0] - d.base[0]) / d.ppu, (d.base[1] - d.hand[1]) / d.ppu, 0.02);
    }

    // ---- 影子：留在地上，离地越高越小越淡
    const off = s.lift + hop;
    const bodyW = (d.w - 12) / d.ppu;
    const k = Math.max(0.5, 1 - off / 3);
    // 宽 0.9 倍身宽、深 0.34 倍；中心在脚底点（两只脚外沿的中点，图上的 base）
    this.shadow.scale.set(bodyW * 0.9 * k, bodyW * 0.34 * k, 1);
    this.shadowHold.position.set(0, -s.lift + 0.012, 0);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = SHADOW_A * Math.max(0, 1 - off / 2.5);
  }

  dispose() {
    for (const t of this.tex.values()) t.dispose();
    this.tex.clear();
    this.foodMat.map?.dispose();
    this.frontMat.map?.dispose();
    this.frontMat.dispose();
    this.front.geometry.dispose();
    this.card.geometry.dispose();
    this.food.geometry.dispose();
    this.shadow.geometry.dispose();
    this.mat.dispose();
    this.foodMat.dispose();
    (this.shadow.material as THREE.Material).dispose();
    this.root.removeFromParent();
  }
}
