import * as THREE from 'three';

/**
 * 插画家具（2026-12-20 用户定：书屋家具从积木 3D 换成精美温馨的插画，见 art-work/room-illust/）
 *
 * 书屋镜头是正交、方向固定（水平 45°，屋里往下 34°，不能转不能缩放），所以按同一个角度画好的家具图
 * 贴在一张“永远正对镜头”的卡片上，看起来就和立体的一样。
 *
 * 深度：正交镜头里，卡片沿视线前后挪不改变它在屏幕上的样子，所以把卡片放在家具“离镜头最近的那个地面角”的深度上（再往前一点留给脚下的阴影）：
 *   - 卡片竖直立着（只转水平方向、正对镜头，高度按镜头俯角拉长补回来）：高的家具（书架）顶上不会往后倒进后墙被切掉（2026-12-21 真机评审）；
 *   - 底边抬到地板上面，脚下的阴影不被地板切掉；
 *   - 助手站在家具前面（更近）就挡住家具，躲到家具后面就被挡住，和等距游戏的前后关系一样。
 * 点选：卡片是个长方形，透明的地方不算点到（按图的不透明度判断）。
 */
export interface ArtDef {
  /**
   * card（默认）：地上的家具，按书屋角度画、卡片正对镜头；
   * wall：挂墙的（窗、钟、荣誉墙、作品架），画正面平视图，平贴在墙上（正交镜头自己会把它斜过去）；
   * flat：平铺在地上的（地毯），画正上方俯视图，平铺在地板上
   * wall、flat 的 base 是图上对准位子中心的点（一般就是图中心）
   */
  kind?: 'card' | 'wall' | 'flat';
  /** 图片地址（web/public/room/ 下，透明底 webp） */
  src: string;
  /** 图片宽高（像素） */
  w: number;
  h: number;
  /** 家具地面中心（脚下正中）在图上的位置（像素，左上角为原点） */
  base: [number, number];
  /** 图上每个书屋单位多少像素（art-work/room-illust/guide.py 的 PPU 按缩放换算） */
  ppu: number;
  /** 家具实际多高（书屋单位）：名字牌放在它上面 */
  top: number;
  /** 书桌上的“今日任务”便签贴在图上哪里（像素） */
  note?: [number, number];
  /** 画上的灯泡在哪（像素）：傍晚、夜里在这里亮一团暖光（整张图被压暗时灯不能跟着暗，box 测试 12-21） */
  lamp?: [number, number];
  /** 灯罩下沿在图上的 y（像素）：这条线以上只有灯罩，夜里这一截自己发光、不跟着压暗（设计总监 lamp.yellow 第 1 轮） */
  shade?: number;
  /**
   * 卡片再往镜头挪多少（书屋单位）：两件插画挨着、按“最近地面角”排前后排错时用。
   * 椅子塞在书桌前：书桌占地大，最近的角比椅子还近，桌腿会画到椅子前面（测试 12-22），椅子往前挪一点
   */
  nudge?: number;
  /** 名字牌对准图上的这个 x（像素），不写就对准图中心（设计总监 12-22：“我的课本”对准那摞课本，让开墙上的东西） */
  labelX?: number;
  /** 名字牌再往上抬多少（屏幕单位）：宝箱上浮着字母块，名字牌离它们要 ≥ 12 px（设计总监 12-22） */
  labelUp?: number;
}

/** 灯光一团（中间暖白、往外淡成透明） */
let glowTex: THREE.Texture | null = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,240,200,0.95)');
  g.addColorStop(0.25, 'rgba(255,214,140,0.55)');
  g.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** 卡片比最近的地面角再往镜头挪多少（书屋单位）：脚下的软阴影不被地板切掉 */
const SHADOW_MARGIN = 0.3;
/** 透明度低于这个当没点到 */
const HIT_ALPHA = 0.25;

const loader = new THREE.TextureLoader();
const masks = new Map<string, { w: number; h: number; a: Uint8ClampedArray } | null>();

/** 读图的不透明度（缩小到 128 宽，只用来判断点没点到） */
export function loadMask(src: string, img: HTMLImageElement) {
  if (masks.has(src)) return;
  try {
    const w = 128;
    const h = Math.max(1, Math.round((img.height / img.width) * w));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const a = new Uint8ClampedArray(w * h);
    for (let i = 0; i < w * h; i++) a[i] = d[i * 4 + 3];
    masks.set(src, { w, h, a });
  } catch {
    masks.set(src, null); // 读不了（跨域等）：整张卡片都算点到
  }
}

/** 点到卡片的这个位置（uv）是不是图上不透明的地方 */
export function artHit(card: THREE.Object3D, uv: THREE.Vector2 | undefined) {
  const src = card.userData.artSrc as string | undefined;
  if (!src || !uv) return true;
  const m = masks.get(src);
  if (!m) return true;
  const x = Math.min(m.w - 1, Math.max(0, Math.floor(uv.x * m.w)));
  const y = Math.min(m.h - 1, Math.max(0, Math.floor((1 - uv.y) * m.h)));
  return m.a[y * m.w + x] / 255 >= HIT_ALPHA;
}

const boxes = new Map<string, { u0: number; v0: number; u1: number; v1: number } | null>();
/** 图上不透明部分（不透明度 ≥ 0.5）的包围盒，0～1、左上为原点；读不了图时 null（萤火虫在助手那块淡掉用） */
export function maskBox(src: string | undefined) {
  if (!src) return null;
  if (boxes.has(src)) return boxes.get(src)!;
  const m = masks.get(src);
  if (m === undefined) return null; // 还没读完，下次再算
  let out: { u0: number; v0: number; u1: number; v1: number } | null = null;
  if (m) {
    let x0 = m.w;
    let y0 = m.h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < m.h; y++)
      for (let x = 0; x < m.w; x++)
        if (m.a[y * m.w + x] >= 128) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    if (x1 >= 0) out = { u0: x0 / m.w, v0: y0 / m.h, u1: (x1 + 1) / m.w, v1: (y1 + 1) / m.h };
  }
  boxes.set(src, out);
  return out;
}

/**
 * 卡片上一个不透明的点（世界坐标）：从图上 (0.5, cv) 往外一圈圈找，找到图上实心的地方（测试点家具用，web/test/plan.json）
 */
export function artSolidPoint(card: THREE.Mesh, cv = 0.5): THREE.Vector3 | null {
  const m = masks.get(card.userData.artSrc as string);
  const geo = card.geometry as THREE.PlaneGeometry;
  const W = geo.parameters.width;
  const H = geo.parameters.height;
  const at = (u: number, v: number) => card.localToWorld(new THREE.Vector3((u - 0.5) * W, (0.5 - v) * H, 0));
  if (!m) return at(0.5, 0.5);
  for (let r = 0; r <= 0.5; r += 0.02)
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const u = 0.5 + r * Math.cos(a);
      const v = cv + r * Math.sin(a);
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      const x = Math.min(m.w - 1, Math.floor(u * m.w));
      const y = Math.min(m.h - 1, Math.floor(v * m.h));
      if (m.a[y * m.w + x] / 255 >= 0.6) return at(u, v);
    }
  return null;
}

/** 便签画多大、能点多大（书屋单位）：画 0.6，四周透明的一圈也算点到，点的范围 0.8（≥ 48pt） */
const NOTE_DRAW = 0.6;
const NOTE_HIT = 0.8;

/** 便签纸的贴图：只画横线和一个红对勾，“今日任务”由名字牌、任务条说（字太小看不清，真机评审） */
function noteTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const ctx = c.getContext('2d')!;
  const m = (160 * (1 - NOTE_DRAW / NOTE_HIT)) / 2; // 透明的一圈
  const s = 160 - m * 2;
  ctx.translate(m, m);
  ctx.fillStyle = '#ffe27a';
  ctx.beginPath();
  ctx.roundRect(0, 0, s, s, 8);
  ctx.fill();
  ctx.fillStyle = '#f2c94c';
  ctx.fillRect(0, 0, s, s * 0.16);
  ctx.strokeStyle = '#c9a64a';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(s * 0.4, s * (0.4 + i * 0.18));
    ctx.lineTo(s * 0.86, s * (0.4 + i * 0.18));
    ctx.stroke();
  }
  ctx.strokeStyle = '#d0453a';
  ctx.lineWidth = 8;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(s * 0.1, s * 0.52);
  ctx.lineTo(s * 0.18, s * 0.62);
  ctx.lineTo(s * 0.32, s * 0.4);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * 搭一件插画家具：返回的组和 3D 家具一样放进场景（位置、朝向由 RoomScene.place 定），
 * 每帧调 updateArtCard 让卡片正对镜头。图读不出来时调 onFail（RoomScene 换回 3D 积木）
 */
export function buildArtCard(def: ArtDef, onFail: () => void, onReady?: (tex: THREE.Texture) => void) {
  const g = new THREE.Group();
  // 不走色调映射：图本身就是最后的颜色（映射一遍会更橙更暗，真机评审）
  const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0, toneMapped: false });
  const card = new THREE.Mesh(new THREE.PlaneGeometry(def.w / def.ppu, def.h / def.ppu), mat);
  card.userData.artSrc = def.src;
  card.userData.artCard = true;
  g.add(card);
  // 挂墙、平铺的：位置固定，不用每帧转（updateArtCard 不管）
  const ox = (def.w / 2 - def.base[0]) / def.ppu;
  const oy = (def.base[1] - def.h / 2) / def.ppu;
  if (def.kind === 'wall') card.position.set(ox, oy, 0.03);
  else if (def.kind === 'flat') {
    card.rotation.x = -Math.PI / 2;
    card.position.set(ox, 0.002, -oy);
  }
  // 灯罩：同一张图只取灯罩那一截，叠在卡片前面一点；白天不显示，傍晚 / 夜里亮（tintArtCard）
  let shadeMat: THREE.MeshBasicMaterial | null = null;
  if (def.shade && (def.kind ?? 'card') === 'card') {
    shadeMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
    const geo = new THREE.PlaneGeometry(def.w / def.ppu, def.shade / def.ppu);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const v0 = 1 - def.shade / def.h;
    for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + uv.getY(i) * (1 - v0));
    const shade = new THREE.Mesh(geo, shadeMat);
    shade.userData.artShade = true;
    shade.renderOrder = 1;
    shade.visible = false;
    g.add(shade);
  }
  loader.load(
    def.src,
    (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      mat.map = tex;
      mat.opacity = 1;
      mat.needsUpdate = true;
      if (shadeMat) {
        shadeMat.map = tex;
        shadeMat.needsUpdate = true;
      }
      loadMask(def.src, tex.image as HTMLImageElement);
      onReady?.(tex);
    },
    undefined,
    () => onFail(),
  );
  if (def.note) {
    const note = new THREE.Mesh(new THREE.PlaneGeometry(NOTE_HIT, NOTE_HIT), new THREE.MeshBasicMaterial({ map: noteTexture(), transparent: true, depthWrite: false, toneMapped: false }));
    note.userData.note = true;
    note.userData.artNote = true;
    note.renderOrder = 1; // 和书桌同深度：画在书桌后面
    g.add(note);
  }
  if (def.lamp && (def.kind ?? 'card') === 'card') {
    // 横椭圆（宽:高约 1.6:1），中心在灯罩口和桌面之间：光往下照，不往墙上漫
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.95), new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    glow.userData.artGlow = true;
    glow.renderOrder = 2;
    glow.visible = false;
    g.add(glow);
  }
  g.userData.art = def;
  return g;
}

const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _c = new THREE.Vector3();
const _h = new THREE.Vector3();
const _n = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _w = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * 卡片正对镜头、按图上的地面中心对齐、放到最近地面角的深度。
 * fw、fd：家具占地的宽和深（书屋单位，没转之前）；挂墙的传 0, 0（贴着墙，深度用自己的位置）
 */
export function updateArtCard(g: THREE.Group, camera: THREE.Camera, fw: number, fd: number) {
  const def = g.userData.art as ArtDef | undefined;
  if (!def || (def.kind ?? 'card') !== 'card') return;
  const back = _c.set(0, 0, 1).applyQuaternion(camera.quaternion); // 从场景指向镜头
  _r.set(1, 0, 0).applyQuaternion(camera.quaternion);
  _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
  // 竖直往上 1 单位在屏幕上只有 cos(俯角) 高：卡片竖着立，高度要拉长 1 / cos 才和画的一样
  const lift = Math.max(0.2, _u.y);
  g.updateMatrixWorld();
  g.getWorldPosition(_b);
  // 最近的地面角离地面中心多近（沿视线）：占地四个角里挑最大的
  let near = 0;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      _p.set((sx * fw) / 2, 0, (sz * fd) / 2).applyQuaternion(g.quaternion);
      near = Math.max(near, _p.dot(back));
    }
  near += SHADOW_MARGIN;
  // 地面中心往镜头挪 near，会被抬高 near·sin(俯角)；图上地面中心以下的部分（脚下阴影）要整个在地板上面
  const below = (def.h - def.base[1]) / def.ppu;
  if (fw > 0 && back.y > 0.05) near = Math.max(near, below / (lift * back.y) + 0.02);
  // nudge 最后加：床靠右墙，卡片按最近的角放会伸出屋子外墙（院子里看得见床，测试 12-22），往回挪
  near += def.nudge ?? 0;
  // 卡片的朝向：水平向右是屏幕向右，竖直向上是世界向上，正面朝镜头那边
  _h.copy(_r).setY(0).normalize();
  _n.crossVectors(_h, UP);
  _w.setFromRotationMatrix(_m.makeBasis(_h, UP, _n));
  // 图中心相对地面中心在屏幕上的偏移（单位）
  const ox = (def.w / 2 - def.base[0]) / def.ppu;
  const oy = (def.base[1] - def.h / 2) / def.ppu;
  _q.copy(g.quaternion).invert();
  for (const o of g.children) {
    // 叠在插画上、自己摆位置的东西（宝箱上浮着的字母块等，catalog 的 StyleDef.extra）
    if (o.userData.artKeep) continue;
    const m = o as THREE.Mesh;
    let x = ox;
    let y = oy;
    let extra = 0;
    m.scale.set(1, 1 / lift, 1);
    if (m.userData.artNote && def.note) {
      x = (def.note[0] - def.base[0]) / def.ppu;
      y = (def.base[1] - def.note[1]) / def.ppu;
      extra = 0.02;
    } else if (m.userData.artShade && def.shade) {
      y = (def.base[1] - def.shade / 2) / def.ppu;
      extra = 0.01;
    } else if (m.userData.artGlow && def.lamp) {
      x = (def.lamp[0] - def.base[0]) / def.ppu;
      y = (def.base[1] - def.lamp[1]) / def.ppu;
      extra = 0.04;
    }
    _p.copy(_b).addScaledVector(back, near + extra).addScaledVector(_h, x).addScaledVector(UP, y / lift);
    m.position.copy(g.worldToLocal(_p));
    m.quaternion.copy(_q).multiply(_w);
    if (m.userData.artNote) m.rotateZ(0.08);
  }
  // 名字牌放在图的最高点再往上一点（屏幕上 0.3 单位）
  const top = (g.userData.artTop ??= new THREE.Vector3()) as THREE.Vector3;
  const lx = def.labelX !== undefined ? (def.labelX - def.base[0]) / def.ppu : ox;
  top.copy(_b).addScaledVector(back, near).addScaledVector(_h, lx).addScaledVector(UP, (def.base[1] / def.ppu + 0.3 + (def.labelUp ?? 0)) / lift);
}

/**
 * 白天 / 傍晚 / 夜里给插画染个色（图本身画的是白天的光）。
 * 夜里用暖深棕（设计总监 12-21 真机第 2 轮：原来的蓝紫灰 0x7d7896 让木头发灰，和旁边 3D 的暖木头不协调）；
 * lit：自己带灯的家具（书桌），夜里亮一点，像被自己的台灯照着
 */
export function tintArtCard(g: THREE.Group, light: string, lit = false) {
  const c = light === 'night' ? (lit ? 0xa08470 : 0x8a7468) : light === 'dusk' ? 0xf0d2b4 : 0xffffff;
  g.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
    if (!m || !(o as THREE.Mesh).isMesh) return;
    // 灯光一团：白天不亮，傍晚是夜里的 6 成（傍晚图本身亮，再叠满会比夜里还抢眼），夜里最亮；不跟着染色
    // 作品架空框的星星：白天 / 傍晚那层跟着染色，夜里换成不染色的夜光那层（设计总监 12-22）
    if (o.userData.nightOnly) {
      o.visible = light === 'night';
      return;
    }
    if (o.userData.dayOnly) o.visible = light !== 'night';
    if (o.userData.artGlow) {
      o.visible = light !== 'day';
      m.opacity = light === 'night' ? 1 : 0.4;
      return;
    }
    // 灯罩自己亮：夜里接近白天的颜色、偏暖（不超过白天），傍晚是夜里的 6 成
    if (o.userData.artShade) {
      o.visible = light !== 'day';
      m.color.setHex(0xfff0d8);
      m.opacity = light === 'night' ? 1 : 0.6;
      return;
    }
    m.color.setHex(light === 'night' && o.userData.nightTint ? o.userData.nightTint : c);
  });
}
