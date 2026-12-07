import * as THREE from 'three';
import { canvasTex } from './kit';

/**
 * 暖木小屋的质感（2026-12-07：照着用户给的图1，暖色、木头、灰泥、藤蔓）：
 *   贴图：灰泥墙、宽木地板、木纹、屋顶瓦片、编织圆地毯；
 *   小部件：藤蔓（一根茎 + 一串叶子，叶子用 InstancedMesh 一次画完）、弧形木撑。
 * 贴图都是 256 的画布、上下左右能接上（重复铺不露缝）；颜色可以换（paint 的时候传底色）。
 */

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

/** 固定种子的随机数：每次画出来一样 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 画一个能接上的东西：靠边的话在对边再画一次 */
function wrap(w: number, h: number, x: number, y: number, r: number, fn: (x: number, y: number) => void) {
  for (const dx of [-w, 0, w])
    for (const dy of [-h, 0, h]) {
      const X = x + dx;
      const Y = y + dy;
      if (X + r < 0 || X - r > w || Y + r < 0 || Y - r > h) continue;
      fn(X, Y);
    }
}

/** 灰泥墙：底色上一块块很淡的深浅斑（手抹的感觉）+ 细砂点 */
export const plaster =
  (base: string, seed = 7): Draw =>
  (ctx, w, h) => {
    const r = rng(seed);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 46; i++) {
      const x = r() * w;
      const y = r() * h;
      const rad = 18 + r() * 46;
      const lightBlob = r() > 0.45;
      wrap(w, h, x, y, rad, (X, Y) => {
        const g = ctx.createRadialGradient(X, Y, 0, X, Y, rad);
        g.addColorStop(0, lightBlob ? 'rgba(255,248,232,0.16)' : 'rgba(120,70,30,0.07)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(X - rad, Y - rad, rad * 2, rad * 2);
      });
    }
    for (let i = 0; i < 2200; i++) {
      ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(90,50,20,0.06)';
      ctx.fillRect(r() * w, r() * h, 1.5, 1.5);
    }
  };

/** 木纹：一道道弯弯的深色细纹（竖着走），给木板、木梁用 */
function grain(ctx: CanvasRenderingContext2D, x0: number, x1: number, h: number, dark: string, r: () => number, n: number) {
  ctx.strokeStyle = dark;
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0);
    const amp = 1 + r() * 3;
    const ph = r() * 6.28;
    const k = 1 + Math.floor(r() * 2);
    ctx.globalAlpha = 0.08 + r() * 0.14;
    ctx.lineWidth = 0.6 + r() * 1.2;
    ctx.beginPath();
    for (let y = 0; y <= h; y += 8) {
      const xx = x + Math.sin((y / h) * Math.PI * 2 * k + ph) * amp;
      if (y === 0) ctx.moveTo(xx, y);
      else ctx.lineTo(xx, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** 宽木地板：每块板深浅不一、有木纹和几个节疤，板缝深色，板头错开 */
export const warmPlanks =
  (base: string, dark: string, seed = 3): Draw =>
  (ctx, w, h) => {
    const r = rng(seed);
    const n = 4;
    const pw = w / n;
    for (let i = 0; i < n; i++) {
      const x = i * pw;
      // 每块板两段，接头的位置错开
      const cut = (0.25 + r() * 0.5) * h;
      for (const [y0, y1] of [
        [0, cut],
        [cut, h],
      ]) {
        const g = ctx.createLinearGradient(x, 0, x + pw, 0);
        const k = (r() - 0.5) * 0.12;
        g.addColorStop(0, shade(base, k - 0.03));
        g.addColorStop(0.5, shade(base, k + 0.03));
        g.addColorStop(1, shade(base, k - 0.04));
        ctx.fillStyle = g;
        ctx.fillRect(x, y0, pw, y1 - y0);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, 0, pw, h);
      ctx.clip();
      grain(ctx, x + 2, x + pw - 2, h, dark, r, 9);
      // 节疤
      if (r() > 0.35) {
        const kx = x + pw * (0.3 + r() * 0.4);
        const ky = r() * h;
        ctx.strokeStyle = dark;
        for (let k = 0; k < 3; k++) {
          ctx.globalAlpha = 0.25 - k * 0.06;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(kx, ky, 2 + k * 2.5, 5 + k * 4, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      // 接头缝（画布上下边也算一道：重复铺时上下两段颜色不同，正好是板头）
      ctx.fillStyle = dark;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(x, cut - 1, pw, 2);
      ctx.fillRect(x, 0, pw, 1);
      ctx.fillRect(x, h - 1, pw, 1);
      ctx.globalAlpha = 1;
      // 板缝：深色一道 + 旁边一丝亮边（像有一点倒角）
      ctx.fillStyle = dark;
      ctx.globalAlpha = 0.7;
      ctx.fillRect(x, 0, 2, h);
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 2, 0, 1, h);
      ctx.globalAlpha = 1;
    }
  };

/**
 * 木头（梁、柱、门板）：白底的木纹，乘上材质的颜色。
 * horizontal：木纹横着走（横梁、踢脚线：贴图的 u 沿着长边）；planks > 0 时竖着画几道板缝
 */
export function woodTex(repeat: [number, number] = [1, 1], opts: { planks?: number; horizontal?: boolean; seed?: number } = {}) {
  const planks = opts.planks ?? 0;
  const hz = !!opts.horizontal;
  return canvasTex(
    hz ? 256 : 128,
    hz ? 128 : 256,
    (ctx, W, H) => {
      const r = rng(opts.seed ?? 11);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      // 横着的：把画布转 90° 再按竖的画
      if (hz) {
        ctx.translate(0, H);
        ctx.rotate(-Math.PI / 2);
      }
      const w = hz ? H : W;
      const h = hz ? W : H;
      grain(ctx, 0, w, h, '#6b4226', r, 16);
      for (let i = 1; i <= planks; i++) {
        const x = (i * w) / (planks + 1);
        ctx.fillStyle = 'rgba(70,40,20,0.45)';
        ctx.fillRect(x - 1, 0, 2, h);
      }
    },
    repeat,
  );
}

/** 屋顶瓦片：一排排圆头的小瓦，上亮下暗（白底，乘上屋顶颜色） */
export function shingleTex(repeat: [number, number]) {
  return canvasTex(
    256,
    256,
    (ctx, w, h) => {
      const r = rng(5);
      ctx.fillStyle = '#d9d2c8';
      ctx.fillRect(0, 0, w, h);
      const rows = 6;
      const cols = 6;
      const rh = h / rows;
      const cw = w / cols;
      for (let j = rows; j >= -1; j--) {
        const off = (j % 2) * cw * 0.5;
        for (let i = -1; i <= cols; i++) {
          const x = i * cw + off;
          const y = j * rh;
          const g = ctx.createLinearGradient(0, y - rh * 0.2, 0, y + rh);
          const v = 0.9 + r() * 0.1;
          g.addColorStop(0, `rgba(${255 * v | 0},${255 * v | 0},${255 * v | 0},1)`);
          g.addColorStop(1, `rgba(${200 * v | 0},${192 * v | 0},${182 * v | 0},1)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(x + 2, y - rh * 0.2);
          ctx.lineTo(x + cw - 2, y - rh * 0.2);
          ctx.lineTo(x + cw - 2, y + rh * 0.55);
          ctx.quadraticCurveTo(x + cw - 2, y + rh, x + cw / 2, y + rh);
          ctx.quadraticCurveTo(x + 2, y + rh, x + 2, y + rh * 0.55);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(80,50,30,0.25)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    },
    repeat,
  );
}

/** 编织圆地毯：一圈圈辫子纹，两种颜色交替（贴在圆柱的顶面上，顶面的贴图是整张画布里的一个圆） */
export function wovenRugTex(a: string, b: string, c: string) {
  return canvasTex(512, 512, (ctx, w) => {
    const cx = w / 2;
    ctx.fillStyle = a;
    ctx.fillRect(0, 0, w, w);
    const rings = 11;
    for (let i = rings; i >= 1; i--) {
      const rad = (i / rings) * (w / 2);
      ctx.fillStyle = i === rings || i % 4 === 0 ? b : i % 4 === 2 ? c : a;
      ctx.beginPath();
      ctx.arc(cx, cx, rad, 0, Math.PI * 2);
      ctx.fill();
      // 辫子纹：一圈斜斜的短道
      const n = Math.round(rad / 3.2);
      ctx.strokeStyle = 'rgba(80,50,25,0.22)';
      ctx.lineWidth = 1.4;
      const band = (w / 2 / rings) * 0.8;
      for (let k = 0; k < n; k++) {
        const t = (k / n) * Math.PI * 2;
        const r0 = rad - band;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(t) * r0, cx + Math.sin(t) * r0);
        ctx.lineTo(cx + Math.cos(t + 0.06) * (rad - 2), cx + Math.sin(t + 0.06) * (rad - 2));
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,245,225,0.25)';
      ctx.beginPath();
      ctx.arc(cx, cx, rad - 1, 0, Math.PI * 2);
      ctx.stroke();
    }
  });
}

/**
 * 藤蔓：沿着 pts 走的一根细茎，两边长满叶子。叶子是压扁的小球，一次画完（InstancedMesh），不投影（省）。
 * leaves：每个单位长度几片叶子
 */
export function vine(pts: THREE.Vector3[], seed = 1, leaves = 9) {
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(pts);
  const len = curve.getLength();
  const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, Math.round(len * 6)), 0.025, 4, false), new THREE.MeshStandardMaterial({ color: '#6b8a3a', roughness: 0.9 }));
  g.add(stem);
  const n = Math.max(3, Math.round(len * leaves));
  const geo = new THREE.SphereGeometry(0.12, 7, 5);
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75 });
  const inst = new THREE.InstancedMesh(geo, m, n);
  const r = rng(seed * 97 + 3);
  const greens = ['#5f9e3e', '#78b84a', '#4d8a34', '#8cc65a'].map((c) => new THREE.Color(c));
  const o = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    const p = curve.getPointAt((i + r() * 0.8) / n);
    o.position.set(p.x + (r() - 0.5) * 0.22, p.y + (r() - 0.5) * 0.22, p.z + (r() - 0.5) * 0.22);
    o.rotation.set(r() * 6.28, r() * 6.28, r() * 6.28);
    const s = 0.7 + r() * 0.6;
    o.scale.set(s, s * 0.42, s * 0.75);
    o.updateMatrix();
    inst.setMatrixAt(i, o.matrix);
    inst.setColorAt(i, greens[i % greens.length]);
  }
  inst.instanceMatrix.needsUpdate = true;
  g.add(inst);
  g.traverse((x) => {
    const mm = x as THREE.Mesh;
    if (mm.isMesh) {
      mm.castShadow = false;
      mm.receiveShadow = true;
    }
  });
  return g;
}

/**
 * 弧形木撑（柱子和顶上横梁之间的一道弯木头）：在 XY 平面里，柱子在 x = 0、横梁底在 y = 0；
 * dir = 1 往 +x 弯过去，-1 往 -x
 */
export function brace(R: number, m: THREE.Material, dir: 1 | -1) {
  const t = new THREE.Mesh(new THREE.TorusGeometry(R, 0.11, 8, 16, Math.PI / 2), m);
  // 圆弧本来是 0°～90°（圆心右上方那段）：往 +x 弯要 90°～180°，圆心在 (R, -R)
  if (dir === 1) {
    t.rotation.z = Math.PI / 2;
    t.position.set(R, -R, 0);
  } else {
    t.position.set(-R, -R, 0);
  }
  t.castShadow = true;
  t.receiveShadow = true;
  const g = new THREE.Group();
  g.add(t);
  return g;
}

/** 调亮 / 调暗一点（k > 0 亮） */
function shade(hex: string, k: number) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + k)));
  return `#${c.getHexString()}`;
}
