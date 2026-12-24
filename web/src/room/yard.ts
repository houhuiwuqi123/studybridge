import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ball, block, canvasTex, cone, cyl, group, mat, rbox, torus } from './kit';
import { plaster, shingleTex, vine, woodTex } from './cozy';
import type { HouseStyle, YardStyle } from './layout';

/**
 * 书屋外面：房子外观（屋顶、外墙、地基、台阶）、院子（地面铺满全屏、篱笆、小路、树和花）、助手的小屋。
 * 房间地板面在 y = 0，外面的地面在 GROUND；院子在房间右边。
 */

export const GROUND = -0.3;
const WALL_TOP = 5.3;

/** 院子范围（助手只在这里和它的小屋里活动） */
export const YARD = { x0: 6.2, x1: 13.4, z0: -4.7, z1: 4.9 };
/** 助手小屋占的地方、门口、屋里 */
export const PET_HOUSE = { x: 11.6, z: -3.8, x0: 10.2, x1: 13.0, z0: -5.2, z1: -2.6 };
export const PET_DOOR = { x: 11.6, z: -1.8 };
export const PET_INSIDE = { x: 11.6, z: -3.5 };

/** 房子外观：两片往外斜的屋檐、外墙勒脚、地基、通往院子的台阶 */
export function buildHouse(h: HouseStyle) {
  const g = new THREE.Group();
  g.name = 'house';
  // 地基：比房间大一圈，露出一截
  g.add(block(10.9, 0.3, 10.9, h.base, 0, GROUND - 0.02, 0, 0.04));
  // 屋檐：沿后墙、左墙各一片，往外斜下去
  const roofMat = mat(h.roof, { rough: 0.7 });
  const edgeMat = mat(h.roofEdge, { rough: 0.7 });
  const back = new THREE.Group();
  back.add(rbox(12.0, 0.28, 2.6, roofMat, 0, 0, -1.1, 0.08), rbox(12.1, 0.36, 0.3, edgeMat, 0, -0.04, -2.35, 0.08));
  back.position.set(0.3, WALL_TOP + 0.25, -5.0);
  back.rotation.x = -0.5;
  const left = new THREE.Group();
  left.add(rbox(2.6, 0.28, 12.0, roofMat, -1.1, 0, 0, 0.08), rbox(0.3, 0.36, 12.1, edgeMat, -2.35, -0.04, 0, 0.08));
  left.position.set(-5.0, WALL_TOP + 0.25, 0.3);
  left.rotation.z = 0.5;
  // 屋脊盖住两片接缝；烟囱
  const ridge = rbox(0.7, 0.4, 0.7, edgeMat, -5.0, WALL_TOP + 0.3, -5.0, 0.1);
  g.add(back, left, ridge);
  g.userData.slopes = [back, left, ridge];
  g.add(block(0.8, 1.6, 0.8, h.outer, 2.6, WALL_TOP - 0.2, -6.0, 0.05), block(0.95, 0.2, 0.95, h.roofEdge, 2.6, WALL_TOP + 1.4, -6.0, 0.05));
  // 墙顶的装饰线
  g.add(rbox(10.4, 0.16, 0.42, h.trim, 0.05, WALL_TOP + 0.02, -5.15, 0.05), rbox(0.42, 0.16, 10.4, h.trim, -5.15, WALL_TOP + 0.02, 0.05, 0.05));
  // 房间右边敞开的一侧：两级台阶下到院子
  g.add(block(1.0, 0.16, 2.2, h.base, 5.75, GROUND, 2.6, 0.04), block(0.6, 0.14, 2.2, h.trim, 5.6, GROUND + 0.16, 2.6, 0.04));
  g.traverse((o) => (o.userData.part = 'house'));
  return g;
}

/**
 * 房子正面（平时看到的样子）：朝院子的右墙（门、窗、门灯）、朝前的墙（两扇窗）、整个四坡屋顶。
 * 点房子“进屋”时，墙往下沉进地里、屋顶往上飘走，露出剖开的房间；出门时再回来。
 *   userData.walls / roof：分别做动画；userData.glass：窗玻璃（夜里亮灯）；userData.roofMats：屋顶的材质（淡出用）
 */
const WALL_H = 5.6;
export function buildFacade(h: HouseStyle) {
  const g = new THREE.Group();
  g.name = 'facade';
  const walls = new THREE.Group();
  const roof = new THREE.Group();
  g.add(walls, roof);
  // 外墙：手抹的灰泥（一块块很淡的深浅斑，见 cozy.ts）
  const stucco = canvasTex(256, 256, plaster(h.outer, 13), [3, 2]);
  const wallMat = new THREE.MeshStandardMaterial({ map: stucco, roughness: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ color: '#cfe6f5', roughness: 0.25, metalness: 0.1, emissive: '#ffcf7a', emissiveIntensity: 0 });
  const y0 = -0.3;
  // 右墙（朝院子，x = 5.3 是外表面）、前墙（朝前，z = 5.3）
  walls.add(rbox(0.3, WALL_H, 10.6, wallMat, 5.15, y0 + WALL_H / 2, 0, 0.04));
  walls.add(rbox(10.9, WALL_H, 0.3, wallMat, 0.0, y0 + WALL_H / 2, 5.15, 0.04));
  // 墙角的竖条、墙根的勒脚、墙顶的檐线
  walls.add(rbox(0.42, WALL_H + 0.1, 0.42, h.trim, 5.2, y0 + WALL_H / 2, 5.2, 0.06));
  walls.add(rbox(0.36, 0.5, 10.7, h.base, 5.36, y0 + 0.25, 0, 0.05), rbox(10.9, 0.5, 0.36, h.base, 0, y0 + 0.25, 5.36, 0.05));
  walls.add(rbox(0.4, 0.22, 10.9, h.trim, 5.32, WALL_TOP - 0.05, 0, 0.05), rbox(10.9, 0.22, 0.4, h.trim, 0.05, WALL_TOP - 0.05, 5.32, 0.05));

  const win = (w: number, hh: number) => {
    const o = new THREE.Group();
    o.add(rbox(w + 0.28, hh + 0.28, 0.14, h.trim, 0, 0, 0, 0.05));
    o.add(rbox(w, hh, 0.06, glass, 0, 0, 0.06, 0.02));
    o.add(rbox(0.08, hh, 0.1, h.trim, 0, 0, 0.09, 0.02), rbox(w, 0.08, 0.1, h.trim, 0, 0, 0.09, 0.02));
    o.add(rbox(0.42, hh + 0.1, 0.08, h.roof, -(w / 2 + 0.38), 0, 0.02, 0.03), rbox(0.42, hh + 0.1, 0.08, h.roof, w / 2 + 0.38, 0, 0.02, 0.03));
    o.add(rbox(w + 0.6, 0.12, 0.32, h.trim, 0, -hh / 2 - 0.16, 0.12, 0.03));
    // 窗台上的花箱
    o.add(rbox(w + 0.2, 0.3, 0.3, h.roofEdge, 0, -hh / 2 - 0.4, 0.2, 0.05));
    const fl = ['#f29bb2', '#f5c542', '#ffffff', '#e8604c'];
    for (let i = 0; i < 4; i++) o.add(ball(0.13, fl[i], -w / 2 + 0.2 + (i * (w - 0.4)) / 3, -hh / 2 - 0.18, 0.22, 8));
    return o;
  };
  // 右墙：门（对着台阶）+ 一扇窗
  const right = new THREE.Group();
  right.position.set(5.32, 0, 0);
  right.rotation.y = Math.PI / 2;
  const door = new THREE.Group();
  door.position.set(-2.6, 0, 0);
  // 拱形木门（图1 那种）：圆顶门框、竖木板门、小圆窗、铜门把
  const arch = (w: number, straight: number) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w / 2, straight);
    s.absarc(0, straight, w / 2, 0, Math.PI, false);
    s.lineTo(-w / 2, 0);
    return s;
  };
  const ext = (s: THREE.Shape, depth: number, m: THREE.Material) => {
    const o = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 16 }), m);
    o.castShadow = o.receiveShadow = true;
    return o;
  };
  const frameMat = new THREE.MeshStandardMaterial({ color: h.trim, roughness: 0.8, map: woodTex([1, 1], { seed: 21 }) });
  const panelMat = new THREE.MeshStandardMaterial({ color: '#b07a45', roughness: 0.8, map: woodTex([1, 1], { planks: 2, seed: 23 }) });
  const frame = ext(arch(1.8, 2.1), 0.1, frameMat);
  frame.position.z = -0.05;
  const panel = ext(arch(1.42, 1.99), 0.1, panelMat);
  panel.position.z = 0.04;
  door.add(frame, panel);
  door.add(ball(0.2, glass, 0, 2.0, 0.12, 12), torus(0.22, 0.045, h.trim, 0, 2.0, 0.17));
  door.add(ball(0.08, '#d9a441', 0.5, 1.2, 0.2, 10));
  // 门灯
  door.add(cyl(0.05, 0.05, 0.3, '#5a3a26', 1.15, 2.55, 0.12), ball(0.16, new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffcf7a', emissiveIntensity: 0.6 }), 1.15, 2.6, 0.3, 12));
  right.add(door);
  const rw = win(1.6, 1.5);
  rw.position.set(2.0, 2.6, 0);
  right.add(rw);
  walls.add(right);
  // 前墙：两扇窗 + 一个圆窗
  const front = new THREE.Group();
  front.position.set(0, 0, 5.32);
  for (const x of [-2.6, 1.6]) {
    const w = win(1.6, 1.5);
    w.position.set(x, 2.6, 0);
    front.add(w);
  }
  front.add(ball(0.42, h.trim, -0.5, 4.5, 0, 16), ball(0.32, glass, -0.5, 4.5, 0.08, 16));
  walls.add(front);
  {
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    walls.add(
      // 屋檐伸出来约 0.84，默认角度下会挡住檐下约 0.6 高：沿檐走的那段放在檐线下 0.7 以下
      vine([V(5.45, 0.2, 5.47), V(5.47, 2.2, 5.45), V(5.45, 4.2, 5.47), V(5.45, WALL_TOP - 0.7, 5.45), V(3.4, WALL_TOP - 0.72, 5.5), V(1.4, WALL_TOP - 0.8, 5.5), V(1.1, WALL_TOP - 1.5, 5.52)], 11, 8),
      vine([V(5.5, WALL_TOP - 0.7, 4.9), V(5.52, WALL_TOP - 0.74, 2.6), V(5.52, WALL_TOP - 0.85, 1.0), V(5.54, WALL_TOP - 1.6, 0.8)], 12, 8),
      vine([V(-4.6, WALL_TOP - 0.7, 5.5), V(-3.2, WALL_TOP - 0.72, 5.52), V(-3.0, WALL_TOP - 1.4, 5.54)], 13, 8),
    );
  }

  // 四坡屋顶：一座方锥，四边伸出屋檐；顶上一颗小球
  const roofMat = new THREE.MeshStandardMaterial({ color: h.roof, roughness: 0.7, flatShading: true, transparent: true, map: shingleTex([8, 5]) });
  const edgeMat = new THREE.MeshStandardMaterial({ color: h.roofEdge, roughness: 0.7, transparent: true });
  const cap = new THREE.Mesh(new THREE.ConeGeometry(8.75, 3.6, 4, 1), roofMat);
  cap.rotation.y = Math.PI / 4;
  cap.position.set(0.15, WALL_TOP + 1.8 + 0.12, 0.15);
  cap.castShadow = cap.receiveShadow = true;
  roof.add(cap);
  for (const [w, d, x, z] of [
    [12.4, 0.3, 0.15, 6.3],
    [12.4, 0.3, 0.15, -6.0],
    [0.3, 12.4, 6.3, 0.15],
    [0.3, 12.4, -6.0, 0.15],
  ] as const)
    roof.add(rbox(w, 0.26, d, edgeMat, x, WALL_TOP + 0.1, z, 0.06));
  roof.add(ball(0.3, edgeMat, 0.15, WALL_TOP + 3.75, 0.15, 12));
  // 屋顶上的小天窗
  const dormer = new THREE.Group();
  // 放在朝前的那面坡上（四坡的棱在对角线上）
  dormer.position.set(-0.5, WALL_TOP + 1.25, 3.3);
  // 天窗跟着屋顶一起变淡：用自己的透明材质（墙和窗户玻璃的材质不能透明，墙沉下去时还要实心）
  const dWallMat = wallMat.clone();
  dWallMat.transparent = true;
  const dGlass = glass.clone();
  dGlass.transparent = true;
  dormer.add(rbox(1.3, 1.1, 1.0, dWallMat, 0, 0.3, 0, 0.05), rbox(0.8, 0.6, 0.06, dGlass, 0, 0.35, 0.52, 0.02));
  const dRoof = new THREE.Mesh(new THREE.ConeGeometry(1.05, 0.7, 4, 1), roofMat);
  dRoof.rotation.y = Math.PI / 4;
  dRoof.position.y = 1.2;
  dormer.add(dRoof);
  roof.add(dormer);

  g.traverse((o) => {
    o.userData.part = 'facade';
    const m = o as THREE.Mesh;
    if (m.isMesh) m.castShadow = m.receiveShadow = true;
  });
  g.userData.walls = walls;
  g.userData.roof = roof;
  g.userData.glass = glass;
  g.userData.roofMats = [roofMat, edgeMat, dWallMat, dGlass];
  /** 天窗玻璃也跟着傍晚 / 夜里亮 */
  g.userData.glass2 = dGlass;
  return g;
}

function tree(kind: YardStyle['tree'], s = 1) {
  if (kind === 'pine') {
    const t = group(cyl(0.18, 0.22, 0.8, '#7a4a2a'), cone(1.2, 1.6, '#3f8a5c', 0, 0.6, 0), cone(0.95, 1.4, '#4a9e68', 0, 1.5, 0), cone(0.6, 1.1, '#5bb37a', 0, 2.4, 0), cone(0.5, 0.35, '#ffffff', 0, 3.1, 0));
    t.scale.setScalar(s);
    return t;
  }
  const leaf = kind === 'autumn' ? ['#f5a742', '#e8604c', '#f5c542'] : ['#5bb36a', '#4a9e58', '#6cc47a'];
  const t = group(cyl(0.18, 0.24, 1.2, '#8b5a3c'), ball(0.95, leaf[0], 0, 1.9, 0, 12), ball(0.7, leaf[1], 0.55, 1.6, 0.2, 12), ball(0.65, leaf[2], -0.45, 2.3, -0.1, 12));
  if (kind === 'round') t.add(ball(0.1, '#e85d4a', 0.5, 2.2, 0.75), ball(0.1, '#e85d4a', -0.3, 1.7, 0.85));
  t.scale.setScalar(s);
  return t;
}

function flower(color: string) {
  return group(cyl(0.02, 0.02, 0.3, '#4a9e58'), ball(0.09, color, 0, 0.32, 0, 8), ball(0.04, '#f5c542', 0, 0.36, 0.05, 6));
}

/** 地面上一块圆圆的颜色深一点的草 / 雪 / 沙 */
function patch(color: string, r: number, x: number, z: number) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 24), new THREE.MeshStandardMaterial({ color, roughness: 1 }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.006, z);
  m.receiveShadow = true;
  return m;
}

/** 院子：地面（铺满全屏）、小路、篱笆、树、花 */
export function buildYard(y: YardStyle) {
  const g = new THREE.Group();
  g.name = 'yard';
  g.position.y = GROUND;
  // 地面不是一整块纯色：白底上细细的深浅点子和短草纹，乘上地面颜色（草地 / 雪地 / 沙滩都能用）
  const grain = (rep: number) =>
    canvasTex(256, 256, (ctx, w, hh) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, hh);
      for (let i = 0; i < 1400; i++) {
        const x = (i * 97.3) % w;
        const yy = (i * 61.7 + (i % 7) * 13) % hh;
        ctx.fillStyle = i % 3 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.5)';
        ctx.fillRect(x, yy, 2, i % 5 === 0 ? 5 : 2);
      }
    }, [rep, rep]);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ color: y.ground, roughness: 1, map: grain(48) }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.userData.ground = true;
  g.add(ground);
  // 深浅不一的地面
  const R = (i: number) => ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
  for (let i = 0; i < 26; i++) {
    const x = -14 + R(i) * 34;
    const z = -14 + R(i + 50) * 26;
    if (x > -6 && x < 6 && z > -6 && z < 6) continue;
    g.add(patch(y.ground2, 0.8 + R(i + 9) * 1.6, x, z));
  }
  // 院子里稍微深一点，看得出范围
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(YARD.x1 - YARD.x0 + 1.4, YARD.z1 - YARD.z0 + 1.4), new THREE.MeshStandardMaterial({ color: y.ground2, roughness: 1, map: grain(3) }));
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.set((YARD.x0 + YARD.x1) / 2, 0.004, (YARD.z0 + YARD.z1) / 2);
  lawn.receiveShadow = true;
  lawn.userData.ground = true;
  g.add(lawn);
  // 小路：台阶 → 助手小屋门口
  const stones: [number, number][] = [
    [6.6, 2.6],
    [7.5, 2.0],
    [8.4, 1.3],
    [9.3, 0.5],
    [10.2, -0.3],
    [11.0, -1.1],
    [11.6, -1.8],
  ];
  stones.forEach(([x, z], i) => {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.42 + (i % 2) * 0.06, 0.45, 0.06, 12), mat(y.path, { rough: 0.95 }));
    s.position.set(x, 0.03, z);
    s.receiveShadow = true;
    g.add(s);
  });
  // 篱笆：后、右、前三边
  const fence = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.round(len / 0.55);
    const f = new THREE.Group();
    for (let i = 0; i <= n; i++) f.add(block(0.14, 0.75, 0.08, y.fence, (i / n - 0.5) * len, 0, 0, 0.03), cone(0.1, 0.12, y.fence, (i / n - 0.5) * len, 0.75, 0, 4));
    f.add(block(len, 0.08, 0.05, y.fence, 0, 0.5, -0.06, 0.02), block(len, 0.08, 0.05, y.fence, 0, 0.22, -0.06, 0.02));
    f.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
    f.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    return f;
  };
  g.add(fence(5.6, -5.6, 14.2, -5.6), fence(14.2, -5.6, 14.2, 5.7), fence(7.6, 5.7, 14.2, 5.7));
  // 树：放在房子后面、院子外面，不挡视线
  const trees: [number, number, number][] = [
    [-7.4, -6.5, 1.15],
    [-1.5, -8.2, 1.0],
    [5.2, -8.0, 1.2],
    [9.0, -7.6, 0.95],
    [13.6, -7.8, 1.1],
    [16.6, -4.6, 1.0],
    [-8.2, 0.5, 1.05],
    [-8.0, 5.5, 0.9],
  ];
  trees.forEach(([x, z, s]) => {
    const t = tree(y.tree, s);
    t.position.set(x, 0, z);
    t.rotation.y = x * 0.7;
    g.add(t);
  });
  // 花：院子边上一圈、房子前面几朵
  if (y.flowers.length) {
    const spots: [number, number][] = [];
    for (let i = 0; i < 12; i++) spots.push([6.4 + i * 0.62, 5.25]);
    for (let i = 0; i < 8; i++) spots.push([13.75, -1.5 + i * 0.75]);
    for (let i = 0; i < 6; i++) spots.push([-1 + i * 1.2, 6.1]);
    spots.forEach(([x, z], i) => {
      const f = flower(y.flowers[i % y.flowers.length]);
      f.position.set(x, 0, z);
      g.add(f);
    });
  }
  if (y.tree !== 'pine') {
    const mush = (x: number, z: number, s: number) => {
      const cap = ball(0.2, '#e0553f', 0, 0.24, 0, 12);
      cap.scale.y = 0.6;
      const m = group(cyl(0.07, 0.09, 0.24, '#fff3dc', 0, 0, 0, 8), cap, ball(0.035, '#ffffff', 0.08, 0.33, 0.08, 6), ball(0.03, '#ffffff', -0.09, 0.31, 0.04, 6), ball(0.03, '#ffffff', 0.0, 0.35, -0.09, 6));
      m.scale.setScalar(s);
      m.position.set(x, 0, z);
      return m;
    };
    for (const [x, z, s] of [
      [6.8, -4.1, 1],
      [7.15, -3.85, 0.7],
      [13.3, 1.9, 0.9],
      [-6.7, -2.6, 1.1],
      [-6.4, -2.3, 0.75],
      [-6.9, 3.8, 0.9],
    ] as const)
      g.add(mush(x, z, s));
  }
  // 台阶边的小灯笼（木杆 + 暖光的灯罩）
  g.add(cyl(0.05, 0.06, 1.3, '#7a4a2a', 6.35, 0, 4.1, 8), rbox(0.5, 0.08, 0.08, '#7a4a2a', 6.5, 1.3, 4.1, 0.02));
  g.add(rbox(0.26, 0.34, 0.26, mat('#fff1c4', { emissive: '#ffc670', emissiveIntensity: 0.7 }), 6.65, 1.06, 4.1, 0.05), cone(0.2, 0.14, '#7a4a2a', 6.65, 1.22, 4.1, 4));
  if (y.tree === 'pine') {
    // 雪地：几个小雪堆
    [
      [7.2, -4.2],
      [13.2, 3.8],
      [8.6, 4.6],
    ].forEach(([x, z]) => {
      const s = ball(0.45, '#ffffff', x, 0, z, 12);
      s.scale.y = 0.5;
      g.add(s);
    });
  }
  g.traverse((o) => {
    if (!o.userData.ground) o.userData.part = 'yard';
  });
  ground.userData.part = 'yard';
  lawn.userData.part = 'yard';
  mergeStatic(g);
  return g;
}

/**
 * 院子静态合批（架构师 ARCH 5.2，计量第 1 轮：院子约 300 个网格各自一个材质、全投影，R3 3D 一帧 926 次 draw call）：
 * 不带贴图的 MeshStandardMaterial 按样子（颜色、粗糙、自发光、透明……）分组，同组的几何体换算到院子坐标合成一个网格。
 * 地面、草坪（userData.ground）不并；合完的照样 userData.part = 'yard'（屋里点院子出门照常）
 */
function mergeStatic(g: THREE.Group) {
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert();
  const groups = new Map<string, THREE.Mesh[]>();
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.ground || Array.isArray(m.material)) return;
    const s = m.material as THREE.MeshStandardMaterial;
    if (s.type !== 'MeshStandardMaterial' || s.map || s.alphaMap || s.normalMap) return;
    const geo = m.geometry;
    const attrs = Object.keys(geo.attributes).sort().join(',');
    const key = [s.color.getHexString(), s.roughness, s.metalness, s.emissive.getHexString(), s.emissiveIntensity, s.transparent, s.opacity, s.side, s.flatShading, s.vertexColors, geo.index ? 'i' : 'n', attrs, Object.keys(geo.morphAttributes).length].join('|');
    let list = groups.get(key);
    if (!list) groups.set(key, (list = []));
    list.push(m);
  });
  const rel = new THREE.Matrix4();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map((m) => m.geometry.clone().applyMatrix4(rel.multiplyMatrices(inv, m.matrixWorld)));
    const merged = mergeGeometries(geos, false);
    for (const x of geos) x.dispose();
    if (!merged) continue;
    const keep = list[0].material as THREE.Material;
    for (const m of list) {
      m.removeFromParent();
      m.geometry.dispose();
      if (m.material !== keep) (m.material as THREE.Material).dispose();
    }
    const one = new THREE.Mesh(merged, keep);
    one.receiveShadow = list.some((m) => m.receiveShadow);
    one.userData.part = 'yard';
    g.add(one);
  }
  // 摘掉合完变空的小组（树、花、篱笆的 Group）
  const empty: THREE.Object3D[] = [];
  g.traverse((o) => {
    if (o !== g && !o.children.length && !(o as THREE.Mesh).isMesh) empty.push(o);
  });
  for (const o of empty) {
    let x: THREE.Object3D | null = o;
    while (x && x !== g && !x.children.length) {
      const up: THREE.Object3D | null = x.parent;
      x.removeFromParent();
      x = up;
    }
  }
}

/** 助手的小屋：门朝院子，屋顶跟房子同色 */
export function buildPetHouse(h: HouseStyle, name: string) {
  const g = new THREE.Group();
  g.name = 'pet-house';
  const wall = new THREE.MeshStandardMaterial({ roughness: 0.9, map: canvasTex(256, 256, plaster('#f8e6c8', 17)) });
  g.add(block(2.6, 0.18, 2.4, h.base, 0, 0, 0, 0.04));
  g.add(block(2.3, 1.5, 2.1, wall, 0, 0.18, 0, 0.06));
  // 人字形屋顶
  const shape = new THREE.Shape();
  shape.moveTo(-1.45, 0);
  shape.lineTo(0, 1.1);
  shape.lineTo(1.45, 0);
  shape.lineTo(-1.45, 0);
  const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 2.5, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 1 }), mat(h.roof, { rough: 0.7 }));
  roof.position.set(0, 1.66, -1.25);
  roof.castShadow = true;
  g.add(roof);
  // 拱形门洞（深色）+ 门框
  const door = new THREE.Mesh(new THREE.CircleGeometry(0.45, 20, 0, Math.PI), mat('#4a3020'));
  door.position.set(0, 0.95, 1.056);
  g.add(door, block(0.9, 0.78, 0.02, '#4a3020', 0, 0.18, 1.05, 0.01));
  g.add(block(1.08, 0.08, 0.06, h.trim, 0, 0.18, 1.08, 0.02));
  // 小圆窗、门口的饭碗、名字牌
  const win = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), mat('#9fd3f5', { emissive: '#fff2b0', emissiveIntensity: 0 }));
  win.position.set(0.8, 1.2, 1.056);
  win.userData.petWindow = true;
  g.add(win);
  g.add(cyl(0.26, 0.2, 0.14, '#e85d4a', 1.35, 0, 1.55), ball(0.06, '#c98a55', 1.3, 0.16, 1.55), ball(0.06, '#c98a55', 1.42, 0.16, 1.5));
  const sign = makeSign(name);
  sign.position.set(-0.85, 1.25, 1.07);
  g.add(sign);
  g.position.set(PET_HOUSE.x, GROUND, PET_HOUSE.z);
  g.traverse((o) => (o.userData.part = 'pethouse'));
  return g;
}

function makeSign(text: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 110;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c98a55';
  ctx.fillRect(0, 0, 256, 110);
  ctx.fillStyle = '#fffaf0';
  ctx.font = '800 46px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${text.slice(0, 4)}的家`, 128, 58);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.27), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }));
  return m;
}
