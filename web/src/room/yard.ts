import * as THREE from 'three';
import { ball, block, cone, cyl, group, mat, rbox } from './kit';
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
  g.add(back, left, rbox(0.7, 0.4, 0.7, edgeMat, -5.0, WALL_TOP + 0.3, -5.0, 0.1));
  g.add(block(0.8, 1.6, 0.8, h.outer, 2.6, WALL_TOP - 0.2, -6.0, 0.05), block(0.95, 0.2, 0.95, h.roofEdge, 2.6, WALL_TOP + 1.4, -6.0, 0.05));
  // 墙顶的装饰线
  g.add(rbox(10.4, 0.16, 0.42, h.trim, 0.05, WALL_TOP + 0.02, -5.15, 0.05), rbox(0.42, 0.16, 10.4, h.trim, -5.15, WALL_TOP + 0.02, 0.05, 0.05));
  // 房间右边敞开的一侧：两级台阶下到院子
  g.add(block(1.0, 0.16, 2.2, h.base, 5.75, GROUND, 2.6, 0.04), block(0.6, 0.14, 2.2, h.trim, 5.6, GROUND + 0.16, 2.6, 0.04));
  g.traverse((o) => (o.userData.part = 'house'));
  return g;
}

function tree(kind: YardStyle['tree'], s = 1) {
  if (kind === 'pine') {
    const t = group(cyl(0.18, 0.22, 0.8, '#7a4a2a'), cone(1.2, 1.6, '#3f8a5c', 0, 0.6, 0), cone(0.95, 1.4, '#4a9e68', 0, 1.5, 0), cone(0.6, 1.1, '#5bb37a', 0, 2.4, 0), cone(0.5, 0.35, '#ffffff', 0, 3.1, 0));
    t.scale.setScalar(s);
    return t;
  }
  if (kind === 'palm') {
    const trunk = cyl(0.14, 0.2, 2.8, '#b98459');
    trunk.rotation.z = 0.12;
    const t = group(trunk);
    for (let i = 0; i < 6; i++) {
      const leaf = rbox(1.6, 0.06, 0.45, '#4a9e58', 0.75, 0, 0, 0.03);
      const p = group(leaf);
      p.position.set(0.3, 2.8, 0);
      p.rotation.set(0, (i / 6) * Math.PI * 2, -0.35);
      t.add(p);
    }
    t.add(ball(0.16, '#7a4a2a', 0.38, 2.7, 0.1), ball(0.16, '#7a4a2a', 0.22, 2.7, -0.12));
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
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ color: y.ground, roughness: 1 }));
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
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(YARD.x1 - YARD.x0 + 1.4, YARD.z1 - YARD.z0 + 1.4), new THREE.MeshStandardMaterial({ color: y.ground2, roughness: 1 }));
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
  if (y.tree === 'palm') {
    // 沙滩：远处一片海
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(160, 40), new THREE.MeshStandardMaterial({ color: '#5bc0eb', roughness: 0.4 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, 0.01, -30);
    g.add(sea);
  }
  g.traverse((o) => {
    if (!o.userData.ground) o.userData.part = 'yard';
  });
  ground.userData.part = 'yard';
  lawn.userData.part = 'yard';
  return g;
}

/** 助手的小屋：门朝院子，屋顶跟房子同色 */
export function buildPetHouse(h: HouseStyle, name: string) {
  const g = new THREE.Group();
  g.name = 'pet-house';
  const wall = '#fff3d6';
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
