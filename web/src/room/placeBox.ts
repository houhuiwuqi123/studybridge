/**
 * 气泡、提示条放哪（设计总监 2026-12-22 插画猫头鹰放进书屋第 1 轮，STYLE 13.8）：
 * 一串候选位置按顺序试，第一个“合格”的就用。合格 = 离屏幕边 ≥ 16 px、不碰任何挡板（名字牌外扩 16、右上按钮外扩 12、助手的脸……）。
 * 贴着目标某一边放时带尖角，尖角指着目标；框可以沿那条边滑，尖角跟着滑，离框的圆角 ≥ 28 px。
 */
export type Rect = { l: number; t: number; r: number; b: number };
export type Side = 'above' | 'below' | 'left' | 'right';
export interface Tail {
  side: Side;
  /** 尖角根部中点在框的哪条边上的位置（px，从框的左边 / 上边量） */
  at: number;
  /** 尖角尖（页面坐标） */
  tip: [number, number];
}
export interface Cand {
  key: string;
  rect: Rect;
  tail: Tail | null;
}

export const grow = (q: Rect, m: number): Rect => ({ l: q.l - m, t: q.t - m, r: q.r + m, b: q.b + m });
export const overlaps = (a: Rect, b: Rect) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
export const rectOf = (e: Element): Rect => {
  const r = e.getBoundingClientRect();
  return { l: r.left, t: r.top, r: r.right, b: r.bottom };
};

/** 合格：在屏幕里（离边 ≥ edge，底边再让出 safe）、不碰任何挡板 */
export function fits(r: Rect, blocks: Rect[], edge = 16, safe = 0) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  if (r.l < edge || r.t < edge || r.r > W - edge || r.b > H - edge - safe) return false;
  return !blocks.some((q) => overlaps(r, q));
}

/** 尖角离框圆角至少多远 */
const CORNER = 28;
/** 框沿边滑的几档（占能滑的最大距离的比例），先试不滑的 */
export const SLIDES = [0, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75, -1, 1];

/**
 * 贴着目标的一边放一个 w × h 的框：尖角尖离目标 gap，尖角长 len；slides 是沿边滑的几档。
 * 目标是一个点时传一个零大小的 Rect
 */
export function around(target: Rect, side: Side, w: number, h: number, gap: number, len: number, slides: number[], key: string, corner = CORNER): Cand[] {
  const cx = (target.l + target.r) / 2;
  const cy = (target.t + target.b) / 2;
  const vertical = side === 'above' || side === 'below';
  const room = Math.max(0, (vertical ? w : h) / 2 - corner);
  return slides.map((s) => {
    const off = s * room;
    let rect: Rect;
    let tip: [number, number];
    if (side === 'above' || side === 'below') {
      const tipY = side === 'above' ? target.t - gap : target.b + gap;
      const l = cx - w / 2 + off;
      const t = side === 'above' ? tipY - len - h : tipY + len;
      rect = { l, t, r: l + w, b: t + h };
      tip = [cx, tipY];
      return { key: `${key}:${s}`, rect, tail: { side, at: cx - l, tip } };
    }
    const tipX = side === 'left' ? target.l - gap : target.r + gap;
    const t = cy - h / 2 + off;
    const l = side === 'left' ? tipX - len - w : tipX + len;
    rect = { l, t, r: l + w, b: t + h };
    tip = [tipX, cy];
    return { key: `${key}:${s}`, rect, tail: { side, at: cy - t, tip } };
  });
}

/** 尖角的 SVG 多边形（相对框左上角）：根部宽 16，尖到 tip */
export function tailPoints(rect: Rect, tail: Tail) {
  const w = rect.r - rect.l;
  const h = rect.b - rect.t;
  const tx = tail.tip[0] - rect.l;
  const ty = tail.tip[1] - rect.t;
  const a = tail.at;
  // 根部往框里伸 2 px，和框之间不留缝
  const base =
    tail.side === 'above'
      ? [[a - 8, h - 2], [a + 8, h - 2]]
      : tail.side === 'below'
        ? [[a - 8, 2], [a + 8, 2]]
        : tail.side === 'left'
          ? [[w - 2, a - 8], [w - 2, a + 8]]
          : [[2, a - 8], [2, a + 8]];
  return [...base, [tx, ty]].map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

/**
 * 不来回跳：现在的位置还合格就不换；不合格持续 300 ms 才换，换的时候 200 ms 滑过去
 */
export class Placer {
  key = '';
  private badSince = 0;
  private from: Rect | null = null;
  private fromT = 0;
  private last: Rect | null = null;
  reset() {
    this.key = '';
    this.badSince = 0;
    this.from = null;
    this.last = null;
  }
  /** cands 按优先顺序；ok 判断合格；fallback 是都不合格时用的 key。返回这一帧用的候选和画的位置（滑动中是中间位置） */
  pick(cands: Cand[], ok: (c: Cand) => boolean, fallback: string) {
    const now = performance.now();
    const cur = this.key ? cands.find((c) => c.key === this.key) : undefined;
    let pick: Cand | undefined;
    if (cur && ok(cur)) {
      this.badSince = 0;
      pick = cur;
    } else if (cur && (this.badSince ||= now) && now - this.badSince < 300) pick = cur;
    else {
      pick = cands.find(ok) ?? cands.find((c) => c.key === fallback) ?? cands[cands.length - 1];
      if (this.key && pick && pick.key !== this.key && this.last) {
        this.from = this.last;
        this.fromT = now;
      }
      this.key = pick?.key ?? '';
      this.badSince = 0;
    }
    if (!pick) return null;
    let rect = pick.rect;
    if (this.from) {
      const k = Math.min(1, (now - this.fromT) / 200);
      const e = k * (2 - k);
      const f = this.from;
      const dx = (f.l - rect.l) * (1 - e);
      const dy = (f.t - rect.t) * (1 - e);
      rect = { l: rect.l + dx, t: rect.t + dy, r: rect.r + dx, b: rect.b + dy };
      if (k >= 1) this.from = null;
    }
    this.last = rect;
    return { cand: pick, rect };
  }
}
