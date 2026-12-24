import { imageCard } from '../../vendor/papercraft/paperkit-3d.js';
import * as P2 from '../../vendor/papercraft/paperkit-2d.js';
import type { Shot } from '../engine';
import type { StageScene } from './types';

/**
 * 用数据写的场景（2026-12-13）：不用写代码，故事课脚本里带着（stage 写成对象），图都是素材库里的纸艺素材（art）。
 *   地纸：一张能平铺的地面纹理图铺满，蒙一层浅色、几块水彩晕染，再撕几块纸（小路、水塘、沙地……）
 *   摆设：素材按地面坐标摆（房子、大树、桌子……），带 id 的能点（找一找）
 *   填充：镜头看得到、又没摆东西的地方，随机撒几样素材（树丛、灌木、花），显得热闹
 *   地点：名字 → 地面坐标；每个地点自动有一个同名镜头，再加一个“全景”
 * 坐标和校园操场一样：故事发生的那一块是 x -14～16、z -14～6（跨页坐标 1200 × 800 对着它），镜头在 +z 那边往远处看。
 */

/** 一张纸艺素材图（素材库里的，故事课脚本的 art 表） */
export interface StageArt {
  /** 图片地址：/media/stage-art/xx/<sha1>.webp */
  url: string;
  name?: string;
  /** 立起来多高（纸偶小明 3.8；树 6～8；灌木 2；花 1.2） */
  h: number;
  /** 两张卡十字插着（树、灌木丛，从哪边看都有样子） */
  cross?: boolean;
}

export interface StageSceneData {
  name: string;
  /** 地面纹理（art 表里的 key，能平铺的图）；tile 一张图铺多大（地面单位，默认 16）；tint 地面颜色 */
  ground: { art?: string; tile?: number; tint?: string; washes?: string[]; patches?: { pts: [number, number][]; color: string }[] };
  /** 地点名 → 地面坐标 [x, z] */
  spots: Record<string, [number, number]>;
  /** 摆设：art 表里的 key；id + name 的能点（找一找、点一点） */
  pieces: { art: string; x: number; z: number; h?: number; yaw?: number; flip?: boolean; id?: string; name?: string; sway?: number }[];
  /** 撒在四周的填充（weight 越大越多） */
  fill?: { art: string; weight?: number; h?: number }[];
  /** 开场镜头（地点名；默认全景） */
  home?: string;
}

export const DATA_AREA = { x0: -14, x1: 16, z0: -14, z1: 6 };
const PANORAMA: Shot = { target: [1.4, 2.2, -4.2], dist: 30, pitch: 47 };
/**
 * 地点镜头看地点后面多远（设计总监 STYLE 13.9，12-25）：原来 1.5，标准摆法的前排脚底落在屏幕 715 px（820 高），
 * 要点的纸片过半压进字幕区（本机 637 课 3374 个目标 1743 个过线）；0.5 整体上提约 67 px，前排脚底 648，
 * 过线 1 个、头顶进 110 线不新增。art-work/lessons/_fit.py 同一个数
 */
const LOOK_BEHIND = 0.5;

/** 数据场景 → 场景（图的 key 就是 art 表的 key，director 按 art 表取图） */
export function dataScene(d: StageSceneData, art: Record<string, StageArt>): StageScene {
  const shots: Record<string, Shot> = { 全景: PANORAMA };
  for (const [name, [x, z]] of Object.entries(d.spots)) shots[name] = { target: [x, 2.2, z - LOOK_BEHIND], dist: 22, pitch: 45 };
  const props: Record<string, string> = {};
  for (const p of d.pieces) if (p.id && p.name) props[p.id] = p.name;
  const used = new Set<string>([...d.pieces.map((p) => p.art), ...(d.fill ?? []).map((f) => f.art)]);
  if (d.ground.art) used.add(d.ground.art);
  const images = [...used].filter((k) => art[k]);
  const sc: StageScene = {
    key: 'data',
    name: d.name,
    desc: d.name,
    dir: '',
    images,
    ground: d.ground.tint ?? '#d9dcb0',
    bounds: { x0: -54, x1: 58, z0: -56, z1: 30 },
    area: DATA_AREA,
    shots,
    home: d.home && shots[d.home] ? d.home : '全景',
    spots: d.spots,
    props,
    heroHeight: 3.8,
    lens: { tint: [1.0, 0.995, 0.99], greenDesat: 0.1, saturation: 1.0, haze: '#cdd2b0', hazeAmount: 0.18, maxBlur: 11, focusBand: 0.46, ramp: 0.34 },
    build(E, img) {
      const rnd = P2.rng(17);
      const keepOut: [number, number, number][] = [];
      const mark = (x: number, z: number, r: number) => keepOut.push([x, z, r]);
      const free = (x: number, z: number, m = 0) => keepOut.every(([hx, hz, r]) => Math.hypot(x - hx, z - hz) > r + m);
      const card = (key: string, h: number, flip = false) => {
        const a = art[key];
        return imageCard(img(key), { height: h, paper: E.paper, cross: !!a?.cross, flipX: flip, contact: 0.18 });
      };
      // 地纸
      const tex = d.ground.art && art[d.ground.art] ? img(d.ground.art) : null;
      E.printGround(({ g, ppu, W, H, washes, torn }) => {
        if (tex) {
          const pat = g.createPattern(tex, 'repeat')!;
          pat.setTransform(new DOMMatrix().scale(((d.ground.tile ?? 16) * ppu) / tex.width));
          g.fillStyle = pat;
          g.fillRect(0, 0, W, H);
          g.fillStyle = 'rgba(240,232,206,0.28)';
          g.fillRect(0, 0, W, H);
        }
        washes(d.ground.washes?.length ? d.ground.washes : ['#c9cf9f', '#e9dcbc', '#d8d6a6']);
        for (const p of d.ground.patches ?? []) if (p.pts.length >= 3) torn(p.pts, p.color, 'rgba(250,240,220,0.6)');
      });
      // 摆设
      for (const p of d.pieces) {
        const a = art[p.art];
        if (!a) continue;
        const h = p.h ?? a.h;
        E.piece(card(p.art, h, p.flip), { id: p.id, pick: !!p.id, height: h, x: p.x, z: p.z, yaw: p.yaw, sway: p.sway ?? (a.cross ? 0.6 : 0.2) });
        mark(p.x, p.z, Math.max(1.4, h * 0.45));
      }
      // 人物站的地方留空
      for (const [x, z] of Object.values(d.spots)) mark(x, z, 1.8);
      // 填充：镜头看得到、空着的地方撒素材
      const fill = (d.fill ?? []).filter((f) => art[f.art]);
      const total = fill.reduce((s, f) => s + (f.weight ?? 1), 0);
      if (total > 0) {
        const cell = (gx: number, gz: number) => P2.rng((Math.imul(Math.round(gx * 10), 73856093) ^ Math.imul(Math.round(gz * 10), 19349663)) >>> 0);
        for (let gz = -46; gz <= 22; gz += 3.4)
          for (let gx = -48; gx <= 52; gx += 3.4) {
            const r = cell(gx, gz);
            const x = gx + (r() - 0.5) * 2.4;
            const z = gz + (r() - 0.5) * 2.4;
            // 故事发生的那一块不撒（留给人物和摆设），四周撒满
            const inArea = x > DATA_AREA.x0 + 1 && x < DATA_AREA.x1 - 1 && z > DATA_AREA.z0 + 1 && z < DATA_AREA.z1 - 1;
            if (inArea || !E.inView(x, z, 0.12, 4) || !free(x, z, 1.4) || r() < 0.35) continue;
            let v = r() * total;
            const f = fill.find((it) => (v -= it.weight ?? 1) < 0) ?? fill[0];
            const h = (f.h ?? art[f.art].h) * (0.8 + r() * 0.4);
            E.piece(card(f.art, h, r() < 0.5), { height: h, x, z, yaw: art[f.art].cross ? 0.42 + (rnd() - 0.5) * 0.3 : 0, sway: 0.5 });
            mark(x, z, Math.max(1.6, h * 0.4));
          }
      }
    },
  };
  return sc;
}
