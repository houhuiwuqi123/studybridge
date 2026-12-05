/**
 * 立体盒子 / 小正方体的一个侧面：底边中点在 (cx, cy)、离书页 z 高，长 L、高 h；
 * rotZ 决定朝向：0 朝近处（前面）、180 朝远处（后面）、90 朝左、-90 朝右
 */
export function sideStyle(cx: number, cy: number, L: number, h: number, rotZ: number, z = 0) {
  return {
    left: `${cx - L / 2}px`,
    top: `${cy - h}px`,
    width: `${L}px`,
    height: `${h}px`,
    transformOrigin: '50% 100%',
    transform: `translateZ(${z}px) rotateZ(${rotZ}deg) rotateX(-90deg)`,
  };
}

/** 顶面：左上角在 (x, y)，离书页 z 高 */
export function topStyle(x: number, y: number, w: number, d: number, z: number) {
  return { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${d}px`, transform: `translateZ(${z}px)` };
}

/** 颜色变亮 / 变暗（-1 ~ 1） */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k)));
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('');
}
