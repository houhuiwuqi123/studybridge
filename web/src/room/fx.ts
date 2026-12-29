import * as THREE from 'three';

/**
 * 书屋小特效 v1（设计总监 STYLE 15.6，产品 PRODUCT：不像奖励、只在书屋 / 院子显示时出、跟着事件出一次）。
 * 全部程序画：贴图开头画一次反复用；正对镜头的 3D 小贴片（Sprite），开深度测试，被家具挡住就跟着挡。
 * 同时最多 3 组、同一样最多 1 组（新的顶掉旧的）、同屏贴片 ≤ 12 片。
 */
export type FxKind = 'spark' | 'dust' | 'cloud' | 'clap' | 'sweat' | 'lens';

// 16（设计总监 fx2：烟尘 6 + 小云朵 5 同屏时踢中反光也要 3 道）
const MAX_PIECES = 16;
const MAX_GROUPS = 3;
const WALNUT = 'rgba(122,74,42,0.35)';

interface Piece {
  s: THREE.Sprite;
  /** 起点（世界） */
  x0: THREE.Vector3;
  /** 飘到哪（相对起点，世界） */
  move: THREE.Vector3;
  size: number;
  /** 放大到多少倍（烟尘 1 → 1.6） */
  grow: number;
  delay: number;
  rot: number;
}
interface Group {
  kind: FxKind;
  t: number;
  dur: number;
  /** 最晚那片的延迟（开组时算好，不每帧算） */
  maxDelay: number;
  pieces: Piece[];
}

export interface FxHost {
  /** 现在能不能出（书屋 / 院子正在显示、没开菜单卡片、页面看得见） */
  ok(): boolean;
  /** 助手在世界里多高（= Hs 对应的世界长度） */
  petH(): number;
  /** 每世界单位多少屏幕 px（算最小 px） */
  ppu(): number;
  /** 镜头的右、上方向（世界） */
  camAxes(): { right: THREE.Vector3; up: THREE.Vector3 };
  /** 夜里 / 在屋里（夜里吃场景夜色、不透明度 × 0.85） */
  light(): { night: boolean; inside: boolean };
}

let texCache: Record<string, THREE.Texture> | null = null;

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 细长四角反光：凹边，内半径 ≤ 外半径 0.3，奶油白芯、≤ 1 px 细黄边，不描边（STYLE 15.6：和奖励的实心金色五角星分开） */
function glintPath(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  const k = r * 0.22;
  g.beginPath();
  g.moveTo(cx, cy - r);
  g.quadraticCurveTo(cx + k, cy - k, cx + r * 0.72, cy);
  g.quadraticCurveTo(cx + k, cy + k, cx, cy + r);
  g.quadraticCurveTo(cx - k, cy + k, cx - r * 0.72, cy);
  g.quadraticCurveTo(cx - k, cy - k, cx, cy - r);
  g.closePath();
}

function textures() {
  if (texCache) return texCache;
  const glint = canvasTex(64, 64, (g) => {
    g.lineJoin = 'round';
    g.fillStyle = WALNUT;
    glintPath(g, 33, 33, 28);
    g.fill();
    g.fillStyle = '#f5c542';
    glintPath(g, 32, 32, 28);
    g.fill();
    g.fillStyle = '#fff4d6';
    glintPath(g, 32, 32, 26);
    g.fill();
  });
  // 烟尘：实心圆团（不做渐变光晕），颜色用材质色给（院子 / 屋里不同）；下沿垫一点 walnut
  const puff = canvasTex(64, 64, (g) => {
    g.fillStyle = 'rgba(122,74,42,0.15)';
    g.beginPath();
    g.arc(32, 34, 27, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(32, 32, 27, 0, Math.PI * 2);
    g.fill();
  });
  // 汗滴：dusty blue、左上一点奶油高光、walnut 1.5 px 描边
  const drop = canvasTex(64, 80, (g) => {
    const path = () => {
      g.beginPath();
      g.moveTo(32, 6);
      g.bezierCurveTo(44, 26, 54, 40, 54, 52);
      g.arc(32, 52, 22, 0, Math.PI, false);
      g.bezierCurveTo(10, 40, 20, 26, 32, 6);
      g.closePath();
    };
    g.save();
    g.translate(1.5, 1.5);
    g.fillStyle = WALNUT;
    path();
    g.fill();
    g.restore();
    g.fillStyle = '#8fb3d9';
    path();
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#7a4a2a';
    g.lineJoin = 'round';
    g.stroke();
    g.fillStyle = '#fffaf0';
    g.beginPath();
    g.ellipse(24, 46, 4, 7, -0.4, 0, Math.PI * 2);
    g.fill();
  });
  // 拍手动势线：3 条短弧（#f5c542 圆头 + walnut 下垫），一侧一张、另一侧镜像
  const arcs = (flip: boolean) =>
    canvasTex(64, 64, (g) => {
      if (flip) {
        g.translate(64, 0);
        g.scale(-1, 1);
      }
      g.lineCap = 'round';
      const line = (a: number, dx: number, dy: number) => {
        g.beginPath();
        g.arc(10 + dx, 32 + dy, 34, a - 0.2, a + 0.2);
        g.stroke();
      };
      for (const [col, off] of [
        [WALNUT, 1.5],
        ['#f5c542', 0],
      ] as const) {
        g.strokeStyle = col;
        g.lineWidth = 6;
        g.save();
        g.translate(off, off);
        line(-0.55, 0, 0);
        line(0, 4, 0);
        line(0.55, 0, 0);
        g.restore();
      }
    });
  // 刹停烟尘：边缘软的团（设计总监 fx2：实心圆在浅地板上像小毛球）
  const soft = canvasTex(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 4, 32, 32, 30);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.55, 'rgba(255,255,255,0.85)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.beginPath();
    g.arc(32, 32, 30, 0, Math.PI * 2);
    g.fill();
  });
  texCache = { glint, puff, soft, drop, arcR: arcs(false), arcL: arcs(true) };
  return texCache;
}

export class RoomFx {
  private groups: Group[] = [];
  private pool: THREE.Sprite[] = [];
  private free: THREE.Sprite[] = [];
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private _v = new THREE.Vector3();

  constructor(
    private parent: THREE.Object3D,
    private host: FxHost,
  ) {}

  private take(map: THREE.Texture) {
    let s = this.free.pop();
    if (!s) {
      if (this.pool.length >= MAX_PIECES) return null;
      s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: true, toneMapped: false }));
      s.renderOrder = 50;
      // 不进点击求交（架构师）
      s.raycast = () => undefined;
      this.pool.push(s);
    }
    const m = s.material;
    // 只在原来没贴图时才要重编（有贴图换贴图不用，架构师）
    if (!m.map) m.needsUpdate = true;
    m.map = map;
    m.rotation = 0;
    s.visible = true;
    this.parent.add(s);
    return s;
  }
  private drop(g: Group) {
    for (const p of g.pieces) {
      p.s.visible = false;
      p.s.removeFromParent();
      this.free.push(p.s);
    }
    g.pieces = [];
  }
  /** 开一组：同一样顶掉旧的；满 3 组顶掉最老的 */
  private open(kind: FxKind, dur: number) {
    const same = this.groups.find((g) => g.kind === kind);
    if (same) {
      this.drop(same);
      this.groups = this.groups.filter((g) => g !== same);
    }
    while (this.groups.length >= MAX_GROUPS) {
      const old = this.groups.shift()!;
      this.drop(old);
    }
    const g: Group = { kind, t: 0, dur, maxDelay: 0, pieces: [] };
    this.groups.push(g);
    return g;
  }
  /** 大小：k 倍 Hs，最小 px */
  private size(k: number, minPx: number) {
    return Math.max(k * this.host.petH(), minPx / Math.max(1e-6, this.host.ppu()));
  }
  private add(g: Group, map: THREE.Texture, at: THREE.Vector3, size: number, move: THREE.Vector3, o: { grow?: number; delay?: number; rot?: number; aspect?: number; color?: number } = {}) {
    const s = this.take(map);
    if (!s) return;
    s.position.copy(at);
    const a = o.aspect ?? 1;
    s.scale.set(size, size * a, 1);
    s.material.color.setHex(o.color ?? 0xffffff);
    s.material.opacity = 0;
    g.pieces.push({ s, x0: at.clone(), move, size, grow: o.grow ?? 1, delay: o.delay ?? 0, rot: o.rot ?? 0 });
    g.maxDelay = Math.max(g.maxDelay, o.delay ?? 0);
  }
  /** 反光 / 汗滴 / 开心：夜里不吃场景夜色（白乘夜色是灰褐，像脏点），直接降到奶油 #f3e6cf（设计总监 fx1） */
  private warmTint() {
    return this.host.light().night ? 0xf3e6cf : 0xffffff;
  }
  private tint(base = 0xffffff) {
    const l = this.host.light();
    if (!l.night) return base;
    // 3D 贴片吃场景夜色（屋里 0xa69480、院子 0x948690），再乘原色
    const c = new THREE.Color(base).multiply(new THREE.Color(l.inside ? 0xa69480 : 0x948690));
    return c.getHex();
  }

  /** 踢中：碰球点出细长四角反光，朝踢的反方向和两侧散开（不往脸上飞、不画在球上）；慢球只出 1 颗 */
  spark(at: { x: number; y: number; z: number }, dx: number, dz: number, slow: boolean) {
    if (this.reduced || !this.host.ok()) return;
    const T = textures();
    const g = this.open('spark', 0.4);
    const H = this.host.petH();
    const sizes: [number, number][] = slow ? [[0.1, 12]] : [
      [0.1, 12],
      [0.07, 9],
      [0.05, 7],
    ];
    const base = Math.atan2(-dz, -dx);
    sizes.forEach(([k, px], i) => {
      // 第一帧就扇形散开：相邻夹角 43°、离碰球点 0.03～0.06 Hs（设计总监 fx1：叠在一起糊成一团）
      const a = base + (i - (sizes.length - 1) / 2) * 0.75;
      const r0 = sizes.length === 1 ? 0 : (0.03 + 0.015 * i) * H;
      const move = new THREE.Vector3(Math.cos(a), 0.4, Math.sin(a)).normalize().multiplyScalar(0.1 * H);
      this.add(g, T.glint, new THREE.Vector3(at.x + Math.cos(a) * r0, at.y + 0.4 * r0, at.z + Math.sin(a) * r0), this.size(k, px), move, { rot: (15 * Math.PI) / 180, color: this.warmTint() });
    });
  }

  /** 镜片反光（望远镜，设计总监 15.5.1 第 6 条 12-29 改）：镜片左上一大一小 2 道，大的约 20 CSS px，0.6 s，只一次 */
  lens(big: THREE.Vector3, small: THREE.Vector3) {
    if (!this.host.ok()) return;
    const T = textures();
    const g = this.open('lens', 0.6);
    const z = new THREE.Vector3();
    this.add(g, T.glint, big, this.size(0, 20), z.clone(), { rot: (15 * Math.PI) / 180, color: this.warmTint() });
    this.add(g, T.glint, small, this.size(0, 11), z.clone(), { rot: (15 * Math.PI) / 180, color: this.warmTint(), delay: 0.06 });
  }

  /** 小烟尘（小跳 / 转圈落地、被撞刹停、快走急停）；big = 睡懒觉站起来落地的小云朵 */
  dust(feet: { x: number; y: number; z: number }[], big = false, stop = false) {
    if (this.reduced || !this.host.ok() || !feet.length) return;
    if (stop && !big) return this.stopDust(feet);
    const T = textures();
    const g = this.open(big ? 'cloud' : 'dust', big ? 0.45 : 0.4);
    const H = this.host.petH();
    const { right } = this.host.camAxes();
    const inside = this.host.light().inside;
    const col = this.tint(inside ? 0xe8dcc8 : 0xf6ead7);
    const n = big ? 5 : 3 * feet.length;
    const cx = feet.reduce((s, f) => s + f.x, 0) / feet.length;
    const cz = feet.reduce((s, f) => s + f.z, 0) / feet.length;
    const fy = Math.min(...feet.map((f) => f.y));
    for (let i = 0; i < Math.min(n, 6); i++) {
      const side = i % 2 ? 1 : -1;
      const k = big ? 0.07 + 0.03 * ((i * 37) % 10) / 10 : 0.05 + 0.03 * ((i * 53) % 10) / 10;
      const spread = (big ? 0.28 : 0.16) * H * (0.6 + 0.4 * Math.floor(i / 2));
      const at = new THREE.Vector3(cx + right.x * side * spread, fy + 0.02, cz + right.z * side * spread);
      this.add(g, T.puff, at, this.size(k, 4) * 2, new THREE.Vector3(0, 0.03 * H, 0), { grow: 1.6, color: col });
    }
  }

  /**
   * 刹停烟尘：每只脚 3 团（0.04 / 0.06 / 0.08 Hs，边缘软），往屏幕左右两边摆，至少 2 团露在身子轮廓外
   *（设计总监 fx2：原来只看到脚后一团）
   */
  private stopDust(feet: { x: number; y: number; z: number }[]) {
    const T = textures();
    const g = this.open('dust', 0.4);
    const H = this.host.petH();
    const { right } = this.host.camAxes();
    const inside = this.host.light().inside;
    const col = this.tint(inside ? 0xe8dcc8 : 0xf6ead7);
    const cx = feet.reduce((s, f) => s + f.x, 0) / feet.length;
    const cz = feet.reduce((s, f) => s + f.z, 0) / feet.length;
    const fy = Math.min(...feet.map((f) => f.y));
    const ks = [0.08, 0.04, 0.06];
    for (const side of [-1, 1]) {
      ks.forEach((k, j) => {
        // 身子半宽约 0.3 H：第 1 团挨着轮廓、后两团在外面
        const d = (0.26 + 0.1 * j) * H;
        const at = new THREE.Vector3(cx + right.x * side * d, fy + 0.02 + 0.015 * j * H, cz + right.z * side * d);
        const move = new THREE.Vector3(right.x * side * 0.05 * H, 0.03 * H, right.z * side * 0.05 * H);
        this.add(g, T.soft, at, this.size(k, 4) * 2, move, { grow: 1.6, color: col });
      });
    }
  }

  /** 开心：拍一下手，两只手外侧各 3 条短弧（不加星，STYLE 15.6 ③） */
  clap(head: THREE.Vector3) {
    if (!this.host.ok()) return;
    const T = textures();
    const g = this.open('clap', 0.4);
    const H = this.host.petH();
    const { right, up } = this.host.camAxes();
    const sz = this.size(0.08, 7) * 1.6;
    for (const side of [-1, 1]) {
      const at = this._v.copy(head).addScaledVector(up, -0.38 * H).addScaledVector(right, side * 0.42 * H).clone();
      this.add(g, side > 0 ? T.arcR : T.arcL, at, sz, new THREE.Vector3(), { color: this.warmTint() });
    }
  }

  /** 汗滴（说“哎呀”）：头上沿外侧，往下滑 0.05 Hs，共 0.8 s，同时只 1 滴 */
  sweat(head: THREE.Vector3) {
    if (!this.host.ok()) return;
    const T = textures();
    const g = this.open('sweat', 0.8);
    const H = this.host.petH();
    const { right, up } = this.host.camAxes();
    // 贴着头：head 是头顶上 0.25（气泡锚点）；头半径约 0.3 H，滴子放在 10 点半方向、离轮廓 2～6 px（设计总监 fx2：原来离 30 px 像台灯上的水珠）
    const sz = this.size(0.14, 12);
    const rH = 0.3 * H;
    const c = this._v.copy(head).addScaledVector(up, -0.25 - rH);
    // 测试员 polish2：按 0.45 倍滴子算，98～100% 的像素还压在头上（毛绒头比 0.3 H 大、偏上）——整颗推到轮廓外再留 4 px
    const d = rH + 8 / Math.max(1e-6, this.host.ppu()) + sz * 1.45;
    const at = c.addScaledVector(up, d * 0.707).addScaledVector(right, -d * 0.707).clone();
    this.add(g, T.drop, at, sz / 1.25, this.reduced ? new THREE.Vector3() : up.clone().multiplyScalar(-0.05 * H), { aspect: 1.25, color: this.warmTint() });
  }

  update(dt: number) {
    if (!this.groups.length) return;
    const l = this.host.light();
    const op = l.night ? 0.85 : 1;
    const dustA = l.inside ? 0.8 : 0.7;
    for (const g of this.groups) {
      g.t += dt;
      for (const p of g.pieces) {
        const t = g.t - p.delay;
        const u = THREE.MathUtils.clamp(t / g.dur, 0, 1);
        let a: number;
        let sc = 1;
        let mv = u;
        if (this.reduced) {
          // 原地 150 ms 淡入 → 停 → 300 ms 淡出，不动、不缩放、不转
          a = t < 0.15 ? t / 0.15 : t > g.dur - 0.3 ? Math.max(0, (g.dur - t) / 0.3) : 1;
          mv = 0;
        } else if (g.kind === 'spark') {
          // 0 → 1.1 → 1 用 120 ms、转 15°，往外飘，400 ms 内淡完
          sc = t < 0.08 ? (t / 0.08) * 1.1 : t < 0.12 ? 1.1 - ((t - 0.08) / 0.04) * 0.1 : 1;
          a = t < 0.2 ? 1 : Math.max(0, 1 - (t - 0.2) / 0.2);
          p.s.material.rotation = p.rot * Math.min(1, t / 0.12);
          mv = 1 - (1 - u) * (1 - u);
        } else if (g.kind === 'lens') {
          // 0 → 1.1 → 1 用 120 ms、转 15°，停到 0.3 s，再 0.3 s 淡完
          sc = t < 0.08 ? (t / 0.08) * 1.1 : t < 0.12 ? 1.1 - ((t - 0.08) / 0.04) * 0.1 : 1;
          a = t < 0.3 ? 1 : Math.max(0, 1 - (t - 0.3) / 0.3);
          p.s.material.rotation = p.rot * Math.min(1, t / 0.12);
          mv = 0;
        } else if (g.kind === 'dust' || g.kind === 'cloud') {
          sc = 1 + (p.grow - 1) * (1 - (1 - u) * (1 - u));
          a = (1 - u) * (g.kind === 'dust' ? dustA : 0.7);
        } else if (g.kind === 'clap') {
          // 0.15 s 弹出、0.25 s 淡掉
          sc = t < 0.15 ? 0.6 + 0.4 * (t / 0.15) : 1;
          a = t < 0.15 ? t / 0.15 : Math.max(0, 1 - (t - 0.15) / 0.25);
          mv = 0;
        } else {
          // 汗滴：120 ms 弹出，0.6 s 往下滑，最后 0.2 s 淡掉
          sc = t < 0.12 ? 0.5 + 0.5 * (t / 0.12) : 1;
          a = t < 0.6 ? 1 : Math.max(0, 1 - (t - 0.6) / 0.2);
          mv = THREE.MathUtils.clamp((t - 0.12) / 0.48, 0, 1);
        }
        p.s.position.copy(p.x0).addScaledVector(p.move, mv);
        const asp = p.s.scale.y / p.s.scale.x || 1;
        p.s.scale.set(p.size * sc, p.size * sc * asp, 1);
        p.s.material.opacity = (t < 0 ? 0 : a) * op;
      }
    }
    // 原地删掉放完的组（不每帧建新数组，架构师）
    for (let i = this.groups.length - 1; i >= 0; i--) {
      const g = this.groups[i];
      if (g.t < g.dur + g.maxDelay && g.pieces.length) continue;
      this.drop(g);
      this.groups.splice(i, 1);
    }
  }

  /** 空闲时先画好贴图、传上显卡（第一次出特效不卡） */
  warm(renderer: THREE.WebGLRenderer) {
    for (const t of Object.values(textures())) renderer.initTexture(t);
  }
  /** 收掉全部（离开书屋、开菜单） */
  clear() {
    for (const g of this.groups) this.drop(g);
    this.groups = [];
  }
  /** 离开书屋：收掉、释放池里的材质（贴图是模块级的，留着下次用） */
  dispose() {
    this.clear();
    for (const s of this.pool) {
      s.removeFromParent();
      s.material.dispose();
    }
    this.pool = [];
    this.free = [];
  }
  /** 测试看的：现在几组、几片 */
  debug() {
    return { groups: this.groups.map((g) => ({ kind: g.kind, t: +g.t.toFixed(3), n: g.pieces.length })), pieces: this.pool.filter((s) => s.visible).length };
  }
}
