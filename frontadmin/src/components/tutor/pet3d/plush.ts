/**
 * 3D 毛绒伙伴：用 three.js 实时渲染的原创卡通形象（不使用任何已有产品的角色）
 *
 *   毛绒感 —— “壳层毛发”：同一个形状往外套十几层，每层按噪声挖掉一部分，越往外越稀，看起来就是一根根短绒毛；
 *             根部颜色深、毛尖颜色浅，边缘加一圈柔光
 *   形象   —— 都由圆球、圆锥等基本形状拼成：大头、小身体、手脚、耳朵、尾巴，按 SPEC 里的参数换颜色和零件
 *   动作   —— 全部是程序算出来的（呼吸、眨眼、看向鼠标、走路、被拎起来、摸头、吃东西、打瞌睡……），
 *             各个关节朝目标角度平滑过渡；耳朵、尾巴、手会随拖动的速度甩动
 */
import * as THREE from 'three';

export type PetExpr = '' | 'laugh' | 'love' | 'dizzy';
export interface PetPose {
  mood: string;
  expr: PetExpr;
  walking: boolean;
  dir: 'left' | 'right';
  held: boolean;
  flying: boolean;
  petted: boolean;
  /** 动作名（和 2D 版一致）：wave jump spin wiggle peek heart face glasses knock watch point yawn doze eat play */
  action: string;
  look: { x: number; y: number };
  /** 屏幕上的位置，用来算拖动速度 */
  x: number;
  y: number;
  /** 不按 dir 侧身：放进别的 3D 场景时由外面转整个身体（孩子端院子里），这里固定朝前 */
  noTurn?: boolean;
  /**
   * 按走过的距离迈步（孩子端书屋新走法，试玩开关后面；不给就是老的按时间摆脚）：
   * phase 走了几步（整数 = 一只脚刚着地）；dx / dz 世界里往哪走（单位向量，原地转身为 0）；len 一步多长（世界单位）；k 现在多快（0～1，摆幅跟着变）。
   * 着地的脚按这一步走过的距离往后挪，正好抵消身体往前，在地上不滑（设计总监 STYLE 15）
   */
  gait?: { phase: number; dx: number; dz: number; len: number; k: number; turn?: number; cx?: number; cz?: number; floor?: number; ahead?: number };
  /** 踢球那只脚往哪踢（相对身子朝前的角，弧度；孩子端书屋玩皮球） */
  kickYaw?: number;
  /** 踢球那只脚最远往前伸多少（inner 单位，按球在哪量；默认 0.85） */
  kickReach?: number;
  /** 睡懒觉往哪边歪（1 / −1；翻身时是翻过去的那一边） */
  napSide?: number;
  /**
   * 哈气画画（孩子端书屋敲屏幕 v2，STYLE 15.8）：用哪只手画（1 右手 / −1 左手）、那只手的关节角直接给（rotation.x / z，不平滑），
   * 爪子尖跟着线头走；外面按 pawAt 反着解出来
   */
  armAim?: { side: 1 | -1; x: number; z: number } | null;
  /** 哈气画画：雾在哪一侧（1 右手那侧 / −1 左手那侧），头往那边转 */
  fogSide?: number;
  /** 哈气画画：头跟着笔尖转（−1～1 → 头转 ≤ 10°；瞳孔走 look，≤ 眼半径 30%） */
  fogGaze?: { x: number; y: number; px?: number; py?: number } | null;
}

interface Spec {
  body: number;
  belly: number;
  head?: number;
  /** 脸上的浅色区域（没有就整头一个颜色） */
  face?: number;
  limb: number;
  foot: number;
  ear: 'round' | 'point' | 'long' | 'tuft' | 'none' | 'antenna';
  earColor?: number;
  earInner?: number;
  snout: 'beak' | 'muzzle' | 'nose' | 'dino' | 'screen';
  tail: 'fox' | 'cat' | 'puff' | 'dino' | 'none';
  /** 毛的长度（0 表示光滑，比如机器人） */
  fur: number;
  eye: 'dot' | 'disc';
  patches?: boolean;
  spikes?: boolean;
  nose?: number;
}
export const PET_SPECS: Record<string, Spec> = {
  owl: { body: 0x9c6b4a, belly: 0xf3dfc0, face: 0xf3dfc0, limb: 0x86573a, foot: 0xf5a524, ear: 'tuft', snout: 'beak', tail: 'none', fur: 0.112, eye: 'disc' },
  fox: { body: 0xf58a2e, belly: 0xfff6ea, face: 0xfff6ea, limb: 0xe5701a, foot: 0x5a3a26, ear: 'point', earInner: 0x4a2f20, snout: 'muzzle', tail: 'fox', fur: 0.128, eye: 'dot', nose: 0x2b2b2b },
  cat: { body: 0xf6c38a, belly: 0xfffaf0, face: 0xfffaf0, limb: 0xf0b070, foot: 0xfffaf0, ear: 'point', earInner: 0xffc9c9, snout: 'nose', tail: 'cat', fur: 0.12, eye: 'dot', nose: 0xff8fa3 },
  rabbit: { body: 0xffffff, belly: 0xffffff, limb: 0xf6f6f6, foot: 0xffd6e4, ear: 'long', earInner: 0xffc2d6, snout: 'nose', tail: 'puff', fur: 0.152, eye: 'dot', nose: 0xff8fb0 },
  panda: { body: 0xffffff, belly: 0xffffff, limb: 0x2e2e2e, foot: 0x2e2e2e, ear: 'round', earColor: 0x2e2e2e, snout: 'nose', tail: 'none', fur: 0.128, eye: 'dot', patches: true, nose: 0x2b2b2b },
  dino: { body: 0x6fd486, belly: 0xdff7e1, face: 0xdff7e1, limb: 0x58c472, foot: 0x3aa655, ear: 'none', snout: 'dino', tail: 'dino', fur: 0.056, eye: 'disc', spikes: true },
  robot: { body: 0x7a93f5, belly: 0xdfe7ff, face: 0xdfe7ff, limb: 0x637df0, foot: 0x4c6ef5, ear: 'antenna', snout: 'screen', tail: 'none', fur: 0, eye: 'dot' },
};

// ---------------------------------------------------------------- 毛绒材质
const FUR_VERT = /* glsl */ `
uniform float uShell;
uniform float uLen;
uniform vec3 uSway;
varying vec3 vObj;
varying vec3 vN;
varying vec3 vView;
void main() {
  vObj = position;
  vec3 p = position + normal * uLen * uShell;
  // 毛尖受重力下垂一点，并随运动甩动
  p += (vec3(0.0, -0.3, 0.0) * uLen + uSway) * uShell * uShell;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const FUR_FRAG = /* glsl */ `
uniform float uShell;
uniform float uDensity;
uniform vec3 uColor;
uniform vec3 uPatchColor;
uniform vec3 uPatchDir;
uniform float uPatchCos;
uniform vec3 uTint;
varying vec3 vObj;
varying vec3 vN;
varying vec3 vView;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
void main() {
  vec3 d = normalize(vObj);
  vec3 q = d * uDensity;
  float h = hash(floor(q));
  if (uShell > 0.0) {
    // 每个小格子一根毛：高度随机，越往外越细
    float r = length(fract(q) - 0.5);
    // 中间几层留得多、只在毛尖收细：看起来是密实的短绒，而不是稀稀拉拉的颗粒
    if (h < uShell * uShell * 0.88 || r > 0.7 * (1.0 - uShell * 0.55)) discard;
  }
  vec3 base = mix(uColor, uPatchColor, smoothstep(uPatchCos - 0.05, uPatchCos + 0.05, dot(d, normalize(uPatchDir))));
  // 根部暗、毛尖亮，再带一点随机深浅
  vec3 col = base * mix(0.8, 1.04, uShell) * (0.97 + 0.06 * h);
  float ndl = dot(vN, normalize(vec3(0.3, 0.75, 0.6)));
  col *= 0.74 + 0.36 * clamp(ndl * 0.5 + 0.5, 0.0, 1.0);
  // 底部稍暗，显得有体积
  col *= 0.9 + 0.1 * clamp(vN.y * 0.5 + 0.6, 0.0, 1.0);
  float rim = pow(1.0 - max(dot(vN, vView), 0.0), 2.4);
  col += vec3(rim * 0.14);
  col *= uTint;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const SPHERE = new THREE.SphereGeometry(1, 32, 22);
const SPHERE_LOW = new THREE.SphereGeometry(1, 20, 14);

/**
 * 这台设备是不是在用 CPU 模拟显卡（没有独立 / 核显的服务器、远程桌面、虚拟机常见）。
 * 这种情况下每一帧都是 CPU 在算，必须降画质、降帧率，否则会把 CPU 占满
 */
export function isSoftwareGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render|warp/i.test(name);
  } catch {
    return true;
  }
}
/** 毛的层数系数：省电模式下层数减半（层数 = 每个零件要画的遍数，是最主要的开销） */
let SHELL_Q = 1;

interface FurOpts {
  color: number;
  len: number;
  patch?: number;
  patchDir?: [number, number, number];
  patchCos?: number;
  density?: number;
  shells?: number;
  geometry?: THREE.BufferGeometry;
}
/** 一个毛绒零件：返回的组里是一层层的壳 */
function furPart(o: FurOpts, sway: { value: THREE.Vector3 }, tint: { value: THREE.Color }): THREE.Group {
  const g = new THREE.Group();
  const shells = o.len > 0 ? Math.max(5, Math.round((o.shells ?? 14) * SHELL_Q)) : 1;
  const geo = o.geometry ?? SPHERE;
  for (let i = 0; i < shells; i++) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: FUR_VERT,
      fragmentShader: FUR_FRAG,
      uniforms: {
        uShell: { value: shells > 1 ? i / (shells - 1) : 0 },
        uLen: { value: o.len },
        uDensity: { value: o.density ?? 30 },
        uColor: { value: new THREE.Color(o.color) },
        uPatchColor: { value: new THREE.Color(o.patch ?? o.color) },
        uPatchDir: { value: new THREE.Vector3(...(o.patchDir ?? [0, 0, 1])) },
        uPatchCos: { value: o.patch === undefined ? 2 : (o.patchCos ?? 0.6) },
        uSway: sway,
        uTint: tint,
      },
    });
    g.add(new THREE.Mesh(geo, mat));
  }
  return g;
}
const smooth = (color: number, rough = 0.45) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.02 });
const ball = (mat: THREE.Material, sx: number, sy = sx, sz = sx, geo: THREE.BufferGeometry = SPHERE_LOW) => {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  return m;
};
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => {
  o.position.set(x, y, z);
  return o;
};

// ---------------------------------------------------------------- 装扮（3D 小道具）
type Slot = 'hat' | 'glasses' | 'neck' | 'hand';
function makeOutfit(key: string): THREE.Object3D | null {
  const g = new THREE.Group();
  const M = smooth;
  switch (key) {
    case 'bow': {
      const m = M(0xff5c8a, 0.6);
      g.add(at(ball(m, 0.3, 0.22, 0.14), -0.3, 0, 0), at(ball(m, 0.3, 0.22, 0.14), 0.3, 0, 0), ball(m, 0.13));
      g.rotation.z = 0.25;
      g.position.set(0.45, 0.82, 0.2);
      return g;
    }
    case 'cap': {
      const m = M(0x3b82f6, 0.6);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), m);
      const brim = at(ball(m, 0.42, 0.05, 0.36), 0, 0.02, 0.6);
      g.add(dome, brim, at(ball(M(0xffffff), 0.07), 0, 0.62, 0));
      g.position.set(0, 0.62, 0.05);
      g.rotation.x = -0.12;
      return g;
    }
    case 'flower': {
      const p = M(0xffa6c9, 0.6);
      for (let i = 0; i < 5; i++) g.add(at(ball(p, 0.13, 0.13, 0.06), Math.cos((i * Math.PI * 2) / 5) * 0.16, Math.sin((i * Math.PI * 2) / 5) * 0.16, 0));
      g.add(at(ball(M(0xffd43b), 0.09), 0, 0, 0.04));
      g.position.set(-0.55, 0.72, 0.35);
      g.rotation.set(-0.5, -0.5, 0);
      return g;
    }
    case 'tophat': {
      const m = M(0x3b2f2a, 0.5); // 帽身深棕，不用近乎纯黑（设计总监 pet3d 第 1～3 轮：暖色书屋里不要最重的一块黑）
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.6, 24), m), at(new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.06, 28), m), 0, -0.3, 0), at(new THREE.Mesh(new THREE.CylinderGeometry(0.405, 0.41, 0.12, 24), M(0xe03131, 0.6)), 0, -0.2, 0));
      g.position.set(0.12, 1.18, 0);
      g.rotation.z = -0.14;
      return g;
    }
    case 'grad': {
      const m = M(0x2b3a67, 0.6);
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.44, 0.24, 20), m), at(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.05, 1.15), m), 0, 0.14, 0), at(ball(M(0xffd43b), 0.06), 0, 0.19, 0), at(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6), M(0xffd43b)), 0.5, -0.02, 0.4), at(ball(M(0xffd43b), 0.06, 0.1, 0.06), 0.5, -0.25, 0.4));
      g.position.set(0, 1.02, 0);
      g.rotation.set(0.05, 0.4, -0.08);
      return g;
    }
    case 'crown': {
      const m = new THREE.MeshStandardMaterial({ color: 0xffc928, roughness: 0.3, metalness: 0.6 });
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.36, 0.22, 20, 1, true), m));
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI * 2) / 6;
        g.add(at(new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 8), m), Math.cos(a) * 0.38, 0.2, Math.sin(a) * 0.38));
        g.add(at(ball(M(i % 2 ? 0xe03131 : 0x4dabf7, 0.2), 0.045), Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4));
      }
      g.position.set(0, 1.02, 0);
      g.rotation.z = -0.1;
      return g;
    }
    case 'glasses':
    case 'shades': {
      const dark = key === 'shades';
      const m = M(dark ? 0x1f2933 : 0x3b3b46, 0.3);
      for (const x of [-0.3, 0.3]) {
        g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.03, 8, 24), m), x, 0, 0));
        if (dark) g.add(at(new THREE.Mesh(new THREE.CircleGeometry(0.19, 20), new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.15, metalness: 0.4 })), x, 0, 0));
      }
      g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.2, 6), m), 0, 0.02, 0));
      g.children[g.children.length - 1].rotation.z = Math.PI / 2;
      g.position.set(0, 0.12, 0.99);
      return g;
    }
    case 'scarf': {
      const m = M(0xe8384f, 0.85);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.17, 12, 28), m);
      ring.rotation.x = Math.PI / 2;
      ring.scale.set(1, 1, 0.8);
      const end = at(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.6, 0.1), m), 0.42, -0.36, 0.5);
      end.rotation.z = 0.15;
      g.add(ring, end);
      g.position.set(0, 1.52, 0.02);
      return g;
    }
    case 'tie': {
      const m = M(0x2f6fed, 0.6);
      const knot = ball(m, 0.1, 0.09, 0.07);
      const blade = at(new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.6, 4), m), 0, -0.36, 0);
      blade.rotation.set(Math.PI, Math.PI / 4, 0);
      blade.scale.z = 0.35;
      g.add(knot, blade);
      g.position.set(0, 1.5, 0.84);
      g.rotation.x = -0.25;
      return g;
    }
    case 'medal': {
      const ribbon = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.05, 8, 24), M(0xe03131, 0.7));
      ribbon.rotation.x = Math.PI / 2 - 0.5;
      const disc = at(new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 20), new THREE.MeshStandardMaterial({ color: 0xffc928, roughness: 0.3, metalness: 0.7 })), 0, -0.32, 0.6);
      disc.rotation.x = Math.PI / 2;
      g.add(ribbon, disc);
      g.position.set(0, 1.5, 0.2);
      return g;
    }
    case 'balloon': {
      g.add(at(ball(M(0xff5b5b, 0.25), 0.36, 0.43, 0.36), 0, 1.45, 0), at(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.1, 5), M(0xdddddd)), 0, 0.5, 0), at(new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.08, 8), M(0xff5b5b, 0.25)), 0, 1.02, 0));
      g.userData.float = true;
      return g;
    }
    case 'lolly': {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 24), M(0xff8fc7, 0.3));
      disc.rotation.x = Math.PI / 2;
      g.add(at(disc, 0, 0.5, 0), at(new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.035, 8, 20), M(0xffffff, 0.3)), 0, 0.5, 0.045), at(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 6), M(0xffffff)), 0, 0.12, 0));
      return g;
    }
    case 'book': {
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.1), M(0x2f9e44, 0.7)), at(new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 0.105), M(0xffffff, 0.9)), 0.02, 0, 0), at(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.11), M(0xffd43b)), -0.02, 0.1, 0.001));
      g.position.y = 0.1;
      g.rotation.z = 0.2;
      return g;
    }
    case 'flag': {
      const cloth = at(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.02), M(0xe03131, 0.8)), 0.22, 0.72, 0);
      g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 6), M(0xb08968)), 0, 0.4, 0), cloth);
      g.userData.wave = cloth;
      return g;
    }
    case 'scope': {
      const m = M(0x495057, 0.4);
      const tube = new THREE.Group();
      tube.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.4, 14), m), at(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.3, 14), M(0xffc928, 0.4)), 0, 0.33, 0));
      tube.rotation.z = -1.0;
      g.add(at(tube, 0.05, 0.25, 0));
      return g;
    }
  }
  return null;
}
export const OUTFIT_SLOT_OF: Record<string, Slot> = { bow: 'hat', cap: 'hat', flower: 'hat', tophat: 'hat', grad: 'hat', crown: 'hat', glasses: 'glasses', shades: 'glasses', scarf: 'neck', tie: 'neck', medal: 'neck', balloon: 'hand', lolly: 'hand', book: 'hand', flag: 'hand', scope: 'hand' };

// ---------------------------------------------------------------- 伙伴
const damp = (cur: number, target: number, k: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-k * dt));

/** 新走法两脚横向收到原位的多少（样片第 1 轮量到横向约 0.12 H，要 ≤ 0.08 H） */
const NARROW = 0.62;
/** 一只脚在两步（phase 0～2）里哪段迈步，其余着地 */
// 着地 1.1 步、迈步 0.9 步：双脚着地 10%（15.2：8～20%）。着地期间脚从身前 FWD 步走到身后 (1.1 − FWD) 步，
// 步长 ≤ 0.26 H 时前 ≤ 0.146 H、后 ≤ 0.14 H（设计总监走路第 2 轮：后脚拖到 0.20～0.27 H，着地期间都要 ≤ 0.18 H）
const SWING_FROM = 1.05;
/** 落点往前多少步（第 5 轮：0.45 时斜着走量到往前 0.177 H，标准 ≤ 0.15） */
const FWD = 0.56;
/** 换动作时留在地上的那只脚还撑几步（步长 ≤ 0.26 H 时离地在身后 ≤ 0.13 H） */
const REMAIN = 0.5;
/** 抬脚最快多少（inner 单位 / 秒）：正常一步峰值约 0.48、0.15 s 抬到 */
const LIFT_UP = 4;
/** 停下并脚：每只脚收回用多久、第二只晚多久 */
const SETTLE_DUR = 0.22;
const SETTLE_GAP = 0.24;
/** 跳起来转圈多久 */
const SPIN_DUR = 0.55;
// 并脚：离原位多远才迈（inner 单位，1 约 0.24 H）。远的那只 ≥ 0.12（约 0.03 H），另一只 ≥ 0.25（约 0.06 H）；
// 差得少就留在原地不动（测试走路第 14 轮 A 段：转身落在离站姿差 0.04 H 处，又补了 2 步）
const SETTLE_MIN1 = 0.12;
const SETTLE_MIN2 = 0.25; // 等先迈的那只落地再抬（第 6 轮：0.16 时两脚同时离地 4 帧）
const SWING_TO = 1.95;

export class PlushPet {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private root = new THREE.Group();
  /** 整只宠物（身体 + 脚下影子）：嵌进别的场景时把它 add 进去，再每帧调 tick(dt) */
  readonly holder = new THREE.Group();
  /** 甩出去时整个身体绕中心翻滚：flipG 在身体中心，inner 把内容放回原位 */
  private flipG = new THREE.Group();
  private inner = new THREE.Group();
  private kind = '';
  private pose: PetPose = { mood: '', expr: '', walking: false, dir: 'right', held: false, flying: false, petted: false, action: '', look: { x: 0, y: 0 }, x: 0, y: 0 };
  private raf = 0;
  private last = 0;
  private t = 0;
  private running = false;
  /** 省电模式：CPU 模拟显卡时自动打开 */
  readonly lite: boolean;
  /** 最近一次有动静的时刻：之后一小段时间按“活动”帧率画，其余时间按“待机”帧率画 */
  private wake = 0;
  private sway = { value: new THREE.Vector3() };
  /** 毛发自己算光照，不受场景灯光影响：放进别的场景时由外面按昼夜调暗（默认白色 = 不变） */
  private tint = { value: new THREE.Color(1, 1, 1) };
  // 关节
  private bodyG = new THREE.Group();
  private headG = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private footL = new THREE.Group();
  private footR = new THREE.Group();
  private tailG = new THREE.Group();
  private ears: THREE.Object3D[] = [];
  private eyes = new THREE.Group();
  private eyeBalls: THREE.Object3D[] = [];
  private pupils: THREE.Object3D[] = [];
  private exprLaugh = new THREE.Group();
  private exprSleep = new THREE.Group();
  private exprLove = new THREE.Group();
  private exprDizzy = new THREE.Group();
  private mouthSmile = new THREE.Group();
  private mouthOpen = new THREE.Group();
  private blush: THREE.Mesh[] = [];
  private shadow!: THREE.Mesh;
  private outfitG: Partial<Record<Slot, THREE.Object3D>> = {};
  private outfitKeys = '';
  // 动画状态
  private actionKey = '';
  private actionT = 0;
  /** 这一次小跳跳几下（每次换成小跳时随机 2～3 下；试玩时外面 1.1 s 收，只跳 2 下） */
  private jumpHops = 2;
  private blinkAt = 2;
  private blinkT = 1;
  private vel = new THREE.Vector2();
  private lastXY: [number, number] | null = null;
  private landT = 9;
  /** 落地过几次（跳起来 / 转圈 / 站起来落地：外面按这个出小烟尘） */
  lands = 0;
  /** 最近一次落地是哪个动作落的（'' = 被扔下来；nap-up = 睡懒觉站起来） */
  landBy = '';
  /** 上一帧动作里跳起多高（小跳 / 转圈 / 站起来的跳是动作里的，不走 held / flying） */
  private prevHop = 0;
  private wasAir = false;
  private facing = 0;
  private spin = 0;
  private cur = { armLz: 0.35, armRz: -0.35, armLx: 0, armRx: 0, headX: 0, headY: 0, headZ: 0, rootY: 0, rootZ: 0, lean: 0, roll: 0, squash: 1, eyeOpen: 1, mouth: 0, blush: 0, footL: 0, footR: 0, tail: 0, ear: 0 };

  /** canvas 传 null：不自己画，只搭模型（holder）给别的场景用，动画靠外面每帧调 tick */
  constructor(
    private canvas: HTMLCanvasElement | null,
    kind: string,
  ) {
    this.lite = canvas ? isSoftwareGL() : false;
    if (canvas) {
      this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !this.lite, powerPreference: 'low-power' });
      this.renderer.setClearColor(0x000000, 0);
    }
    this.camera = new THREE.PerspectiveCamera(20, 1, 1, 40);
    if (canvas) {
      this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd8cfc4, 1.9));
      const sun = new THREE.DirectionalLight(0xffffff, 1.6);
      sun.position.set(2, 5, 4);
      this.scene.add(sun);
    }
    this.holder.add(this.root);
    this.scene.add(this.holder);
    // 脚下的影子
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(0,0,0,0.32)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.01;
    this.holder.add(this.shadow);
    this.setKind(kind);
    this.resize();
  }

  resize() {
    if (!this.renderer || !this.canvas) return;
    const w = this.canvas.clientWidth || 120;
    const h = this.canvas.clientHeight || 144;
    // 省电模式关掉了抗锯齿，改用 1.5 倍分辨率再缩小显示，边缘和毛更柔和
    this.renderer.setPixelRatio(this.lite ? 1.5 : Math.min(2, Math.max(1.5, window.devicePixelRatio || 1)));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // 让 4.9 个单位高的范围正好放进画面
    const dist = 4.9 / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.camera.position.set(0, 2.75, dist);
    this.camera.lookAt(0, 2.12, 0);
    this.camera.updateProjectionMatrix();
  }

  /** 毛发整体色调（孩子端院子里傍晚 / 夜里调暗） */
  setTint(color: THREE.ColorRepresentation) {
    this.tint.value.set(color);
  }

  setKind(kind: string) {
    const k = PET_SPECS[kind] ? kind : 'owl';
    if (k === this.kind) return;
    this.kind = k;
    SHELL_Q = this.lite ? 0.6 : 1;
    this.build(PET_SPECS[k]);
    this.wake = performance.now() + 800;
    this.outfitKeys = '';
  }

  private disposeTree(o: THREE.Object3D) {
    o.traverse((x) => {
      const m = x as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.geometry !== SPHERE && m.geometry !== SPHERE_LOW) m.geometry.dispose();
      (Array.isArray(m.material) ? m.material : [m.material]).forEach((mat) => mat.dispose());
    });
  }

  /** 毛长（量头宽加上最外一层毛） */
  private furLen = 0;
  private build(s: Spec) {
    this.furLen = s.fur;
    this.disposeTree(this.root);
    this.root.clear();
    this.flipG.position.y = 1.6;
    this.inner.position.y = -1.6;
    this.root.add(this.flipG);
    this.flipG.add(this.inner);
    for (const g of [this.inner, this.bodyG, this.headG, this.armL, this.armR, this.footL, this.footR, this.tailG, this.eyes, this.exprLaugh, this.exprSleep, this.exprLove, this.exprDizzy, this.mouthSmile, this.mouthOpen]) g.clear();
    this.ears = [];
    this.eyeBalls = [];
    this.pupils = [];
    this.blush = [];
    this.outfitG = {};
    const sway = this.sway;
    const fur = (o: Omit<FurOpts, 'len'> & { len?: number }) => furPart({ len: s.fur, ...o }, sway, this.tint);
    const robot = s.fur === 0;

    // 身体
    const body = fur({ color: s.body, patch: s.belly, patchDir: [0, -0.15, 1], patchCos: 0.58 });
    body.scale.set(0.98, 1.0, 0.9);
    body.position.y = 1.02;
    this.bodyG.add(body);
    // 头
    const headColor = s.head ?? s.body;
    const head = fur({ color: headColor, patch: s.face, patchDir: [0, -0.42, 1], patchCos: s.snout === 'beak' ? 0.5 : 0.72 });
    head.scale.set(1.12, 0.98, 1.0);
    this.headG.add(head);
    this.headG.position.set(0, 2.42, 0.05);
    this.bodyG.add(this.headG);

    // 耳朵 / 角
    const earColor = s.earColor ?? headColor;
    const addEar = (side: number) => {
      const g = new THREE.Group();
      if (s.ear === 'round') {
        const e = fur({ color: earColor, shells: 10, geometry: SPHERE_LOW });
        e.scale.set(0.34, 0.34, 0.22);
        g.add(e);
        g.position.set(side * 0.78, 0.74, -0.05);
      } else if (s.ear === 'point' || s.ear === 'tuft') {
        const tuft = s.ear === 'tuft';
        const e = fur({ color: tuft ? s.limb : earColor, shells: 10, geometry: new THREE.ConeGeometry(1, 2, 20, 6) });
        e.scale.set(tuft ? 0.2 : 0.32, tuft ? 0.26 : 0.36, tuft ? 0.14 : 0.2);
        g.add(e);
        if (s.earInner && !tuft) {
          const inner = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 12), smooth(s.earInner, 0.9));
          inner.position.set(0, -0.06, 0.13);
          inner.scale.z = 0.3;
          g.add(inner);
        }
        g.position.set(side * (tuft ? 0.62 : 0.66), tuft ? 0.9 : 0.92, 0);
        g.rotation.z = -side * (tuft ? 0.55 : 0.3);
      } else if (s.ear === 'long') {
        const e = fur({ color: earColor, shells: 10, geometry: SPHERE_LOW, len: s.fur * 0.7 });
        e.scale.set(0.24, 0.78, 0.16);
        e.position.y = 0.7;
        g.add(e);
        const inner = ball(smooth(s.earInner ?? 0xffc2d6, 0.9), 0.12, 0.56, 0.05);
        inner.position.set(0, 0.7, 0.15);
        g.add(inner);
        g.position.set(side * 0.42, 0.72, -0.05);
        g.rotation.z = -side * 0.16;
      } else if (s.ear === 'antenna' && side > 0) {
        g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8), smooth(0x637df0)), 0, 0.25, 0));
        const bulb = at(ball(new THREE.MeshStandardMaterial({ color: 0xffa94d, emissive: 0xff922b, emissiveIntensity: 0.9, roughness: 0.3 }), 0.13), 0, 0.56, 0);
        g.add(bulb);
        g.position.set(0, 0.95, 0);
      } else return;
      this.headG.add(g);
      this.ears.push(g);
    };
    addEar(-1);
    addEar(1);
    if (s.spikes) for (let i = 0; i < 4; i++) this.headG.add(at(new THREE.Mesh(new THREE.ConeGeometry(0.15 - i * 0.012, 0.34, 10), smooth(0x3aa655, 0.7)), 0, 0.98 - i * 0.14, 0.12 - i * 0.36)).rotation.x = -0.25 - i * 0.42;

    // 眼睛
    const eyeY = s.snout === 'beak' ? 0.16 : 0.1;
    const eyeX = s.eye === 'disc' ? 0.4 : 0.36;
    const eyeZ = 0.93;
    const black = new THREE.MeshStandardMaterial({ color: robot ? 0x2b3a8c : 0x1c1c1f, roughness: 0.12, metalness: 0.1 });
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 });
    if (s.patches) for (const side of [-1, 1]) {
      const p = fur({ color: 0x2e2e2e, shells: 8, geometry: SPHERE_LOW, len: s.fur * 0.5 });
      p.scale.set(0.25, 0.31, 0.12);
      p.position.set(side * 0.37, eyeY - 0.02, eyeZ - 0.07);
      p.rotation.z = side * 0.45;
      this.headG.add(p);
    }
    for (const side of [-1, 1]) {
      const eye = new THREE.Group();
      if (s.eye === 'disc') {
        eye.add(ball(white, 0.27, 0.29, 0.1));
        const pupil = new THREE.Group();
        pupil.add(at(ball(black, 0.13, 0.14, 0.06), 0, 0, 0.07), at(ball(white, 0.045), 0.045, 0.055, 0.12));
        eye.add(pupil);
        this.pupils.push(pupil);
      } else {
        const pupil = new THREE.Group();
        pupil.add(ball(black, 0.125, 0.15, 0.08), at(ball(white, 0.043), 0.04, 0.06, 0.065), at(ball(white, 0.02), -0.04, -0.045, 0.07));
        eye.add(pupil);
        this.pupils.push(pupil);
      }
      eye.position.set(side * eyeX, eyeY, eyeZ + (s.eye === 'disc' ? 0.02 : 0.03));
      eye.rotation.y = side * 0.3;
      this.eyes.add(eye);
      this.eyeBalls.push(eye);
      // 表情用的替换眼睛
      const ink = smooth(s.patches ? 0xffffff : 0x1c1c1f, 0.4);
      const arc = (flip: boolean) => {
        const m = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.034, 8, 16, Math.PI), ink);
        m.position.set(side * eyeX, eyeY + (flip ? 0.05 : -0.03), eyeZ + 0.07);
        m.rotation.set(0, side * 0.3, flip ? Math.PI : 0);
        return m;
      };
      this.exprLaugh.add(arc(false));
      this.exprSleep.add(arc(true));
      const heartShape = new THREE.Shape();
      heartShape.moveTo(0, -0.14);
      heartShape.bezierCurveTo(-0.26, 0.04, -0.12, 0.22, 0, 0.08);
      heartShape.bezierCurveTo(0.12, 0.22, 0.26, 0.04, 0, -0.14);
      const heart = new THREE.Mesh(new THREE.ExtrudeGeometry(heartShape, { depth: 0.04, bevelEnabled: false }), smooth(0xff4d6d, 0.35));
      heart.position.set(side * eyeX, eyeY, eyeZ + 0.06);
      heart.rotation.y = side * 0.3;
      this.exprLove.add(heart);
      const dz = new THREE.Group();
      dz.add(new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.028, 6, 18, Math.PI * 1.5), ink), new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.028, 6, 14, Math.PI * 1.5), ink));
      dz.children[1].rotation.z = Math.PI;
      dz.position.set(side * eyeX, eyeY, eyeZ + 0.08);
      dz.rotation.y = side * 0.3;
      this.exprDizzy.add(dz);
    }
    this.headG.add(this.eyes, this.exprLaugh, this.exprSleep, this.exprLove, this.exprDizzy);

    // 嘴 / 鼻子
    const mouthY = -0.3;
    let mouthZ = 0.97;
    if (s.snout === 'beak') {
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.3, 14), smooth(0xf5a524, 0.4));
      beak.rotation.x = Math.PI / 2 + 0.25;
      beak.scale.set(1.25, 1, 0.8);
      this.headG.add(at(beak, 0, -0.14, 1.08));
    } else if (s.snout === 'muzzle') {
      const mz = fur({ color: s.face ?? 0xffffff, shells: 9, geometry: SPHERE_LOW, len: s.fur * 0.6 });
      mz.scale.set(0.36, 0.27, 0.3);
      this.headG.add(at(mz, 0, -0.22, 0.86));
      this.headG.add(at(ball(smooth(s.nose ?? 0x2b2b2b, 0.25), 0.1, 0.075, 0.07), 0, -0.13, 1.17));
      mouthZ = 1.14;
    } else if (s.snout === 'nose') {
      this.headG.add(at(ball(smooth(s.nose ?? 0x2b2b2b, 0.3), 0.085, 0.06, 0.05), 0, -0.14, 1.04));
      mouthZ = 1.0;
    } else if (s.snout === 'dino') {
      const sn = fur({ color: s.face ?? s.body, shells: 8, geometry: SPHERE_LOW, len: s.fur });
      sn.scale.set(0.62, 0.4, 0.46);
      this.headG.add(at(sn, 0, -0.34, 0.74));
      for (const side of [-1, 1]) this.headG.add(at(ball(smooth(0x3aa655, 0.6), 0.04), side * 0.16, -0.2, 1.15));
      mouthZ = 1.17;
    } else if (s.snout === 'screen') {
      mouthZ = 1.0;
    }
    if (s.snout !== 'beak') {
      const smile = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.026, 8, 16, Math.PI), smooth(0x3a2a2a, 0.5));
      smile.rotation.z = Math.PI;
      this.mouthSmile.add(smile);
      this.mouthSmile.position.set(0, mouthY - (s.snout === 'dino' ? 0.16 : 0.02), mouthZ);
      const open = ball(smooth(0x7a2e3a, 0.6), 0.12, 0.12, 0.05);
      const tongue = at(ball(smooth(0xff8fa3, 0.6), 0.075, 0.055, 0.04), 0, -0.05, 0.02);
      this.mouthOpen.add(open, tongue);
      this.mouthOpen.position.set(0, mouthY - (s.snout === 'dino' ? 0.2 : 0.1), mouthZ - 0.01);
      this.headG.add(this.mouthSmile, this.mouthOpen);
    }
    // 腮红
    for (const side of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.CircleGeometry(0.15, 18), new THREE.MeshBasicMaterial({ color: 0xff8fa3, transparent: true, opacity: 0.28, depthWrite: false }));
      b.position.set(side * 0.68, -0.18, 0.84 + s.fur);
      b.rotation.y = side * 0.75;
      b.scale.y = 0.7;
      this.headG.add(b);
      this.blush.push(b);
    }

    // 手
    for (const [g, side] of [
      [this.armL, -1],
      [this.armR, 1],
    ] as const) {
      const arm = fur({ color: s.limb, shells: 10, geometry: SPHERE_LOW, len: s.fur * 0.8 });
      arm.scale.set(0.27, 0.52, 0.27);
      arm.position.y = -0.4;
      g.add(arm);
      g.position.set(side * 0.9, 1.5, 0.08);
      this.bodyG.add(g);
    }
    // 脚
    for (const [g, side] of [
      [this.footL, -1],
      [this.footR, 1],
    ] as const) {
      const f = robot || s.snout === 'beak' ? ball(smooth(s.foot, 0.5), 0.34, 0.17, 0.46) : (() => {
        const x = fur({ color: s.foot, shells: 8, geometry: SPHERE_LOW, len: s.fur * 0.55 });
        x.scale.set(0.34, 0.2, 0.46);
        return x;
      })();
      f.position.set(0, 0.16, 0.14);
      g.add(f);
      g.position.set(side * 0.44, 0, 0.2);
      this.inner.add(g);
    }
    // 尾巴
    this.tailG.position.set(0, 0.62, -0.72);
    if (s.tail === 'fox') {
      const t = fur({ color: s.body, patch: 0xfff6ea, patchDir: [0, 1, 0], patchCos: 0.55, len: s.fur * 1.5 });
      t.scale.set(0.4, 0.8, 0.4);
      t.position.y = 0.66;
      this.tailG.add(t);
      this.tailG.rotation.set(-0.9, 0, 0.7);
    } else if (s.tail === 'cat') {
      const t = fur({ color: s.limb, shells: 10, geometry: SPHERE_LOW });
      t.scale.set(0.15, 0.72, 0.15);
      t.position.y = 0.62;
      this.tailG.add(t);
      this.tailG.rotation.set(-0.6, 0, 0.9);
    } else if (s.tail === 'puff') {
      const t = fur({ color: 0xffffff, shells: 12, geometry: SPHERE_LOW, len: s.fur * 1.3 });
      t.scale.setScalar(0.24);
      this.tailG.add(t);
      this.tailG.position.set(0, 0.5, -0.92);
    } else if (s.tail === 'dino') {
      const t = fur({ color: s.limb, shells: 8, geometry: new THREE.ConeGeometry(1, 2, 20, 6) });
      t.scale.set(0.42, 0.72, 0.38);
      t.position.y = 0.6;
      this.tailG.add(t);
      this.tailG.rotation.set(-1.25, 0, 0.75);
    }
    this.bodyG.add(this.tailG);
    this.inner.add(this.bodyG);
  }

  setOutfit(outfit: Partial<Record<Slot, string>>) {
    const keys = JSON.stringify(outfit);
    if (keys === this.outfitKeys) return;
    this.outfitKeys = keys;
    (Object.keys(this.outfitG) as Slot[]).forEach((slot) => {
      const o = this.outfitG[slot]!;
      o.parent?.remove(o);
      this.disposeTree(o);
    });
    this.outfitG = {};
    this.wake = performance.now() + 700;
    (['hat', 'glasses', 'neck', 'hand'] as Slot[]).forEach((slot) => {
      const key = outfit[slot];
      const o = key ? makeOutfit(key) : null;
      if (!o) return;
      this.outfitG[slot] = o;
      if (slot === 'hat' || slot === 'glasses') this.headG.add(o);
      else if (slot === 'neck') this.bodyG.add(o);
      else {
        // 拿在左手：挂在手臂末端
        o.position.y += -0.86;
        o.rotation.z += 0.35;
        this.armL.add(o);
      }
    });
  }

  /** 马上眨一下眼（下一帧起，和平时自己眨的一样 0.14 s） */
  blink() {
    this.blinkAt = 0;
  }
  /** 被撞缩一下的脸从开始过了几秒（-1 = 没在缩） */
  private flinchT = -1;
  /**
   * 被球撞上缩一下的脸：挤眼闭紧 0.2 s、头比身子晚 60 ms 再往后 3°、耳朵抖一下（设计总监 12-29 STYLE 15.3；
   * 只叠在当前姿势上，不换姿势，别的动作不受影响）
   */
  flinchFace() {
    this.flinchT = 0;
  }
  setPose(p: Partial<PetPose>) {
    Object.assign(this.pose, p);
    this.wake = performance.now() + 700;
  }

  /** 现在是不是有动作在进行（走路、被拖、做小动作、眨眼……）；没有的话只是呼吸，慢慢画就够了 */
  private busy(now: number) {
    const p = this.pose;
    return now < this.wake || p.walking || p.held || p.flying || p.petted || !!p.action || !!p.expr || this.blinkT < 0.25 || this.landT < 0.6 || Math.abs(this.vel.x) + Math.abs(this.vel.y) > 0.03;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      // 限帧：有动作时 30 帧，待机（只有呼吸）12 帧；省电模式 12 / 4 帧。没到时间的帧直接跳过，不计算也不绘制
      const fps = this.busy(now) ? (this.lite ? 12 : 30) : this.lite ? 4 : 12;
      if (now - this.last < 1000 / fps - 2) return;
      const dt = Math.min(0.3, (now - this.last) / 1000);
      this.last = now;
      this.update(dt);
      this.renderer?.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
  /** 只画一帧（减少动画时用） */
  renderOnce() {
    this.update(0.016);
    this.renderer?.render(this.scene, this.camera);
  }
  /** 嵌进别的场景时：外面每帧调一次 */
  // ---------------------------------------------------------------- 新走法的脚
  /** 两只脚相对原位的偏移（inner 里的单位）和抬多高：走路时按步子算，停下来慢慢并拢 */
  private footOff = [new THREE.Vector3(), new THREE.Vector3()];
  private footLift = [0, 0];
  private footYaw = [0, 0];
  /** 踢球那只脚（右脚）现在挪了多少、抬多高、往哪个方向（placeFeet 加在右脚上） */
  private kickNow = 0;
  /** 换姿势那一刻踢的那只脚伸着多少（从这儿过渡过去） */
  private kickFrom = 0;
  private kickUpNow = 0;
  private kickYaw = 0;
  /** 坐着：两只脚往前伸了多少 */
  private sitNow = 0;
  /** 躺着时瞳孔往上（0～1，pose 里每帧设） */
  private pupilUp = 0;
  /** 脚尖在世界里的朝向（新走法） */
  private footYawW = [0, 0];
  private footHome: THREE.Vector3[] | null = null;
  private _v1 = new THREE.Vector3();
  private _v2 = new THREE.Vector3();
  private _inv = new THREE.Matrix4();
  /** 着地的脚钉在世界里的哪一点（落地那一刻记下，着地期间每帧按它反算回 inner 里：身体怎么走、怎么转、步长怎么变都不滑） */
  private plant = [false, false];
  private anchor = [new THREE.Vector3(), new THREE.Vector3()];
  /** 迈步从哪儿起（抬脚那一刻的偏移） */
  private swing = [false, false];
  private resume = [false, false];
  /** 换动作那一刻还在空中的脚：落点锁住，落在原来要落的地方（测试走路第 15 轮：停下那一帧空中的脚跟着落点收回 0.086 H） */
  private lockL = [false, false];
  /** 空中的脚上一帧在世界里的位置：站着转身时限速 */
  private swingW = [new THREE.Vector3(), new THREE.Vector3()];
  private liftFrom = [new THREE.Vector3(), new THREE.Vector3()];
  private _v3 = new THREE.Vector3();
  /** 上一帧 inner 的世界矩阵：落地那一帧按它钉（按这一帧钉会把这一帧身体走的那段算进去，脚往前挪 0.014 H，测试走路第 2 轮） */
  private prevM = new THREE.Matrix4();
  private settleT = 0;
  private settleFrom = [new THREE.Vector3(), new THREE.Vector3()];
  private settleFirst = 0;
  private _w0 = new THREE.Vector3();
  private _w1 = new THREE.Vector3();
  private _w2 = new THREE.Vector3();
  private _w3 = new THREE.Vector3();
  private _w4 = new THREE.Vector3();
  private fwdS = new THREE.Vector3();
  private mS = 0;
  private mL = [0, 0];
  private _w5 = new THREE.Vector3();
  private fwdL = [new THREE.Vector3(), new THREE.Vector3()];
  private latL = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0)];
  private latS = new THREE.Vector3(1, 0, 0);
  private wasMoving = false;
  private latSign = 1;
  private hasPrevM = false;
  private placeFeet(g: PetPose['gait'] | null, dt: number) {
    const feet = [this.footL, this.footR];
    if (!this.footHome) this.footHome = feet.map((f) => f.position.clone());
    // 身子一下挪很远（进屋 / 出屋瞬移）：钉在地上的脚不跟着走过去，直接回原位重新起步（测试员 18a2a97：刚进屋就玩球，右脚留在院子旧位置 5 帧、离身子 7.8）
    for (let i = 0; i < 2; i++) {
      if (this.footOff[i].lengthSq() <= 1.5 * 1.5) continue;
      this.footOff[i].set(0, 0, 0);
      this.footLift[i] = 0;
      this.plant[i] = this.swing[i] = false;
      this.settleFrom[i].set(0, 0, 0);
      this.hasPrevM = false;
    }
    if (g) {
      // 世界里一步的向量换到 inner 里（holder 往后仰、缩放过；带着竖直分量，脚才贴着真的地面挪）
      this.inner.updateWorldMatrix(true, false);
      const M = this.inner.matrixWorld;
      this._inv.copy(M).invert();
      this._v1.set(0, 0, 0).applyMatrix4(M);
      this._v2.set(g.dx * g.len, 0, g.dz * g.len).add(this._v1).applyMatrix4(this._inv);
      this._v1.applyMatrix4(this._inv);
      const step = this._v2.sub(this._v1);
      const sl = step.length();
      // 落点在世界的地面上算，再换回 inner：holder 往后仰 24°，在 inner 里前后挪脚会带出 0.41 倍的上下（测试走路第 3 轮：脚悬空 2 cm 被钉住、停下陷地 0.075 H）
      // 身体中心、地面高度优先用孩子端给的（第 5 轮：脚原位的高度会随身子朝向变，斜着朝镜头走时着地的脚悬空 0.02～0.03 H）；左右轴 = inner 的 x 轴放平
      const O = this._w0.set(0, 0, 0).applyMatrix4(M);
      if (g.cx !== undefined && g.cz !== undefined) O.set(g.cx, O.y, g.cz);
      const X = this._w1.setFromMatrixColumn(M, 0).setY(0).normalize();
      // 左右按“走的方向的垂直线”量，不按身子的 x 轴：身子最多偏离镜头 0.75，斜着走时身子和走的方向差约 45°，
      // 按身子量两只脚的落点会一前一后歪 45°（测试走路第 8 轮：E / F 一只往前 0.187 H、一只 0.08 H）。
      // 垂直线的正负跟身子 x 轴同向（左脚还在左边）；快垂直时沿用上一次，不来回翻
      const P = this._w3.set(g.dz, 0, -g.dx);
      if (P.lengthSq() > 1e-6) {
        const dp = P.dot(X);
        if (Math.abs(dp) > 0.3) this.latSign = Math.sign(dp);
        P.multiplyScalar(this.latSign);
      } else P.copy(X);
      // 落点的“往前那段”和左右轴都平滑地换过去（约 0.1 s）：原地转身 ↔ 走、停下 → 转向镜头那一帧落点一下变了，
      // 空中的脚跟着一帧跳 0.09～0.15 H（测试走路第 10、11 轮）
      const moving = g.dx * g.dx + g.dz * g.dz > 1e-6;
      const fwT = this._w4.set(g.dx, 0, g.dz).multiplyScalar(g.len * FWD);
      const sm = this.hasPrevM ? 1 - Math.exp(-14 * dt) : 1;
      this.fwdS.lerp(fwT, sm);
      this.latS.lerp(P, sm);
      if (this.latS.lengthSq() < 1e-6) this.latS.copy(P);
      this.latS.normalize();
      // 站着转身（不往前走）时脚落回站姿原位，最后一步就是并脚，停下后不再另补并脚步（设计总监走路第 12 轮：停下后倒 4～5 步、1.5 s 才站定）
      this.mS += ((moving ? 1 : 0) - this.mS) * sm;
      // 地面 = 站着时脚原位的高度：holder 往后仰，脚原位（在身前 0.2）比 holder 原点高一点；只按 holder 的仰角和缩放算，不随身子朝向变
      // （测试走路第 6 轮：站着 −0.258、走着贴 −0.300，起步那一帧两脚落 0.022 H）
      const hh = this.footHome[0];
      const rx = this.holder.rotation.x;
      const ground =
        g.floor !== undefined ? g.floor + this.holder.scale.y * (hh.y * Math.cos(rx) - hh.z * Math.sin(rx)) : this._w2.copy(hh).applyMatrix4(M).y;
      // 换动作（刚开始走 / 原地转身 → 走）时重排步子：一只脚留在地上、只再撑半步（离地时在身后 ≤ 0.14 H），另一只从现在的位置接着迈
      // （测试走路第 9～11 轮：空中的脚一帧落 0.012～0.025 H；转身留下的那只脚拖到身后 0.279 H 才抬）
      // 留下的：只有一只着地就是它；都着地取顺着走的方向更靠前的那只；都在空中取低的那只
      // 走 / 停切换那一刻还在空中的脚落点锁住；要放在重排步子前面：重排后接着迈的那只不能被锁在“身子底下”
      // （测试走路第 17 轮：锁在后面时它落在身子底下、再撑 1.1 步，起步后脚拖到身后 0.39 H）
      if (this.hasPrevM && moving !== this.wasMoving) for (let i = 0; i < 2; i++) if (this.swing[i]) this.lockL[i] = true;
      if (!this.hasPrevM || (moving && !this.wasMoving)) {
        const a0 = this.footLift[0] > 0.005;
        const a1 = this.footLift[1] > 0.005;
        let st = 0;
        if (a0 !== a1) st = a0 ? 1 : 0;
        else if (a0) st = this.footLift[0] <= this.footLift[1] ? 0 : 1;
        else if (moving) {
          const f0 = this._w2.copy(this.footHome[0]).add(this.footOff[0]).applyMatrix4(M);
          const d0 = f0.x * g.dx + f0.z * g.dz;
          const f1 = this._w2.copy(this.footHome[1]).add(this.footOff[1]).applyMatrix4(M);
          st = d0 >= f1.x * g.dx + f1.z * g.dz ? 0 : 1;
        }
        const o = 1 - st;
        // 留下的脚还能撑多久按它现在离身体中心多远算：原地转身落在站姿原位，换了方向以后它可能已经在身侧 / 身后，
        // 再撑固定半步会拖到身后 0.18～0.20 H（测试走路第 13 轮 G2 开头）。离地时在身后 ≤ 0.55 步（约 0.13 H）
        let remain = REMAIN;
        if (moving) {
          const fs = this._w2.copy(this.footHome[st]).add(this.footOff[st]).applyMatrix4(M);
          const behind = (O.x - fs.x) * g.dx + (O.z - fs.z) * g.dz;
          // 最少 0.37：另一只迈到 ≤ 70% 处接着走，不一下落到落点（测试走路第 15 轮：0.15 时空中的脚一帧跳 0.15 H）
          remain = THREE.MathUtils.clamp((g.len * 0.55 - behind) / g.len, 0.37, REMAIN);
        }
        g.phase = SWING_FROM - remain - st;
        if (!this.plant[st]) {
          this.anchor[st].copy(this.footHome[st]).add(this.footOff[st]).applyMatrix4(M).setY(ground);
          this.plant[st] = true;
        }
        this.swing[st] = false;
        this.swing[o] = true;
        this.resume[o] = true;
        this.plant[o] = false;
        this.liftFrom[o].copy(this.footHome[o]).add(this.footOff[o]).applyMatrix4(M).setY(ground);
        this.swingW[o].copy(this.liftFrom[o]);
        this.lockL[o] = false;
        this.fwdL[o].copy(this.fwdS);
        this.latL[o].copy(this.latS);
        this.mL[o] = this.mS;
      }
      this.wasMoving = moving;
      // 1 个 inner 单位在世界里多长：站着转身时空中的脚最快 2.5 单位 / s（约 0.6 H / s，截图每帧 ≤ 0.04 H）
      const unitW = this._w2.setFromMatrixColumn(M, 0).length();
      for (let i = 0; i < 2; i++) {
        const h = this.footHome[i];
        const off = this.footOff[i];
        // 左脚 phase 0～1.1 和 1.95～2 着地、1.1～1.95 迈步；右脚错开一步。两头各多撑一点，双脚着地约 15%（15.2：8～20%，第 2 轮只有 2～5%）
        const u = (((g.phase + i) % 2) + 2) % 2;
        if (u < SWING_FROM || u >= SWING_TO) {
          this.swing[i] = false;
          this.lockL[i] = false;
          if (!this.plant[i]) {
            // 刚落地：就钉在上一帧画出来的那一点（接着迈步的终点，不跳）
            this.anchor[i].copy(h).add(off).applyMatrix4(this.hasPrevM ? this.prevM : M);
            this.anchor[i].y = ground;
            this.plant[i] = true;
          }
          off.copy(this.anchor[i]).applyMatrix4(this._inv).sub(h);
          // 万一被拽得太远（被拎起、瞬移）：就地重钉，不把腿拉长
          if (off.length() > 1.4) {
            off.setLength(1.4);
            this.anchor[i].copy(h).add(off).applyMatrix4(M);
          }
          this.footLift[i] = 0;
        } else {
          // 迈步在世界里从抬脚点插到落点（第 5 轮：在模型里插，离地那一帧脚跟着身子往前蹭 0.013 H）
          if (!this.swing[i]) {
            if (this.plant[i]) this.liftFrom[i].copy(this.anchor[i]);
            else this.liftFrom[i].copy(h).add(off).applyMatrix4(M).setY(ground);
            this.swing[i] = true;
            this.swingW[i].copy(this.liftFrom[i]);
            this.fwdL[i].copy(this.fwdS);
            this.latL[i].copy(this.latS);
            this.mL[i] = this.mS;
          }
          this.plant[i] = false;
          // 落点以身体中心为准（世界里）：顺着走的方向往前 0.45 步，左右收到原位的 0.62，高度贴地
          // （设计总监样片第 1 轮：脚在肚子底下走，横向 ≤ 0.08 H、往前 ≤ 0.15 H，合起来 ≤ 0.18 H；身子朝镜头、斜着走时也按走的方向算）
          const lat = this._w2.copy(h).applyMatrix4(M).sub(O).dot(X) * NARROW;
          const w = (u - SWING_FROM) / (SWING_TO - SWING_FROM);
          // 快落地（最后 15%）就不再跟着平滑的落点挪，只跟身体走：停下头先转那 0.1 s 相位停着，快落地的脚原来跟着落点贴地滑回 0.10 H（测试走路第 12 轮 D 段）
          if (w <= 0.85 && !this.lockL[i]) {
            this.fwdL[i].copy(this.fwdS);
            this.latL[i].copy(this.latS);
            this.mL[i] = this.mS;
          }
          const fl = this.fwdL[i];
          const ll = this.latL[i];
          const t = this._v3.set(O.x + fl.x + ll.x * lat, ground, O.z + fl.z + ll.z * lat);
          if (this.mL[i] < 1) t.lerp(this._w5.copy(h).applyMatrix4(M).setY(ground), 1 - this.mL[i]);
          const e = w * w * (3 - 2 * w);
          // 从半中间接着迈：反推起点，让这一帧正好在脚现在的位置
          if (this.resume[i]) {
            this.resume[i] = false;
            if (e < 0.95) this.liftFrom[i].addScaledVector(t, -e).multiplyScalar(1 / (1 - e));
          }
          const pw = this._w5.copy(this.liftFrom[i]).lerp(t, e);
          // 站着转身（不往前走）时空中的脚限速：脚分得开时一步要挪得远，3 帧挪完一帧跳 0.13 H（测试走路第 15 轮 G2）；够不着就落在半路，下一步再收
          if (!moving && this.swing[i] && !this.resume[i] && e > 0) {
            const lim = 2.5 * unitW * dt;
            const dd = this._w2.copy(pw).sub(this.swingW[i]).setY(0);
            if (dd.length() > lim) pw.copy(this.swingW[i]).add(dd.setLength(lim)).setY(pw.y);
          }
          this.swingW[i].copy(pw);
          off.copy(pw).applyMatrix4(this._inv).sub(h);
          // 抬脚高 0.03～0.05 H（1 个 inner 单位约 0.24 H：第 2 轮 0.3 量到 0.07 H，第 5 轮 E 段 0.55 量到 0.056 H）
          // 抬得再快也有个上限：接着迈的那一步从地上起，不一帧抬到半空
          this.footLift[i] = Math.min(Math.sin(Math.PI * w) * (0.18 + 0.3 * g.k), this.footLift[i] + LIFT_UP * dt);
        }
      }
      // 脚尖朝走的方向（设计总监 c5：横着走、往里走时不能身子朝前脚也朝镜头），在世界里算：
      // 着地的脚朝向钉住不动；空中的脚往走的方向转（走的最短那一圈），原地转身时跟着身子。再换回 inner 里
      // （测试走路第 17 轮：按相对身子算、限 ±108°，弧上身子换边那一下两只脚 2 帧转 244°，着地的也跟着转）
      const fw = this._w2.setFromMatrixColumn(M, 2).setY(0);
      const bodyYaw = Math.atan2(fw.x, fw.z);
      // 弧上落脚时脚尖先转进弯里半步（g.ahead）：钉在地上时身子还在转，落下 +、抬起 −，差得平均（测试 G 第 19 轮：落下 −12°、抬起时 −39°）
      const goYaw = moving && sl > 1e-3 ? Math.atan2(g.dx, g.dz) + (g.ahead ?? 0) : bodyYaw;
      for (let i = 0; i < 2; i++) {
        if (!this.hasPrevM) this.footYawW[i] = bodyYaw + this.footYaw[i];
        if (!this.plant[i]) {
          const d = goYaw - this.footYawW[i];
          // 摆的脚跟得紧一点，落地时领先接近 g.ahead（测试员走路第 22 轮：L 只领先 10°）
          this.footYawW[i] += Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-16 * dt));
        }
        const v = this._w5.set(Math.sin(this.footYawW[i]), 0, Math.cos(this.footYawW[i])).transformDirection(this._inv);
        this.footYaw[i] = Math.atan2(v.x, v.z);
      }
      this.prevM.copy(M);
      this.hasPrevM = true;
    } else {
      this.wasMoving = false;
      // 停下来并脚：离得远的那只先迈一小步收回来（0.22 s），另一只晚 0.16 s 再收；不在地上拖
      // （第 5 轮：原来两只一起一帧抬 0.03 H、悬空 5～16 帧慢慢落）
      if (this.hasPrevM) {
        this.settleT = 0;
        for (let i = 0; i < 2; i++) this.settleFrom[i].copy(this.footOff[i]);
        this.settleFirst = this.settleFrom[0].lengthSq() >= this.settleFrom[1].lengthSq() ? 0 : 1;
      }
      this.hasPrevM = false;
      // 有只脚还在空中（转身最后一步正落着）就先等它落地再开始并脚，不两脚同时离地（测试走路第 14 轮 C 段 0.13 s）
      let waiting = false;
      for (let i = 0; i < 2; i++) {
        const d = this.settleFrom[i].length();
        const steps = i === this.settleFirst ? d >= SETTLE_MIN1 : d >= SETTLE_MIN2;
        if (!steps && this.footLift[i] > 0.002) waiting = true;
      }
      // 踢 / 接球伸着的脚还没收回（> 0.15）也先等：伸着脚时另一只不抬（设计总监 15.3；测试员 c7k W2：走着接住刹停，伸着 0.47 就并脚迈了 7 帧）；只挡还没开始的，迈到一半的不停在空中
      if (this.kickNow > 0.15 && this.settleT === 0) waiting = true;
      if (!waiting) this.settleT += dt;
      for (let i = 0; i < 2; i++) {
        this.plant[i] = this.swing[i] = false;
        const from = this.settleFrom[i];
        const d = from.length();
        const o = this.footOff[i];
        // 最多补 1 步：离原位远的那只迈回去；另一只差得不多就留在原地不动（不滑），差很多（> 0.12，约 0.03 H）才也迈；
        // 刚转完身还在空中、离原位很近的脚，0.1 s 内顺势落回原位
        const first = i === this.settleFirst;
        if (d < 1e-4) {
          o.set(0, 0, 0);
          this.footLift[i] = 0;
        } else if (first ? d < SETTLE_MIN1 : d < SETTLE_MIN2) {
          if (this.footLift[i] > 0.002) {
            const k = 1 - Math.exp(-40 * dt);
            o.multiplyScalar(d < 0.03 ? 1 - k : 1);
            this.footLift[i] *= 1 - k;
          } else this.footLift[i] = 0;
        } else {
          const s = THREE.MathUtils.clamp((this.settleT - (first ? 0 : SETTLE_GAP)) / SETTLE_DUR, 0, 1);
          o.copy(from).multiplyScalar(1 - s * s * (3 - 2 * s));
          this.footLift[i] = d > 0.03 ? Math.sin(Math.PI * s) * Math.min(0.35, d * 2) : 0;
          if (s >= 1) from.set(0, 0, 0);
        }
        this.footYaw[i] = damp(this.footYaw[i], 0, 8, dt);
      }
    }
    for (let i = 0; i < 2; i++) {
      const f = feet[i];
      const h = this.footHome[i];
      f.rotation.y = this.footYaw[i];
      // 踢球：右脚顺着要踢的方向挪（站着才有）
      // 坐着：两只脚都往身子前面伸（身子朝前是 +z）
      const kx = i === 1 && !g ? Math.sin(this.kickYaw) * this.kickNow : 0;
      const kz = (i === 1 && !g ? Math.cos(this.kickYaw) * this.kickNow : 0) + (!g ? this.sitNow : 0);
      if (i === 1 && !g) f.position.y += this.kickUpNow * 0.3;
      // holder 往后仰：脚往前挪会变高、往后挪会变低；按仰角补回来，挪的时候贴着地（设计总监睡懒觉第 1 轮：坐着脚浮起 0.056；测试员皮球：往后摆的脚陷进地）
      if (!g && kz) f.position.y += kz * Math.tan(this.holder.rotation.x);
      if (!g && this.footOff[i].lengthSq() < 1e-6 && !this.footLift[i]) {
        f.position.x = h.x + kx;
        f.position.z = h.z + kz;
        continue;
      }
      f.position.x = h.x + this.footOff[i].x + kx;
      f.position.z = h.z + this.footOff[i].z + kz;
      f.position.y += this.footOff[i].y + this.footLift[i] * 0.3;
      f.rotation.x += this.footLift[i] * 0.25;
    }
  }
  /** 只给测试用：两只脚在世界里的位置、是不是着地（量脚打滑，测试员方案第 2 节） */
  /** 右手爪子尖在世界里的位置（敲屏幕：裂纹长在这一点） */
  pawWorld(out = new THREE.Vector3()) {
    this.armR.updateWorldMatrix(true, false);
    return this.armR.localToWorld(out.set(0, -0.9, 0));
  }
  /** 哈气画画反着解手的角用：那只手摆成 (x, z) 时爪子尖在世界里哪（算完摆回去） */
  pawAt(side: 1 | -1, x: number, z: number, out = new THREE.Vector3()) {
    const arm = side === 1 ? this.armR : this.armL;
    const rx = arm.rotation.x;
    const rz = arm.rotation.z;
    arm.rotation.set(x, 0, z);
    arm.updateWorldMatrix(true, false);
    arm.localToWorld(out.set(0, -0.9, 0));
    arm.rotation.set(rx, 0, rz);
    arm.updateWorldMatrix(false, false);
    return out;
  }
  /**
   * 头在世界里的中心和“头的右边缘”一点（身子的 x 方向、含最外一层毛）：哈气画画按真的头宽放雾。
   * 要按身子自己的横向量：书屋镜头是斜 45° 看的，按世界 x 投影会少三成（测试员 c9b：量出 54～55，实际 84～86）
   */
  headBall(out = new THREE.Vector3()) {
    this.headG.updateWorldMatrix(true, false);
    this.headG.getWorldPosition(out);
    const s = new THREE.Vector3();
    this.headG.getWorldScale(s);
    const r = 1.12 * (1 + this.furLen) * s.x;
    // 身子（不跟头转）的横向
    this.bodyG.updateWorldMatrix(true, false);
    const ax = new THREE.Vector3().setFromMatrixColumn(this.bodyG.matrixWorld, 0).normalize();
    return { c: out, r, edge: out.clone().addScaledVector(ax, r) };
  }
  /** 那只手现在的关节角（rotation.x / z）：反着解从这里起步 */
  armRot(side: 1 | -1) {
    const arm = side === 1 ? this.armR : this.armL;
    return { x: arm.rotation.x, z: arm.rotation.z };
  }

  /** 测试用：身子现在的横滚、前探、转圈角、在做的动作（量站定后歪一下是哪一层） */
  poseDebug() {
    return { rootZ: +this.cur.rootZ.toFixed(4), lean: +this.cur.lean.toFixed(4), spin: +this.spin.toFixed(3), root: +this.root.position.y.toFixed(3), action: this.actionKey };
  }
  /**
   * 探针（项目经理 12-29：动作收尾 ①② 先查原因再改，只给测试用）：
   * ① 转完身并脚——停下那一刻每只脚离原位多远（settleFrom，模型单位，H ≈ 3.4）、先收哪只、并脚走到哪；
   * ② 接球那一帧脚跳——踢的那只脚伸多远（kickNow / kickFrom / kickUpNow）、方向、换姿势计时、每只脚钉地 / 摆动 / 抬多高 / 偏移
   */
  probe() {
    if (!import.meta.env.DEV) return null;
    const r3 = (v: THREE.Vector3) => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
    return {
      action: this.actionKey,
      actionT: +this.actionT.toFixed(3),
      moving: this.wasMoving,
      settleT: +this.settleT.toFixed(3),
      settleFirst: this.settleFirst,
      settleFrom: this.settleFrom.map((v) => +v.length().toFixed(3)),
      footOff: this.footOff.map(r3),
      footLift: this.footLift.map((x) => +x.toFixed(3)),
      plant: [...this.plant],
      swing: [...this.swing],
      kickNow: +this.kickNow.toFixed(3),
      kickFrom: +this.kickFrom.toFixed(3),
      kickUpNow: +this.kickUpNow.toFixed(3),
      kickYaw: +this.kickYaw.toFixed(3),
    };
  }

  /** 两只脚离站姿原位最远的那只差多少（inner 单位；原地转身转完看要不要在节奏里再迈一步并脚） */
  footOffMax() {
    return Math.max(this.footOff[0].length(), this.footOff[1].length());
  }
  /** 两只脚尖和身子朝向差得最多的那只差多少（弧度，0～π） */
  /** 踢的那只脚现在伸出去多远（接住球后收脚收到多少） */
  kickOut() {
    return this.kickNow;
  }
  footYawOffMax() {
    const w = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    return Math.max(w(this.footYaw[0]), w(this.footYaw[1]));
  }

  /** 有只脚还在空中（起步前等它落地） */
  airborne() {
    return this.footLift[0] > 0.005 || this.footLift[1] > 0.005;
  }

  /** inner 1 单位在世界里多长（脚的父物体的世界缩放） */
  footScale() {
    return this.footR.parent ? this.footR.parent.getWorldScale(new THREE.Vector3()).x : 1;
  }
  /** 右脚站姿原位在世界里（踢的时候脚从这里顺着方向伸；量“伸多远”从这里量，不受迈小步的偏移影响） */
  footHomeWorld(out = new THREE.Vector3()) {
    const par = this.footR.parent;
    if (!this.footHome || !par) return this.footR.getWorldPosition(out);
    return par.localToWorld(out.copy(this.footHome[1]));
  }
  /** 右脚网格离一个球面（世界里球心 c、半径 r）最近多远；负数 = 伸进去了。踢球 / 拉球按真碰到那一帧起滚 */
  footGap(c: THREE.Vector3, r: number) {
    this.footR.updateWorldMatrix(true, true);
    let best = Infinity;
    const v = new THREE.Vector3();
    this.footR.traverse((o) => {
      const m = o as THREE.Mesh;
      const pos = m.isMesh ? (m.geometry?.getAttribute('position') as THREE.BufferAttribute | undefined) : undefined;
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        const d = v.distanceTo(c);
        if (d < best) best = d;
      }
    });
    return best - r;
  }
  /** 右脚脚尖比脚心往前多少（世界单位，按脚的包围盒估）：踢球伸到脚尖碰球面 */
  toeLen() {
    const b = new THREE.Box3().setFromObject(this.footR);
    const s = b.getSize(new THREE.Vector3());
    return Math.max(s.x, s.z) / 2;
  }
  feet() {
    return [this.footL, this.footR].map((f, i) => ({ at: f.getWorldPosition(new THREE.Vector3()), down: this.footLift[i] < 0.01 }));
  }

  tick(dt: number) {
    this.update(Math.min(0.1, dt));
  }
  dispose() {
    this.stop();
    this.disposeTree(this.holder);
    this.holder.removeFromParent();
    this.renderer?.dispose();
  }

  private update(dt: number) {
    const p = this.pose;
    const c = this.cur;
    this.t += dt;
    const t = this.t;
    const sleepy = p.mood === 'sleepy';
    const air = p.held || p.flying;

    // 拖动速度 → 毛、耳朵、尾巴、手往反方向甩
    if (this.lastXY) {
      const vx = (p.x - this.lastXY[0]) / Math.max(dt, 0.008);
      const vy = (p.y - this.lastXY[1]) / Math.max(dt, 0.008);
      this.vel.x = damp(this.vel.x, THREE.MathUtils.clamp(vx / 900, -1.2, 1.2), 10, dt);
      this.vel.y = damp(this.vel.y, THREE.MathUtils.clamp(vy / 900, -1.2, 1.2), 10, dt);
    }
    this.lastXY = [p.x, p.y];
    const vx = p.walking ? 0 : this.vel.x;
    const vy = this.vel.y;
    this.sway.value.set(-vx * 0.16, vy * 0.12, 0);

    // 动作计时
    if (p.action !== this.actionKey) {
      this.actionKey = p.action;
      this.actionT = 0;
      this.kickFrom = this.kickNow;
      if (p.action === 'jump' || p.action === 'play') this.jumpHops = Math.random() < 0.5 ? 2 : 3;
    }
    this.actionT += dt;
    const a = p.action;
    const at = this.actionT;
    // 落地：压扁再弹回
    if (this.wasAir && !air) {
      this.landT = 0;
      this.lands++;
      this.landBy = '';
    }
    this.wasAir = air;
    this.landT += dt;

    // ---- 目标姿势
    const breathe = Math.sin(t * (sleepy ? 1.3 : 2.1));
    let armLz = 0.32 + breathe * 0.04;
    let armRz = -0.32 - breathe * 0.04;
    let armLx = 0;
    let armRx = 0;
    let headX = -p.look.y * 0.16;
    let headY = p.look.x * 0.42;
    let headZ = Math.sin(t * 0.9) * 0.03;
    let rootY = 0;
    let rootZ = 0;
    /** 身子往前探（敲屏幕） */
    let lean = 0;
    /** 躺着时绕身子长轴往镜头那边侧（bodyG.rotation.y，欧拉 XYZ 里先于后仰转） */
    let roll = 0;
    this.pupilUp = 0;
    /** 整只跳离地（连脚，转圈时） */
    let hop = 0;
    /** 踢球：右脚顺着 kickYaw 往前（+）/ 往后（−）挪多少、抬多高（inner 单位） */
    let kick = 0;
    let kickUp = 0;
    /** 坐在地上：两只脚往前伸多少（inner 单位） */
    let sit = 0;
    let squash = 1 + breathe * 0.012;
    let eyeOpen = 1;
    let mouth = 0;
    let footL = 0;
    let footR = 0;
    let tail = Math.sin(t * (p.mood === 'happy' || p.mood === 'proud' ? 6 : 2.4)) * 0.22;
    let ear = Math.sin(t * 1.7) * 0.03;
    let facing = 0;
    let blush = 0.28;

    if (sleepy) {
      eyeOpen = 0.32;
      headX += 0.16 + Math.sin(t * 0.8) * 0.05;
      headZ += 0.08;
    }
    if (p.mood === 'worried') {
      headX += 0.06;
      armLz = 0.9;
      armRz = -0.9;
      armLx = armRx = -0.5;
      rootZ = Math.sin(t * 9) * 0.012;
    }
    if (p.mood === 'proud') {
      headX -= 0.1;
      squash += 0.015;
    }
    // 新走法：脚的位置下面写回关节时直接算（不平滑，平滑就会滑），这里只管身体、手、尾巴
    const g = p.walking && p.gait ? p.gait : null;
    if (g) {
      const ph = g.phase;
      const k = g.k;
      // 每步起伏一次：最低在脚刚着地，最高在两步中间
      // 0.085（inner 单位）≈ 0.02～0.028 H（15.2：0.015～0.03；测试第 2 轮更正：c5-r24 的“大一倍”是单位算错，0.05 量到 0.01 H 偏小）
      rootY = 0.075 * k * (1 - Math.cos(2 * Math.PI * ph)) * 0.5; // A 段 0.085 量到 0.033 H，上限 0.03
      // 身子朝着地的那只脚晃 ±2～3.5°（样片第 1 轮：蛋形身子晃大了像站不稳；横滚 + 前倾 ≤ 7°，“活”靠脚和着地压扁）
      rootZ = 0.06 * (0.4 + 0.6 * k) * Math.sin(Math.PI * ph);
      // 着地那一下压扁一点（15.2：0.97～0.985）
      squash -= 0.022 * k * Math.max(0, Math.cos(2 * Math.PI * ph)) ** 8;
      // 手和同侧脚反着摆：左脚在最前（phase 整偶数）时左手在最后；猫头鹰翅膀短，±15°（摆大了像扑腾），别的 ±22°
      armLx = (this.kind === 'owl' ? 0.26 : 0.38) * k * Math.cos(Math.PI * ph);
      armRx = -armLx;
      tail += Math.sin(Math.PI * ph) * 0.3 * k;
      // 原地转身头先转（设计总监 c5：领先 10～20°；头的平滑本来就慢身体约 100 ms，目标先给到前面）
      if (g.turn) headY += THREE.MathUtils.clamp(g.turn * 0.6, -0.3, 0.3);
    } else if (p.walking) {
      const w = t * 11;
      facing = p.noTurn ? 0 : p.dir === 'right' ? 0.75 : -0.75;
      footL = Math.max(0, Math.sin(w));
      footR = Math.max(0, -Math.sin(w));
      rootZ = Math.sin(w) * 0.09;
      rootY = Math.abs(Math.sin(w)) * 0.07;
      armLx = Math.sin(w) * 0.7;
      armRx = -Math.sin(w) * 0.7;
      headY = facing * 0.3;
      tail += Math.sin(w) * 0.3;
    }
    if (p.held) {
      // 被拎起来：手举高乱挥，脚悬空晃，身体随移动方向摆
      armLz = 2.5 + Math.sin(t * 16) * 0.25;
      armRz = -2.5 - Math.sin(t * 16 + 1) * 0.25;
      footL = 0.35 + Math.sin(t * 9) * 0.3;
      footR = 0.35 - Math.sin(t * 9) * 0.3;
      rootZ = THREE.MathUtils.clamp(-vx * 0.5, -0.5, 0.5) + Math.sin(t * 5) * 0.05;
      eyeOpen = 1.22;
      mouth = 0.8;
      headX -= 0.1;
    }
    if (p.petted) {
      headZ += Math.sin(t * 7) * 0.12;
      headX += 0.1;
      blush = 0.75;
      squash -= 0.03;
      tail = Math.sin(t * 12) * 0.4;
    }
    // 小动作
    const jump = (period: number, height: number) => Math.abs(Math.sin((at * Math.PI) / period)) * height;
    // 新走法走着不做小动作（设计总监狐狸样片：起步时一只手甩到水平，是挥手之类叠在走路上；走路手摆 ±15～25°）
    switch (g ? '' : a) {
      case 'wave':
      case 'heart':
        armRz = -2.6 + Math.sin(at * 14) * 0.35;
        headZ -= 0.1;
        mouth = 0.5;
        break;
      case 'jump':
      case 'play': {
        // 小跳（设计总监小动作第 1 轮：原来身子往上拔、脚贴地，像弹簧）：每下 0.5 s——
        // 0～0.08 预备蹲压到 0.95；0.08～0.40 整只（连脚）离地 0.32 s，脚最高约 0.07 H、身子多拔 ≤ 0.02 H；
        // 0.40 两脚同一帧落地压扁 0.95，约 90 ms 回弹；跳完 N 下就站着（不在半空收）
        const q = at % 0.5;
        if (Math.floor(at / 0.5) < this.jumpHops) {
          if (q < 0.08) squash = 1 - 0.05 * THREE.MathUtils.smoothstep(q, 0, 0.08);
          else if (q < 0.4) {
            const s = Math.sin((Math.PI * (q - 0.08)) / 0.32);
            hop = s * 0.3;
            rootY = s * 0.08;
            squash = 1 + 0.03 * s;
          } else squash = 0.95 + 0.05 * THREE.MathUtils.smoothstep(q, 0.4, 0.49);
        }
        armLz = 2.2;
        armRz = -2.2;
        mouth = 0.7;
        break;
      }
      case 'spin': {
        // 转圈是跳起来转，整只（连脚）跳离地 0.55 s、跳在空中转完一圈（root 往上抬，影子留在地上）：
        // 转的是模型里面那一层，脚贴地就跟着在地上滑、陷进地里（测试走路第 16 轮 3 帧滑 0.35 H；第 18 轮跳 0.03 H 不够离地）
        hop = Math.sin(Math.PI * Math.min(1, at / SPIN_DUR)) * 0.55;
        footL = footR = at < SPIN_DUR ? 0.35 : 0;
        armLz = 1.2;
        armRz = -1.2;
        mouth = 0.6;
        // 转完（设计总监小动作第 1 轮：张着手一动不动站 1.1 s 像卡住）：落地压扁 0.95 约 90 ms 回弹 →
        // 亮相 0.35 s（手张开、头歪 5° 一下）→ 0.3 s 先快后慢收手、嘴合上；落地到回平常 ≤ 0.8 s
        if (at >= SPIN_DUR) {
          const t2 = at - SPIN_DUR;
          squash = t2 < 0.09 ? 0.95 + 0.05 * (t2 / 0.09) : 1;
          if (t2 < 0.45) headZ += Math.sin((Math.PI * Math.max(0, t2 - 0.1)) / 0.35) * 0.09;
          else {
            const u = Math.min(1, (t2 - 0.45) / 0.3);
            const e = 1 - (1 - u) * (1 - u);
            armLz = 1.2 - 0.85 * e;
            armRz = -armLz;
            mouth = 0.6 * (1 - e);
          }
        }
        break;
      }
      case 'wiggle':
      case 'face': {
        // 扭一扭：身子歪 ≤ 5°、只扭 0.5 s（设计总监 STYLE 15.2；测试员院子第 21 轮：原来整个 1.8 s 都在扭、目标 ±9°）
        const env = at < 0.5 ? Math.sin((Math.PI * at) / 0.5) : 0;
        rootZ = Math.sin(at * 16) * 0.085 * env;
        headZ = -Math.sin(at * 16) * 0.1 * env;
        break;
      }
      case 'peek':
        rootY = -Math.sin(Math.min(1, at / 1.6) * Math.PI) * 0.5;
        break;
      case 'glasses':
        armRz = -1.9;
        armRx = -1.3;
        headX += 0.12;
        break;
      case 'knock':
      case 'watch':
        armRz = -1.1;
        armRx = -1.2 + Math.sin(at * 14) * 0.3;
        headX += 0.08;
        break;
      case 'point':
        armLz = 1.4;
        armLx = -0.4;
        headY -= 0.3;
        break;
      case 'yawn':
        mouth = Math.sin(Math.min(1, at / 1.6) * Math.PI) * 1.5;
        eyeOpen = 0.15;
        armRz = -1.7;
        armRx = -1.5;
        headX -= 0.15;
        break;
      // 屋里躺一躺（孩子端书屋，产品 helper-talk-1231 A、设计总监 STYLE 15.7）：仰面躺、睁眼望天花板、两只脚翘着晃；和睡懒觉分开（不闭眼、不冒 Zzz）
      case 'lie-down':
      case 'lie-calm':
      case 'lie':
      case 'lie-still':
      case 'lie-sleepy':
      case 'lie-up':
      case 'lie-quick':
      case 'lie-calm-up': {
        const ss = THREE.MathUtils.smoothstep;
        // w：躺到多平（0 站 → 1 躺平）；sitW：坐着那一段；feetW：脚翘起
        let w = 1;
        let sitW = 0;
        let feetW = 1;
        let swing = a === 'lie';
        if (a === 'lie-down') {
          // 站定 → 坐下 0.5 → 往后倒 0.6 → 脚翘起 0.3
          sitW = ss(at, 0, 0.5);
          w = ss(at, 0.5, 1.1);
          feetW = ss(at, 1.1, 1.4);
          swing = false;
        } else if (a === 'lie-calm') {
          // 减少动态：0.4 s 平滑插过去，不压扁、不弹
          w = feetW = ss(at, 0, 0.4);
        } else if (a === 'lie-calm-up') {
          w = feetW = 1 - ss(at, 0, 0.4);
        } else if (a === 'lie-up' || a === 'lie-quick') {
          // 坐起 → 小跳站起（→ 伸懒腰，被点时不伸）
          const q = a === 'lie-quick';
          const sitUp = ss(at, 0, q ? 0.45 : 0.5);
          const stand = ss(at, q ? 0.45 : 0.5, q ? 0.8 : 0.9);
          w = 1 - sitUp;
          feetW = 1 - sitUp;
          sitW = sitUp * (1 - stand);
          hop = Math.sin(Math.PI * stand) * 0.12;
          // 伸懒腰拆成 lie-stretch：先转到正脸再伸（设计总监 15.7 c7g：背对着伸看不出来）
          swing = false;
        }
        // 往后倒 80°（身子转轴在脚底，倒下后身子会沉进地里 0.73：抬回去 0.68，留 0.05 贴着地毯；设计总监 ≤ 0.05 H）
        // 外面 PetActor 整只还后仰 0.42（朝镜头），合起来 1.82 头就低过地板 0.27 H（测试员 c7i：头那个球钻地）。
        // 身子这层只仰 1.03，合起来约 1.45（头略高过水平 7°）
        lean = -1.03 * w;
        rootY = 0.68 * w - 0.3 * sitW * (1 - w);
        // 坐下那段脚往前伸；往后倒时收回到身子底那一头（设计总监 15.7 c7g：脚往前挪远了，和身子中间露出一截地板）
        // 躺平后身子底那头在脚后面约 0.2～0.3，脚再往后收 0.45 才和身子叠住 ≥ 2 成（测试员 c7i：只收 0.1 叠 0～0.1、还隔 2～4 px）
        sit = 0.32 * sitW * (1 - w) - 0.45 * w;
        rootZ = 0;
        // 横着躺（PetActor 先转到和镜头垂直，napSide = 往哪边），身子往镜头那边侧 25°、头再朝镜头转 12°；瞳孔往上（下面写回眼睛时用 pupilUp）
        // 身子朝 heading、后仰后脸朝上，rotation.y 为正时脸往 heading + 90° 那边侧；heading = 镜头 + side·90° 时镜头在 −side 那边
        const side = p.napSide ?? 1;
        roll = -side * 0.44 * w;
        headX += 0.17 * w;
        headY = -side * 0.2 * w + (1 - w) * headY;
        this.pupilUp = w;
        if (a !== 'lie-up' && a !== 'lie-quick') {
          armLz = 0.32 + 0.55 * w;
          armRz = -armLz;
          armLx = armRx = -0.35 * w;
        }
        // 脚底离地约 0.1 H，晃 ±12°、0.8 Hz，晃 3～5 s 停 2～4 s（这里 4 s 晃、3 s 停）
        let f = 1.0 * feetW;
        let g2 = f;
        if (swing && at % 7 < 4) {
          const sw = 0.35 * Math.sin(at * Math.PI * 2 * 0.8);
          f += sw;
          g2 -= sw;
        }
        footL = f;
        footR = g2;
        tail = 0;
        if (a === 'lie' || a === 'lie-still' || a === 'lie-sleepy') {
          // 呼吸 1 ± 0.015、3.5 s 一次；每 8 s 左右转头看看屋里
          squash = 1 + Math.sin((t * Math.PI * 2) / 3.5) * 0.015;
          const g = at % 8;
          if (g > 6 && g < 7.4 && a !== 'lie-still') headY += 0.3 * Math.sin(((g - 6) / 1.4) * Math.PI);
        }
        if (a === 'lie-sleepy') {
          // 犯困：上眼皮盖一半、脚基本不晃、中间打 1 个哈欠（不画牙）；不冒 Zzz
          eyeOpen = 0.5;
          const y = at - 8;
          if (y > 0 && y < 1.6) {
            mouth = Math.sin((y / 1.6) * Math.PI) * 1.3;
            eyeOpen = 0.15;
          }
        }
        break;
      }
      // 躺完起来、转到正脸后伸懒腰 0.75 s（设计总监 15.7 c7g：0.7～0.8 s）
      case 'lie-stretch': {
        const st = Math.sin(Math.PI * THREE.MathUtils.clamp(at / 0.75, 0, 1));
        armLz = 0.32 + 2.4 * st;
        armRz = -armLz;
        squash = 1 + 0.06 * st;
        mouth = 0.9 * st;
        headX -= 0.12 * st;
        break;
      }
      // 睡懒觉（孩子端书屋院子，设计总监 helper-look 3.1）：坐在地上往一边歪睡 → 被点翻个身 → 伸懒腰 → 揉眼睛 → 站起来
      case 'nap':
      case 'nap-roll': {
        const side = p.napSide ?? 1;
        // 翻身：耳朵抖一下（0～0.2）、眯开眼看一眼（0.2～0.5）又闭上，再从另一边歪过来（0.5～1.2）
        let sd = side;
        if (a === 'nap-roll') {
          ear += at < 0.2 ? Math.sin(at * 60) * 0.25 : 0;
          eyeOpen = at > 0.2 && at < 0.5 ? 0.4 : 0;
          sd = at < 0.5 ? -side : -side + 2 * side * THREE.MathUtils.smoothstep(at, 0.5, 1.2);
        } else eyeOpen = 0;
        sit = 0.32;
        rootY = -0.3;
        headZ += 0.26 * sd;
        headX += 0.17;
        rootZ = 0.07 * sd;
        armLz = 0.45;
        armRz = -0.45;
        armLx = armRx = -0.8;
        // 呼吸比醒着慢一倍：4 s 一次、±0.02；整只缩一点
        squash = 0.96 + Math.sin((t * Math.PI * 2) / 4) * 0.02;
        tail = 0;
        break;
      }
      case 'nap-stretch': {
        // 坐直、两手举过头顶伸直、拉长 1.06、大哈欠、眼睛闭紧
        const u = THREE.MathUtils.smoothstep(at, 0, 0.4) * (1 - THREE.MathUtils.smoothstep(at, 1.0, 1.2));
        sit = 0.32;
        rootY = -0.3 + 0.12 * u;
        armLz = 0.45 + 2.35 * u;
        armRz = -armLz;
        squash = 0.96 + 0.1 * u;
        mouth = 1.3 * u;
        eyeOpen = 0;
        headX -= 0.12 * u;
        break;
      }
      case 'nap-rub':
        // 一只手揉眼睛两下，另一只手撑地；头左右轻晃
        sit = 0.32;
        rootY = -0.24;
        armRz = -2.1 + Math.sin(at * 16) * 0.18;
        armRx = -1.3;
        armLz = 0.75;
        armLx = 0.3;
        headZ += Math.sin(at * 8) * 0.08;
        eyeOpen = 0.35;
        break;
      case 'nap-up': {
        // 手撑地屁股抬起（0～0.25）、整只小跳一下（0.25～0.5，脚在空中收回到身子下面）、落地压扁 0.95 回弹
        // （测试员睡懒觉第 1 轮：原来脚贴地往回滑 0.12）
        const u = THREE.MathUtils.smoothstep(at, 0, 0.25);
        const air = at > 0.25 && at < 0.5 ? Math.sin(((at - 0.25) / 0.25) * Math.PI) : 0;
        // 小跳最高比站着高 0.03～0.05 H（再高像蹦起来），脚离地 0.25 s，往回收全在离地时（设计总监睡懒觉第 1 轮）
        sit = at < 0.25 ? 0.32 : 0.32 * (1 - THREE.MathUtils.smoothstep(at, 0.27, 0.45));
        rootY = -0.24 * (1 - u);
        hop = air * 0.16;
        footL = footR = air * 0.15;
        armLz = 0.75 * (1 - u) + 0.35;
        armRz = -armLz;
        if (at >= 0.5) squash = 0.95 + (at - 0.5) * 0.5;
        eyeOpen = 0.6 + 0.4 * u;
        break;
      }
      // 减少动态时醒（设计总监睡懒觉第 1 轮）：眼睛直接睁开，0.4 s 先慢后快再慢从坐姿插到站姿，不跳、不压扁；脚离地 0.02 H 收回；耳朵尾巴不甩
      case 'nap-calm': {
        const u = THREE.MathUtils.smoothstep(at, 0, 0.4);
        // 脚往回收比抬脚晚开始、早结束：贴地那几帧不横移（测试员睡懒觉第 3 轮：0.012 H）
        sit = 0.32 * (1 - THREE.MathUtils.smoothstep(at, 0.07, 0.33));
        rootY = -0.3 * (1 - u);
        footL = footR = Math.sin(Math.PI * u) * 0.22;
        armLz = 0.45 + (0.35 - 0.45) * u;
        armRz = -armLz;
        eyeOpen = 1;
        tail = 0;
        squash = 0.96 + 0.04 * u;
        break;
      }
      // 减少动态时招手：只挥 1 个来回、幅度减半（约 0.6 s），然后手放下
      case 'wave-calm':
        // 0～0.15 s 抬到位，0.15～0.6 s 挥 1 个来回（±0.17），0.6～0.8 s 放下
        armRz =
          at < 0.15
            ? -0.35 - 2.25 * THREE.MathUtils.smoothstep(at, 0, 0.15)
            : at < 0.6
              ? -2.6 + Math.sin(((at - 0.15) / 0.45) * Math.PI * 2) * 0.17
              : -2.6 + 2.25 * THREE.MathUtils.smoothstep(at, 0.6, 0.8);
        mouth = 0.5;
        tail = 0;
        break;
      case 'doze':
        eyeOpen = 0;
        headX += 0.3;
        headZ += 0.2;
        break;
      // 敲屏幕（孩子端书屋，设计总监 helper-look 3.3）：好奇地看 → 轻敲两下 → 用力一下 → 糟了 → 哈气擦三圈 → 好啦
      case 'knock-peek':
        lean = 0.14;
        headZ += 0.26;
        headX -= 0.05;
        break;
      case 'knock-tap': {
        // 手抬到脸那么高、手心朝镜头；前推 80 ms、收回 120 ms，两下隔 0.35 s（碰到在 0.08、0.43）
        const tap = (t0: number) => {
          const u = at - t0;
          return u < 0 ? 0 : u < 0.08 ? u / 0.08 : u < 0.2 ? 1 - (u - 0.08) / 0.12 : 0;
        };
        const push = Math.max(tap(0), tap(0.35));
        lean = 0.12 + push * 0.05;
        // 手往身子外侧伸、肩那么高、胳膊平伸（离头边 ≥ 0.25 个头宽：设计总监敲屏幕第 2 轮，STYLE 15.4）
        armRz = -1.5;
        armRx = -1.6 - push * 0.3;
        headZ += 0.12;
        break;
      }
      case 'knock-hit': {
        // 往后收 0.25 s 蓄力，往前 80 ms（0.33 碰到、出裂纹），被弹回来小跳一下：眼睛睁圆、嘴成小圆
        armRz = -1.5;
        if (at < 0.25) {
          armRx = -1.6 + (at / 0.25) * 0.5;
          lean = 0.12 - at * 0.3;
        } else if (at < 0.33) {
          armRx = -1.1 - ((at - 0.25) / 0.08) * 0.8;
          lean = 0.2;
        } else {
          const u = Math.min(1, (at - 0.33) / 0.27);
          armRx = -1.9 + u * 0.5;
          lean = 0.2 - u * 0.28;
          rootY = Math.sin(Math.PI * u) * 0.22;
          footL = footR = rootY * 0.8;
          eyeOpen = 1.25;
          mouth = 0.55;
        }
        break;
      }
      case 'knock-oops':
        // 一只手捂嘴、另一只挠头（惊讶、不好意思，不是害怕）
        armLz = 1.9;
        armLx = -1.3;
        armRz = -2.7 + Math.sin(at * 18) * 0.12;
        armRx = -0.4;
        headZ -= 0.1;
        headX += 0.06;
        eyeOpen = 1.15;
        blush = 0.6;
        break;
      case 'knock-wipe':
        // 先朝裂纹哈一口气 0.3 s，再用手掌画三圈（每圈 0.35 s）
        lean = 0.12;
        if (at < 0.3) {
          mouth = Math.sin((at / 0.3) * Math.PI) * 0.9;
          headX -= 0.05;
          armRz = -1.45;
          armRx = -1.4;
        } else {
          const w = ((at - 0.3) / 0.35) * Math.PI * 2;
          armRz = -1.45 + Math.cos(w) * 0.12;
          armRx = -1.6 + Math.sin(w) * 0.2;
        }
        break;
      // 哈气画画（STYLE 15.8）：身子前倾 6～8°；哈的时候头往雾那边转 20～30°、嘴成小圆 o 0.35 s；画的时候手由 armAim 直接给、头微微看着雾；等的时候转回正脸、歪头 ≤ 10°
      case 'fog-hah': {
        const sd = p.fogSide ?? 1;
        lean = 0.12;
        headY += sd * 0.45 * THREE.MathUtils.smoothstep(at, 0, 0.12);
        mouth = Math.sin(Math.min(1, at / 0.35) * Math.PI) * 0.9;
        armRz = sd === 1 ? -1.5 : armRz;
        armRx = sd === 1 ? -1.6 : armRx;
        armLz = sd === -1 ? 1.5 : armLz;
        armLx = sd === -1 ? -1.6 : armLx;
        break;
      }
      case 'fog-draw': {
        lean = 0.12;
        // 头跟着笔尖转 ≤ 10°（设计总监 15.8 c9a 第 2 次改）；朝镜头是 +z，屏幕往右看 = headY 正
        const g = p.fogGaze;
        if (g) {
          headY += THREE.MathUtils.clamp(g.x, -1, 1) * 0.1745;
          // 上下和基础姿势的 look 同一个方向约定（headX = −look.y × 0.16）
          headX -= THREE.MathUtils.clamp(g.y, -1, 1) * 0.08;
        }
        break;
      }
      case 'fog-wait':
        lean = 0.04;
        headZ += Math.sin(at * 1.6) * 0.08;
        break;
      case 'knock-yay':
        rootY = at < 0.8 ? jump(0.4, 0.28) : 0;
        footL = footR = rootY * 0.8;
        armLz = 2.5;
        armRz = -2.5;
        mouth = 0.7;
        break;
      // 玩皮球（孩子端书屋，设计总监 helper-look 3.2）：发现球 → 预备 → 踢 → 看球滚（颠两下、拍手）→ 用脚停住
      case 'ball-notice':
        ear += 0.15;
        headX -= 0.06;
        break;
      case 'ball-ready': {
        // 身子后仰 5°，踢的那只脚往后摆，两只手张开保持平衡
        const u = THREE.MathUtils.smoothstep(at, 0, 0.3);
        lean = -0.09 * u;
        kick = -0.35 * u;
        kickUp = 0.12 * u;
        armLz = 1.0;
        armRz = -1.0;
        break;
      }
      case 'ball-kick': {
        const reach = p.kickReach ?? 0.85;
        // 脚 0.12 s 越来越快往前，最快那一帧碰到球（测试员皮球第 2 轮：原来一开始最快、碰球时只剩 35%，还差 0.06 够不着）；身子跟着前倾 6°
        // 出脚那只摆起来离地 0.03～0.05 H、碰球那帧落在球的下半，不贴地扫（设计总监 12-29 STYLE 15.3：贴地滑过去 0.21 像蹭地）
        if (at < 0.12) {
          const u = at / 0.12;
          kick = -0.35 + (reach + 0.35) * u * u;
          kickUp = 0.25 + 0.2 * Math.sin(Math.PI * Math.min(1, u * 1.25));
        } else {
          const u = Math.min(1, (at - 0.12) / 0.28);
          kick = reach * (1 - u);
          kickUp = 0.25 * (1 - u) + 0.15 * Math.sin(Math.PI * u);
        }
        lean = 0.1;
        armLz = 1.0;
        armRz = -1.0;
        mouth = 0.4;
        break;
      }
      case 'ball-watch':
        // 踮脚颠 2 下、拍拍手
        rootY = at < 1.2 ? Math.abs(Math.sin((at * Math.PI) / 0.6)) * 0.07 : 0;
        armLx = armRx = -1.1;
        armLz = 0.55 + Math.max(0, Math.sin(at * 13)) * 0.3;
        armRz = -armLz;
        mouth = 0.5;
        break;
      case 'ball-pull': {
        // 脚底拉球（产品 12-27 B）：抬脚踩上球、踩着拖（脚伸多远外面每帧按球量，脚尖一直贴着球），身子往后靠 ≤ 5°
        const u = THREE.MathUtils.smoothstep(at, 0, 0.25);
        kick = (p.kickReach ?? 0.6) * u;
        kickUp = 1.0 * u;
        const w = THREE.MathUtils.smoothstep(at, 0.25, 0.6);
        lean = -0.03 * u - 0.03 * w;
        rootZ = -0.06 * w;
        armLz = 1.0;
        armRz = -1.0;
        break;
      }
      // 松脚：脚放回、身子回正
      case 'ball-pull-off':
        armLz = 0.8;
        armRz = -0.8;
        break;
      // 接球（设计总监皮球第 1 轮）：0.15 s 抬脚迎上去（往前 ≤ 0.15 H、脚底不朝镜头）
      case 'ball-catch': {
        const u = THREE.MathUtils.smoothstep(at, 0, 0.15);
        kick = (p.kickReach ?? 0.3) * u;
        // 脚贴着地迎上去，不悬在球上面（测试员皮球第 15 轮：脚抬到 0.25、球从脚下钻过去撞到身子）
        kickUp = 0.04 * u;
        lean = 0.03 * u;
        armLz = 0.8;
        armRz = -0.8;
        break;
      }
      // 球碰到脚：脚跟着球往回收 0.2 s（缓冲），收成并脚
      case 'ball-catch-back': {
        const u = THREE.MathUtils.smoothstep(at, 0, 0.2);
        // 脚伸多远外面每帧按球量（贴着球一起往回收）
        kick = p.kickReach ?? 0.3 * (1 - u);
        kickUp = 0.04 * (1 - u);
        armLz = 0.8 - 0.3 * u;
        armRz = -armLz;
        break;
      }
      // 接住：并脚站着，头朝孩子（镜头）转 10～15°
      case 'ball-caught': {
        const u = THREE.MathUtils.smoothstep(at, 0, 0.15);
        // 头朝镜头转 10～15°（0.22 rad）；本来就朝着镜头（差 < 0.05）就不转（测试员皮球第 14 轮：只转了 7.2°）
        const ky = p.kickYaw ?? 0;
        headY += (Math.abs(ky) < 0.05 ? 0 : Math.sign(ky) * 0.18) * u;
        mouth = 0.4;
        // 收脚（换姿势头 0.2 s 按 smoothstep 收回）抬离地面，中段 0.023 H、按半个正弦（设计总监 fx2：原来贴着地拖回来）
        // 走着接住时这只脚本来就被步子抬着（测试员 polish1：叠起来离地 0.045 H）：只补到合计中段 0.023 H（0.078 / 0.3 换成 kickUp 的量）
        if (at < 0.2 && Math.abs(this.kickFrom) > 0.03) kickUp = Math.max(0, 0.078 * Math.sin((Math.PI * at) / 0.2) - this.footLift[1]) / 0.3;
        break;
      }
      // 球卡在墙边：歪头看球（产品 12-27 A）
      case 'ball-stuck':
        headZ += 0.22;
        mouth = 0.3;
        break;
      case 'ball-trap':
        // 一只脚踩在球上停住：伸多远外面按球量
        kick = p.kickReach ?? 0.45;
        kickUp = 0.28;
        lean = 0.04;
        break;
      case 'eat':
        armLz = 1.5;
        armRz = -1.5;
        armLx = armRx = -1.5;
        mouth = 0.5 + Math.sin(at * 18) * 0.5;
        squash += Math.sin(at * 18) * 0.02;
        blush = 0.6;
        break;
    }
    // 转圈：跟着跳的时间转，跳起来时开始、落地时正好转完
    // 走着不转圈（测试 G：全速走着转了一圈；小动作在走路时本来就不做）
    if (a === 'spin' && !g) this.spin = Math.PI * 2 * THREE.MathUtils.smoothstep(at, 0.04, SPIN_DUR - 0.06);
    else this.spin = this.spin > Math.PI * 1.9 ? 0 : damp(this.spin, 0, 8, dt);
    if (this.landT < 0.5) squash *= 1 - Math.sin((this.landT / 0.5) * Math.PI) * 0.16 * Math.cos((this.landT / 0.5) * 5);

    // 眨眼
    this.blinkAt -= dt;
    if (this.blinkAt <= 0) {
      this.blinkAt = 2.2 + Math.random() * 3.2;
      this.blinkT = 0;
    }
    this.blinkT += dt;
    if (this.blinkT < 0.14) eyeOpen = Math.min(eyeOpen, Math.abs(this.blinkT - 0.07) / 0.07);
    // 被撞缩一下：挤眼闭紧 0.2 s
    if (this.flinchT >= 0) {
      this.flinchT += dt;
      if (this.flinchT < 0.2) eyeOpen = 0;
      if (this.flinchT > 0.6) this.flinchT = -1;
    }

    // ---- 平滑过渡
    // 敲屏幕的手要跟得上 80 ms 的前推
    // 减少动态招手只挥 1 个来回、幅度小：要跟得上（测试员睡懒觉第 3 轮：来回被平滑吃掉，只回摆 0.04）
    const k = a.startsWith('knock-') || a.startsWith('fog-') || a === 'wave-calm' ? 40 : 14;
    c.armLz = damp(c.armLz, armLz, k, dt);
    c.armRz = damp(c.armRz, armRz, k, dt);
    c.armLx = damp(c.armLx, armLx, k, dt);
    c.armRx = damp(c.armRx, armRx, k, dt);
    c.headX = damp(c.headX, headX, 10, dt);
    c.headY = damp(c.headY, headY, 10, dt);
    c.headZ = damp(c.headZ, headZ, 10, dt);
    c.rootY = damp(c.rootY, rootY, 22, dt);
    c.rootZ = damp(c.rootZ, rootZ, 12, dt);
    c.lean = damp(c.lean, lean, 12, dt);
    c.roll = damp(c.roll, roll, 12, dt);
    // 站起来落地的压扁 0.95、约 100 ms 回弹是个短脉冲，平滑会抹平（测试员睡懒觉第 3 轮：只压到 0.98）
    // 落地压扁、回弹都是短脉冲，平滑会抹平：站起来落地、小跳、转圈落地不平滑
    // 动作里的跳落地（上一帧还在空中、这一帧回到地上）：给外面出小烟尘（STYLE 15.6）
    if (this.prevHop > 0.005 && hop < 0.002 && (a === 'jump' || a === 'play' || a === 'spin' || a === 'nap-up')) {
      this.lands++;
      this.landBy = a;
    }
    this.prevHop = hop;
    c.squash = (a === 'nap-up' && at >= 0.5) || a === 'jump' || a === 'play' || (a === 'spin' && at >= SPIN_DUR) ? squash : damp(c.squash, squash, 20, dt);
    c.eyeOpen = damp(c.eyeOpen, eyeOpen, 30, dt);
    c.mouth = damp(c.mouth, mouth, 18, dt);
    c.blush = damp(c.blush, blush, 6, dt);
    c.footL = damp(c.footL, footL, 20, dt);
    c.footR = damp(c.footR, footR, 20, dt);
    c.tail = damp(c.tail, tail, 10, dt);
    c.ear = damp(c.ear, ear - vx * 0.5, 8, dt);
    this.facing = damp(this.facing, facing, 9, dt);

    // ---- 写回关节
    this.root.rotation.set(0, this.facing + this.spin, 0);
    this.root.position.y = hop;
    // 踢那一下直接跟目标（damp 会把最快的那段抹平）
    // 踢的那只脚不跳位（设计总监 15.3：相邻两帧挪动差 ≤ 0.03 H、起步 ≤ 0.03 H、最快 ≤ 0.08 H）：换姿势的头一段按缓动权重
    // 从换之前伸着的位置过渡到姿势（踢 / 接 / 拉 0.1 s，别的姿势收脚 0.2 s），之后跟姿势。不做每帧限速——限速让脚落后于姿势，
    // 过渡一完一帧追上（测试员 18a2a97：压 5 帧再补 0.12 H）
    const ballFoot = a === 'ball-kick' || a === 'ball-pull' || a === 'ball-catch' || a === 'ball-catch-back';
    // 伸脚接球 0.16 s（测试员 acad2 探针 ②：0.1 s 时最快一帧 0.12 H，要 ≤ 0.08 H）
    const blendT = a === 'ball-catch' ? 0.16 : ballFoot ? 0.1 : 0.2;
    if (this.actionT < blendT) {
      const w = THREE.MathUtils.smoothstep(this.actionT, 0, blendT);
      this.kickNow = this.kickFrom + (kick - this.kickFrom) * w;
    } else this.kickNow = ballFoot ? kick : damp(this.kickNow, kick, 18, dt);
    this.kickUpNow = a === 'ball-pull' || (a === 'ball-caught' && at < 0.2) ? kickUp : damp(this.kickUpNow, kickUp, 25, dt);
    // 伸着脚的时候方向不一帧转过去（收玩球时 kickAim 清掉，方向一下回到身子朝向，伸着的脚横着甩 0.13 H：测试员 18a2a97 ball-other O）；
    // 每帧转的角度让脚尖挪 ≤ 0.025 H（模型高约 3.4，按 60 帧 / s 折算）
    {
      const ky = p.kickYaw ?? 0;
      const k = Math.abs(this.kickNow);
      if (k < 0.05) this.kickYaw = ky;
      // 接住以后伸着的脚顺着原来的方向收回来，不跟着转向镜头（测试员 acad2 探针 ②：换成 ball-caught 那帧方向 3 帧转 0.6 rad、停住那帧掉头，“跳过去又跳回来”）
      else if (a === 'ball-caught') {
        /* 方向不变 */
      } else {
        const d = Math.atan2(Math.sin(ky - this.kickYaw), Math.cos(ky - this.kickYaw));
        const maxA = (0.025 * 3.4 * 60 * dt) / k;
        this.kickYaw += THREE.MathUtils.clamp(d, -maxA, maxA);
      }
    }
    this.sitNow = a === 'nap-calm' ? sit : damp(this.sitNow, sit, a === 'nap-up' ? 30 : 10, dt);
    this.flipG.rotation.z = p.flying ? t * 11 : damp(this.flipG.rotation.z % (Math.PI * 2), 0, 14, dt);
    this.bodyG.position.y = c.rootY;
    this.bodyG.rotation.z = c.rootZ;
    this.bodyG.rotation.x = c.lean;
    this.bodyG.rotation.y = c.roll;
    // 以脚为支点压扁 / 拉长
    this.bodyG.scale.set(1 / Math.sqrt(c.squash), c.squash, 1 / Math.sqrt(c.squash));
    this.headG.rotation.set(c.headX, c.headY, c.headZ);
    // 被撞缩一下：头晚 60 ms 跟着往后 3°（进 0.08、停 0.08、回 0.2）
    if (this.flinchT >= 0) {
      const u = this.flinchT - 0.06;
      const k = u <= 0 ? 0 : u < 0.08 ? u / 0.08 : u < 0.16 ? 1 : u < 0.36 ? 1 - (u - 0.16) / 0.2 : 0;
      this.headG.rotation.x -= k * ((3 * Math.PI) / 180);
    }
    this.armL.rotation.set(c.armLx, 0, -c.armLz + vx * 0.5);
    this.armR.rotation.set(c.armRx, 0, -c.armRz + vx * 0.5);
    // 哈气画画：画的那只手直接摆到解出来的角（爪子尖跟着线头，不平滑）；平滑的量跟着对上，放手时不跳
    const aim = p.armAim;
    if (aim) {
      if (aim.side === 1) {
        this.armR.rotation.set(aim.x, 0, aim.z);
        c.armRx = aim.x;
        c.armRz = vx * 0.5 - aim.z;
      } else {
        this.armL.rotation.set(aim.x, 0, aim.z);
        c.armLx = aim.x;
        c.armLz = vx * 0.5 - aim.z;
      }
    }
    this.footL.position.y = c.footL * 0.3 + (air ? 0.2 : 0);
    this.footR.position.y = c.footR * 0.3 + (air ? 0.2 : 0);
    this.footL.rotation.x = c.footL * 0.6;
    this.footR.rotation.x = c.footR * 0.6;
    this.placeFeet(g, dt);
    this.tailG.rotation.y = c.tail - vx * 0.6;
    this.ears.forEach((e, i) => {
      const base = e.userData.baseZ ?? (e.userData.baseZ = e.rotation.z);
      // 被撞缩一下：耳朵抖一下（0.3 s 衰减）
      const flick = this.flinchT >= 0 && this.flinchT < 0.3 ? Math.sin(this.flinchT * 50 + i) * 0.12 * (1 - this.flinchT / 0.3) : 0;
      e.rotation.z = base + c.ear + (p.held ? Math.sin(t * 9 + i) * 0.05 : 0) + flick;
      e.rotation.x = -vy * 0.35;
    });

    // 眼睛、表情
    const closed = c.eyeOpen < 0.12 && (sleepy || a === 'doze' || a === 'yawn');
    const expr = p.expr;
    this.eyes.visible = !expr && !closed;
    this.exprLaugh.visible = expr === 'laugh';
    this.exprLove.visible = expr === 'love';
    this.exprDizzy.visible = expr === 'dizzy';
    this.exprSleep.visible = !expr && closed;
    this.eyeBalls.forEach((e) => (e.scale.y = Math.max(0.06, c.eyeOpen)));
    // 躺着望天花板：瞳孔往上挪眼睛半径的 30%（设计总监 15.7）
    // 哈气画画：瞳孔跟着笔尖（fogGaze，≤ 眼半径 30%）；别的时候跟 look
    const fg = p.fogGaze;
    if (fg && fg.px !== undefined) {
      // 笔尖在图里哪就往哪看：合起来 ≤ 眼半径 30%（0.27 × 0.3 = 0.081）
      this.pupils.forEach((pu) => pu.position.set((fg.px ?? 0) * 0.08, -(fg.py ?? 0) * 0.08, 0));
    } else {
      const lk = fg ?? p.look;
      const lookY = lk.y * (1 - this.pupilUp) - 0.9 * this.pupilUp;
      this.pupils.forEach((pu) => pu.position.set(lk.x * 0.07 * (1 - this.pupilUp), -lookY * 0.055, 0));
    }
    if (expr === 'love') this.exprLove.children.forEach((h) => h.scale.setScalar(1 + Math.sin(t * 9) * 0.12));
    if (expr === 'dizzy') {
      this.exprDizzy.children.forEach((d, i) => (d.rotation.z = t * (i ? -7 : 7)));
      this.headG.rotation.z += Math.sin(t * 6) * 0.14;
    }
    const open = Math.max(0, c.mouth);
    this.mouthOpen.visible = open > 0.12;
    this.mouthSmile.visible = !this.mouthOpen.visible;
    this.mouthOpen.scale.set(0.75 + open * 0.3, 0.3 + open * 0.75, 1);
    this.mouthSmile.scale.setScalar(p.mood === 'happy' || p.mood === 'proud' || expr === 'laugh' || expr === 'love' ? 1.25 : p.mood === 'worried' ? 0.7 : 1);
    this.mouthSmile.rotation.z = p.mood === 'worried' ? Math.PI : 0;
    this.blush.forEach((b) => ((b.material as THREE.MeshBasicMaterial).opacity = c.blush));

    // 手里的东西
    const hand = this.outfitG.hand;
    if (hand?.userData.float) hand.rotation.z = 0.35 + c.armLz - 0.32 + Math.sin(t * 1.6) * 0.08 + vx * 0.6;
    if (hand?.userData.wave) (hand.userData.wave as THREE.Object3D).rotation.y = Math.sin(t * 6) * 0.35;

    // 影子：离地越高越小越淡
    const lift = (air ? 1 : 0) + c.rootY;
    this.shadow.scale.setScalar(1 / (1 + lift * 0.6));
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = air ? 0.35 : 1;
  }
}
