import * as THREE from 'three-stage';
import { imageCard, paperMaterial } from '../../vendor/papercraft/paperkit-3d.js';
import * as P2 from '../../vendor/papercraft/paperkit-2d.js';
import type { StageEngine } from '../engine';
import type { StageScene } from './types';

/**
 * 校园操场（2026-12-09，《我是中国人》第一个场景）：红跑道围着草坪，中间铺石小广场上是升旗台和五星红旗，
 * 后面是红屋顶的教学楼，四周樱花树、绿树、灌木、花坛，左边路灯和长椅。
 * 素材：art-work/chatgpt-image（ChatGPT 按 art-work/direction.schoolyard/dir1.png 的画风出的部件图）。
 */
const C = { ground: '#d9dcb0', sand: '#efe2c2', track: '#c8664a', trackDeep: '#a94e38', lane: '#fbf1dc', lawn: '#b5c27e', lawnDeep: '#93a866', stone: '#ddd0b4' };
/** 跑道中线：椭圆 */
const PLAZA = { x: 2, z: -4.5, rx: 15, rz: 8.5 };
const inside = (x: number, z: number) => ((x - PLAZA.x) / PLAZA.rx) ** 2 + ((z - PLAZA.z) / PLAZA.rz) ** 2;
const FLAG: [number, number] = [3.5, -7.8];
const SCHOOL: [number, number] = [-7, -20];

const ellipse = (rx: number, rz: number, n = 96, cx = PLAZA.x, cz = PLAZA.z): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * rx, cz + Math.sin(a) * rz];
  });

export const schoolyard: StageScene = {
  key: 'schoolyard',
  name: '校园操场',
  desc: '小学的操场：红色跑道围着草坪，中间铺石小广场上有升旗台和五星红旗，后面是红屋顶的教学楼，四周有樱花树、绿树、灌木、花坛，左边有路灯和长椅',
  dir: 'schoolyard',
  images: ['ground.jpg', 'tree_blossom.webp', 'tree_green.webp', 'bush.webp', 'flowerbed.webp', 'flagpole.webp', 'flag.webp', 'bench.webp', 'lamp.webp', 'school/front.webp', 'school/side.webp', 'school/roof.webp'],
  ground: C.ground,
  bounds: { x0: -54, x1: 58, z0: -56, z1: 30 },
  area: { x0: -14, x1: 16, z0: -14, z1: 6 },
  shots: {
    全景: { target: [1.4, 2.2, -4.2], dist: 30, pitch: 47 },
    操场: { target: [1.0, 1.8, -1.2], dist: 23, pitch: 45 },
    升旗台: { target: [3.0, 3.0, -6.0], dist: 25, pitch: 41 },
    教学楼: { target: [-3.5, 3.0, -11.5], dist: 31, pitch: 43 },
    长椅: { target: [-5.6, 1.6, -0.8], dist: 22, pitch: 45 },
  },
  home: '全景',
  spots: {
    升旗台前: [3.5, -3.4],
    操场中间: [1.0, 0.8],
    跑道上: [2.0, 4.3],
    长椅旁: [-7.0, 1.8],
    路灯下: [-5.4, -1.0],
    樱花树下: [-8.0, -6.2],
    花坛边: [8.6, -1.6],
    教学楼前: [-7.0, -15.5],
  },
  props: {
    'place.flag': '国旗',
    'place.school': '学校',
    'place.bench': '长椅',
    'place.lamp': '路灯',
    'place.tree': '樱花树',
    'place.flowers': '花坛',
  },
  heroHeight: 3.8,
  lens: { tint: [1.0, 0.995, 0.99], greenDesat: 0.1, saturation: 1.0, haze: '#cdd2b0', hazeAmount: 0.18, maxBlur: 11, focusBand: 0.46, ramp: 0.34 },

  build(E: StageEngine, img) {
    const card = (file: string, height: number, o: Parameters<typeof imageCard>[1] = {}) => imageCard(img(file), { height, paper: E.paper, ...o });
    const rnd = P2.rng(11);
    const keepOut: [number, number, number][] = [];
    const mark = (x: number, z: number, r: number) => keepOut.push([x, z, r]);
    const free = (x: number, z: number, m = 0) => keepOut.every(([hx, hz, r]) => Math.hypot(x - hx, z - hz) > r + m);

    // ---- 地纸：草地纹样铺满、蒙一层浅色，跑道、草坪、铺石小广场、通向教学楼的小路
    const grass = img('ground.jpg');
    E.printGround(({ g, ppu, X, Z, rnd: r, W, H, washes, torn, line }) => {
      const pat = g.createPattern(grass, 'repeat')!;
      pat.setTransform(new DOMMatrix().scale((16 * ppu) / grass.width));
      g.fillStyle = pat;
      g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(240,232,206,0.28)'; // 地面比立着的纸片浅、灰一点
      g.fillRect(0, 0, W, H);
      washes(['#c9cf9f', '#e9dcbc', '#d8d6a6']);
      torn(ellipse(PLAZA.rx + 2.0, PLAZA.rz + 2.0), '#f2e6c6');
      torn(ellipse(PLAZA.rx + 1.5, PLAZA.rz + 1.5), C.track, 'rgba(250,236,214,0.4)');
      torn(ellipse(PLAZA.rx - 1.5, PLAZA.rz - 1.5), C.lawn, 'rgba(250,240,220,0.6)');
      for (const k of [-0.75, 0, 0.75]) {
        const e = ellipse(PLAZA.rx + k, PLAZA.rz + k);
        line(e.concat([e[0]]), 0.09, P2.rgba(C.lane, 0.85));
      }
      for (let i = 0; i < 300; i++) {
        const a = r() * 6.283;
        const k = 1 + (r() - 0.5) * 0.15;
        const x = PLAZA.x + Math.cos(a) * PLAZA.rx * k;
        const z = PLAZA.z + Math.sin(a) * PLAZA.rz * k;
        g.fillStyle = r() < 0.5 ? P2.rgba(C.trackDeep, 0.5) : P2.rgba('#f0b49a', 0.6);
        g.beginPath();
        g.arc(X(x), Z(z), (0.04 + r() * 0.05) * ppu, 0, 7);
        g.fill();
      }
      g.save();
      g.beginPath();
      ellipse(PLAZA.rx - 1.6, PLAZA.rz - 1.6).forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
      g.clip();
      for (let k = -24; k < 24; k += 2.4) {
        g.fillStyle = P2.rgba(C.lawnDeep, 0.25);
        g.fillRect(X(PLAZA.x - 30), Z(PLAZA.z + k), 60 * ppu, 1.2 * ppu);
      }
      g.restore();
      const sq: [number, number][] = [
        [FLAG[0] - 4.2, FLAG[1] - 3],
        [FLAG[0] + 4.2, FLAG[1] - 3],
        [FLAG[0] + 4.2, FLAG[1] + 3],
        [FLAG[0] - 4.2, FLAG[1] + 3],
      ];
      torn(sq, C.stone, 'rgba(255,248,230,0.8)');
      g.strokeStyle = P2.rgba(P2.shade(C.stone, -0.3), 0.55);
      g.lineWidth = 0.06 * ppu;
      for (let x = sq[0][0] + 1.05; x < sq[1][0]; x += 1.05) {
        g.beginPath();
        g.moveTo(X(x), Z(sq[0][1]));
        g.lineTo(X(x), Z(sq[2][1]));
        g.stroke();
      }
      for (let z = sq[0][1] + 1.0; z < sq[2][1]; z += 1.0) {
        g.beginPath();
        g.moveTo(X(sq[0][0]), Z(z));
        g.lineTo(X(sq[1][0]), Z(z));
        g.stroke();
      }
      torn(
        [
          [SCHOOL[0] - 1.6, SCHOOL[1] + 2],
          [SCHOOL[0] + 1.6, SCHOOL[1] + 2],
          [-5.2, -12],
          [FLAG[0] - 4.2, FLAG[1] - 1],
          [FLAG[0] - 4.2, FLAG[1] + 1.4],
          [-8.6, -10.6],
        ],
        P2.rgba(C.sand, 0.95),
      );
    });

    // ---- 升旗台：旗杆一张卡，旗子挂在旗杆上自己的转轴上飘
    {
      const g = new THREE.Group();
      const poleH = 7.8;
      g.add(card('flagpole.webp', poleH, { contact: 0.15 }));
      const fH = 2.2;
      const pivot = new THREE.Group();
      pivot.position.set(0.1, poleH - 0.75 - fH, 0.08);
      g.add(pivot);
      const flag = img('flag.webp');
      const f = card('flag.webp', fH, { back: 'mirror', contact: 0 });
      f.position.x = (fH * flag.naturalWidth) / flag.naturalHeight / 2;
      pivot.add(f);
      E.onStep((t) => {
        pivot.rotation.y = Math.sin(t * 1.7) * 0.18 + Math.sin(t * 3.1) * 0.06;
      });
      E.piece(g, { id: 'place.flag', pick: true, height: poleH, x: FLAG[0], z: FLAG[1], yaw: 0, sway: 0.15 });
      mark(FLAG[0], FLAG[1], 3);
    }
    [
      [-5.8, -2.4],
      [6.0, -2.2],
      [-5.6, 2.8],
      [5.9, 2.6],
    ].forEach(([dx, dz], i) => {
      E.piece(card('flowerbed.webp', 1.5, { flipX: dx > 0 }), { id: i === 3 ? 'place.flowers' : undefined, pick: i === 3, height: 1.5, x: FLAG[0] + dx, z: FLAG[1] + dz });
      mark(FLAG[0] + dx, FLAG[1] + dz, 2.4);
    });

    // ---- 教学楼：正面一张大卡、两面山墙、背面，屋顶两块瓦片板；右边一栋小的
    const school = (width: number) => {
      const g = new THREE.Group();
      const F = img('school/front.webp');
      const S = img('school/side.webp');
      const Rf = img('school/roof.webp');
      const fh = (width * F.naturalHeight) / F.naturalWidth;
      const eave = fh * 0.69;
      const ridge = fh * 0.9;
      const depth = (ridge * S.naturalWidth) / S.naturalHeight;
      const front = card('school/front.webp', fh, { thickness: 0.1, contact: 0.18 });
      front.position.z = depth / 2;
      g.add(front);
      for (const sd of [-1, 1]) {
        const side = card('school/side.webp', ridge, { thickness: 0.1, contact: 0.18, back: 'mirror', flipX: sd < 0 });
        side.position.x = sd * (width / 2 - 0.9);
        side.rotation.y = (sd * Math.PI) / 2;
        g.add(side);
      }
      const back = card('school/side.webp', eave, { thickness: 0.1, back: 'mirror' });
      back.scale.x = (width - 1.8) / ((eave * S.naturalWidth) / S.naturalHeight);
      back.position.z = -depth / 2;
      g.add(back);
      const c = document.createElement('canvas');
      c.width = Rf.naturalWidth;
      c.height = Rf.naturalHeight;
      c.getContext('2d')!.drawImage(Rf, 0, 0);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = paperMaterial({ map: tex, normalMap: E.paper.normalMap, normalScale: 0.4 });
      const run = depth / 2 + 0.3;
      const rise = ridge - eave;
      const len = Math.hypot(run, rise);
      const ang = Math.atan2(rise, run);
      for (const sd of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(width - 1.2, 0.1, len), mat);
        m.position.set(0, (eave + ridge) / 2, (sd * run) / 2);
        m.rotation.x = sd * ang;
        m.castShadow = m.receiveShadow = true;
        g.add(m);
      }
      return { g, height: ridge };
    };
    {
      const s = school(17);
      E.piece(s.g, { id: 'place.school', pick: true, height: s.height, x: SCHOOL[0], z: SCHOOL[1], yaw: 0.1 });
      mark(SCHOOL[0], SCHOOL[1], 10);
    }
    {
      const s = school(11);
      E.piece(s.g, { height: s.height, x: 14, z: -22, yaw: -0.18 });
      mark(14, -22, 7);
    }
    E.piece(card('lamp.webp', 4.2), { id: 'place.lamp', pick: true, height: 4.2, x: -6.6, z: -2.2, yaw: 0.1 });
    mark(-6.6, -2.2, 1.4);
    E.piece(card('bench.webp', 1.9), { id: 'place.bench', pick: true, height: 1.9, x: -8.6, z: 0.4, yaw: 0.25 });
    mark(-8.6, 0.4, 2);
    E.piece(card('bush.webp', 2.0), { height: 2.0, x: 8.4, z: 0.2, yaw: -0.1, sway: 0.5 });
    mark(8.4, 0.2, 1.8);
    E.piece(card('flowerbed.webp', 1.4), { height: 1.4, x: 9.8, z: -3.4, yaw: -0.15 });
    mark(9.8, -3.4, 2.2);
    // 孩子们站的地方留空
    for (const [x, z] of Object.values(schoolyard.spots)) mark(x, z, 1.6);

    // ---- 树：樱花树和绿树，两张卡十字插着，有的左右翻过来，免得看着一模一样
    const tree = (x: number, z: number, kind: string, s = 1, id?: string) => {
      E.piece(card(kind, 7 * s, { cross: true, flipX: rnd() < 0.5 }), { id, pick: !!id, height: 7 * s, x, z, yaw: 0.42 + (rnd() - 0.5) * 0.3, sway: 0.7 });
      mark(x, z, 3.3 * s);
    };
    tree(-8.5, -8.5, 'tree_blossom.webp', 0.85, 'place.tree');
    for (const [x, z, kind, s] of [
      [-12.5, -3.5, 'tree_green.webp', 0.9],
      [-13, 4, 'tree_blossom.webp', 0.85],
      [12, -9.5, 'tree_green.webp', 0.9],
      [14.5, -3, 'tree_blossom.webp', 0.85],
      [15, 5, 'tree_green.webp', 0.9],
      [-1.5, -14.5, 'tree_blossom.webp', 0.8],
      [8.5, -15, 'tree_green.webp', 0.8],
      [-18, -11, 'tree_green.webp', 1],
      [21, -12, 'tree_blossom.webp', 1],
    ] as [number, number, string, number][])
      tree(x, z, kind, s);
    // ---- 跑道外面成团的灌木、花坛、树（只摆在镜头看得到的地方）
    const cell = (gx: number, gz: number) => P2.rng((Math.imul(Math.round(gx * 10), 73856093) ^ Math.imul(Math.round(gz * 10), 19349663)) >>> 0);
    for (let gz = -46; gz <= 22; gz += 3.4)
      for (let gx = -48; gx <= 52; gx += 3.4) {
        const r = cell(gx, gz);
        const x = gx + (r() - 0.5) * 2.4;
        const z = gz + (r() - 0.5) * 2.4;
        if (!E.inView(x, z, 0.12, 4) || inside(x, z) < 1.35 || !free(x, z, 1.4)) continue;
        const v = r();
        if (v < 0.22) tree(x, z, r() < 0.5 ? 'tree_green.webp' : 'tree_blossom.webp', 0.8 + r() * 0.3);
        else if (v < 0.7) {
          const s = 0.8 + r() * 0.5;
          E.piece(card('bush.webp', 2.2 * s, { flipX: r() < 0.5 }), { height: 2.2 * s, x, z, sway: 0.5 });
          mark(x, z, 1.8 * s);
        } else if (v < 0.9) {
          E.piece(card('flowerbed.webp', 1.4, { flipX: r() < 0.5 }), { height: 1.4, x, z });
          mark(x, z, 2.2);
        }
      }
    // ---- 画面下边几样放大、虚化的前景：显得是微缩模型
    for (const [sx, dz, s, kind] of [
      [-1.0, 4.5, 1.6, 'tree_blossom.webp'],
      [-0.42, 6.0, 1.7, 'bush.webp'],
      [1.02, 6.2, 1.7, 'tree_green.webp'],
      [0.38, 7.5, 1.5, 'flowerbed.webp'],
    ] as [number, number, number, string][]) {
      const p = E.groundAt(sx * 0.72, -1); // 按 iPad 横屏 4:3 的画面边（16:9 的边在 4:3 外面）
      if (!p) continue;
      const tall = kind.startsWith('tree');
      const h = (tall ? 7 : kind.startsWith('bush') ? 2.2 : 1.4) * s;
      E.piece(card(kind, h, { cross: tall }), { height: h, x: p.x, z: p.z + dz, yaw: tall ? 0.4 : 0, sway: 0.5 });
    }
  },
};
