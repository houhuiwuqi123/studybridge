import type { Bounds, Shot, StageEngine } from '../engine';

/**
 * 一个 3D 场景（2026-12-09）：素材图 + 地纸怎么画、东西摆在哪 + 地点表 + 镜头。
 * 素材放在 public/stage/<dir>/（ChatGPT 出图 → art-work 里切好的部件，webp）。
 *
 * 脚本的坐标：故事脚本还是写 1200 × 800 的“跨页坐标”（和图画书一样），area 是它对应的那一块地面
 * （x 0～1200 → area.x0～x1，y 0～800 → area.z0～z1，y 越大越近）。
 * 大模型不用算坐标：写地点名字（spots），程序换成坐标；镜头也用名字（shots）。
 */
export interface StageScene {
  key: string;
  /** 中文名（给大模型挑场景用） */
  name: string;
  /** 一句话描述这里有什么（给大模型看） */
  desc: string;
  dir: string;
  /** 用到的图（相对 dir，带扩展名） */
  images: string[];
  ground: string;
  bounds: Bounds;
  area: Bounds;
  shots: Record<string, Shot>;
  /** 开场镜头 */
  home: string;
  /** 地点名 → 地面坐标 [x, z] */
  spots: Record<string, [number, number]>;
  /** 场景里本来就有、能点的东西（找一找、点一点用）：id → 名字 */
  props: Record<string, string>;
  light?: Record<string, unknown>;
  lens?: Record<string, unknown>;
  heroHeight?: number;
  /** 摆场景：地纸、房子、树、道具（能点的道具用 props 里的 id） */
  build(engine: StageEngine, img: (file: string) => HTMLImageElement): void;
}

/** 地面坐标 → 跨页坐标 */
export function toSpread(sc: StageScene, x: number, z: number): [number, number] {
  const a = sc.area;
  return [Math.round(((x - a.x0) / (a.x1 - a.x0)) * 1200), Math.round(((z - a.z0) / (a.z1 - a.z0)) * 800)];
}
/** 跨页坐标 → 地面坐标 */
export function toWorld(sc: StageScene, p: [number, number]): [number, number] {
  const a = sc.area;
  return [a.x0 + (p[0] / 1200) * (a.x1 - a.x0), a.z0 + (p[1] / 800) * (a.z1 - a.z0)];
}
/** 地点名 → 跨页坐标（dx / dz：在那个地点旁边挪一点，几个人站一排） */
export function spot(sc: StageScene, name: string, dx = 0, dz = 0): [number, number] {
  const s = sc.spots[name];
  if (!s) throw new Error(`场景 ${sc.key} 没有地点「${name}」`);
  return toSpread(sc, s[0] + dx, s[1] + dz);
}
