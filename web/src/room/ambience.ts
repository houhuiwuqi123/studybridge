import * as THREE from 'three';
import { GROUND } from './yard';
import type { YardStyle } from './layout';

/**
 * 书屋外面的天和天气：远处一块天空背景（白天蓝天白云、傍晚晚霞、夜里星星月亮，底下一排远山），
 * 整个画面里飘的东西（春天花瓣和蝴蝶、秋天落叶、冬天雪花），夜里院子和房前有萤火虫。
 * 跟着灯光（白天 / 傍晚 / 夜里）和院子的季节变；只做气氛，不能点
 */

type Mode = 'day' | 'dusk' | 'night';
type Fall = { kind: 'petal' | 'leaf' | 'snow'; count: number; speed: number; size: number; colors: string[] };

/** 镜头水平方向（从镜头往远处看）：天空背景沿着它放在房子后面 */
const AWAY = new THREE.Vector3(-1, 0, -1).normalize();
const SIDE = new THREE.Vector3(1, 0, -1).normalize();
/** 天空背景：离镜头对准点多远、多宽、多高（镜头往下看约 35°，地平线大约在屏幕上方 1/5 处，所以天只露出一条） */
const SKY_D = 12.5;
const SKY_W = 44;
const SKY_H = 22; // 镜头放平以后天空露得多，立高一些
/** 飘落的东西在这个范围里（院子 + 房子周围，房子里面不下） */
const BOX = { x0: -9, x1: 17, z0: -9, z1: 9, top: 9 };
const inHouse = (x: number, z: number) => Math.abs(x) < 5.6 && Math.abs(z) < 5.6;
/** 房子（含屋顶、屋檐、地台）多高、多宽（留点余量：雪片本身有大小） */
const HOUSE_TOP = 9.5;
const HOUSE_HALF = 6.4;
/** 助手在哪（RoomScene 每帧给）：雪也不能落在它脸上（box 测试 12-21） */
const pet = { on: false, x: 0, z: 0, y: 0 };
/** 镜头方向（水平角、俯角），RoomScene 每帧给：用来判断一片雪是不是挡在房子前面 */
const view = { sx: Math.SQRT1_2, sz: Math.SQRT1_2, tan: Math.tan((34 * Math.PI) / 180) };
/**
 * 这片东西在屏幕上是不是盖在房子上（真机评审：雪不能落进屋里、盖住助手的脸）：
 * 从它往镜头的反方向看过去，看到地面之前有没有穿过房子
 */
function overBox(x: number, y: number, z: number, cx: number, cz: number, half: number, bottom: number, top: number) {
  const s1 = (y - bottom) / view.tan; // 走多远（水平）降到方块底
  const s0 = Math.max(0, (y - top) / view.tan); // 走多远降到方块顶
  if (s1 <= s0) return false;
  // 水平线段 (x,z) - s·(sx,sz)，s 在 [s0, s1]，和方块（中心 cx,cz，半宽 half）有没有交点
  let lo = s0;
  let hi = s1;
  for (const [p, d] of [
    [x - cx, view.sx],
    [z - cz, view.sz],
  ]) {
    if (Math.abs(d) < 1e-6) {
      if (Math.abs(p) >= half) return false;
      continue;
    }
    let a = (p - half) / d;
    let b = (p + half) / d;
    if (a > b) [a, b] = [b, a];
    lo = Math.max(lo, a);
    hi = Math.min(hi, b);
    if (lo > hi) return false;
  }
  return true;
}
/** 这片雪在屏幕上盖在房子或助手身上（y 从院子地面算） */
const overHouse = (x: number, y: number, z: number) =>
  overBox(x, y, z, 0, 0, HOUSE_HALF, 0, HOUSE_TOP) || (pet.on && overBox(x, y, z, pet.x, pet.z, 0.9, pet.y - 0.1, pet.y + 2.6));

export class Ambience {
  readonly group = new THREE.Group();
  private sky: THREE.Mesh;
  private skyMat = new THREE.MeshBasicMaterial({ toneMapped: false, depthWrite: true, fog: false });
  private clouds: THREE.Sprite[] = [];
  private fall: THREE.Points | null = null;
  private fallVel: Float32Array = new Float32Array(0);
  private fallKind: Fall['kind'] | null = null;
  private flies: THREE.Points | null = null;
  /** 每只萤火虫现在的亮度倍数（在助手那块淡掉，往目标值慢慢靠） */
  private flyK = new Float32Array(0);
  /** 助手在屏幕上的椭圆（像素，已外放 6 px）和把世界坐标换成屏幕像素的函数；没有助手时 null */
  private shield: { cx: number; cy: number; rx: number; ry: number; toScreen: (v: THREE.Vector3, out: THREE.Vector2) => void } | null = null;
  private butterflies: THREE.Sprite[] = [];
  private mode: Mode = 'day';
  private yard: YardStyle | null = null;
  private pixelRatio = 1;

  constructor(target: THREE.Vector3, private reduced = false) {
    this.group.name = 'ambience';
    // 天空背景：竖着立在房子后面、正对镜头，底边贴着地面（地面到这里就“到天边”了）
    this.sky = new THREE.Mesh(new THREE.PlaneGeometry(SKY_W, SKY_H), this.skyMat);
    const at = target.clone().addScaledVector(AWAY, SKY_D);
    this.sky.position.set(at.x, GROUND + SKY_H / 2 - 0.05, at.z);
    this.sky.rotation.y = Math.PI / 4;
    this.sky.renderOrder = -1;
    this.group.add(this.sky);
    // 几朵云：在天空前面一点慢慢飘
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex(), transparent: true, depthWrite: false, toneMapped: false }));
      const k = 0.8 + (i % 3) * 0.3;
      s.scale.set(k * 2.2, k, 1);
      s.userData.along = -20 + i * 9;
      s.userData.h = 2.6 + (i % 2) * 1.1 + (i % 3) * 0.3;
      s.userData.speed = 0.18 + (i % 3) * 0.08;
      this.clouds.push(s);
      this.group.add(s);
    }
    this.placeClouds(target, 0);
    this.target = target.clone();
  }
  private target: THREE.Vector3;

  setPixelRatio(r: number) {
    this.pixelRatio = r;
    for (const p of [this.fall, this.flies]) if (p) (p.material as THREE.PointsMaterial).size = (p.userData.px as number) * r;
  }

  /** 灯光、院子变了 */
  set(mode: Mode, yard: YardStyle) {
    const changed = mode !== this.mode || yard.id !== this.yard?.id;
    this.mode = mode;
    this.yard = yard;
    if (!changed && this.skyMat.map) return;
    this.drawSky();
    for (const c of this.clouds) {
      c.visible = mode !== 'night';
      c.material.color.set(mode === 'dusk' ? 0xffc9b0 : 0xffffff);
    }
    this.setFall(this.reduced ? null : this.fallOf(yard));
    this.setFlies(!this.reduced && mode === 'night' && yard.tree !== 'pine');
    this.setButterflies(!this.reduced && mode === 'day' && yard.tree === 'round');
  }

  private fallOf(y: YardStyle): Fall | null {
    if (y.tree === 'autumn') return { kind: 'leaf', count: 70, speed: 0.9, size: 22, colors: ['#e8604c', '#f5a742', '#f5c542', '#c9752e'] };
    // 雪：暖白、小一点（真机评审：原来灰白、带暗圈，像屏幕上的灰尘）
    if (y.tree === 'pine') return { kind: 'snow', count: 170, speed: 0.7, size: 8, colors: ['#fffaf3'] };
    if (y.id === 'spring') return { kind: 'petal', count: 40, speed: 0.55, size: 14, colors: ['#f7b6c8', '#ffffff', '#fbd3e0'] };
    return null;
  }

  // ---------------------------------------------------------------- 天空
  private drawSky() {
    const y = this.yard!;
    const c = document.createElement('canvas');
    c.width = 1024;
    // 贴图和天空板一样的比例（不然竖着拉长）：原来的画只占离地 BAND 个单位那一段，上面接着画天顶的颜色
    const BAND = 9;
    const H = 210;
    c.height = Math.round((H * SKY_H) / BAND);
    const ctx = c.getContext('2d')!;
    const W = c.width;
    const top = this.mode === 'night' ? '#141a3a' : this.mode === 'dusk' ? '#6b5ca5' : y.sky[0];
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, W, c.height);
    if (this.mode === 'night') {
      // 高处也有星星
      for (let i = 0; i < 120; i++) {
        ctx.globalAlpha = 0.4 + ((i * 37) % 10) / 20;
        ctx.fillStyle = '#fff6d0';
        ctx.fillRect((i * 151.7) % W, (i * 61.3) % (c.height - H), i % 9 === 0 ? 3 : 2, i % 9 === 0 ? 3 : 2);
      }
      ctx.globalAlpha = 1;
    }
    ctx.save();
    ctx.translate(0, c.height - H);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    if (this.mode === 'night') {
      g.addColorStop(0, '#141a3a');
      g.addColorStop(0.75, '#2c3e66');
    } else if (this.mode === 'dusk') {
      g.addColorStop(0, '#6b5ca5');
      g.addColorStop(0.45, '#f29b8a');
      g.addColorStop(0.8, '#ffd29a');
    } else {
      g.addColorStop(0, y.sky[0]);
      g.addColorStop(0.8, y.sky[1]);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // 太阳 / 月亮：放在右上（院子那边的天上）
    const sx = W * 0.66;
    if (this.mode === 'night') {
      for (let i = 0; i < 90; i++) {
        const x = (i * 197.3) % W;
        const yy = ((i * 89.7) % (H * 0.78)) + 4;
        ctx.globalAlpha = 0.45 + ((i * 37) % 10) / 18;
        ctx.fillStyle = '#fff6d0';
        ctx.fillRect(x, yy, i % 7 === 0 ? 3 : 2, i % 7 === 0 ? 3 : 2);
      }
      ctx.globalAlpha = 1;
      const my = H * 0.5;
      const glow = ctx.createRadialGradient(sx, my, 10, sx, my, 80);
      glow.addColorStop(0, 'rgba(255,246,200,0.55)');
      glow.addColorStop(1, 'rgba(255,246,200,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sx - 90, my - 80, 180, 160);
      // 弯弯的月亮：亮圆减去一个错开的圆
      ctx.fillStyle = '#fff3c4';
      ctx.beginPath();
      ctx.arc(sx, my, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(sx + 12, my - 9, 23, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      // 被挖掉的地方补回夜空颜色
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#1d2650';
      ctx.fillRect(sx - 40, my - 40, 80, 80);
      ctx.globalCompositeOperation = 'source-over';
    } else if (this.mode === 'dusk') {
      ctx.fillStyle = 'rgba(255,170,90,0.95)';
      ctx.beginPath();
      ctx.arc(sx, H * 0.84, 40, Math.PI, Math.PI * 2);
      ctx.fill();
    } else {
      const glow = ctx.createRadialGradient(sx, H * 0.45, 8, sx, H * 0.45, 90);
      glow.addColorStop(0, 'rgba(255,250,210,0.95)');
      glow.addColorStop(0.35, 'rgba(255,240,170,0.6)');
      glow.addColorStop(1, 'rgba(255,240,170,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sx - 100, H * 0.45 - 90, 200, 180);
    }
    // 远山：两排起伏，越远越淡；最底下和地面颜色接上
    const hill = (base: number, amp: number, color: string, seed: number) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 16) ctx.lineTo(x, base - amp * (0.5 + 0.5 * Math.sin(x / 90 + seed) * Math.cos(x / 230 + seed * 2)));
      ctx.lineTo(W, H);
      ctx.fill();
    };
    const dark = this.mode === 'night' ? 0.45 : this.mode === 'dusk' ? 0.75 : 1;
    hill(H * 0.88, 22, shade(y.ground2, dark * 0.78), 1.3);
    hill(H * 0.95, 14, shade(y.ground, dark * 0.86), 4.1);
    ctx.restore();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.skyMat.map?.dispose();
    this.skyMat.map = t;
    this.skyMat.needsUpdate = true;
  }

  private placeClouds(target: THREE.Vector3, t: number) {
    for (const c of this.clouds) {
      const span = SKY_W;
      let a = c.userData.along + t * c.userData.speed;
      a = ((((a + span / 2) % span) + span) % span) - span / 2;
      const p = target.clone().addScaledVector(AWAY, SKY_D - 0.6).addScaledVector(SIDE, a);
      c.position.set(p.x, GROUND + c.userData.h, p.z);
    }
  }

  // ---------------------------------------------------------------- 飘落的东西
  private setFall(f: Fall | null) {
    if (this.fall) {
      this.fall.geometry.dispose();
      (this.fall.material as THREE.PointsMaterial).map?.dispose();
      (this.fall.material as THREE.Material).dispose();
      this.fall.removeFromParent();
      this.fall = null;
    }
    this.fallKind = f?.kind ?? null;
    if (!f) return;
    const pos = new Float32Array(f.count * 3);
    const col = new Float32Array(f.count * 3);
    this.fallVel = new Float32Array(f.count * 2);
    const c = new THREE.Color();
    for (let i = 0; i < f.count; i++) {
      spawn(pos, i, GROUND + Math.random() * BOX.top);
      c.set(f.colors[i % f.colors.length]);
      col.set([c.r, c.g, c.b], i * 3);
      this.fallVel[i * 2] = f.speed * (0.7 + Math.random() * 0.6);
      this.fallVel[i * 2 + 1] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // 贴图按预乘透明度上传（画布透明处是黑的，不预乘会在边上混出一圈暗边），混合也按预乘算（ONE, 1-a）。
    // 不能再开 premultipliedAlpha：那会让着色器再乘一遍透明度，雪芯变灰（12-21 box 测试量到暗圈）。不走色调映射，白就是白
    const tex = fallTex(f.kind);
    tex.premultiplyAlpha = true;
    const mat = new THREE.PointsMaterial({
      size: f.size * this.pixelRatio,
      map: tex,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      alphaTest: 0.05,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.fall = new THREE.Points(geo, mat);
    this.fall.userData.px = f.size;
    this.fall.frustumCulled = false;
    this.group.add(this.fall);
  }

  // ---------------------------------------------------------------- 萤火虫
  private setFlies(on: boolean) {
    if (this.flies) {
      this.flies.geometry.dispose();
      (this.flies.material as THREE.PointsMaterial).map?.dispose();
      (this.flies.material as THREE.Material).dispose();
      this.flies.removeFromParent();
      this.flies = null;
    }
    if (!on) return;
    const n = 36;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const base: number[] = [];
    for (let i = 0; i < n; i++) {
      // 大多在院子里，少数在房子前面
      const inYard = i % 4 !== 0;
      const x = inYard ? 6.5 + Math.random() * 7 : -4 + Math.random() * 9;
      const z = inYard ? -4.5 + Math.random() * 9.5 : 5.6 + Math.random() * 2;
      base.push(x, GROUND + 0.4 + Math.random() * 1.8, z, Math.random() * 10);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({ size: 10 * this.pixelRatio, map: dotTex(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.flies = new THREE.Points(geo, mat);
    this.flies.userData.px = 10;
    this.flies.userData.base = base;
    this.flyK = new Float32Array(n).fill(1);
    this.flies.frustumCulled = false;
    this.group.add(this.flies);
  }

  // ---------------------------------------------------------------- 蝴蝶（春天白天，在院子的花边上飞）
  private setButterflies(on: boolean) {
    for (const b of this.butterflies) {
      b.material.map?.dispose();
      b.material.dispose();
      b.removeFromParent();
    }
    this.butterflies = [];
    if (!on) return;
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: emojiSprite('🦋'), transparent: true, depthWrite: false }));
      s.scale.set(0.55, 0.55, 1);
      s.userData.cx = 7.5 + i * 2.4;
      s.userData.cz = 4.2 - i * 3.2;
      s.userData.ph = i * 2.1;
      this.butterflies.push(s);
      this.group.add(s);
    }
  }

  // ---------------------------------------------------------------- 每帧
  /** 助手站在哪（y 从院子地面算）；null：不管它 */
  setPet(p: { x: number; z: number; y: number } | null) {
    pet.on = !!p;
    if (p) Object.assign(pet, p);
  }

  /** 有没有萤火虫（有才要每帧量助手在屏幕上的包围盒） */
  get hasFlies() {
    return !!this.flies;
  }

  /**
   * 助手这一帧在屏幕上的包围盒（像素）和换算函数：萤火虫在它的内切椭圆（外放 6 px）那块淡掉，不按射线排先后
   * （设计总监 pet3d 第 3 轮：像雪一样躲开助手；只改亮度，不挪位置、不改大小颜色）。null：没有助手 / 助手在小屋里
   */
  setShield(rect: { l: number; t: number; r: number; b: number; up?: number; down?: number } | null, toScreen?: (v: THREE.Vector3, out: THREE.Vector2) => void) {
    if (!rect || !toScreen) {
      this.shield = null;
      return;
    }
    const PAD = 6;
    // up / down：剪影在上面 / 下面露出椭圆时只放那一边（设计总监 12-25 第 2 轮：up 是 cy −= up、ry += up；down 是 cy += down、ry += down；不加左右）
    const up = rect.up ?? 0;
    const down = rect.down ?? 0;
    this.shield = {
      cx: (rect.l + rect.r) / 2,
      cy: (rect.t + rect.b) / 2 - up + down,
      rx: (rect.r - rect.l) / 2 + PAD,
      ry: (rect.b - rect.t) / 2 + PAD + up + down,
      toScreen,
    };
  }

  /** 镜头的水平角、俯角（弧度）：判断雪是不是挡在房子前面 */
  setView(yaw: number, pitch: number) {
    view.sx = Math.sin(yaw);
    view.sz = Math.cos(yaw);
    view.tan = Math.tan(Math.max(0.1, pitch));
  }

  update(dt: number, t: number) {
    this.placeClouds(this.target, t);
    if (this.fall) {
      const a = this.fall.geometry.getAttribute('position') as THREE.BufferAttribute;
      const p = a.array as Float32Array;
      const n = p.length / 3;
      const sway = this.fallKind === 'leaf' ? 0.9 : this.fallKind === 'petal' ? 0.6 : 0.3;
      for (let i = 0; i < n; i++) {
        const v = this.fallVel[i * 2];
        const ph = this.fallVel[i * 2 + 1];
        p[i * 3 + 1] -= v * dt;
        p[i * 3] += (Math.sin(t * 1.3 + ph) * sway + 0.15) * dt;
        p[i * 3 + 2] += Math.cos(t * 1.1 + ph) * sway * 0.5 * dt;
        // 落到地上，或者飘进了房子（房子是剖开的，看得到里面）：从上面重新落
        if (p[i * 3 + 1] < GROUND + 0.02 || inHouse(p[i * 3], p[i * 3 + 2])) spawn(p, i, GROUND + BOX.top);
        // 刚从上面重新落的这一帧也要查（12-21 box 测试：屋里那一两片就是刚重落、还没查的）
        if (this.fallKind === 'snow' && overHouse(p[i * 3], p[i * 3 + 1] - GROUND, p[i * 3 + 2])) p[i * 3 + 1] = -99; // 先藏起来，下一帧从上面重新落
      }
      a.needsUpdate = true;
    }
    if (this.flies) {
      const base = this.flies.userData.base as number[];
      const pa = this.flies.geometry.getAttribute('position') as THREE.BufferAttribute;
      const ca = this.flies.geometry.getAttribute('color') as THREE.BufferAttribute;
      const p = pa.array as Float32Array;
      const c = ca.array as Float32Array;
      const sh = this.shield;
      // 光团看得见的半径 R（屏幕像素）：正交镜头下点的大小不随远近变，贴图的光晕在 0.89 半径处降到约 5%
      const R = ((this.flies.userData.px as number) / 2) * 0.89;
      const ease = 1 - Math.exp(-dt / 0.25); // 时间常数 250 ms：一只只柔柔地暗下去、再亮起来
      for (let i = 0; i < base.length / 4; i++) {
        const x = base[i * 4];
        const y = base[i * 4 + 1];
        const z = base[i * 4 + 2];
        const ph = base[i * 4 + 3];
        p[i * 3] = x + Math.sin(t * 0.4 + ph) * 0.8;
        p[i * 3 + 1] = y + Math.sin(t * 0.9 + ph * 2) * 0.3;
        p[i * 3 + 2] = z + Math.cos(t * 0.35 + ph) * 0.8;
        let goal = 1;
        if (sh) {
          sh.toScreen(_fv.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]), _fs);
          const dx = _fs.x - sh.cx;
          const dy = _fs.y - sh.cy;
          const q = Math.hypot(dx / sh.rx, dy / sh.ry); // 1 = 在椭圆边上
          const dist = Math.hypot(dx, dy);
          const d = q > 1e-6 ? dist * (1 - 1 / q) : -Math.min(sh.rx, sh.ry); // 到椭圆边的距离（里面为负）
          goal = smooth(0.2 * R, R, d);
        }
        const kf = (this.flyK[i] += (goal - this.flyK[i]) * ease);
        const k = Math.max(0, Math.sin(t * 1.7 + ph * 3)) ** 2 * kf;
        c[i * 3] = 1 * k;
        c[i * 3 + 1] = 0.95 * k;
        c[i * 3 + 2] = 0.45 * k;
      }
      pa.needsUpdate = true;
      ca.needsUpdate = true;
    }
    for (const b of this.butterflies) {
      const ph = b.userData.ph as number;
      b.position.set(b.userData.cx + Math.sin(t * 0.6 + ph) * 1.4, GROUND + 0.9 + Math.abs(Math.sin(t * 3 + ph)) * 0.35, b.userData.cz + Math.cos(t * 0.5 + ph) * 1.1);
      // 扇翅膀：横向一缩一放
      b.scale.x = 0.55 * (0.55 + 0.45 * Math.abs(Math.sin(t * 9 + ph)));
    }
  }

  dispose() {
    this.setFall(null);
    this.setFlies(false);
    this.setButterflies(false);
    this.skyMat.map?.dispose();
    this.skyMat.dispose();
    this.sky.geometry.dispose();
    for (const c of this.clouds) {
      c.material.map?.dispose();
      c.material.dispose();
    }
    this.group.removeFromParent();
  }
}

const _fv = new THREE.Vector3();
const _fs = new THREE.Vector2();
function smooth(a: number, b: number, x: number) {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/** 在房子外面随便找个地方放第 i 个飘落的点 */
function spawn(p: Float32Array, i: number, y: number) {
  let x = 0;
  let z = 0;
  do {
    x = BOX.x0 + Math.random() * (BOX.x1 - BOX.x0);
    z = BOX.z0 + Math.random() * (BOX.z1 - BOX.z0);
  } while (inHouse(x, z));
  p[i * 3] = x;
  p[i * 3 + 1] = y;
  p[i * 3 + 2] = z;
}

/** 颜色乘一个亮度系数 */
function shade(hex: string, k: number) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `#${c.getHexString()}`;
}

function canvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function cloudTex() {
  return canvas(256, 128, (ctx) => {
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    for (const [x, y, r] of [
      [70, 80, 38],
      [120, 62, 50],
      [176, 78, 40],
      [100, 92, 34],
      [150, 94, 34],
    ])
      ctx.beginPath(), ctx.arc(x, y, r, 0, Math.PI * 2), ctx.fill();
  });
}

/** 飘落的形状（颜色由每个点自己的颜色给，这里画白色） */
function fallTex(kind: Fall['kind']) {
  return canvas(64, 64, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.translate(32, 32);
    if (kind === 'snow') {
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.8)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'leaf') {
      ctx.rotate(0.6);
      ctx.beginPath();
      ctx.moveTo(0, -26);
      ctx.quadraticCurveTo(22, -6, 0, 26);
      ctx.quadraticCurveTo(-22, -6, 0, -26);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.lineTo(0, 24);
      ctx.stroke();
    } else {
      ctx.rotate(-0.4);
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 22, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function dotTex() {
  return canvas(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
}

function emojiSprite(e: string) {
  return canvas(96, 96, (ctx) => {
    ctx.font = '72px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(e, 48, 54);
  });
}
