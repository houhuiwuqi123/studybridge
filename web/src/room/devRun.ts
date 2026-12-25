import * as THREE from 'three';
import { prof } from '@/utils/frameProf';
import type { RoomScene } from './RoomScene';

/**
 * 书屋计量连跑（架构师 ARCH 5.1，基线 9）：只在开发服务器上，Room.vue 的 DEV 块动态 import，挂 window.__roomRun。
 * 停掉真实循环 → 按开关连跑 n 帧（dt 固定，默认 1/60）→ 开关全部还原、重启循环 → 返回 prof.dump()。
 * 不关 shadowMap.enabled（那会让所有材质重编）
 */
export type RunOpts = {
  dt?: number;
  /** 画不画图（false：只量 JS） */
  draw?: boolean;
  /** 画完读 1 个像素、等 GPU 画完，记 gpuSync（只当相对数用） */
  sync?: boolean;
  /** 连跑前让助手走过去（院子 / 屋里按助手在哪） */
  walkTo?: { x: number; z: number };
  /** 临时换像素比（降档候选） */
  pr?: number;
  /**
   * 阴影：不写 = 照常（12-25 起按需画，ARCH 5.2）；live = 每帧画（改前的样子，对照用）；frozen 不重画阴影图；1024 阴影图 1024。
   * 每帧真画了几次阴影图看 counts.shadowDraw
   */
  shadow?: 'live' | 'frozen' | 1024;
};

/** RoomScene 里计量要碰的私有字段 */
type Inner = {
  raf: number;
  loop: () => void;
  clock: THREE.Clock;
  last: number;
  sun: THREE.DirectionalLight;
  amb: { setPixelRatio(r: number): void };
};

export function roomRun(scene: RoomScene, n: number, o: RunOpts = {}) {
  const inner = scene as unknown as Inner;
  const r = scene.renderer;
  const dt = o.dt ?? 1 / 60;
  const draw = o.draw ?? true;
  cancelAnimationFrame(inner.raf);
  inner.raf = 0;
  // 开关
  const pr0 = r.getPixelRatio();
  if (o.pr && o.pr !== pr0) {
    r.setPixelRatio(o.pr);
    inner.amb.setPixelRatio(o.pr);
  }
  const mode0 = scene.shadowMode;
  const size0 = inner.sun.shadow.mapSize.clone();
  if (o.shadow === 'frozen') scene.shadowMode = 'frozen';
  else if (o.shadow === 'live') scene.shadowMode = 'every';
  else if (o.shadow === 1024) setShadowSize(inner.sun, 1024);
  if (o.walkTo && scene.pet) {
    const p = scene.pet;
    if (p.inRoom) p.roomWalk([o.walkTo]);
    else p.yardWalk(o.walkTo);
  }
  const gl = r.getContext();
  const px = new Uint8Array(4);
  // 画完读 1 个像素、等 GPU 画完：记在同一帧里（frame 结束前调）
  const sync = () => {
    const m = performance.now();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    prof.lap('gpuSync', m);
  };
  let t = inner.clock.getElapsedTime();
  prof.on = true;
  prof.reset();
  try {
    for (let i = 0; i < n; i++) {
      t += dt;
      scene.frame(t, dt, draw, draw && o.sync ? sync : undefined);
    }
  } finally {
    prof.on = false;
    // 还原
    if (o.pr && o.pr !== pr0) {
      r.setPixelRatio(pr0);
      inner.amb.setPixelRatio(pr0);
    }
    scene.shadowMode = mode0;
    scene.markShadow();
    if (o.shadow === 1024) setShadowSize(inner.sun, size0.x);
    inner.last = inner.clock.getElapsedTime();
    inner.raf = requestAnimationFrame(inner.loop);
  }
  const info = r.info;
  return { ...prof.dump(), memory: { ...info.memory }, programs: info.programs?.length ?? 0, pr: o.pr ?? pr0, shadow: o.shadow ?? 'auto' };
}

/**
 * 逐帧拍小片（测试员 12-26 方案第 1 节）：__roomPause() 停掉真实循环；__roomStep(n, dt) 按固定 dt 往前推 n 帧、每帧都画，
 * 推完仍停着（__roomRun 跑完会自己恢复真实时间，拍不了片）；__roomResume() 回到真实时间
 */
let pausedT: number | null = null;
export function roomPause(scene: RoomScene) {
  const inner = scene as unknown as Inner;
  cancelAnimationFrame(inner.raf);
  inner.raf = 0;
  if (pausedT === null) pausedT = inner.clock.getElapsedTime();
  return pausedT;
}
export function roomStep(scene: RoomScene, n = 1, dt = 1 / 60) {
  if (pausedT === null) roomPause(scene);
  // 只画最后一帧（中间几帧只推动画，不截图也就不用画；云端软件渲染一帧要好几秒，测试 c5-r20 每张 6.9 s）
  for (let i = 0; i < n; i++) {
    pausedT! += dt;
    scene.frame(pausedT!, dt, i === n - 1);
  }
  return pausedT;
}
export function roomResume(scene: RoomScene) {
  const inner = scene as unknown as Inner;
  pausedT = null;
  if (inner.raf) return;
  inner.last = inner.clock.getElapsedTime();
  inner.raf = requestAnimationFrame(inner.loop);
}

function setShadowSize(sun: THREE.DirectionalLight, s: number) {
  if (sun.shadow.mapSize.x === s) return;
  sun.shadow.mapSize.set(s, s);
  sun.shadow.map?.dispose();
  sun.shadow.map = null;
}

/** modelTop / modelSides 不命中一次多贵（清掉缓存调 petFace k 次） */
export function faceCost(scene: RoomScene, k = 50) {
  const pet = scene.pet;
  if (!pet) return null;
  const t0 = performance.now();
  for (let i = 0; i < k; i++) {
    pet.clearMemo();
    scene.petFace();
  }
  return { k, mean: +((performance.now() - t0) / k).toFixed(4) };
}
