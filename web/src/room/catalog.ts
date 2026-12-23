import * as THREE from 'three';
import type { ArtDef } from './artCard';
import { ball, block as kBlock, canvasTex, cone, cyl as kCyl, emojiTex, FONT, group, mat, plane, rbox as kRbox, torus } from './kit';
import { woodTex, wovenRugTex } from './cozy';

/**
 * 暖木小屋的家具（2026-12-07，照图1）：
 *   木头颜色的部件自动换成木纹材质（下面 WOOD 里的颜色；漆成别的颜色的不变）；
 *   方块的圆角按大小放大、分段更多，看起来更圆润（细小的东西圆角也跟着小，不会变形）。
 * 这个文件里的 block / rbox / cyl 都是包过一层的，原来的写法不用改。
 */
const WOOD = new Set(['#d99a62', '#a86c3d', '#e0a875', '#7a4a2a', '#c98a55', '#8b5a3c', '#5a3a26', '#9a6438', '#b07a45']);
let grainTex: THREE.Texture | null = null;
/** 木头颜色 → 带木纹的材质；别的照旧 */
function woodOr(c: string | number | THREE.Material) {
  if (typeof c !== 'string' || !WOOD.has(c.toLowerCase())) return c;
  // 木纹贴图共用一张（家具换款式时被释放了，下次用到 three 会自己重新上传）
  grainTex ??= woodTex([1, 1], { seed: 31 });
  return new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, map: grainTex });
}
const matOf = (c: string | number | THREE.Material) => {
  const m = woodOr(c);
  return m instanceof THREE.Material ? m : mat(m);
};
/** 圆角：至少是最短边的 22%（最大 0.12，再大抽屉这类贴在正面的会悬在圆边外），比原来圆 */
const soft = (w: number, h: number, d: number, r?: number) => Math.min(0.12, Math.max(r ?? 0.06, Math.min(w, h, d) * 0.22));
function rbox(w: number, h: number, d: number, c: string | number | THREE.Material, x = 0, y = 0, z = 0, r?: number) {
  return kRbox(w, h, d, woodOr(c), x, y, z, soft(w, h, d, r), 3);
}
function block(w: number, h: number, d: number, c: string | number | THREE.Material, x = 0, y = 0, z = 0, r?: number) {
  return kBlock(w, h, d, woodOr(c), x, y, z, soft(w, h, d, r), 3);
}
function cyl(rTop: number, rBottom: number, h: number, c: string | number | THREE.Material, x = 0, y = 0, z = 0, seg = 16) {
  return kCyl(rTop, rBottom, h, woodOr(c), x, y, z, seg);
}

/**
 * 书屋里的家具：每件家具的位置是固定的（一个“位子”），装扮时只换款式。
 *   place：floor 放地上、wall 挂墙上、flat 平铺地上（地毯）
 *   feature：点了进哪个功能；styles：可以换的款式（unlock = 累计学习积分达到多少解锁，0 一开始就有）
 *   build 返回的模型：底面中心在原点，正面朝 +z；全部用代码搭（原创造型）
 */

export type Feature = 'textbook' | 'story' | 'academy' | 'video' | 'words' | 'honor' | 'works';

export interface Dyn {
  /** 墙上的徽章（新得的在前）：story 故事课的故事徽章（本机）、task 每天学习任务的勋章（服务器） */
  badges: { icon: string; kind: 'story' | 'task' }[];
  /** 星辰学院做完的作品（新的在前） */
  works: { icon: string; name: string }[];
  night: boolean;
}

export interface StyleDef {
  id: string;
  name: string;
  /** 抽屉里显示的色块 */
  swatch: string;
  unlock: number;
  build: (dyn: Dyn) => THREE.Group;
  /** 有插画就用插画（artCard.ts），图读不出来再用上面的 3D 积木 */
  art?: ArtDef;
  /** 用插画时叠在上面、会变的东西（勋章、作品、钟的指针、浮着的字母块）：位置是家具自己的坐标（和 build 一样） */
  extra?: (dyn: Dyn) => THREE.Object3D[];
}

export interface Slot {
  id: string;
  name: string;
  emoji: string;
  place: 'floor' | 'wall' | 'flat';
  /** 位置：地上的 (x, z)；墙上的沿墙位置（back 用 x，left 用 z） */
  x: number;
  z: number;
  rot?: number;
  wall?: 'back' | 'left';
  /** 挂墙的东西中心离地多高 */
  y?: number;
  w: number;
  d: number;
  h?: number;
  feature?: Feature;
  label?: string;
  /** 夜里会亮 */
  glow?: { color: number; intensity: number; y: number };
  styles: StyleDef[];
}

const BOOK_COLORS = ['#e8604c', '#4a90d9', '#5bb36a', '#f5c542', '#8e6cc9', '#3fb5a8', '#f29bb2', '#2c3e66'];
const pick = (i: number) => BOOK_COLORS[i % BOOK_COLORS.length];
/**
 * 作品画心的底色：书的颜色往奶油色 #fffaf0 调浅，直到亮度 Y >= 170
 * (设计总监 12-22 可以等的一条：绿橙紫青的底太深，深色图标放上去对比低)
 */
const lightBg = (hex: string) => {
  const c = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const cream = [255, 250, 240];
  for (let t = 0; t <= 1; t += 0.05) {
    const m = c.map((v, k) => Math.round(v + (cream[k] - v) * t));
    if (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2] >= 170) return `rgb(${m.join(',')})`;
  }
  return '#fffaf0';
};
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

function books(n: number, x0: number, y: number, z: number, maxW: number, hMin = 0.42, seed = 1) {
  const g = new THREE.Group();
  let x = x0;
  for (let i = 0; i < n && x < x0 + maxW; i++) {
    const w = 0.09 + ((i * 37 + seed * 11) % 5) * 0.02;
    const h = hMin + ((i * 53 + seed * 7) % 4) * 0.06;
    g.add(block(w, h, 0.42, pick(i + seed), x + w / 2, y, z, 0.015));
    x += w + 0.01;
  }
  return g;
}

// ---------------------------------------------------------------- 学习用的家具（参数化，换颜色就是换款式）
/** 书桌上的便签纸“今日任务”：点它看今天的任务（userData.note，RoomScene 点选时先认它） */
function stickyNote() {
  const tex = canvasTex(160, 160, (ctx, w, h) => {
    ctx.fillStyle = '#ffe27a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f2c94c';
    ctx.fillRect(0, 0, w, 22);
    ctx.fillStyle = '#d0453a';
    ctx.font = `bold 34px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('今日任务', w / 2, 64);
    ctx.strokeStyle = '#c9a64a';
    ctx.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(26, 94 + i * 22);
      ctx.lineTo(w - 26, 94 + i * 22);
      ctx.stroke();
    }
  });
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  paper.rotation.x = -Math.PI / 2;
  paper.receiveShadow = true;
  const g = group(paper, ball(0.035, '#e8604c', 0, 0.02, -0.2, 10));
  g.position.set(0.15, 1.126, 0.26);
  g.rotation.y = 0.2;
  g.traverse((o) => (o.userData.note = true));
  return g;
}

function desk(top: string, body: string, drawer: string, knob: string) {
  return () =>
    group(
      stickyNote(),
      block(2.4, 0.12, 1.2, top, 0, 1.0, 0, 0.04),
      cyl(0.065, 0.055, 1.0, body, -1.06, 0, -0.46, 12),
      cyl(0.065, 0.055, 1.0, body, -1.06, 0, 0.46, 12),
      block(0.9, 0.98, 1.0, body, 0.66, 0, 0),
      block(0.76, 0.36, 0.06, drawer, 0.66, 0.52, 0.5),
      block(0.76, 0.36, 0.06, drawer, 0.66, 0.1, 0.5),
      block(0.2, 0.05, 0.05, knob, 0.66, 0.68, 0.54),
      block(0.2, 0.05, 0.05, knob, 0.66, 0.26, 0.54),
      block(0.7, 0.1, 0.5, '#e8604c', -0.6, 1.12, 0.05),
      block(0.64, 0.1, 0.46, '#4a90d9', -0.58, 1.22, 0.04),
      block(0.6, 0.1, 0.44, '#5bb36a', -0.62, 1.32, 0.06),
      cyl(0.12, 0.1, 0.26, '#8e6cc9', 0.0, 1.12, -0.25),
      cyl(0.02, 0.02, 0.32, '#f5c542', -0.03, 1.2, -0.25),
      cyl(0.02, 0.02, 0.3, '#e85d4a', 0.04, 1.2, -0.22),
      cyl(0.18, 0.2, 0.05, '#2c3e66', 0.8, 1.12, -0.3),
      cyl(0.03, 0.03, 0.6, '#2c3e66', 0.8, 1.15, -0.3),
      cone(0.24, 0.26, '#f5c542', 0.8, 1.66, -0.22),
    );
}

function bookshelf(frame: string, inner: string, board: string, rainbow = false) {
  return () => {
    const g = group(block(2, 3.0, 0.8, frame, 0, 0, 0, 0.05), block(1.8, 2.8, 0.7, inner, 0, 0.1, 0.08, 0.02), block(1.8, 0.08, 0.72, board, 0, 1.0, 0.06, 0.01), block(1.8, 0.08, 0.72, board, 0, 1.95, 0.06, 0.01));
    if (rainbow) ['#e85d4a', '#f5a742', '#f5c542', '#5bb36a', '#4a90d9', '#8e6cc9'].forEach((c, i) => g.add(block(0.04, 3.0, 0.82, c, -1.0 + i * 0.4, 0, 0, 0.01)));
    g.add(books(14, -0.88, 0.12, 0.1, 1.7, 0.6, 1), books(12, -0.88, 1.08, 0.1, 1.2, 0.58, 3), books(10, -0.88, 2.03, 0.1, 1.1, 0.55, 5));
    g.add(ball(0.24, '#4a90d9', 0.6, 1.36, 0.1), cyl(0.12, 0.16, 0.12, '#2c3e66', 0.6, 1.03, 0.1), ball(0.2, '#f5c542', 0.55, 2.3, 0.1));
    return g;
  };
}

/** 两点之间的一根杆子（三脚架的腿、横撑） */
function strut(a: THREE.Vector3, b: THREE.Vector3, r: number, color: string) {
  const len = a.distanceTo(b);
  const m = cyl(r, r, len, color); // 几何体本身以中点为原点
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}

/** 折射望远镜：三脚架（三条腿在地上张开、在顶上汇合，中间一个放目镜的托盘）+ 云台叉架 + 镜筒（遮光罩、调焦座、目镜、寻星镜），镜筒斜着对着窗外的天空 */
function telescope(tubeColor: string, legColor: string, ring: string) {
  return () => {
    const g = new THREE.Group();
    const top = new THREE.Vector3(0, 1.22, 0);
    const R = 0.52;
    const feet: THREE.Vector3[] = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
      const foot = new THREE.Vector3(Math.cos(a) * R, 0.02, Math.sin(a) * R);
      feet.push(foot);
      g.add(strut(foot, top, 0.032, legColor));
      g.add(ball(0.05, '#2c3e66', foot.x, 0.03, foot.z, 10)); // 脚垫
    }
    // 托盘：挂在三条腿 38% 高度的地方，三根细横撑连到腿上
    const k = 0.38;
    const at = (f: THREE.Vector3) => f.clone().lerp(top, k);
    const trayY = at(feet[0]).y;
    const tray = cyl(R * (1 - k) * 0.62, R * (1 - k) * 0.62, 0.03, '#2c3e66', 0, trayY - 0.015, 0, 3);
    tray.rotation.y = Math.PI / 6;
    g.add(tray);
    for (const f of feet) g.add(strut(new THREE.Vector3(0, trayY, 0), at(f), 0.012, '#2c3e66'));
    g.add(ball(0.035, ring, 0.08, trayY + 0.04, 0.02, 10), ball(0.035, ring, -0.07, trayY + 0.04, -0.04, 10)); // 托盘上放着两个目镜
    // 云台：顶板 + 立柱 + 叉架
    g.add(cyl(0.13, 0.15, 0.06, '#2c3e66', 0, top.y - 0.03, 0, 20));
    // 叉架抬高、两臂加长、横梁放低：斜着的镜筒从横梁上面过，后半截也高过顶板
    const HEAD_Y = top.y + 0.32;
    const beamBottom = HEAD_Y - 0.19 - 0.025;
    g.add(cyl(0.045, 0.045, beamBottom - (top.y + 0.03), '#2c3e66', 0, top.y + 0.03, 0, 12)); // 立柱：顶板到横梁
    const head = new THREE.Group();
    head.position.set(0, HEAD_Y, 0);
    head.add(rbox(0.06, 0.3, 0.06, '#2c3e66', 0.16, -0.05, 0, 0.02), rbox(0.06, 0.3, 0.06, '#2c3e66', -0.16, -0.05, 0, 0.02), rbox(0.38, 0.05, 0.08, '#2c3e66', 0, -0.19, 0, 0.02));
    // 镜筒：沿 +y 摆好，再整体往后上方倾斜（对着后墙的窗户）
    const tube = new THREE.Group();
    const L = 1.25;
    tube.add(cyl(0.11, 0.11, L, tubeColor, 0, -L * 0.4, 0, 20)); // 主镜筒（前长后短，支点偏后）
    tube.add(cyl(0.135, 0.125, 0.26, tubeColor, 0, L * 0.6 - 0.02, 0, 20)); // 遮光罩
    tube.add(cyl(0.12, 0.12, 0.012, '#9fd3ff', 0, L * 0.6 + 0.23, 0, 20)); // 镜片（亮蓝）
    // 彩圈：圆环默认竖在 XY 面，转平了套在镜筒上
    const band1 = torus(0.113, 0.018, ring, 0, L * 0.6 - 0.02, 0);
    const band2 = torus(0.113, 0.016, ring, 0, -L * 0.4 + 0.1, 0);
    band1.rotation.x = band2.rotation.x = Math.PI / 2;
    tube.add(band1, band2); // 遮光罩接缝、镜筒尾部
    tube.add(cyl(0.06, 0.07, 0.18, '#2c3e66', 0, -L * 0.4 - 0.18, 0, 14)); // 调焦座
    const eye = group(cyl(0.03, 0.035, 0.16, '#1f2b4a', 0, 0, 0, 12), cyl(0.045, 0.04, 0.05, '#1f2b4a', 0, 0.16, 0, 12));
    eye.position.set(0, -L * 0.4 - 0.2, 0);
    eye.rotation.x = 1.15; // 天顶镜：目镜弯过来朝向看的人
    tube.add(eye);
    const finder = cyl(0.03, 0.03, 0.42, '#fffaf0', 0, 0.05, 0, 10);
    finder.position.set(0, 0.26, 0.17); // 寻星镜：小镜筒贴在主镜筒上面（y 0.05~0.47，两个支架托着）
    tube.add(finder, rbox(0.04, 0.06, 0.06, '#2c3e66', 0, 0.12, 0.12, 0.01), rbox(0.04, 0.06, 0.06, '#2c3e66', 0, 0.36, 0.12, 0.01));
    tube.rotation.set(-0.95, 0.35, 0);
    // 叉架上的横轴（镜筒绕它上下转）
    const axle = cyl(0.025, 0.025, 0.4, '#2c3e66', 0, 0, 0, 10);
    axle.position.set(0, 0, 0); // 横在两臂（x ±0.16）之间
    axle.rotation.z = Math.PI / 2;
    head.add(axle, tube);
    g.add(head);
    return g;
  };
}

function tv(cabinet: string, body: string, screenA: string) {
  return () => {
    const screen = canvasTex(256, 180, (ctx, w, h) => {
      const gr = ctx.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, screenA);
      gr.addColorStop(1, '#2c3e66');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(w / 2 - 26, h / 2 - 34);
      ctx.lineTo(w / 2 + 36, h / 2);
      ctx.lineTo(w / 2 - 26, h / 2 + 34);
      ctx.fill();
    });
    return group(
      block(1.8, 0.6, 0.9, cabinet, 0, 0, 0),
      block(0.5, 0.06, 0.04, '#7a4a2a', 0, 0.3, 0.46),
      block(1.5, 1.05, 0.7, body, 0, 0.62, 0, 0.12),
      plane(1.0, 0.72, new THREE.MeshStandardMaterial({ map: screen, emissive: 0xffffff, emissiveMap: screen, emissiveIntensity: 0.55 }), -0.15, 1.14, 0.355),
      ball(0.07, '#f5c542', 0.55, 1.3, 0.36),
      ball(0.07, '#e85d4a', 0.55, 1.08, 0.36),
      cyl(0.015, 0.015, 0.6, '#2c3e66', -0.2, 1.62, 0),
      cyl(0.015, 0.015, 0.6, '#2c3e66', 0.2, 1.62, 0),
    );
  };
}

/** 奶油色圆角字母块（单词宝箱上浮着的） */
function letterTex(ch: string, ink: string) {
  return canvasTex(96, 96, (ctx, w, h) => {
    ctx.fillStyle = 'rgba(122,74,42,0.25)';
    ctx.beginPath();
    ctx.roundRect(8, 12, w - 16, h - 16, 18);
    ctx.fill();
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath();
    ctx.roundRect(8, 6, w - 16, h - 16, 18);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.font = `900 54px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, w / 2, h / 2 - 2);
  });
}

function chest(box: string, lidColor: string, band: string) {
  return () => {
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.4, 16, 1, false, 0, Math.PI), matOf(lidColor));
    lid.rotation.set(0, Math.PI / 2, Math.PI / 2);
    lid.position.set(0, 0.7, 0);
    lid.castShadow = true;
    return group(block(1.4, 0.7, 0.9, box, 0, 0, 0, 0.04), lid, block(0.14, 0.72, 0.92, band, -0.4, 0, 0, 0.02), block(0.14, 0.72, 0.92, band, 0.4, 0, 0, 0.02), block(0.22, 0.26, 0.06, band, 0, 0.42, 0.45), ...chestLetters());
  };
}

/** 宝箱盖子上方浮着三块字母积木（2026-12-21 真机评审：原来是纯黑细字，像调试没删的）；3D 宝箱和插画宝箱都用 */
function chestLetters() {
  return ['A', 'B', 'C'].map((ch, i) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: letterTex(ch, ['#c0583c', '#4f7fb0', '#5f8a4f'][i]), transparent: true, toneMapped: false }));
    sp.scale.set(0.42, 0.42, 1);
    // 贴着盖子顶（插画盖顶约 1.14）浮，浮到最低也离盖顶约 0.04；三块不叠（box 测试、设计总监 12-21 chest.wood 第 1 轮）
    sp.position.set(-0.46 + i * 0.46, 1.44 + (i % 2) * 0.1, 0);
    sp.userData.bob = i;
    // 插画宝箱的卡片在字母块前面（离镜头近）、不写深度：字母块最后画，不被盖住（测试 12-22 回退）；助手照样能挡住它们（助手写深度）
    sp.renderOrder = 2;
    return sp;
  });
}

/**
 * 在荣誉墙画布上画一枚徽章（STYLE 14.6）：任务勋章 = 金圆 + 上面挂带；故事徽章 = dusty blue 花边圆章 + 奶油芯 + 下面 sage 书签尾巴。
 * 两种都带柔影；画 emoji 前把影子清掉
 */
function drawBadge(ctx: CanvasRenderingContext2D, b: Dyn['badges'][number], cx: number, cy: number, task = '#f5c542', strap = '#d9785a') {
  ctx.save();
  ctx.shadowColor = 'rgba(90,52,30,0.35)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 3;
  if (b.kind === 'story') {
    ctx.fillStyle = '#8fb47a';
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy + 18);
    ctx.lineTo(cx - 8, cy + 48);
    ctx.lineTo(cx, cy + 42);
    ctx.lineTo(cx + 8, cy + 48);
    ctx.lineTo(cx + 8, cy + 18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#8fb3d9';
    ctx.beginPath();
    ctx.arc(cx, cy, 30, 0, Math.PI * 2);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      ctx.moveTo(cx + 28.5 * Math.cos(a) + 7.5, cy + 28.5 * Math.sin(a));
      ctx.arc(cx + 28.5 * Math.cos(a), cy + 28.5 * Math.sin(a), 7.5, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath();
    ctx.arc(cx, cy, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `30px ${EMOJI_FONT}`;
    ctx.fillText(b.icon, cx, cy + 10);
  } else {
    ctx.fillStyle = strap;
    ctx.fillRect(cx - 10, cy - 52, 20, 30);
    ctx.fillStyle = task;
    ctx.beginPath();
    ctx.arc(cx, cy, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.font = `44px ${EMOJI_FONT}`;
    ctx.fillText(b.icon, cx, cy + 16);
  }
  ctx.restore();
}

/**
 * 第 i 枚徽章画在哪（画布 512 宽）：每排按个数水平居中，≤ 6 枚只排一排（cy 175），7～12 枚两排（120 / 240）（设计总监 第 1 轮：挤在左上角）
 */
function badgeAt(i: number, n: number): [number, number] {
  const rows = n > 6 ? 2 : 1;
  const row = rows === 1 ? 0 : Math.floor(i / 6);
  const inRow = rows === 1 ? n : row === 0 ? 6 : n - 6;
  const k = rows === 1 ? i : i % 6;
  return [256 + (k - (inRow - 1) / 2) * 82, rows === 1 ? 175 : 120 + row * 120];
}

/** 墙上的荣誉墙：贴着勋章 */
function honorBoard(frame: string, bg: string, ink: string, dots: string) {
  return (dyn: Dyn) => {
    const W = 2.3;
    const H = 1.7;
    const icons = dyn.badges.slice(0, 12);
    const tex = canvasTex(512, 380, (ctx, w, h) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = dots;
      for (let i = 0; i < 260; i++) ctx.fillRect((i * 97) % w, (i * 61) % h, 3, 3);
      ctx.textAlign = 'center';
      // 不印字（太小看不清，真机评审）：还没有勋章时画几个虚线圆圈当空位
      if (!icons.length) {
        ctx.strokeStyle = ink;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 5;
        ctx.setLineDash([12, 10]);
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.arc(w * (0.17 + i * 0.22), h * 0.5, 40, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      icons.forEach((b, i) => drawBadge(ctx, b, ...badgeAt(i, icons.length), '#ffd96a', '#e85d4a'));
    });
    return group(rbox(W + 0.16, H + 0.16, 0.08, frame, 0, 0, 0.04), plane(W, H, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }), 0, 0, 0.085));
  };
}

/** 墙上的作品架：一排小画框 */
function worksShelf(board: string, frame: string) {
  return (dyn: Dyn) => {
    const g = new THREE.Group();
    g.add(rbox(2.3, 0.1, 0.42, board, 0, -0.62, 0.21));
    const list = dyn.works.length ? dyn.works.slice(0, 4) : [null];
    list.forEach((t, i) => {
      const tex = canvasTex(256, 300, (ctx, w, h) => {
        ctx.fillStyle = '#fffaf0';
        ctx.fillRect(0, 0, w, h);
        workArt(ctx, t, 18, 18, w - 36, h - 36, pick(i + 2));
      });
      const f = group(rbox(0.5, 0.6, 0.05, frame, 0, 0, 0), plane(0.42, 0.5, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }), 0, 0, 0.03));
      f.position.set(-0.85 + i * 0.57, -0.27, 0.2);
      f.rotation.x = -0.12;
      g.add(f);
    });
    return g;
  };
}


/** 作品架画框的画心（产品设计师 12-22）：框上不写名字（iPad 上只有 4～5 pt），画这件作品自己的 icon；没有作品就是空框 */
function workArt(ctx: CanvasRenderingContext2D, w: { icon: string } | null, x: number, y: number, cw: number, ch: number, bg: string, star: string | null = 'rgba(122,74,42,0.70)') {
  ctx.fillStyle = w ? bg : '#fffaf0';
  ctx.fillRect(x, y, cw, ch);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (w) {
    ctx.font = `${Math.round(cw * 0.7)}px ${EMOJI_FONT}`;
    ctx.fillText(w.icon, x + cw / 2, y + ch / 2 + cw * 0.04);
  } else {
    // 空框（设计总监 12-22）：正中一颗虚线五角星 = 空位，等孩子的第一件作品；不用“？”（像考题，不像邀请）
    if (star) emptyStar(ctx, x + cw / 2, y + ch / 2, cw, star);
  }
  ctx.textBaseline = 'alphabetic';
}

/** 空框的虚线五角星（设计总监 12-22 第 2 次：半径 0.34、线宽 0.07、虚线 0.10 / 0.065，按画心宽算） */
function emptyStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, cw: number, color: string) {
  const R = cw * 0.34;
  ctx.strokeStyle = color;
  ctx.lineWidth = cw * 0.07;
  ctx.lineJoin = 'round';
  ctx.setLineDash([cw * 0.1, cw * 0.065]);
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const r = k % 2 ? R * 0.45 : R;
    const t = -Math.PI / 2 + (k * Math.PI) / 5;
    ctx.lineTo(cx + r * Math.cos(t), cy + r * Math.sin(t) + R * 0.08);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
}

// ---------------------------------------------------------------- 其他家具
/** 窗外的天（白天云、夜里月亮星星）+ 远处的小山 */
function windowSky(dyn: Dyn) {
  return canvasTex(256, 256, (ctx, w, h) => {
      const gr = ctx.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, dyn.night ? '#1d2b55' : '#8fd0ff');
      gr.addColorStop(1, dyn.night ? '#3c5288' : '#d9f1ff');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);
      if (dyn.night) {
        ctx.fillStyle = '#fbe7a0';
        ctx.beginPath();
        ctx.arc(180, 70, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1d2b55';
        ctx.beginPath();
        ctx.arc(192, 60, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff6c8';
        for (let i = 0; i < 18; i++) ctx.fillRect((i * 71) % w, (i * 43) % 150, 3, 3);
      } else {
        ctx.fillStyle = '#fff';
        for (const [x, y] of [
          [60, 70],
          [170, 120],
        ]) {
          ctx.beginPath();
          ctx.arc(x, y, 22, 0, Math.PI * 2);
          ctx.arc(x + 26, y - 8, 26, 0, Math.PI * 2);
          ctx.arc(x + 52, y, 20, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.fillStyle = '#5bb36a';
      ctx.beginPath();
      ctx.ellipse(70, 270, 140, 70, 0, 0, Math.PI * 2);
      ctx.ellipse(220, 280, 120, 60, 0, 0, Math.PI * 2);
      ctx.fill();
  });
}

function windowFrame(curtain: string, frame: string) {
  return (dyn: Dyn) => {
    const sky = windowSky(dyn);
    const glass = new THREE.MeshStandardMaterial({ map: sky, emissive: 0xffffff, emissiveMap: sky, emissiveIntensity: dyn.night ? 0.5 : 0.85 });
    return group(
      rbox(2.2, 2.2, 0.12, frame, 0, 0, 0.06),
      plane(1.9, 1.9, glass, 0, 0, 0.125),
      rbox(0.08, 1.9, 0.06, frame, 0, 0, 0.15),
      rbox(1.9, 0.08, 0.06, frame, 0, 0, 0.15),
      rbox(2.4, 0.14, 0.3, '#c98a55', 0, -1.14, 0.15),
      rbox(0.5, 2.5, 0.08, curtain, -1.25, 0.05, 0.2, 0.04),
      rbox(0.5, 2.5, 0.08, curtain, 1.25, 0.05, 0.2, 0.04),
    );
  };
}

/** 圆木窗（图1 那种）：粗木圈 + 十字窗棂，窗台上一小盆绿植 */
function roundWindow(frame: string) {
  return (dyn: Dyn) => {
    const sky = windowSky(dyn);
    const glass = new THREE.MeshStandardMaterial({ map: sky, emissive: 0xffffff, emissiveMap: sky, emissiveIntensity: dyn.night ? 0.5 : 0.85 });
    const wood = new THREE.MeshStandardMaterial({ color: frame, roughness: 0.75, map: woodTex([3, 1]) });
    const pane = new THREE.Mesh(new THREE.CircleGeometry(0.92, 40), glass);
    pane.position.z = 0.06;
    pane.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.14, 10, 40), wood);
    ring.position.z = 0.1;
    ring.castShadow = ring.receiveShadow = true;
    const back = new THREE.Mesh(new THREE.CircleGeometry(1.1, 40), wood);
    back.position.z = 0.02;
    return group(
      back,
      pane,
      ring,
      rbox(0.09, 1.84, 0.07, wood, 0, 0, 0.12, 0.02),
      rbox(1.84, 0.09, 0.07, wood, 0, 0, 0.12, 0.02),
      rbox(1.5, 0.12, 0.32, wood, 0, -1.08, 0.15, 0.03),
      cyl(0.13, 0.1, 0.2, '#c98a55', 0.45, -1.02, 0.2, 10),
      ball(0.16, '#6cae4a', 0.45, -0.72, 0.2, 10),
      ball(0.11, '#5a9a3c', 0.32, -0.8, 0.27, 8),
    );
  };
}

/** 床头上面的圆拱（半个扁圆盘） */
function headArch(frame: string) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 0.16, 32, 1, false, -Math.PI / 2, Math.PI), matOf(frame));
  // 圆柱的半边（z > 0）转到上面去，变成竖着的半圆
  m.rotation.x = -Math.PI / 2;
  m.scale.set(1, 1, 0.42);
  m.position.set(0, 1.26, -1.42);
  m.castShadow = m.receiveShadow = true;
  return m;
}

function bed(frame: string, blanket: string, dotsColor: string) {
  return () =>
    group(
      block(2, 0.5, 3, frame, 0, 0, 0),
      block(2, 1.3, 0.16, frame, 0, 0, -1.42, 0.06),
      headArch(frame),
      block(1.9, 0.3, 2.8, '#fffaf0', 0, 0.5, 0.05, 0.1),
      block(1.0, 0.22, 0.55, '#ffffff', 0, 0.8, -1.0, 0.1),
      block(1.95, 0.24, 1.9, blanket, 0, 0.62, 0.48, 0.1),
      ball(0.08, dotsColor, -0.4, 0.88, 0.3),
      ball(0.06, dotsColor, 0.3, 0.88, 0.8),
      ball(0.07, dotsColor, 0.5, 0.88, 0.1),
    );
}

function chair(seat: string, leg: string) {
  return () =>
    group(
      block(0.8, 0.1, 0.8, seat, 0, 0.6, 0, 0.04),
      block(0.8, 0.8, 0.1, seat, 0, 0.62, -0.35, 0.04),
      ...[
        [-0.32, -0.32],
        [0.32, -0.32],
        [-0.32, 0.32],
        [0.32, 0.32],
      ].map(([x, z]) => block(0.08, 0.6, 0.08, leg, x, 0, z, 0.02)),
    );
}

/** 木头小椅子：圆腿、圆角靠背、红格子坐垫（图1 那种暖暖的） */
function woodChair(wood: string, cushion: string) {
  return () =>
    group(
      block(0.84, 0.1, 0.8, wood, 0, 0.52, 0.02, 0.05),
      block(0.72, 0.1, 0.68, cushion, 0, 0.62, 0.04, 0.05),
      ...[
        [-0.32, -0.3],
        [0.32, -0.3],
        [-0.32, 0.34],
        [0.32, 0.34],
      ].map(([x, z]) => cyl(0.05, 0.042, 0.52, wood, x, 0, z, 10)),
      cyl(0.045, 0.045, 0.62, wood, -0.34, 0.6, -0.34, 10),
      cyl(0.045, 0.045, 0.62, wood, 0.34, 0.6, -0.34, 10),
      rbox(0.84, 0.36, 0.09, wood, 0, 1.18, -0.34, 0.16),
      cyl(0.03, 0.03, 0.34, wood, 0, 0.62, -0.34, 8),
    );
}

function beanbag(color: string) {
  return () => {
    const b = ball(0.62, color, 0, 0.42, 0, 18);
    b.scale.set(1, 0.65, 1);
    const back = ball(0.5, color, 0, 0.75, -0.3, 18);
    back.scale.set(1, 0.9, 0.6);
    return group(b, back);
  };
}

/** 编织圆地毯（图1 那种麻绳辫子圈）：顶面贴辫子纹 */
const rugWoven = (a: string, b: string, c: string) => () => {
  const m = new THREE.MeshStandardMaterial({ map: wovenRugTex(a, b, c), roughness: 0.95 });
  const side = mat(b, { rough: 0.95 });
  const r = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.04, 48), [side, m, side]);
  r.position.y = 0.02;
  r.receiveShadow = true;
  return group(r);
};
const rugRound = (a: string, b: string, c: string) => () => group(cyl(1.5, 1.5, 0.03, a, 0, 0, 0, 40), cyl(1.15, 1.15, 0.035, b, 0, 0, 0, 40), cyl(0.7, 0.7, 0.04, c, 0, 0, 0, 32));
const rugSquare = (a: string, b: string) => () => group(block(3, 0.03, 2.4, a, 0, 0, 0, 0.01), block(2.6, 0.035, 2.0, b, 0, 0, 0, 0.01), block(2.2, 0.04, 1.6, a, 0, 0, 0, 0.01));

const plant = () => group(cyl(0.3, 0.22, 0.5, '#e85d4a', 0, 0, 0), ball(0.42, '#5bb36a', 0, 0.9, 0, 10), ball(0.3, '#4a9e58', 0.22, 1.2, 0.05, 10), ball(0.26, '#6cc47a', -0.2, 1.25, -0.05, 10));
const cactus = () => group(cyl(0.3, 0.24, 0.45, '#f5a742', 0, 0, 0), cyl(0.2, 0.2, 0.9, '#5bb36a', 0, 0.45, 0, 12), ball(0.2, '#5bb36a', 0, 1.35, 0, 12), cyl(0.09, 0.09, 0.35, '#5bb36a', 0.27, 0.8, 0, 8), ball(0.08, '#f29bb2', 0, 1.56, 0));

function globe() {
  const map = canvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#4a90d9';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#5bb36a';
    for (const [x, y, a, b] of [
      [40, 40, 30, 22],
      [120, 50, 40, 30],
      [190, 70, 26, 20],
      [90, 95, 18, 14],
    ]) {
      ctx.beginPath();
      ctx.ellipse(x, y, a, b, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const earth = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 18), new THREE.MeshStandardMaterial({ map, roughness: 0.7 }));
  earth.position.y = 0.95;
  earth.rotation.z = 0.4;
  earth.castShadow = true;
  earth.userData.spin = true;
  return group(cyl(0.22, 0.26, 0.08, '#c98a55', 0, 0, 0), cyl(0.03, 0.03, 0.55, '#c98a55', 0, 0.05, 0), earth, torus(0.4, 0.02, '#f5c542', 0, 0.95, 0));
}

function rocket() {
  const g = group(cyl(0.3, 0.3, 1.4, '#fffaf0', 0, 0.35, 0, 20), cone(0.3, 0.55, '#e85d4a', 0, 1.75, 0, 20), ball(0.13, '#4a90d9', 0, 1.3, 0.27));
  for (let i = 0; i < 3; i++) {
    const p = group(block(0.06, 0.5, 0.36, '#e85d4a', 0, 0.2, 0.3, 0.02));
    p.rotation.y = (i / 3) * Math.PI * 2;
    g.add(p);
  }
  g.add(cone(0.2, 0.35, '#f5a742', 0, 0.0, 0));
  g.scale.setScalar(0.8);
  return g;
}

const lamp = (shade: string, pole: string) => (dyn: Dyn) => {
  const s = cone(0.42, 0.5, dyn.night ? '#ffe7a0' : shade, 0, 2.05, 0);
  s.userData.shade = true; // 傍晚、夜里灯罩自己发光（RoomScene.applyGlow）
  return group(cyl(0.3, 0.32, 0.08, pole, 0, 0, 0), cyl(0.04, 0.04, 2.1, pole, 0, 0.05, 0), s);
};

function starLamp(dyn: Dyn) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.16 : 0.38;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }), mat('#ffd84a', { emissive: '#ffcc33', emissiveIntensity: dyn.night ? 0.9 : 0.15 }));
  star.rotation.z = Math.PI;
  star.position.set(0, 1.25, -0.07);
  star.castShadow = true;
  return group(cyl(0.22, 0.26, 0.12, '#8e6cc9', 0, 0, 0), cyl(0.03, 0.03, 0.85, '#8e6cc9', 0, 0.1, 0), star);
}

function clock(rim: string) {
  return () => {
    const face = canvasTex(200, 200, (ctx, w, h) => {
      ctx.fillStyle = '#fffaf0';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 96, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2c3e66';
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.fillRect(w / 2 + Math.sin(a) * 78 - 4, h / 2 - Math.cos(a) * 78 - 4, 8, 8);
      }
      ctx.strokeStyle = '#2c3e66';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      const d = new Date();
      const hr = ((d.getHours() % 12) + d.getMinutes() / 60) * (Math.PI / 6);
      const mn = d.getMinutes() * (Math.PI / 30);
      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2);
      ctx.lineTo(w / 2 + Math.sin(hr) * 44, h / 2 - Math.cos(hr) * 44);
      ctx.moveTo(w / 2, h / 2);
      ctx.lineTo(w / 2 + Math.sin(mn) * 66, h / 2 - Math.cos(mn) * 66);
      ctx.stroke();
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.4, 32), new THREE.MeshStandardMaterial({ map: face, roughness: 0.9 }));
    disc.position.z = 0.1;
    const r = cyl(0.45, 0.45, 0.08, rim, 0, 0, 0, 32);
    r.rotation.x = Math.PI / 2;
    r.position.set(0, 0, 0.05);
    return group(r, disc);
  };
}

function poster() {
  const tex = canvasTex(240, 320, (ctx, w, h) => {
    ctx.fillStyle = '#2c3e66';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff6c8';
    for (let i = 0; i < 40; i++) ctx.fillRect((i * 53) % w, (i * 97) % h, 3, 3);
    ctx.fillStyle = '#f5c542';
    ctx.beginPath();
    ctx.arc(150, 110, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f29bb2';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.ellipse(150, 110, 70, 18, -0.3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = `800 30px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('向着星辰', w / 2, 270);
  });
  return group(rbox(1.0, 1.3, 0.04, '#fffaf0', 0, 0, 0.02), plane(0.9, 1.2, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }), 0, 0, 0.045));
}

// 地毯上的玩具
const toyBall = () => group(ball(0.32, '#e85d4a', 0, 0.32, 0, 20), torus(0.32, 0.03, '#fffaf0', 0, 0.32, 0));
function teddy() {
  const c = '#c98a55';
  const body = ball(0.3, c, 0, 0.32, 0);
  body.scale.set(1, 1.1, 0.9);
  return group(body, ball(0.24, c, 0, 0.82, 0.02), ball(0.09, c, -0.17, 1.02, 0), ball(0.09, c, 0.17, 1.02, 0), ball(0.1, '#e0b47c', 0, 0.78, 0.2), ball(0.03, '#2c3e66', -0.08, 0.88, 0.21), ball(0.03, '#2c3e66', 0.08, 0.88, 0.21), ball(0.12, '#e85d4a', 0, 0.55, 0.22));
}
function dino() {
  const c = '#5bb36a';
  const body = ball(0.38, c, 0, 0.55, 0);
  body.scale.set(1.4, 0.9, 0.9);
  const neck = cyl(0.12, 0.17, 0.7, c, 0.4, 0.6, 0);
  neck.rotation.z = -0.5;
  const tail = cone(0.18, 0.8, c, -0.6, 0.35, 0);
  tail.rotation.z = Math.PI / 2 + 0.3;
  const g = group(body, neck, ball(0.18, c, 0.72, 1.22, 0), tail, ball(0.03, '#2c3e66', 0.82, 1.28, 0.12));
  for (const [x, z] of [
    [-0.25, -0.18],
    [0.25, -0.18],
    [-0.25, 0.18],
    [0.25, 0.18],
  ])
    g.add(cyl(0.08, 0.09, 0.35, c, x, 0, z));
  [-0.2, 0, 0.2].forEach((x) => g.add(cone(0.07, 0.16, '#f5c542', x, 0.85, 0)));
  g.scale.setScalar(0.8);
  return g;
}
function castle() {
  const g = group(block(1.0, 0.8, 1.0, '#f29bb2', 0, 0, 0, 0.03), block(0.3, 0.4, 0.06, '#8e6cc9', 0, 0, 0.51, 0.02));
  [
    [-0.5, -0.5],
    [0.5, -0.5],
    [-0.5, 0.5],
    [0.5, 0.5],
  ].forEach(([x, z], i) => g.add(cyl(0.2, 0.2, 1.1, '#fbd3df', x, 0, z), cone(0.26, 0.4, pick(i), x, 1.1, z)));
  g.scale.setScalar(0.75);
  return g;
}

const S = (id: string, name: string, swatch: string, unlock: number, build: (dyn: Dyn) => THREE.Group): StyleDef => ({ id, name, swatch, unlock, build });
/**
 * 插画家具（2026-12-21 试做：书桌、书架原木款；设计总监评审 art-work/review/）。
 * 数字来自 art-work/room-illust/process.py 输出的 <名字>.art.json：图大小、脚下地面中心、每单位像素、家具高度；note 是书桌上“今日任务”便签的位置
 */
const ART: Record<string, ArtDef> = {
  desk: { src: `${import.meta.env.BASE_URL}room/desk.oak.webp`, w: 698, h: 750, base: [320.8, 580.8], ppu: 244.92, top: 1.9, note: [565, 470], lamp: [486, 172], labelX: 165 },
  bookshelf: { src: `${import.meta.env.BASE_URL}room/bookshelf.oak.webp`, w: 515, h: 911, base: [232.1, 777.2], ppu: 244.92, top: 3.0 },
  // 第 2 批（12-21，设计总监第 2 轮通过）：床头实际约 2.1 高（guide 2.25）
  bed: { src: `${import.meta.env.BASE_URL}room/bed.blue.webp`, w: 924, h: 883, base: [456.5, 630.5], ppu: 244.92, top: 2.1, nudge: -0.5 },
  // 电视靠左墙、屏幕朝右下（设计总监第 1 轮通过：屏幕蓝本地压过饱和）
  chest: { src: `${import.meta.env.BASE_URL}room/chest.wood.webp`, w: 457, h: 501, base: [227.5, 375.5], ppu: 244.92, top: 1.15, labelUp: 0.15 },
  // 望远镜靠后墙，镜筒朝左上（设计总监第 1 轮通过）；三脚架用左右脚中点当地面中心
  telescope: { src: `${import.meta.env.BASE_URL}room/telescope.blue.webp`, w: 438, h: 709, base: [219.5, 608.5], ppu: 244.92, top: 2.1 },
  // 落地灯：圆底座中心当地面中心；夜里的光晕在灯罩下口稍下
  lamp: { src: `${import.meta.env.BASE_URL}room/lamp.yellow.webp`, w: 267, h: 682, base: [134.0, 600.0], ppu: 244.92, top: 2.55, lamp: [134, 262], shade: 248 },
  // 角落盆栽：盆底椭圆中心当地面中心
  plant: { src: `${import.meta.env.BASE_URL}room/corner.plant.webp`, w: 327, h: 461, base: [160.9, 391.1], ppu: 244.92, top: 1.5 },
  // 皮球：直径 0.64（和 3D 版一样大），触地点当地面中心
  ball: { src: `${import.meta.env.BASE_URL}room/toy.ball.webp`, w: 174, h: 199, base: [86.2, 151.2], ppu: 244.92, top: 0.64 },
  // 挂墙的：正面平视，图中心对准位子中心
  window: { kind: 'wall', src: `${import.meta.env.BASE_URL}room/window.round.webp`, w: 588, h: 612, base: [294.0, 306.0], ppu: 306.0, top: 0 },
  clock: { kind: 'wall', src: `${import.meta.env.BASE_URL}room/clock.yellow.webp`, w: 245, h: 250, base: [122.5, 125.0], ppu: 272.0, top: 0 },
  honor: { kind: 'wall', src: `${import.meta.env.BASE_URL}room/honor.cork.webp`, w: 603, h: 421, base: [301.5, 210.5], ppu: 326.8, top: 0 },
  works: { kind: 'wall', src: `${import.meta.env.BASE_URL}room/works.oak.webp`, w: 563, h: 81, base: [281.5, 40.5], ppu: 244.78, top: 0 },
  // 地毯：俯视图平铺，图中心对准位子中心
  rug: { kind: 'flat', src: `${import.meta.env.BASE_URL}room/rug.woven.webp`, w: 735, h: 742, base: [367.5, 371.0], ppu: 245.0, top: 0 },
  tv: { src: `${import.meta.env.BASE_URL}room/tv.teal.webp`, w: 504, h: 716, base: [250.8, 579.1], ppu: 244.92, top: 1.95 },
  // 椅子背对镜头、推在书桌前（设计总监第 2 轮通过）
  seat: { src: `${import.meta.env.BASE_URL}room/seat.wood.webp`, w: 378, h: 461, base: [187.8, 361.0], ppu: 244.92, top: 1.3, nudge: 0.4 },
};

// ---------------------------------------------------------------- 叠在插画上会变的东西（StyleDef.extra）
/** 贴在插画前面一点的平面（不走色调映射，和插画一样按白天 / 夜里染色） */
function flatOn(tex: THREE.Texture, w: number, h: number, x = 0, y = 0, z = 0.06) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  m.position.set(x, y, z);
  m.renderOrder = 1;
  return m;
}

/** 荣誉墙：勋章（还没有勋章时画几个虚线圆圈当空位），透明底叠在软木板插画上 */
function honorBadges(dyn: Dyn) {
  const icons = dyn.badges.slice(0, 12);
  const tex = canvasTex(512, 380, (ctx, w, h) => {
    ctx.textAlign = 'center';
    if (!icons.length) {
      // 软木插画压暗了（Y 约 130），空位圈用暖白才看得见（设计总监 honor.cork 第 1 轮）
      ctx.strokeStyle = '#fffaf0';
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 5;
      ctx.setLineDash([12, 10]);
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(w * (0.17 + i * 0.22), h * 0.5, 40, 0, Math.PI * 2);
        ctx.stroke();
      }
      return;
    }
    icons.forEach((b, i) => drawBadge(ctx, b, ...badgeAt(i, icons.length)));
  });
  // 荣誉板搬到左墙、缩到 0.75（设计总监 12-22）
  return [flatOn(tex, 1.5, 1.11)];
}

/** 作品架：一排画框（画在画布上，立在搁板插画上） */
function worksFrames(dyn: Dyn) {
  const list = dyn.works.length ? dyn.works.slice(0, 4) : [null];
  const n = list.length;
  // 柔影（设计总监 works.oak 第 1 轮：画框像贴上去的）：墙上投影往右下一点、底边贴着板面一条接触影，和字母块影子同色
  const soft = (a: number) =>
    canvasTex(64, 64, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, `rgba(122,74,42,${a})`);
      g.addColorStop(0.6, `rgba(122,74,42,${a * 0.8})`);
      g.addColorStop(1, 'rgba(122,74,42,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
  // 0～2 件画框大一点（设计总监 12-22：空框的星星在 iPad 上太小）：0.62×0.74、间距 0.70；3～4 件 0.5×0.6、间距 0.55。底边都落在板面上（0.12）
  const big = n <= 2;
  const fw = big ? 0.62 : 0.5;
  const fh = big ? 0.74 : 0.6;
  const gap = big ? 0.7 : 0.55;
  const cy = 0.12 + fh / 2;
  const frameTex = (t: { icon: string } | null, i: number, star: string | null) =>
    canvasTex(256, 300, (ctx, w, h) => {
      ctx.fillStyle = '#7a4a2a';
      ctx.beginPath();
      ctx.roundRect(0, 0, w, h, 14);
      ctx.fill();
      ctx.fillStyle = '#fffaf0';
      ctx.fillRect(16, 16, w - 32, h - 32);
      workArt(ctx, t, 32, 32, w - 64, h - 64, pick(i + 2), star);
    });
  return list.flatMap((t, i) => {
    const x = (i - (n - 1) / 2) * gap;
    const wallShadow = flatOn(soft(0.18), fw * 1.2, fh * 1.17, x + 0.03, cy - 0.03, 0.045);
    const contact = flatOn(soft(0.3), fw * 1.12, 0.05, x, 0.13, 0.055);
    if (t) {
      // 画心单独一层：夜里按 0xc8b4a0 染（整框按木头的 0x8a7468 染太暗，紫底上的望远镜看不见，设计总监 12-22 上线前）
      // 衬边（画框和画心之间那圈奶油色）再单独一层，夜里按 0xa8947e 染：和画心一起染太亮，像一圈发光的白边（设计总监 12-22 可以等的一条）
      const mat = flatOn(
        canvasTex(256, 300, (ctx) => {
          ctx.fillStyle = '#fffaf0';
          ctx.fillRect(16, 16, 224, 268);
          ctx.clearRect(32, 32, 192, 236);
        }),
        fw,
        fh,
        x,
        cy,
        0.061,
      );
      mat.userData.nightTint = 0xa8947e;
      const inner = flatOn(
        canvasTex(256, 300, (ctx) => {
          workArt(ctx, t, 32, 32, 192, 236, lightBg(pick(i + 2)), null);
        }),
        fw,
        fh,
        x,
        cy,
        0.062,
      );
      inner.userData.nightTint = 0xc8b4a0;
      return [wallShadow, contact, flatOn(frameTex(null, i, null), fw, fh, x, cy), mat, inner];
    }
    // 空框：星星单独一层。白天 / 傍晚胡桃木 0.70；夜里换成不吃染色的金黄 #f5c542 0.85，像夜光贴纸（不加光晕、不闪）
    const starTex = (color: string) =>
      canvasTex(256, 300, (ctx, w, h) => {
        emptyStar(ctx, w / 2, h / 2, w - 64, color);
      });
    const dayStar = flatOn(starTex('rgba(122,74,42,0.70)'), fw, fh, x, cy, 0.065);
    dayStar.userData.dayOnly = true;
    const nightStar = flatOn(starTex('rgba(245,197,66,0.85)'), fw, fh, x, cy, 0.066);
    nightStar.userData.nightOnly = true;
    return [wallShadow, contact, flatOn(frameTex(null, i, null), fw, fh, x, cy), dayStar, nightStar];
  });
}

/** 挂钟：时针分针（按现在的时间画） */
function clockHands() {
  // 两根针各一张贴图（针朝上画），RoomScene 每帧按现在的时间转（设计总监 clock.yellow 第 1 轮：原来只画一次，钟会停）
  const hand = (len: number, width: number) =>
    canvasTex(200, 200, (ctx, w, h) => {
      ctx.lineCap = 'round';
      // 一点影子往右下（和字母块影子同色），针看着不那么平
      ctx.strokeStyle = 'rgba(122,74,42,0.25)';
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(w / 2 + 2, h / 2 + 2);
      ctx.lineTo(w / 2 + 2, h / 2 + 2 - len);
      ctx.stroke();
      ctx.strokeStyle = '#2c3e66';
      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2);
      ctx.lineTo(w / 2, h / 2 - len);
      ctx.stroke();
    });
  // 挂钟缩到 0.9（设计总监 12-22），针跟着缩
  const hr = flatOn(hand(44, 10), 0.72, 0.72);
  hr.userData.clockHand = 'h';
  const mn = flatOn(hand(66, 8), 0.72, 0.72, 0, 0, 0.065);
  mn.userData.clockHand = 'm';
  const dot = flatOn(
    canvasTex(200, 200, (ctx, w, h) => {
      ctx.fillStyle = '#d9785a';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 9, 0, Math.PI * 2);
      ctx.fill();
    }),
    0.72,
    0.72,
    0,
    0,
    0.07,
  );
  return [hr, mn, dot];
}

/** 圆窗：窗框插画的玻璃是空的，后面垫一块天（白天云、夜里月亮星星） */
function windowBehind(dyn: Dyn) {
  // 插画量出来玻璃内圆半径约 0.90、圆心比图中心高 0.05；天比内圆大一点，边藏在木框下面
  // 圆窗缩到 0.8（设计总监 12-22）：0.93 → 0.744、上移 0.05 → 0.04
  // 0.744 左下露一道缝（测试 12-22 第 2 轮），再大一点，边藏在木框下面
  const sky = new THREE.Mesh(new THREE.CircleGeometry(0.81, 48), new THREE.MeshBasicMaterial({ map: windowSky(dyn), toneMapped: false }));
  sky.position.set(0, 0.04, 0.01);
  return [sky];
}

/** 书屋里的家具位子（位置固定），房间 10 × 10：后墙 z = -5，左墙 x = -5 */
export const SLOTS: Slot[] = [
  {
    id: 'desk', name: '书桌', emoji: '📚', place: 'floor', x: -2.4, z: -4.2, w: 2.4, d: 1.2, feature: 'textbook', label: '我的课本', glow: { color: 0xffd98a, intensity: 1.6, y: 1.9 },
    styles: [{ ...S('oak', '原木书桌', '#d99a62', 0, desk('#d99a62', '#a86c3d', '#e0a875', '#7a4a2a')), art: ART.desk }, S('white', '白色书桌', '#f4efe6', 0, desk('#fbf7f0', '#e3dccf', '#f4efe6', '#9a8a7a')), S('pink', '粉色书桌', '#f6b6c8', 40, desk('#f9c9d6', '#e893ab', '#fbd8e2', '#b8556f')), S('space', '太空书桌', '#4a6fd9', 120, desk('#5b80e6', '#2c3e66', '#3a55a8', '#f5c542'))],
  },
  {
    id: 'seat', name: '椅子', emoji: '🪑', place: 'floor', x: -2.6, z: -3.0, rot: 2, w: 0.9, d: 0.9,
    styles: [{ ...S('wood', '木头小椅子', '#c98a55', 0, woodChair('#c98a55', '#e0775a')), art: ART.seat }, S('green', '绿色小椅子', '#5bb36a', 0, chair('#5bb36a', '#3f8a4c')), S('yellow', '黄色小椅子', '#f5c542', 0, chair('#f5c542', '#c99a1f')), S('beanbag', '懒人沙发', '#f5a742', 50, beanbag('#f5a742')), S('beanbag2', '紫色懒人沙发', '#8e6cc9', 90, beanbag('#8e6cc9'))],
  },
  {
    id: 'bookshelf', name: '书架', emoji: '📖', place: 'floor', x: 3.6, z: -4.45, w: 2, d: 0.8, feature: 'story', label: '故事馆',
    styles: [{ ...S('oak', '原木书架', '#a86c3d', 0, bookshelf('#a86c3d', '#7a4a2a', '#c98a55')), art: ART.bookshelf }, S('white', '白色书架', '#f4efe6', 0, bookshelf('#f4efe6', '#d9cfbf', '#fbf7f0')), S('rainbow', '彩虹书架', '#f5a742', 60, bookshelf('#fffaf0', '#e9e1d2', '#fbf7f0', true))],
  },
  {
    id: 'telescope', name: '望远镜', emoji: '🔭', place: 'floor', x: 1.6, z: -3.8, w: 1.2, d: 1.2, feature: 'academy', label: '星辰学院',
    styles: [{ ...S('blue', '蓝色望远镜', '#7797ab', 0, telescope('#7797ab', '#7a4a2a', '#f5c542')), art: ART.telescope }, S('red', '红色望远镜', '#e85d4a', 30, telescope('#e85d4a', '#2c3e66', '#fffaf0')), S('gold', '金色望远镜', '#f5c542', 150, telescope('#f5c542', '#2c3e66', '#e85d4a'))],
  },
  {
    id: 'tv', name: '电视机', emoji: '📺', place: 'floor', x: -4.3, z: -0.2, rot: 1, w: 1.8, d: 0.9, feature: 'video', label: '视频库',
    styles: [{ ...S('teal', '青绿电视', '#87b1a5', 0, tv('#c98a55', '#87b1a5', '#7daad0')), art: ART.tv }, S('yellow', '黄色电视', '#f5c542', 30, tv('#fffaf0', '#f5c542', '#5bb36a')), S('retro', '复古电视', '#8b5a3c', 80, tv('#7a4a2a', '#a86c3d', '#e8604c'))],
  },
  {
    id: 'chest', name: '单词宝箱', emoji: '🗝️', place: 'floor', x: 2.6, z: 2.6, rot: 1, w: 1.4, d: 0.9, feature: 'words', label: '单词宝箱',
    styles: [{ ...S('wood', '木头宝箱', '#b9844a', 0, chest('#a86c3d', '#c98a55', '#f5c542')), art: ART.chest, extra: () => chestLetters() }, S('pirate', '海盗宝箱', '#5a3a26', 50, chest('#5a3a26', '#7a4a2a', '#e0b13a')), S('candy', '糖果宝箱', '#f29bb2', 100, chest('#f7c6d5', '#f29bb2', '#ffffff'))],
  },
  {
    id: 'honor', name: '荣誉墙', emoji: '🏅', place: 'wall', wall: 'left', x: 0, z: -3.05, y: 2.7, w: 1.8, d: 0.2, h: 1.35, feature: 'honor', label: '荣誉墙',
    styles: [{ ...S('cork', '软木板', '#9e7953', 0, honorBoard('#a86c3d', '#e0b47c', '#7a4a2a', 'rgba(160,110,60,0.35)')), art: ART.honor, extra: (dyn) => honorBadges(dyn) }, S('chalk', '小黑板', '#2f4a3a', 40, honorBoard('#c98a55', '#2f4a3a', '#fffaf0', 'rgba(255,255,255,0.06)')), S('sky', '天蓝板', '#bfe0fa', 90, honorBoard('#fffaf0', '#bfe0fa', '#2c3e66', 'rgba(255,255,255,0.4)'))],
  },
  {
    id: 'works', name: '作品架', emoji: '🖼️', place: 'wall', wall: 'left', x: 0, z: 1.8, y: 3.0, w: 2.4, d: 0.45, h: 1.4, feature: 'works', label: '我的作品',
    styles: [{ ...S('oak', '原木作品架', '#bd9255', 0, worksShelf('#c98a55', '#7a4a2a')), art: ART.works, extra: (dyn) => worksFrames(dyn) }, S('white', '白色作品架', '#f4efe6', 0, worksShelf('#f4efe6', '#9a8a7a'))],
  },
  {
    id: 'window', name: '窗户', emoji: '🪟', place: 'wall', wall: 'back', x: -1.7, z: 0, y: 3.05, w: 1.76, d: 0.2, h: 1.76,
    styles: [{ ...S('round', '圆木窗', '#c08a52', 0, roundWindow('#9a6438')), art: ART.window, extra: (dyn) => windowBehind(dyn) }, S('red', '红窗帘', '#e8604c', 0, windowFrame('#e8604c', '#fffaf0')), S('blue', '蓝窗帘', '#4a90d9', 0, windowFrame('#4a90d9', '#fffaf0')), S('yellow', '黄窗帘', '#f5c542', 20, windowFrame('#f5c542', '#c98a55')), S('purple', '紫窗帘', '#8e6cc9', 70, windowFrame('#8e6cc9', '#fffaf0'))],
  },
  {
    id: 'clock', name: '墙上挂的', emoji: '🕰️', place: 'wall', wall: 'back', x: 0.5, z: 0, y: 3.7, w: 0.9, d: 0.12, h: 0.9,
    styles: [{ ...S('clock', '黄色挂钟', '#f8c760', 0, clock('#f5c542')), art: ART.clock, extra: () => clockHands() }, S('clock2', '红色挂钟', '#e85d4a', 0, clock('#e85d4a')), S('poster', '星空海报', '#2c3e66', 100, poster)],
  },
  {
    id: 'bed', name: '小床', emoji: '🛏️', place: 'floor', x: 3.45, z: -0.8, rot: 1, w: 2, d: 3,
    styles: [{ ...S('blue', '蓝被子', '#93abcf', 0, bed('#c98a55', '#93abcf', '#f5c542')), art: ART.bed }, S('pink', '粉被子', '#f29bb2', 0, bed('#fffaf0', '#f29bb2', '#ffffff')), S('green', '绿被子', '#5bb36a', 20, bed('#a86c3d', '#5bb36a', '#fffaf0')), S('stars', '星空被子', '#2c3e66', 100, bed('#2c3e66', '#3a55a8', '#f5c542'))],
  },
  {
    id: 'rug', name: '地毯', emoji: '🟣', place: 'flat', x: 0.4, z: 0.6, w: 3, d: 3,
    styles: [{ ...S('woven', '编织圆地毯', '#e4c69d', 0, rugWoven('#e2cc9f', '#c9a874', '#d9b98a')), art: ART.rug }, S('round', '紫色圆地毯', '#8e6cc9', 0, rugRound('#f29bb2', '#8e6cc9', '#f5c542')), S('sea', '海蓝圆地毯', '#4a90d9', 0, rugRound('#bfe0fa', '#4a90d9', '#fffaf0')), S('square', '草绿方地毯', '#9fd39a', 60, rugSquare('#9fd39a', '#cfeec8'))],
  },
  {
    id: 'corner', name: '角落', emoji: '🪴', place: 'floor', x: -4.0, z: -4.0, w: 0.8, d: 0.8,
    styles: [{ ...S('plant', '盆栽', '#95ac74', 0, plant), art: ART.plant }, S('cactus', '仙人掌', '#6cc47a', 0, cactus), S('globe', '地球仪', '#4a90d9', 80, globe), S('rocket', '火箭模型', '#e85d4a', 200, rocket)],
  },
  {
    id: 'lamp', name: '灯', emoji: '💡', place: 'floor', x: -4.3, z: 2.0, w: 0.8, d: 0.8, glow: { color: 0xffd98a, intensity: 2.2, y: 1.65 },
    styles: [{ ...S('yellow', '黄色落地灯', '#e9c478', 0, lamp('#e9c478', '#7a4a2a')), art: ART.lamp }, S('mint', '薄荷落地灯', '#9fe0c8', 0, lamp('#9fe0c8', '#5a6b8a')), S('star', '星星夜灯', '#ffd84a', 150, starLamp)],
  },
  {
    id: 'toy', name: '玩具', emoji: '🧸', place: 'floor', x: -2.2, z: 0.2, rot: 3, w: 0.9, d: 0.9,
    styles: [{ ...S('ball', '皮球', '#c16d58', 0, toyBall), art: ART.ball }, S('teddy', '小熊玩偶', '#c98a55', 120, teddy), S('dino', '小恐龙', '#5bb36a', 300, dino), S('castle', '积木城堡', '#f29bb2', 500, castle)],
  },
];

export const SLOT_MAP: Record<string, Slot> = Object.fromEntries(SLOTS.map((s) => [s.id, s]));

/** 这个位子现在用的款式（没选过 / 选的不存在就用第一个） */
export const styleOf = (slot: Slot, id?: string) => slot.styles.find((s) => s.id === id) ?? slot.styles[0];
