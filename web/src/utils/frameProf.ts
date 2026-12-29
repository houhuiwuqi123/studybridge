/**
 * 每帧计量（架构师 ARCH 5.1，基线 9）：只在开发服务器上用，测试员在云端按 dt=1/60 连跑时开 prof.on。
 * 调用处统一写 `const D = import.meta.env.DEV && prof.on;`，打点 `if (D) m = prof.lap('x', m);`：生产构建整段折掉。
 * 数据放在预先分配的 Float64Array 里，量的时候不 new 东西
 */
const FRAMES = 2048;
/** 套在别的分项里面量的（petSettle 在 checkSettle 里，modelTop / modelSides 在 onFrame 或 petSettle 里）：一帧合计不再加一遍 */
const NESTED = new Set(['petSettle', 'modelTop', 'modelSides', 'knockUpd', 'ballUpd', 'napUpd', 'path', 'kickDirs', 'ballStart', 'petKick', 'kReach', 'kGap', 'kSfx', 'sfx', 'bPick', 'bNear', 'bAlong', 'bWalk', 'kAct', 'kCrack', 'kNext', 'kSeen', 'kMarch', 'tHit', 'tOther', 'tKick', 'seenPrep', 'rects', 'qWhy', 'qAvoid', 'qScene', 'qSave', 'qSpot', 'qNew', 'qWalk', 'kTap', 'kHit', 'kSay', 'kWipe', 'tDown', 'kPocket']);
/** 不算 JS 的：画图、等 GPU */
const NOT_JS = new Set(['render', 'gpuSync']);
// 24 个快满了（超了的分项会被悄悄丢掉）：默认打开前帧耗时第 3 轮加到 48
const SLOTS = 96;

class FrameProf {
  on = false;
  private names: string[] = [];
  private data = new Float64Array(FRAMES * SLOTS);
  private hit = new Uint8Array(FRAMES * SLOTS);
  private frame = 0;
  private counts = new Map<string, number>();
  private vals = new Map<string, number[]>();

  private slot(name: string) {
    let i = this.names.indexOf(name);
    if (i < 0) {
      if (this.names.length >= SLOTS) return -1;
      i = this.names.push(name) - 1;
    }
    return i;
  }

  /** 从 since 到现在算进 name（同一帧里同名的累加），返回现在（下一段的起点） */
  lap(name: string, since: number) {
    const now = performance.now();
    const i = this.slot(name);
    if (i >= 0 && this.frame < FRAMES) {
      const k = this.frame * SLOTS + i;
      this.data[k] += now - since;
      this.hit[k] = 1;
    }
    return now;
  }

  count(name: string) {
    this.counts.set(name, (this.counts.get(name) ?? 0) + 1);
  }

  /** 每帧一个数（draw call、三角形、programs）：只留最后一帧和最大值 */
  val(name: string, v: number) {
    const a = this.vals.get(name);
    if (a) {
      a[0] = v;
      a[1] = Math.max(a[1], v);
      a[2] = Math.min(a[2], v);
    } else this.vals.set(name, [v, v, v]);
  }

  endFrame() {
    if (this.frame < FRAMES) this.frame++;
  }

  reset() {
    this.data.fill(0);
    this.hit.fill(0);
    this.frame = 0;
    this.counts.clear();
    this.vals.clear();
  }

  dump() {
    const n = this.frame;
    const stat = (xs: number[]) => {
      if (!xs.length) return { n: 0, sum: 0, mean: 0, perFrame: 0, p50: 0, p95: 0, max: 0 };
      const s = [...xs].sort((a, b) => a - b);
      const sum = s.reduce((a, b) => a + b, 0);
      const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
      // mean：按记到的帧平均；perFrame：按总帧数摊（偶尔才跑的分项看这个）
      return { n: s.length, sum: +sum.toFixed(3), mean: +(sum / s.length).toFixed(4), perFrame: +(sum / Math.max(1, n)).toFixed(4), p50: +q(0.5).toFixed(4), p95: +q(0.95).toFixed(4), max: +s[s.length - 1].toFixed(4) };
    };
    const items: Record<string, ReturnType<typeof stat>> = {};
    const total: number[] = new Array(n).fill(0);
    this.names.forEach((name, i) => {
      const xs: number[] = [];
      for (let f = 0; f < n; f++) {
        const k = f * SLOTS + i;
        if (!this.hit[k]) continue;
        xs.push(this.data[k]);
        // 一帧 JS 合计不含画图、等 GPU，也不重复加套在里面量的分项
        if (!NOT_JS.has(name) && !NESTED.has(name)) total[f] += this.data[k];
      }
      items[name] = stat(xs);
    });
    const vals: Record<string, { last: number; max: number; min: number }> = {};
    this.vals.forEach((a, k) => (vals[k] = { last: a[0], max: a[1], min: a[2] }));
    return { frames: n, js: stat(total), items, counts: Object.fromEntries(this.counts), vals };
  }
}

// PURE：生产包里没人用它时整个模块摇掉
export const prof = /* @__PURE__ */ new FrameProf();

if (import.meta.env.DEV) (window as unknown as { __prof: FrameProf }).__prof = prof;
