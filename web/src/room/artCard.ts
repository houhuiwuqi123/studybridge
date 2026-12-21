import * as THREE from 'three';

/**
 * 插画家具（2026-12-20 用户定：书屋家具从积木 3D 换成精美温馨的插画，见 art-work/room-illust/）
 *
 * 书屋镜头是正交、方向固定（水平 45°，屋里往下 34°，不能转不能缩放），所以按同一个角度画好的家具图
 * 贴在一张“永远正对镜头”的卡片上，看起来就和立体的一样。
 *
 * 深度：正交镜头里，卡片沿视线前后挪不改变它在屏幕上的样子，所以把卡片放在家具“离镜头最近的那个地面角”的深度上（再往前一点留给脚下的阴影）：
 *   - 墙、地板都在它后面，切不到图；
 *   - 助手站在家具前面（更近）就挡住家具，躲到家具后面就被挡住，和等距游戏的前后关系一样。
 * 点选：卡片是个长方形，透明的地方不算点到（按图的不透明度判断）。
 */
export interface ArtDef {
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
}

/** 卡片比最近的地面角再往镜头挪多少（书屋单位）：脚下的软阴影不被地板切掉 */
const SHADOW_MARGIN = 0.3;
/** 透明度低于这个当没点到 */
const HIT_ALPHA = 0.25;

const loader = new THREE.TextureLoader();
const masks = new Map<string, { w: number; h: number; a: Uint8ClampedArray } | null>();

/** 读图的不透明度（缩小到 128 宽，只用来判断点没点到） */
function loadMask(src: string, img: HTMLImageElement) {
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

/** 便签纸“今日任务”的贴图（和 catalog 里 3D 书桌上的一样） */
function noteTexture(font: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffe27a';
  ctx.fillRect(0, 0, 160, 160);
  ctx.fillStyle = '#f2c94c';
  ctx.fillRect(0, 0, 160, 22);
  ctx.fillStyle = '#d0453a';
  ctx.font = `bold 34px ${font}`;
  ctx.textAlign = 'center';
  ctx.fillText('今日任务', 80, 64);
  ctx.strokeStyle = '#c9a64a';
  ctx.lineWidth = 4;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(26, 94 + i * 22);
    ctx.lineTo(134, 94 + i * 22);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * 搭一件插画家具：返回的组和 3D 家具一样放进场景（位置、朝向由 RoomScene.place 定），
 * 每帧调 updateArtCard 让卡片正对镜头。图读不出来时调 onFail（RoomScene 换回 3D 积木）
 */
export function buildArtCard(def: ArtDef, font: string, onFail: () => void) {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0 });
  const card = new THREE.Mesh(new THREE.PlaneGeometry(def.w / def.ppu, def.h / def.ppu), mat);
  card.userData.artSrc = def.src;
  card.userData.artCard = true;
  g.add(card);
  loader.load(
    def.src,
    (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      mat.map = tex;
      mat.opacity = 1;
      mat.needsUpdate = true;
      loadMask(def.src, tex.image as HTMLImageElement);
    },
    undefined,
    () => onFail(),
  );
  if (def.note) {
    const s = 0.5;
    const note = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ map: noteTexture(font), transparent: true, depthWrite: false }));
    note.userData.note = true;
    note.userData.artNote = true;
    note.renderOrder = 1; // 和书桌同深度：画在书桌后面
    g.add(note);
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

/**
 * 卡片正对镜头、按图上的地面中心对齐、放到最近地面角的深度。
 * fw、fd：家具占地的宽和深（书屋单位，没转之前）；挂墙的传 0, 0（贴着墙，深度用自己的位置）
 */
export function updateArtCard(g: THREE.Group, camera: THREE.Camera, fw: number, fd: number) {
  const def = g.userData.art as ArtDef | undefined;
  if (!def) return;
  const back = _c.set(0, 0, 1).applyQuaternion(camera.quaternion); // 从场景指向镜头
  _r.set(1, 0, 0).applyQuaternion(camera.quaternion);
  _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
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
  // 图中心相对地面中心在屏幕上的偏移（单位）
  const ox = (def.w / 2 - def.base[0]) / def.ppu;
  const oy = (def.base[1] - def.h / 2) / def.ppu;
  _q.copy(g.quaternion).invert();
  for (const o of g.children) {
    const m = o as THREE.Mesh;
    let x = ox;
    let y = oy;
    let extra = 0;
    if (m.userData.artNote && def.note) {
      x = (def.note[0] - def.base[0]) / def.ppu;
      y = (def.base[1] - def.note[1]) / def.ppu;
      extra = 0.02;
    }
    _p.copy(_b).addScaledVector(_r, x).addScaledVector(_u, y).addScaledVector(back, near + extra);
    m.position.copy(g.worldToLocal(_p));
    m.quaternion.copy(_q).multiply(camera.quaternion);
    if (m.userData.artNote) m.rotateZ(0.12);
  }
}

/** 白天 / 傍晚 / 夜里给插画染个色（图本身画的是白天的光） */
export function tintArtCard(g: THREE.Group, light: string) {
  const c = light === 'night' ? 0x7d7896 : light === 'dusk' ? 0xf0d2b4 : 0xffffff;
  g.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
    if (m && (o as THREE.Mesh).isMesh) m.color.setHex(c);
  });
}
