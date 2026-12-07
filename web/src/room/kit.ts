import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * 搭家具用的小积木：圆角方块、圆柱、球、文字 / emoji 贴图。
 * 低多边形卡通风：颜色饱满、粗糙度高（不反光），像软陶 / 木头玩具。
 * 单位：1 = 地板上的一格
 */

export function mat(color: string | number, opts: { rough?: number; emissive?: string | number; emissiveIntensity?: number; metal?: number; transparent?: boolean; opacity?: number } = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.rough ?? 0.78,
    metalness: opts.metal ?? 0,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });
}

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

/** 圆角方块：中心在 (x, y, z) */
/** seg：圆角分几段（越多越圆滑，家具用 3） */
export function rbox(w: number, h: number, d: number, color: string | number | THREE.Material, x = 0, y = 0, z = 0, r = 0.06, seg = 2) {
  const radius = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  const m = color instanceof THREE.Material ? color : mat(color);
  return mesh(new RoundedBoxGeometry(w, h, d, seg, Math.max(0.001, radius)), m, x, y, z);
}

/** 放在地上的圆角方块：底面在 y */
export const block = (w: number, h: number, d: number, color: string | number | THREE.Material, x = 0, y = 0, z = 0, r = 0.06, seg = 2) => rbox(w, h, d, color, x, y + h / 2, z, r, seg);

export function cyl(rTop: number, rBottom: number, h: number, color: string | number | THREE.Material, x = 0, y = 0, z = 0, seg = 16) {
  const m = color instanceof THREE.Material ? color : mat(color);
  return mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), m, x, y + h / 2, z);
}

export function ball(r: number, color: string | number | THREE.Material, x = 0, y = 0, z = 0, seg = 16) {
  const m = color instanceof THREE.Material ? color : mat(color);
  return mesh(new THREE.SphereGeometry(r, seg, Math.max(8, seg - 4)), m, x, y, z);
}

export function cone(r: number, h: number, color: string | number, x = 0, y = 0, z = 0, seg = 12) {
  return mesh(new THREE.ConeGeometry(r, h, seg), mat(color), x, y + h / 2, z);
}

export function torus(r: number, tube: number, color: string | number, x = 0, y = 0, z = 0) {
  return mesh(new THREE.TorusGeometry(r, tube, 10, 28), mat(color), x, y, z);
}

/** 一块平板，正面朝 +z（贴墙的画、屏幕） */
export function plane(w: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  o.position.set(x, y, z);
  o.receiveShadow = true;
  return o;
}

export function group(...children: THREE.Object3D[]) {
  const g = new THREE.Group();
  children.forEach((c) => g.add(c));
  return g;
}

/** 画布贴图：draw 在 w × h 的画布上画 */
export function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';

/** 浮在空中的名字牌（总是朝着镜头） */
export function label(text: string, color = '#e8604c') {
  const pad = 26;
  const fs = 54;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = `800 ${fs}px ${FONT}`;
  const tw = Math.ceil(probe.measureText(text).width);
  const w = tw + pad * 2;
  const h = fs + 34;
  const tex = canvasTex(w, h, (ctx) => {
    ctx.fillStyle = 'rgba(70,45,20,0.18)';
    roundRect(ctx, 2, 6, w - 4, h - 8, h / 2);
    ctx.fill();
    ctx.fillStyle = '#fffaf0';
    roundRect(ctx, 2, 2, w - 4, h - 8, h / 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.font = `800 ${fs}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, (h - 6) / 2 + 2);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  const k = 0.0062;
  sp.scale.set(w * k, h * k, 1);
  sp.renderOrder = 10;
  return sp;
}

/** emoji 或字贴图（勋章、字母） */
export function emojiTex(text: string, size = 128, bg?: string) {
  return canvasTex(size, size, (ctx, w, h) => {
    if (bg) {
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = `${Math.round(size * 0.66)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + size * 0.04);
  });
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export { FONT };
