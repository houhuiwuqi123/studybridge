import { prof } from '@/utils/frameProf';
/**
 * 自己玩皮球（新主线第 2 块 ②，试玩开关后面）。
 *   玩法：产品 art-work/product/helper-play-1226.md 第三节；分镜：设计总监 art-work/review/helper-look-1226.md 3.2。
 * 时间跟场景时钟走（RoomScene 每帧调 update）。助手踢的球不记位置（PRODUCT 12-22：尊重孩子摆的位置），孩子踢的照旧记。
 *
 * 流程：发现球 0.6 → 走到球后面（踢出去朝空地，不朝镜头、不朝家具）→ 转向要踢的方向 → 预备 0.3 → 踢 0.4（0.12 碰球）
 *       → 看球滚 1～4 s → 再追着踢 1～2 次 → 走过去用脚停住球、“踢累啦，歇一歇～”、欢呼
 * 传球：助手在玩、或玩完 10 s 内孩子踢球 → “传给我！”，追到球往镜头这边踢回去；第 3 次、第 5 次各说一句，最多 5 次
 */

export type BallLine = 'tired' | 'pass' | 'pass3' | 'pass5' | 'stuck' | 'back' | 'mine' | 'ouch';
type P = { x: number; z: number };
export type BallHost = {
  pet: {
    setGag(k: string): void;
    setGagFace(a: number | null): void;
    setKickReach(r: { reach: number; aim: number } | null): void;
    /** 演的那一段要它朝的方向已经转到了 */
    gagFaced: boolean;
    /** 两只脚都着地（不在迈小步） */
    feetDown(): boolean;
    /** 踢的那只脚还伸出去多远 */
    kickOut(): number;
    stopWalk(hard?: boolean): void;
    /** 被球撞上缩一下（整只往后让 + 压扁 + 挤眼 + 耳朵抖，共 0.36 s） */
    flinch(): void;
    readonly settled: boolean;
    readonly held: boolean;
    readonly flying: boolean;
    readonly following: boolean;
    readonly inRoom: boolean;
    where(): P;
    roomWalk(route: P[], then?: () => void): boolean;
  } | null;
  /** 球现在在哪（滚着也算）；没有球 null */
  ball(): P | null;
  rolling(): boolean;
  /** 球现在滚多快（停着 0） */
  rollSpeed(): number;
  /** 滚着的球的速度（没滚 null） */
  ballVel(): P | null;
  /** 接球：从现在起 T 秒里匀减速停下（不瞬停） */
  brake(T: number): void;
  /** 球滚着的话估计停在哪（没滚就是现在的地方） */
  ballStop(): P | null;
  /** 朝镜头的水平方向（单位向量） */
  camDir(): P;
  /** 沿 (dx, dz) 踢，脚要往前伸多少才碰到球（毛绒内部单位）；量不了 null */
  /** up：脚抬起多少（姿势里的 kickUp），按那个高度球的横截面算 */
  kickReach(dx: number, dz: number, up?: number, cap?: number): { reach: number; aim: number } | null;
  /** 脚底把球往回拉：球顺着 (dx, dz) 贴地滚 dist（不弹） */
  pull(dx: number, dz: number, dist: number): void;
  /** 球从 from 顺着 (dx, dz) 能滚多远（不出屋、不碰家具、不进家具和墙的窄缝） */
  rollFree(from: P, dx: number, dz: number): number;
  /** 助手踢一脚（不记位置） */
  /** push：起滚前先把球往前挪这么多（脚这一帧已经碰进球里了，挪到正好贴着脚） */
  kick(dx: number, dz: number, v: number, push?: number): void;
  /** 球现在的地方往 (dx, dz) 踢，贴着家具 / 墙时该往哪出去（和孩子点球一样按 kickOut）：k 留几成速度，0 = 哪儿都出不去 */
  outDir(dx: number, dz: number): { dx: number; dz: number; k: number } | null;
  /** 拉球时球跟着脚走（不滚） */
  placeBall(x: number, z: number): void;
  /** 踢的那只脚的网格离球面多远（负 = 伸进去了）；插画助手 / 量不到 null */
  footGap(): number | null;
  /** 能不能站到 to、从助手现在的地方（或 from）直着走得过去 */
  spotOk(to: P, from?: P): boolean;
  /** 走到站位的路线：直着走得过去就是 [to]，站位在球另一边就先绕到球旁边；走不过去 null */
  /** ballAt：按球在那里算（往前查下一脚时球还没滚到） */
  spotRoute(to: P, from?: P, ballAt?: P): P[] | null;
  /** 只看站得下（不看从哪走过去、不看球现在在哪）：往前查下一脚用 */
  standOk(to: P): boolean;
  /** 离球远时先溜达到的靠近点 p 合不合格（平常溜达走得到、停得下、不挡球） */
  nearOk(p: P): boolean;
  /** 从球那里往哪些方向踢出去有空地（好的在前，单位向量 + 空出来多远） */
  /** self 自己玩（横着踢）；pass 传回孩子那边（朝镜头 ≤ 78°）；any 哪边都行（传球时球贴墙，先拨出来），按朝镜头排 */
  kickDirs(from: P, mode: 'self' | 'pass' | 'any', look?: boolean): { dx: number; dz: number; free: number }[];
  /** kickDirs 给的一个方向踢出去停的地方屏幕上看不看得见（look = false 拿到的方向，过了别的条件再单个看：省射线） */
  kickSeen(from: P, d: { dx: number; dz: number; free: number }, mode: 'self' | 'pass' | 'any'): boolean;
  /** 助手身高（世界单位） */
  height(): number;
  /** 球在屏幕上的点（孩子点到它算踢球，不算点别的） */
  ballPage(): [number, number] | null;
};
export type BallOpts = {
  say: (line: BallLine) => void;
  sfx: (name: 'thump') => void;
  /** 从“发现”那一下起才算玩了一次（扣次数、算间隔）；离球远先溜达过去、途中被打断就不调 */
  began: () => void;
  done: (how: 'self' | 'pass' | 'other' | 'lost') => void;
};

/** 助手踢出去的球一共滚多远 = 起脚速度 × ROLL_K：先离地 0.13 s（空中阻力 0.3），落地后按 1.6 减速（测试员皮球第 8 轮：按 1/1.6 算，实际多滚 0.23～0.36） */
// 第 9 轮按公式 0.733 又少滚 6～7%（落地那下弹、慢到 0.12 就停）：按实测收到 0.685
export const ROLL_K = 0.685;
/** 拉球：脚抬起多少（姿势 kickUp）、球往回滚多远（产品 12-27：0.6～0.8） */
const PULL_UP = 1.0;
const PULL_DIST = 0.7;
/** 拉球：脚底踩着球拖 0.3 s、拖 0.25，再松脚让球自己滚完剩下的（测试员皮球第 14 轮：球自己滚走、脚拉到一半就离开球 0.22） */
const PULL_DRAG = 0.25;
const THREE_SMOOTH = (u: number) => {
  const x = Math.max(0, Math.min(1, u));
  return x * x * (3 - 2 * x);
};
const PULL_DRAG_T = 0.3;
/**
 * 时长口径（产品 helper-play-1226 第三节“12-26 时长口径”）：
 *   走过去（发现 → 第一脚预备）≤ 4 s：路线 > 3.3 单位这次不玩（不扣次数、不算间隔）；
 *   玩（第一脚预备 → 欢呼完）8～12 s，到 12 s 马上收；只踢 2 脚；看球最多 2.5 s、慢到起脚速度 3 成就追；
 *   第一脚预备 6 s 后不踢第二脚；停球最多走 2 s（约 2.2 单位），远了就原地转过去说。传球那段不算
 */
// 走过去 4 s 里还有发现 0.6、转向约 0.55，走路实测 1.0～1.22 单位/s（测试员皮球第 2、4 轮）→ 最多 2.8。
// 站的地方要直着走得过去（spotOk 里 roomPath），所以直线距离就是路线长度
const WALK_MAX = 2.8;
const SELF_KICKS = 1;
const PLAY_MAX = 12;
const SECOND_BY = 6;
// 看球最多 1.5 s，还有脚就走过去（设计总监皮球第 1 轮）
const WATCH_MAX = 1.5;
/** 第二脚绕球：走路不超过 2 s（按 1.5 / s 约 2.6）、路程不超过直线 1.6 倍（设计总监皮球第 1 轮：绕 4.3～4.6 s 太久） */
/** 第二脚走过去的路程上限：只限时 ≤ 2.5 s，按屋里巡航 1.5 / s 加起步停步约 0.45 s 折成路程（设计总监 12-27：取消 2.6） */
const ROUTE_MAX = 3.0;

export class BallPlay {
  private opts: BallOpts | null = null;
  private state:
    | ''
    | 'approach'
    | 'pause'
    | 'notice'
    | 'go'
    | 'face'
    | 'ready'
    | 'kick'
    | 'watch'
    | 'waitChild'
    | 'trapGo'
    | 'trap'
    | 'yay'
    | 'pullGo'
    | 'pullFace'
    | 'pull'
    | 'stuck'
    | 'catchUp'
    | 'catchBrake'
    | 'caught'
    | 'flinch'
    | 'bumpStep'
    | 'backoff'
    | 'kickBack' = '';
  /** 两只脚一起着地了多久（站稳 ≥ 0.10 s 才预备：设计总监皮球第 1 轮） */
  private downT = 0;
  /** 上一帧脚离球多远：按这一帧走了多少估下一帧，下一帧就会碰进去的话这一帧就算碰到（测试员皮球第 14 轮：一帧走 0.1，判到时已伸进 0.06～0.09） */
  private prevGap = Infinity;
  /** 拉球：踩上球以后拖了多久、从哪拖 */
  private dragT = -1;
  private dragFrom = { x: 0, z: 0 };
  /** 离球远时溜达到靠近点挑的那个方向：停 1 s 后先试它（测试员皮球第 14 轮：随机抖出别的方向，站位都超了，一脚没踢就走了） */
  private nearDir: { dx: number; dz: number; free: number } | null = null;
  /** 拉球往哪拉；pulled 这一下已经让球动了 */
  private pullDir = { dx: 1, dz: 0 };
  private pulled = false;
  private t = 0;
  private total = 0;
  private kicks = 0;
  /** 自己玩踢几脚：项目经理 12-27 按 C 缩范围（皮球第 18 轮两段还是只能踢 1 脚）——一脚 + 追过去 + 用脚停住，5～8 s */
  private maxKicks = SELF_KICKS;
  /** 测试看的：上一次挑方向时每个候选为什么不行（far 太远 / stand 站不下 / route 走不过去 / len 绕太远） */
  private diag: string[] = [];
  private pass = false;
  private passes = 0;
  private dir = { dx: 1, dz: 0, free: 3 };
  private kicked = false;
  /** 这一脚踢多远（挑方向时定） */
  private dist = 1;
  /** 这一脚是传球前先把贴墙的球拨出来（不算传球）；nudged 孩子这次踢过来已经拨过 */
  private nudge = false;
  /** 挑站位时按的球停点；replanned 球停了以后按实际停点重挑过 */
  private aimBall: P | null = null;
  private replanned = false;
  private nudged = false;
  /** 这次孩子踢过来以后退开过一步（离球太近、哪个站位都走不过去时先退开再找：测试员方案 C 第 11 轮） */
  private backed = false;
  /** 球卡住、助手就在旁边（≤ 0.9）：自己把球踢到空地过一次，孩子再踢以前不再踢（产品 12-28） */
  private selfOut = false;
  /** 孩子上一次点球时球在哪：卡住时看孩子点了球动没动（没动 < 0.1 才说“球卡住啦”：产品 12-28） */
  private tapAt: P | null = null;
  private stuckSaid = -1e9;
  private backSaid = -1e9;
  /** 接住 / 缩一下以后要踢回去的那一脚：出脚碰到球那一帧才踢（球先不动） */
  private backKick: { dx: number; dz: number; v: number } | null = null;
  /** 缩一下后往球迈的那一小步走到了 */
  private stepDone = false;
  /** 这一脚的踢姿势从头开始了（两只脚都落地以后） */
  private kickArmed = false;
  /** 迈到球后面以后那一脚（方向、速度） */
  private stepKick: { dx: number; dz: number; v: number } | null = null;
  /** 玩完的时间（场景时钟）：10 s 内孩子踢球还能接着传 */
  private doneAt = -1e9;
  private clock = 0;
  /** 第一脚预备开始的时间（场景时钟）；-1 还没开始玩 */
  private playT0 = -1;
  /** 这一脚踢出去时球的速度（慢到 3 成就追） */
  private kickV = 0;
  /** 出发去球那里时球的速度（走着时球变快了 = 又被踢了） */
  private goV = 0;
  private lastOpts: BallOpts | null = null;
  private onDown = (e: PointerEvent) => this.pointer(e);

  constructor(private host: BallHost) {}

  get active() {
    return this.state !== '';
  }
  /** 传球时等球过来：孩子踢的球滚到助手身边算接住 */
  get catching() {
    return this.pass && (this.state === 'watch' || this.state === 'waitChild' || this.state === 'stuck' || this.state === 'catchUp' || this.state === 'catchBrake');
  }

  start(opts: BallOpts) {
    const pet = this.host.pet;
    if (this.state || !this.host.ball() || !pet?.inRoom) {
      // 测试看的：开始不了记为什么（测试员 kickOut 第 2 轮：playBall ok:false、why 空；连着一样的只记一次）
      const why = `nostart:${this.state ? 'busy-' + this.state : !this.host.ball() ? 'noball' : 'pet'}`;
      if (this.diag[this.diag.length - 1] !== why) this.note(why);
      return false;
    }
    // 离球远（走到球后面 > 4 s）：先像平常溜达一样走到球附近的靠近点，停 1 s 再“发现”（产品 12-26 离球远怎么办）；
    // 找不到靠近点就这次不玩：返回 false，不扣次数、不算间隔
    this.nearDir = null;
    this.kicks = 0;
    // 测试看的（开发服务器 prof.on）：开始那一下各步多久（测试员帧耗时第 3 轮：离球远开始 ballStart 本身 4～13 ms）
    const PD = import.meta.env.DEV && prof.on;
    let m0 = PD ? performance.now() : 0;
    const near = !!this.pick(WALK_MAX);
    if (PD) m0 = prof.lap('bPick', m0);
    const P = near ? null : this.nearPoint();
    if (PD) m0 = prof.lap('bNear', m0);
    // 靠近点找不到（球在家具后面，直着走不过去）：顺着去站位的那条路走一段（测试员方案 C 第 7 轮：够得着却不玩、也不说为什么）
    const R = near ? null : P ? [P] : this.alongRoute();
    if (PD) m0 = prof.lap('bAlong', m0);
    if (!near && !R) {
      const b = this.host.ball()!;
      if (import.meta.env.DEV) this.note(`nostart@${b.x.toFixed(2)},${b.z.toFixed(2)}`);
      return false;
    }
    this.opts = opts;
    this.lastOpts = opts;
    this.pass = false;
    this.passes = 0;
    this.kicks = 0;
    this.maxKicks = SELF_KICKS;
    this.total = 0;
    this.playT0 = -1;
    if (R) {
      this.begin('approach');
      const w = pet.roomWalk(R, () => this.state === 'approach' && this.begin('pause'));
      if (PD) prof.lap('bWalk', m0);
      if (!w) {
        this.state = '';
        this.opts = null;
        return false;
      }
    } else this.notice();
    window.addEventListener('pointerdown', this.onDown, true);
    return true;
  }
  /** “发现”球：从这一下起算玩了一次 */
  private notice() {
    this.opts?.began();
    this.begin('notice', 'ball-notice');
  }
  /** 离球远时先溜达到的靠近点：到某个踢球站位直线 ≤ 2.5、直着走过去不碰家具不挨着球；挑离助手最近的 */
  private nearPoint(): P | null {
    const pet = this.host.pet!;
    const ball = this.host.ball()!;
    const p = pet.where();
    const back = this.standBack();
    let best: P | null = null;
    let bd = Infinity;
    for (const d of this.host.kickDirs(ball, 'self')) {
      const S = { x: ball.x - d.dx * back, z: ball.z - d.dz * back };
      const a0 = Math.atan2(p.x - S.x, p.z - S.z);
      for (const r of [2.3, 1.8, 1.3])
        for (const da of [0, 0.5, -0.5, 1, -1]) {
          const Q = { x: S.x + Math.sin(a0 + da) * r, z: S.z + Math.cos(a0 + da) * r };
          const dist = Math.hypot(Q.x - p.x, Q.z - p.z);
          if (dist >= bd || !this.host.nearOk(Q) || !this.host.spotOk(S, Q)) continue;
          best = Q;
          bd = dist;
          this.nearDir = d;
        }
    }
    return best;
  }
  /** 顺着走到某个踢球站位的路走，停在离站位 ≤ 1.3 的地方（到了再“发现”，pick(WALK_MAX) 从那里查得过） */
  private alongRoute(): P[] | null {
    const p = this.host.pet!.where();
    const ball = this.host.ball()!;
    const back = this.standBack();
    for (const d of this.host.kickDirs(ball, 'self')) {
      const S = { x: ball.x - d.dx * back, z: ball.z - d.dz * back };
      if (!this.host.standOk(S)) continue;
      const route = this.host.spotRoute(S);
      if (!route) continue;
      const A = route.length > 1 ? route[route.length - 2] : p;
      const L = Math.hypot(S.x - A.x, S.z - A.z);
      const k = L > 1.3 ? (L - 1.3) / L : 0;
      const Q = { x: A.x + (S.x - A.x) * k, z: A.z + (S.z - A.z) * k };
      if (Math.hypot(Q.x - p.x, Q.z - p.z) < 0.05) continue;
      this.nearDir = d;
      return [...route.slice(0, -1), Q];
    }
    return null;
  }
  /**
   * 球停在 at、助手从 from 过去能不能自己玩：有一个方向空地够滚、球后面站得下、走得到（和 pick 真踢时一样查）。
   * 进屋挪球、玩球前查原因都用这一套，都看屏幕挡没挡；进屋要 min = 2 个方向（方向每次随机偏 ±0.1，留余量）（测试员方案 C 第 7 轮：按缝宽判，对不上真卡球的兜）
   */
  reach(at: P, from: P, min = 1) {
    const back = this.standBack();
    let n = 0;
    for (const d of this.host.kickDirs(at, 'self')) {
      const to = { x: at.x - d.dx * back, z: at.z - d.dz * back };
      if (this.host.standOk(to) && this.host.spotRoute(to, from, at) && ++n >= min) return true;
    }
    return false;
  }
  /** 踢球站位离球心多远：0.35 H 再往外 0.05（设计总监 15.3 final-c：侧着走到站位、原地转向球时近的那只脚扫进球 0.108，线 −0.08） */
  private standBack() {
    return this.host.height() * 0.35 + 0.05;
  }
  /** 测试看的：diag 记一笔 */
  note(s: string) {
    // 测试看的诊断只在开发服务器上记（定号清单第 6 项：诊断字符串不进生产包；调用处也都包了 DEV，模板字符串一起去掉）
    if (!import.meta.env.DEV) return;
    this.diag = [...this.diag.slice(-40), s];
  }
  /** 测试看的：现在在哪个状态、传不传球、等不等接球、玩完几秒（孩子点球前后记一笔） */
  probe() {
    return `${this.state || '-'}${this.pass ? '/pass' : ''}${this.catching ? '/catch' : ''}/done${(this.clock - this.doneAt).toFixed(1)}`;
  }

  /**
   * 孩子踢了球（RoomScene.kick 调）：在玩或刚玩完 10 s 内 → 传球。
   * idle：没在玩、也不在刚玩完的 10 s 里时，用这份开始传球（孩子把球正冲着闲着的助手点：产品 12-29 定 A）；quiet：不说“传给我！”
   */
  childKick(idle: BallOpts | null = null, quiet = false) {
    // 溜达过去的路上孩子点了球：当普通溜达，不玩（产品 12-26）
    if (this.state === 'approach' || this.state === 'pause') return this.end('other');
    if (!this.state) {
      const recent = this.clock - this.doneAt <= 10 && this.lastOpts;
      const o = recent ? this.lastOpts : idle;
      if (!o || !this.host.pet?.inRoom) return;
      this.opts = o;
      this.lastOpts = o;
      this.passes = 0;
      this.total = 0;
      window.addEventListener('pointerdown', this.onDown, true);
      // 闲着时被邀来传球：从这一下起算玩了一次（扣次数、算间隔）
      if (!recent) o.began();
    }
    if (!quiet && (!this.pass || this.passes === 0)) this.opts?.say('pass');
    this.pass = true;
    this.kicks = 0;
    this.nudged = false;
    this.backed = false;
    this.selfOut = false;
    this.nudge = false;
    this.tapAt = this.host.ball();
    this.begin('watch', 'ball-watch');
  }

  /**
   * 孩子把助手脚边的球正冲着它点（RoomScene.kick 已经把球反过来、留 0.6 速度）：当它接住踢回来——低头小踢一下 0.3 s，算一次传球，
   * “接到啦，还给你～”20 s 内最多一次（产品 12-28）。
   * 没在玩（玩完超过 10 s）时：给了 idle 就照样接住踢回、顺势开始传球，passes 从 1 算（产品 12-29 定 A）；没给（助手在演别的）就只是球从它脚上弹回来。
   * 返回这一下有没有当接住
   */
  kickBack(idle: BallOpts | null = null, out: { dx: number; dz: number; v: number } | null = null) {
    this.childKick(idle, true);
    if (this.state !== 'watch' || !this.pass) return false;
    this.kicks++;
    this.backKick = out;
    this.begin('kickBack', 'ball-kick');
    const said = this.countPass();
    if (!said && this.clock - this.backSaid > 20) {
      this.backSaid = this.clock;
      this.opts?.say('back');
    }
    if (import.meta.env.DEV) this.note('kickback');
    return true;
  }

  /**
   * 孩子踢的球撞上正在走、还没站好接球的助手（RoomScene.stepRoll 调，球已经弹开或停在脚边）：当帧停步、缩一下 0.3 s，
   * 再去把球停住传回，传回那一脚照常算一次传球（产品 PRODUCT 189 行）。没在玩时给了 idle 就顺势开始传球（产品 12-29 定 A）。
   * 返回这一下有没有接（没接就照老样子当撞墙弹回）
   */
  bumpWalk(idle: BallOpts | null = null) {
    if (!this.state) this.childKick(idle, true);
    if (!this.state || !this.pass) return false;
    this.host.pet?.stopWalk(true);
    this.kicks = 0;
    this.stepDone = false;
    this.begin('flinch');
    this.host.pet?.flinch();
    if (import.meta.env.DEV) this.note('bumpwalk');
    return true;
  }

  /**
   * 缩一下以后原地传回的方向：传球方向里空地够（≥ 1.2）、在脚这一侧往外（离“助手→球”±75° 以内，脚够得着）、停的地方看得见；
   * 按 kickDirs 的传球排序取第一个。远近和平时传回一样（distFor）
   */
  /** 缩一下后原地传回：挑得到方向就出脚（算一次传球），挑不到返回 false */
  private quickBack(ball: P, w: P) {
    const o = this.quickPass(ball, w);
    if (!o) return false;
    this.backKick = o;
    this.kicks++;
    this.countPass();
    this.begin('kickBack', 'ball-kick');
    if (import.meta.env.DEV) this.note(`bumpback>${o.dx.toFixed(2)},${o.dz.toFixed(2)}`);
    return true;
  }
  /**
   * 缩一下后迈一小步的站位：球后面离球 0.8，正对一个能传的方向（空地 ≥ 1.2、停处看得见、站得下），挑离它现在最近的；
   * 返回站哪儿和到了那一脚
   */
  private stepSpot(ball: P, w: P) {
    let best: { at: P; kick: { dx: number; dz: number; v: number }; cost: number } | null = null;
    for (const d of this.host.kickDirs(ball, 'pass', false)) {
      if (d.free < 1.2) continue;
      const at = { x: ball.x - d.dx * 0.8, z: ball.z - d.dz * 0.8 };
      const cost = Math.hypot(at.x - w.x, at.z - w.z);
      if (cost > 1.6 || (best && cost >= best.cost)) continue;
      if (!this.host.standOk(at) || !this.host.kickSeen(ball, d, 'pass')) continue;
      best = { at, kick: { dx: d.dx, dz: d.dz, v: this.distFor(d, 'pass') / ROLL_K }, cost };
    }
    return best;
  }
  private quickPass(ball: P, w: P) {
    const ax = ball.x - w.x;
    const az = ball.z - w.z;
    const al = Math.hypot(ax, az) || 1;
    for (const d of this.host.kickDirs(ball, 'pass', false)) {
      if (d.free < 1.2 || (d.dx * ax + d.dz * az) / al < 0.26) continue;
      if (!this.host.kickSeen(ball, d, 'pass')) continue;
      return { dx: d.dx, dz: d.dz, v: this.distFor(d, 'pass') / ROLL_K };
    }
    return null;
  }

  /** 中途收掉（菜单、聊天、拎起来、离开屋里）：助手停下，球照物理滚完 */
  stop(how: 'other' | 'lost' = 'other') {
    if (this.state) this.end(how);
  }

  update(dt: number) {
    this.clock += dt;
    if (!this.state) return;
    const pet = this.host.pet;
    if (!pet || pet.held || pet.flying || pet.following || !pet.inRoom || !this.host.ball()) return this.end('lost');
    this.t += dt;
    this.total += dt;
    const ball = this.host.ball()!;
    // 玩到 12 s 马上收：直接说、欢呼，球自己滚到停（传球那段不算）
    if (!this.pass && this.playT0 >= 0 && this.clock - this.playT0 >= PLAY_MAX && this.state !== 'trap' && this.state !== 'yay') {
      pet.setGagFace(this.yawTo(ball));
      this.begin('trap', 'ball-watch');
      this.t = 0.6;
      return;
    }
    this.downT = pet.feetDown() ? this.downT + dt : 0;
    // 测试看的（开发服务器 prof.on）：踢球那帧 ballUpd 大头在哪（测试员 8f68a52：第一脚 57.6 ms，petKick 只 0～0.2）
    const PD = import.meta.env.DEV && prof.on;
    const touch = (lead: number) => {
      const m0 = PD ? performance.now() : 0;
      const g = this.host.footGap();
      if (PD) prof.lap('kGap', m0);
      if (g === null) return false;
      const step = Number.isFinite(this.prevGap) ? Math.max(0, this.prevGap - g) : 0;
      this.prevGap = g;
      return g - step <= lead;
    };
    switch (this.state) {
      case 'approach':
      case 'backoff':
        return;
      case 'pause':
        // 到了靠近点先站 1 s 左右；这时离站位太远（球被挪了）就当普通溜达收掉
        if (this.t < 1) return;
        if (!this.pick(WALK_MAX)) return this.end('other');
        return this.notice();
      case 'notice':
        // 头先转向球，身体跟着转一半（站着转向 = 迈小步转）
        pet.setGagFace(this.yawTo(ball));
        if (this.t >= 0.6) this.plan();
        return;
      case 'go':
      case 'trapGo': {
        // 走着的时候球又被踢了一脚（比出发时快）：停下、重新看。球只是还在慢慢滚不算（按估计停的地方走过去的）
        const v = this.host.rollSpeed();
        // 球停了、停的地方和挑站位时估的差 0.08 以上：按实际停点重挑一次站位（测试员皮球第 9 轮：少滚 0.21，站近了，脚伸进球里 0.14）
        // 差 0.25 以内照走原来的路：脚伸多远每帧按实际的球量（测试员皮球第 12 轮：差 0.14 重挑，走到半路两个站位都不行，收了）
        if (this.state === 'go' && !this.replanned && !this.host.rolling() && this.aimBall && Math.hypot(ball.x - this.aimBall.x, ball.z - this.aimBall.z) > 0.25) {
          this.replanned = true;
          pet.stopWalk();
          return this.plan();
        }
        if (v > this.goV + 0.5 && this.t > 0.2) {
          pet.stopWalk();
          this.begin('watch', 'ball-watch');
        }
        this.goV = Math.min(this.goV, v);
        return;
      }
      case 'face':
        pet.setGagFace(Math.atan2(this.dir.dx, this.dir.dz));
        // 两只脚都着地了再预备：量脚伸多远时脚得在原位（测试员皮球第 9 轮：起脚时右脚还抬着 0.11，伸进球里 0.2）
        // 身子也转到了踢的方向再预备（转着身量的脚位置，转完就变了：测试员皮球第 11 轮）
        // 最后一步收成并脚、两脚着地 ≥ 0.10 s 才预备（设计总监皮球第 1 轮：脚还在收步就后仰摆腿，像碎步）
        if (pet.settled && pet.gagFaced && this.downT >= 0.1 && this.t > 0.15 && !this.host.rolling()) this.begin('ready', 'ball-ready');
        // 转不到也只等 1.2 s（STYLE 15.3：第一脚踢出到第二脚预备 ≤ 4.0 s；测试员皮球第 17 轮 FS1 等满 2 s 到了 4.7 s）
        else if (this.t > 1.2) this.begin('ready', 'ball-ready');
        return;
      case 'ready':
        if (this.playT0 < 0 && !this.pass) this.playT0 = this.clock;
        // 每帧按右脚站姿原位量要伸多远正好碰到球（身子还在微微转、前后仰也跟得上）
        pet.setKickReach(this.host.kickReach(this.dir.dx, this.dir.dz));
        if (this.t >= 0.3) {
          this.kicked = false;
          this.begin('kick', 'ball-kick');
        }
        return;
      case 'kick':
        // 没碰到前多伸 0.08 当余量；碰到以后脚只追到球面（球滚走了也不伸进去：测试员皮球第 15 轮，慢球下一帧伸进 0.03～0.05）
        {
          const m0 = PD ? performance.now() : 0;
          pet.setKickReach(this.host.kickReach(this.dir.dx, this.dir.dz, 0, this.kicked ? 99 : Infinity));
          if (PD) prof.lap('kReach', m0);
        }
        // 脚碰到球（或下一帧就会碰进去）那一帧起滚，球先挪到正好贴着脚；0.12 还没碰到也踢（测试员皮球第 12、14 轮）
        if (this.t <= dt + 1e-6) this.prevGap = Infinity;
        if (!this.kicked && (this.t >= 0.12 || (this.t > 0.03 && touch(0.015)))) {
          this.kicked = true;
          this.kickNow();
        }
        if (this.t >= 0.4) this.begin('watch', 'ball-watch');
        return;
      case 'watch':
        pet.setGagFace(this.yawTo(ball));
        // 传球时孩子踢过来的球滚向助手：抬脚迎上去接（设计总监皮球第 1 轮：原来离 0.70 一下停住，像撞墙）
        if (this.pass && this.incoming()) {
          const H = this.host.height();
          // 还在走（走过去捡球时孩子又踢过来）：先刹住（0.1 s），站着伸脚接；走着时毛绒按步子摆脚、不伸脚，刹不住走进球里
          // （测试员 r3 动作 ② 走着接：kickNow 一直 0，停下时身子离球心 0.23，之后原地转身脚在球里 0.24）
          pet.stopWalk(true);
          pet.setKickReach(this.host.kickReach(0, 0, 0, H * 0.13));
          this.begin('catchUp', 'ball-catch');
          return;
        }
        if (this.pass) {
          if (this.host.rolling() && this.t < 4) return;
          if (this.t < 0.3) return;
        } else {
          // 看球最多 2.5 s；慢到起脚速度 3 成以下就去追
          if (this.host.rolling() && this.t < WATCH_MAX && this.host.rollSpeed() > this.kickV * 0.3) return;
          if (this.t < 0.6) return;
        }
        if (this.pass) {
          // 孩子踢过来的球停了：追过去传回去；助手刚传过去：等孩子
          if (this.kicks > 0) return this.begin('waitChild', 'ball-watch');
          return this.plan();
        }
        if (this.kicks < this.maxKicks && this.playT0 >= 0 && this.clock - this.playT0 < SECOND_BY) return this.plan();
        return this.trapPlan();
      case 'pullGo':
        return;
      case 'pullFace':
        pet.setGagFace(this.yawTo(ball));
        if ((pet.settled && pet.gagFaced && this.downT >= 0.1 && this.t > 0.15) || this.t > 2) {
          pet.setKickReach(this.host.kickReach(0, 0, PULL_UP));
          this.pulled = false;
          this.begin('pull', 'ball-pull');
        }
        return;
      case 'pull':
        // 0～0.25 抬脚踩上球、0.25～0.75 往回拉（球滚 0.7）、0.75～0.95 松脚（产品 12-27 球贴墙传不回 B）
        // 抬脚踩上球（每帧按球量，脚尖贴着球）→ 踩着拖 0.3 s（球跟着脚走 0.25，不滚）→ 松脚、球自己滚完剩下的
        if (this.t <= dt + 1e-6) {
          this.prevGap = Infinity;
          this.dragT = -1;
        }
        if (this.dragT < PULL_DRAG_T) pet.setKickReach(this.host.kickReach(0, 0, PULL_UP));
        if (this.dragT < 0) {
          if (this.t >= 0.35 || (this.t > 0.08 && touch(0.015))) {
            this.dragT = 0;
            this.dragFrom = { x: ball.x, z: ball.z };
          }
          return;
        }
        this.dragT += dt;
        if (this.dragT < PULL_DRAG_T) {
          const u = THREE_SMOOTH(this.dragT / PULL_DRAG_T);
          this.host.placeBall(this.dragFrom.x + this.pullDir.dx * PULL_DRAG * u, this.dragFrom.z + this.pullDir.dz * PULL_DRAG * u);
          return;
        }
        if (!this.pulled) {
          this.pulled = true;
          this.host.placeBall(this.dragFrom.x + this.pullDir.dx * PULL_DRAG, this.dragFrom.z + this.pullDir.dz * PULL_DRAG);
          this.host.pull(this.pullDir.dx, this.pullDir.dz, PULL_DIST - PULL_DRAG);
          pet.setGag('ball-pull-off');
        }
        if (this.dragT >= PULL_DRAG_T + 0.25) {
          pet.setKickReach(null);
          this.nudged = true;
          this.begin('watch', 'ball-watch');
        }
        return;
      case 'catchUp': {
        // 0.15 s 抬脚迎上去；球碰到脚（或到了身前）那一帧起匀减速停下：停的距离按现在的速度算，停在脚边
        pet.setGagFace(this.yawTo(ball));
        const v = this.host.ballVel();
        if (!v) return this.begin('watch', 'ball-watch');
        const p = pet.where();
        const d = Math.hypot(ball.x - p.x, ball.z - p.z);
        const sp = Math.hypot(v.x, v.z);
        if (this.t <= dt + 1e-6) this.prevGap = Infinity;
        // 按这一帧球走多少估：下一帧就会碰到脚就这一帧开始刹（测试员皮球第 14 轮：停在脚前 0.13～0.42）
        const g = this.host.footGap();
        if ((g !== null && g - sp * dt <= 0.02) || d <= 0.95) {
          // 刹 0.2 s（匀减速走 sp × 0.1），脚贴着球一起往回收（每帧按球量）；最多走到离身子 0.6
          const room = Math.max(0.05, d - 0.6);
          this.host.brake(Math.min(0.2, (2 * room) / Math.max(sp, 0.1)));
          this.begin('catchBrake', 'ball-catch-back');
          return;
        }
        // 球不往助手这边来了（拐走 / 停了）：接着看
        if (this.t > 1.5 || !this.incoming()) {
          pet.setKickReach(null);
          this.begin('watch', 'ball-watch');
        }
        return;
      }
      case 'catchBrake':
        pet.setGagFace(this.yawTo(ball));
        pet.setKickReach(this.host.kickReach(0, 0, 0, this.host.height() * 0.13));
        if (!this.host.rolling() || this.t > 0.4) {
          // 接住：收脚并脚，头朝孩子（镜头）转 10～15°，停 0.4 s 再传回
          const c = this.host.camDir();
          pet.setKickReach({ reach: 0, aim: Math.atan2(c.x, c.z) });
          this.begin('caught', 'ball-caught');
        }
        return;
      case 'caught': {
        // 伸出去的脚收回到 ≤ 0.15、两脚着地才放开朝向 / 带球转身（设计总监 15.3 c7h W1：脚还伸着 0.47 另一只就抬，像劈叉踩在球上）；
        // 刚接住那几帧也不转（测试员 c7j W2：进 caught 就放开朝向，身子离镜头远的马上迈步转，伸着 0.47 就抬脚）；最多等 0.9 s
        const back = (pet.kickOut() <= 0.15 && pet.feetDown()) || this.t >= 0.9;
        pet.setGagFace(back ? null : this.yawTo(ball));
        if (this.t < 0.4 || this.host.rolling()) return;
        pet.setKickReach(null);
        if (!back) return;
        return this.plan();
      }
      case 'stuck': {
        // 拉不了（墙角）：歪头看球 0.8 s，等孩子再踢（产品 12-27 A）
        pet.setGagFace(this.yawTo(ball));
        const w = pet.where();
        const dx = ball.x - w.x;
        const dz = ball.z - w.z;
        const d = Math.hypot(dx, dz);
        // 助手就站在球旁边（≤ 0.9）：不叫孩子再踢，等 1.5 s 自己把球踢到空地、说“我来～”，不算传球（产品 12-28）
        if (d <= 0.9 && !this.selfOut) {
          if (this.t < 1.5 || this.host.rolling()) return;
          this.selfOut = true;
          const c = this.host.camDir();
          const o = this.host.outDir(d > 1e-3 ? dx / d : c.x, d > 1e-3 ? dz / d : c.z);
          if (o && o.k > 0) {
            this.host.kick(o.dx, o.dz, (1.2 * o.k) / ROLL_K);
            this.opts?.sfx('thump');
            this.opts?.say('mine');
            if (import.meta.env.DEV) this.note(`selfout@${ball.x.toFixed(2)},${ball.z.toFixed(2)}>${o.dx.toFixed(2)},${o.dz.toFixed(2)}x${o.k}`);
            this.begin('kickBack', 'ball-kick');
            return;
          }
          if (import.meta.env.DEV) this.note(`selfout:none@${ball.x.toFixed(2)},${ball.z.toFixed(2)}`);
        }
        if (this.t >= 0.8) {
          // “球卡住啦，再踢一下～”：孩子点过以后球还在助手够不着的地方（进 stuck 就是够不着）、助手离球 > 0.9 就说，30 s 内最多一次；说了记 diag
          // （原来还要“球没动 < 0.1”，太严：缝口的球点了挪 0.18、传球第一脚滚进墙角，助手不来也不说话。看板第 28 次，测试员 e63333b / 8f68a52）
          const moved = this.tapAt ? Math.hypot(ball.x - this.tapAt.x, ball.z - this.tapAt.z) : Infinity;
          if (d > 0.9 && this.tapAt && this.clock - this.stuckSaid > 30) {
            this.stuckSaid = this.clock;
            this.opts?.say('stuck');
            if (import.meta.env.DEV) this.note(`stuckline@${ball.x.toFixed(2)},${ball.z.toFixed(2)}`);
          } else if (import.meta.env.DEV) this.note(`stuck:quiet d${d.toFixed(2)} m${moved === Infinity ? '-' : moved.toFixed(2)}`);
          this.begin('waitChild', 'ball-watch');
        }
        return;
      }
      case 'flinch': {
        // 走着被孩子踢的球撞上：缩一下 0.3 s（不说话、不出气泡；整只往后让 + 压扁 + 眨眼，STYLE 15.3），再把球传回（产品 PRODUCT 189 行）
        pet.setGagFace(this.yawTo(ball));
        // 缩完（0.36 s）先站稳 0.1 s 再动（设计总监 STYLE 15.3：缩完直接溜过去像在冰上滑）
        if (this.t < 0.46) return;
        // 弹开的球还在滚：刹住（0.1 s），等真停了再按球在哪儿算（测试员 8fa2e3a：按刹车前估的停点站，站到离球 0.45～0.55，太近）
        if (this.host.rolling()) {
          this.host.brake(0.1);
          if (this.t < 0.7) return;
        }
        const w = pet.where();
        const d = Math.hypot(ball.x - w.x, ball.z - w.z);
        // 球就在脚边（≤ 0.95）：原地低头小踢传回，不走整套 go → face → ready（测试员 5d9f66a：撞上到踢回 2.5～10.7 s，线 ≤ 1.2）
        if (d <= 0.95 && this.quickBack(ball, w)) return;
        // 远一点（≤ 1.6）或这一侧没地方传：迈一小步，站到球后面离球 0.8、正对一个能传的方向（测试员 8fa2e3a B6：贴床边站在里侧，往外找不到空地，退去拉球 3.5 s）
        if (d <= 1.6) {
          const s = this.stepSpot(ball, w);
          if (s) {
            this.stepDone = false;
            this.stepKick = s.kick;
            this.begin('bumpStep');
            if (pet.roomWalk([s.at], () => (this.stepDone = true))) return;
          }
        }
        return this.plan();
      }
      case 'bumpStep': {
        pet.setGagFace(this.yawTo(ball));
        if (this.t > 1.5) return this.plan();
        if (!this.stepDone || this.host.rolling()) return;
        const k = this.stepKick;
        this.stepKick = null;
        if (k) {
          this.backKick = k;
          this.kicks++;
          this.countPass();
          this.begin('kickBack', 'ball-kick');
          if (import.meta.env.DEV) this.note(`bumpstep>${k.dx.toFixed(2)},${k.dz.toFixed(2)}`);
          return;
        }
        if (this.quickBack(ball, pet.where())) return;
        return this.plan();
      }
      case 'kickBack': {
        // 接住踢回去 / 缩一下后原地传回 / 自己把卡住的球踢出来：低头小踢一下 0.3 s，再看球滚（产品 12-28）
        pet.setGagFace(this.yawTo(ball));
        const k = this.backKick;
        // 球还在滚就先刹住再踢（petKick 遇到滚着的球直接不踢：测试员 1862843 B5 出了脚球没动，却记了一次传球）
        if (k && this.host.rolling()) {
          this.host.brake(0.08);
          return;
        }
        // 刚迈完步、两只脚还没都落地：先不摆踢的姿势，落稳了再从头起脚（设计总监 15.3“脚不跳位”：测试员 465e57f 迈一步后
        // 踢的那只是支撑脚，钉在原地，落地那帧一下跳到球上 0.12～0.34）；最多等 0.35 s
        if (k && !this.kickArmed) {
          if (!pet.feetDown() && this.t < 0.35) {
            pet.setGag('');
            return;
          }
          this.kickArmed = true;
          this.begin('kickBack', 'ball-kick');
          this.prevGap = Infinity;
          return;
        }
        if (k) {
          // 脚伸到球边，碰到（或 0.12 s 到了、脚着地了）那一帧才踢：球先走、脚后到看着像没碰着（测试员 5d9f66a 碰球缝 0.14～0.35）；
          // 刚停步的等脚落稳（最多 0.35 s），不然支撑脚跟着身子滑（溜达中 0.103 H）
          pet.setKickReach(this.host.kickReach(k.dx, k.dz, 0, Infinity));
          if (this.t <= dt + 1e-6) this.prevGap = Infinity;
          // 碰到才踢（缝 −0.03～+0.03，设计总监 STYLE 15.3：脚碰到之前球不动）；脚落稳以前不出脚；0.5 s 还没碰到兜底踢
          const late = this.t >= 0.5;
          // 不等两只脚都着地：踢的那只本来抬着，等它落地时已经伸进球里（测试员 8fa2e3a 缝 −0.04）；支撑脚靠被撞 / 接球时当帧停住稳住
          if (late || (this.t > 0.03 && touch(0.015))) {
            this.backKick = null;
            const g = this.host.footGap();
            this.host.kick(k.dx, k.dz, k.v, g !== null ? Math.max(-0.1, -g) : 0);
            this.opts?.sfx('thump');
            this.t = 0;
          }
          return;
        }
        if (this.t >= 0.3) {
          pet.setKickReach(null);
          this.begin('watch', 'ball-watch');
        }
        return;
      }
      case 'waitChild':
        pet.setGagFace(this.yawTo(ball));
        if (this.t >= 10) this.trapPlan();
        return;
      case 'trap': {
        // 脚踩在球上：伸多远按球量（测试员方案 C 第 2 轮：固定伸 0.45，脚伸进球里 0.15～0.31）；球不在脚边就站着看
        const p = pet.where();
        const near = Math.hypot(ball.x - p.x, ball.z - p.z) <= this.host.height() * 0.3 + 0.4;
        if (near) pet.setKickReach(this.host.kickReach(0, 0, 0.28));
        // 踩住停 1.0 s、开心 1.2 s：正戏 5～8 s（测试员方案 C 第 2 轮：S1 4.50 s、FS1 4.85 s）
        if (this.t >= 1.0) {
          pet.setKickReach(null);
          this.opts?.say('tired');
          this.begin('yay', 'knock-yay');
        }
        return;
      }
      case 'yay':
        if (this.t >= 1.2) this.end(this.pass ? 'pass' : 'self');
        return;
    }
  }

  dispose() {
    this.end('lost');
  }

  info() {
    return { state: this.state, t: +this.t.toFixed(3), total: +this.total.toFixed(2), kicks: this.kicks, pass: this.pass, passes: this.passes, dir: this.state ? { ...this.dir } : null, diag: this.diag };
  }

  // ------------------------------------------------------------
  private begin(s: BallPlay['state'], gag = '') {
    if (s !== this.state) this.kickArmed = false;
    this.state = s;
    this.t = 0;
    this.host.pet?.setGag(gag);
  }

  private yawTo(b: P) {
    const p = this.host.pet!.where();
    return Math.atan2(b.x - p.x, b.z - p.z);
  }

  /** 找要踢的方向和站的地方（球后面 0.35 H、直着走过去不超过 maxWalk） */
  private pick(maxWalk = Infinity, mode: 'self' | 'pass' | 'any' = this.pass ? 'pass' : 'self') {
    const pet = this.host.pet!;
    // 球还在慢慢滚：按估计停的地方找站位（测试员皮球第 4 轮：按滚着的位置去追、又被拉回去看，第二脚踢不成）
    const ball = this.host.ballStop() ?? this.host.ball()!;
    const p = pet.where();
    const back = this.standBack();
    const H = this.host.height();
    // 自己玩的第二脚也要空地够滚 1.5 H（测试员皮球第 9 轮：第二脚朝前墙只空 1.2～1.4，滚 0.73 H）；没有就照原来的挑
    const need = mode === 'self' && this.kicks > 0 ? H * 1.5 + 0.4 : 0;
    // 先不看屏幕挡不挡，走得到的方向才看（测试员 382d762：一次决定射线 45 根，线 ≤ 32）
    const dirs = this.host.kickDirs(ball, mode, false);
    if (this.nearDir && mode === 'self' && this.kicks === 0) dirs.unshift(this.nearDir);
    const seen = new Map<{ dx: number; dz: number; free: number }, boolean>();
    const looks = (d: { dx: number; dz: number; free: number }) => {
      let v = seen.get(d);
      if (v === undefined) seen.set(d, (v = this.host.kickSeen(ball, d, mode)));
      return v;
    };
    const roomy = dirs.filter((d) => d.free >= need);
    const out: { d: { dx: number; dz: number; free: number }; to: P; route: P[]; dist: number }[] = [];
    for (const d of roomy.length ? roomy : dirs) {
      const to = { x: ball.x - d.dx * back, z: ball.z - d.dz * back };
      if (Math.hypot(to.x - p.x, to.z - p.z) > maxWalk) continue;
      if (!looks(d)) continue;
      const route = this.host.spotRoute(to);
      if (!route) continue;
      // 自己玩第二脚：绕球限时（走 ≤ 2 s、路程 ≤ 直线 1.6 倍），超了这个方向就不要（设计总监皮球第 1 轮）
      if (this.kicks > 0 && mode === 'self') {
        let len = 0;
        let a0 = p;
        for (const q of route) {
          len += Math.hypot(q.x - a0.x, q.z - a0.z);
          a0 = q;
        }
        const straight = Math.hypot(to.x - p.x, to.z - p.z);
        if (len > ROUTE_MAX || (route.length > 1 && len > straight * 1.6)) continue;
      }
      out.push({ d, to, route, dist: this.distFor(d, mode) });
    }
    // 第二脚绕球超时：不绕，从近侧挑能踢向空地、和来路夹角最小的方向踢（可以踢歪）；近侧也没有才收尾（STYLE 15.3，测试员皮球第 14 轮）
    if (!out.length && mode === 'self' && this.kicks > 0) {
      const ax = ball.x - p.x;
      const az = ball.z - p.z;
      const al = Math.hypot(ax, az) || 1;
      const near = dirs
        .map((d) => ({ d, to: { x: ball.x - d.dx * back, z: ball.z - d.dz * back } }))
        .filter(({ d, to }) => Math.hypot(to.x - p.x, to.z - p.z) <= ROUTE_MAX && looks(d) && this.host.spotOk(to))
        .sort((u, w) => w.d.dx * ax + w.d.dz * az - (u.d.dx * ax + u.d.dz * az));
      for (const { d, to } of near.slice(0, 3)) if ((d.dx * ax + d.dz * az) / al > -0.2) out.push({ d, to, route: [to], dist: this.distFor(d, mode) });
    }
    if (!out.length) return null;
    this.aimBall = { x: ball.x, z: ball.z };
    // 后面还要再踢（自己玩不是最后一脚 / 拨出来以后要传回）：按这一脚停的地方查一遍，下一脚得有站得进去、空地够滚的方向；
    // 这个方向踢远了下一脚站不进去就试短一点（不短于 1.5 H）（测试员皮球第 9 轮：只能往左前踢，停点都贴着左墙）
    const next = mode === 'any' ? 'pass' : mode === 'self' && this.kicks + 1 < this.maxKicks ? 'self' : null;
    if (!next) {
      if (mode !== 'self') return out;
      // 自己玩只踢一脚：挑停下后追得过去、站得到球边停住它的方向（走 ≤ 3.0，可以绕球）；踢远了追不到就踢短一点
      const ok: typeof out = [];
      this.diag = [];
      for (const c of out) {
        for (const dist of [c.dist, c.dist * 0.8, H * 1.0]) {
          if (dist > c.dist + 1e-6) continue;
          const why: string[] = [];
          // 往前查留 0.3 余量、真走放宽 0.3：停点估差几厘米也追得到（测试员方案 C 第 5 轮：FS1 往前查 2.97 过、真走 2.99 超 3.0，站着看）
          const r = this.trapRoute({ x: ball.x + c.d.dx * dist, z: ball.z + c.d.dz * dist }, c.to, why, ROUTE_MAX - 0.3);
          if (import.meta.env.DEV) this.diag.push(`${c.d.dx.toFixed(2)},${c.d.dz.toFixed(2)}@${dist.toFixed(2)}:${r ? 'ok' : why.join('/')}`);
          if (!r) continue;
          ok.push({ ...c, dist });
          break;
        }
        if (ok.length >= 3) break;
      }
      if (ok.length) return ok;
      // 一个都查不过：不退回远踢（测试员方案 C 第 1 轮：S1 踢进墙角滚 4.0、站着说踢累啦），往空地最大的方向只踢 1.0 H，停下再按实际位置追
      const best = out.reduce((a, c) => (c.d.free > a.d.free ? c : a), out[0]);
      return [{ ...best, dist: Math.min(best.dist, H * 1.0) }];
    }
    const ok: typeof out = [];
    for (const c of out) {
      // 不是最后一脚只踢 1.0～1.3 H，查不过再试短到 0.8 H（设计总监 12-27；测试员皮球第 16 轮：踢 1.5 H 以后第二脚要走 4）
      const lo = mode === 'any' ? H * 0.6 : H * 0.8;
      const nextLast = next === 'pass' || this.kicks + 2 >= this.maxKicks;
      for (const dist of [c.dist, c.dist * 0.8, H * 1.0, lo]) {
        if (dist < lo - 1e-6 || dist > c.dist + 1e-6) continue;
        if (!this.canKickFrom({ x: ball.x + c.d.dx * dist, z: ball.z + c.d.dz * dist }, next, c.to, nextLast, mode === 'any' ? 2 : 1)) continue;
        ok.push({ ...c, dist });
        break;
      }
      if (ok.length >= 3) break;
    }
    // 自己玩都不行：这一脚就当最后一脚（离墙留 0.4），玩短一点也不硬踢进墙角
    if (!ok.length && mode === 'self') {
      this.maxKicks = this.kicks + 1;
      return out.map((c) => ({ ...c, dist: this.distFor(c.d, mode) }));
    }
    return ok.length ? ok : null;
  }
  /** 球停在 at 时下一脚踢得成：有一个方向空地够滚（自己玩 ≥ 1.5 H、传回 ≥ 1.4 H），球后面的站位站得进去 */
  private canKickFrom(at: P, mode: 'self' | 'pass', from?: P, last = true, min = 1) {
    const H = this.host.height();
    const back = this.standBack();
    // 下一脚要是还不是最后一脚，只要滚 1.0 H、离墙留 1.2（设计总监 12-27：近踢带着走）
    // 最后一脚地方不够可以短到 0.8 H（和 distFor 的下限一样；测试员皮球第 17 轮：要 1.5 H 的话 S1 / Z 屋里顺着、往回都踢不了）
    const need = mode === 'pass' ? H * 1.4 + 0.4 : last ? H * 0.8 + 0.4 : H * 1.0 + 1.2;
    // 往前查只量空地、不点屏幕看挡没挡（省得一次几百次射线），真踢那一脚挑方向时再看
    const okDir = (d: { dx: number; dz: number; free: number }) => {
      if (d.free < need) return false;
      const to = { x: at.x - d.dx * back, z: at.z - d.dz * back };
      if (!from) return this.host.standOk(to);
      // 和真走时一样查：从这一脚的站位走过去（球在停点），直着走或绕球，自己玩限时 ≤ 2.6、绕路 ≤ 直线 1.6 倍
      // （测试员皮球第 15 轮：只查站不站得下，第一脚踢进墙角，真走时全不行）
      const route = this.host.spotRoute(to, from, at);
      if (!route) return false;
      if (mode === 'pass') return true;
      let len = 0;
      let a0 = from;
      for (const q of route) {
        len += Math.hypot(q.x - a0.x, q.z - a0.z);
        a0 = q;
      }
      return len <= ROUTE_MAX && (route.length === 1 || len <= Math.hypot(to.x - from.x, to.z - from.z) * 1.6);
    };
    if (mode !== 'pass') return this.host.kickDirs(at, mode, false).some(okDir);
    // 传回：粗查过了再按真传时一样看屏幕上挡没挡；拨过去的中转点要 2 个方向都行（方向每次随机偏 ±0.1）
    // （测试员方案 C 第 7 轮：中转点算 2 个方向能传，拨到了离计划只差 0.02，真挑方向一个都没有，判卡住）
    // 只对过了空地 / 站位 / 走得过去的方向看屏幕，够 min 个就停（测试员 382d762：一次决定射线 45 根）
    let n = 0;
    for (const d of this.host.kickDirs(at, 'pass', false)) if (okDir(d) && this.host.kickSeen(at, d, 'pass') && ++n >= min) return true;
    return false;
  }
  /** 这一脚踢多远：自己玩 1.5～3 H、不是最后一脚离墙 / 家具留 1.2；传回约 1.4 H；拨出来约 1 H、留 1.2 */
  private distFor(d: { free: number }, mode: 'self' | 'pass' | 'any') {
    const H = this.host.height();
    if (mode === 'any') return Math.max(H * 0.6, Math.min(H * 1.0, d.free - 1.2));
    if (mode === 'pass') return Math.max(H * 0.8, Math.min(H * 1.4, d.free - 0.4));
    const last = this.kicks + 1 >= this.maxKicks;
    // 最后一脚踢远收尾 1.5～2.5 H；前面的近踢 1.0～1.3 H（设计总监 12-27）
    return last ? Math.max(H * 0.8, Math.min(H * (1.5 + Math.random() * 1.0), d.free - 0.4)) : Math.max(H * 0.8, Math.min(H * (1.0 + Math.random() * 0.3), d.free - 1.2));
  }

  /** 找好方向和站的地方，走过去 */
  private plan() {
    const pet = this.host.pet!;
    // 传球时球贴着墙、朝孩子那边站不过去：哪边都行，先拨出来（测试员皮球第 7 轮：一次都没传回来）
    let spots = this.pick(this.playT0 < 0 && !this.pass ? WALK_MAX : Infinity);
    this.nudge = false;
    // 拨出来 / 拉出来每次孩子踢过来只一次；还传不回就歪头说一句、等孩子再踢（产品 12-27 球贴墙传不回）
    if (!spots && this.pass) {
      if (!this.nudged) {
        spots = this.pick(Infinity, 'any');
        this.nudge = !!spots;
        if (!spots && this.pullPlan()) return;
      }
      // 球停在助手脚边（撞上正在走的助手停住，离 < 0.8）：起点就在球的避让圈里、哪条路都不通，先往后退一步再找（每次孩子踢过来一次）
      // （测试员方案 C 第 11 轮：离球 0.43 判够不着、说卡住，走开一点站位就过了，空地连传白丢一脚）
      if (!spots && !this.backed && this.backOff()) return;
      if (!spots) {
        pet.setGagFace(this.yawTo(this.host.ball()!));
        // 测试看的：够不着（传、拨、拉都没有站得到的地方），记一笔（项目经理 12-28 第 26 节）
        const b = this.host.ball()!;
        if (import.meta.env.DEV) this.note(`unreachable@${b.x.toFixed(2)},${b.z.toFixed(2)}`);
        this.begin('stuck', 'ball-stuck');
        return;
      }
    }
    for (const { d, route, dist } of spots ?? []) {
      this.dir = d;
      if (this.state !== 'go') this.replanned = false;
      this.dist = dist;
      this.begin('go');
      this.goV = this.host.rollSpeed();
      pet.setGagFace(null);
      if (!pet.roomWalk(route, () => this.state === 'go' && this.begin('face', 'ball-face'))) continue;
      return;
    }
    // 哪里都踢不了：一脚都没踢过就不演了（不说“踢累啦”，测试 G1：没动一步就说歇一歇）；踢过就就地歇
    if (this.kicks === 0 && !this.pass) return this.end('other');
    this.trapPlan(true);
  }

  /** 离球太近时往远离球的方向退到离球 1.1（正后方，偏 ±0.6、±1.2 也试），站得下才退；退到了再 plan */
  private backOff() {
    const pet = this.host.pet!;
    const b = this.host.ballStop() ?? this.host.ball()!;
    const p = pet.where();
    const d = Math.hypot(p.x - b.x, p.z - b.z);
    this.backed = true;
    if (d >= 0.8) return false;
    const a0 = d > 1e-3 ? Math.atan2(p.x - b.x, p.z - b.z) : Math.atan2(-this.host.camDir().x, -this.host.camDir().z);
    for (const da of [0, 0.6, -0.6, 1.2, -1.2]) {
      const u = { x: Math.sin(a0 + da), z: Math.cos(a0 + da) };
      const B = { x: b.x + u.x * 1.1, z: b.z + u.z * 1.1 };
      const M = { x: (B.x + p.x) / 2, z: (B.z + p.z) / 2 };
      if (!this.host.standOk(B) || !this.host.standOk(M)) continue;
      this.begin('backoff');
      pet.setGagFace(null);
      if (pet.roomWalk([B], () => this.state === 'backoff' && this.plan())) {
        if (import.meta.env.DEV) this.note(`backoff@${B.x.toFixed(2)},${B.z.toFixed(2)}`);
        return true;
      }
    }
    return false;
  }

  /**
   * 球贴墙、球后面站不进去：站到球靠屋里那一侧（斜 70°，拉回来的球从身前滚过、不撞身子；不挡在球和镜头之间），
   * 脚底踩住往回拉 0.7（产品 12-27 球贴墙传不回 B）。拉完那里得能传回去，不然不拉
   */
  private pullPlan() {
    const pet = this.host.pet!;
    const b = this.host.ball()!;
    const p = pet.where();
    const cam = this.host.camDir();
    const L = Math.hypot(b.x, b.z) || 1;
    const c0 = Math.atan2(-b.x / L, -b.z / L);
    // 往屋子中间拉，偏 ±0.5、±1.0 也试；站位可以绕球走过去（测试员方案 C 第 1 轮：球停在家具边、球后面站不进去，没拉就等孩子）
    // 先按“不挡镜头”严一点挑，一个都没有再放宽到 0.5；站位再多试球斜后方 ±1.6、±1.9（测试员方案 C 第 3 轮：球贴左墙，±1.22 一个朝镜头、一个在墙外）
    for (const camMax of [0.3, 0.5])
    for (const da of [0, 0.5, -0.5, 1.0, -1.0]) {
      const a = c0 + da;
      const u = { dx: Math.sin(a), dz: Math.cos(a) };
      if (this.host.rollFree(b, u.dx, u.dz) < PULL_DIST + 0.2) continue;
      const end = { x: b.x + u.dx * PULL_DIST, z: b.z + u.dz * PULL_DIST };
      if (!this.canKickFrom(end, 'pass')) continue;
      for (const side of [1.22, -1.22, 1.6, -1.6, 1.9, -1.9]) {
        const w = { x: Math.sin(a + side), z: Math.cos(a + side) };
        const to = { x: b.x + w.x * 0.675, z: b.z + w.z * 0.675 };
        // 站的地方在球和镜头之间（往镜头那边 > 0.3）就挡住球
        if (w.x * cam.x + w.z * cam.z > camMax) continue;
        // 按路程限 4（不按直线 3：测试员方案 C 第 2 轮，球卡在左后角离助手 3.0～3.5 就不拉）
        if (Math.hypot(to.x - p.x, to.z - p.z) > 4) continue;
        const route = this.host.spotRoute(to);
        if (!route) continue;
        let len = 0;
        let a0 = p;
        for (const q of route) {
          len += Math.hypot(q.x - a0.x, q.z - a0.z);
          a0 = q;
        }
        if (len > 4) continue;
        this.pullDir = u;
        this.begin('pullGo');
        pet.setGagFace(null);
        if (pet.roomWalk(route, () => this.state === 'pullGo' && this.begin('pullFace', 'ball-face'))) return true;
      }
    }
    return false;
  }

  /** 球正滚向助手：离身子 ≤ 1.6、往助手这边来、横着偏 ≤ 0.6 */
  private incoming() {
    const v = this.host.ballVel();
    const b = this.host.ball();
    const pet = this.host.pet;
    if (!v || !b || !pet) return false;
    const p = pet.where();
    const rx = p.x - b.x;
    const rz = p.z - b.z;
    const d = Math.hypot(rx, rz);
    const sp = Math.hypot(v.x, v.z);
    if (d > 1.6 || sp < 0.3) return false;
    const along = (rx * v.x + rz * v.z) / sp;
    const side = Math.abs(rx * v.z - rz * v.x) / sp;
    return along > 0.3 && side <= 0.6;
  }

  /**
   * 追过去停球的路：站到球远离镜头那一边，或者左右两边（不挡在球和镜头之间：测试员皮球第 3 轮）；
   * 直着走或绕球，路程 ≤ 3.0（约 2.5 s）、绕路 ≤ 直线 1.6 倍。from / 球位不给就按现在
   */
  private trapRoute(ball: P, from?: P, why?: string[], max = ROUTE_MAX): P[] | null {
    const p = from ?? this.host.pet!.where();
    const back = this.host.height() * 0.3;
    const c = this.host.camDir();
    const sides: P[] = [
      { x: -c.x, z: -c.z },
      { x: c.z, z: -c.x },
      { x: -c.z, z: c.x },
    ];
    for (const s of sides) {
      const to = { x: ball.x + s.x * back, z: ball.z + s.z * back };
      const straight = Math.hypot(to.x - p.x, to.z - p.z);
      if (straight > max) {
        why?.push('far');
        continue;
      }
      if (!this.host.standOk(to)) {
        why?.push('stand');
        continue;
      }
      // 往前查和真走都按球停的地方算（测试员方案 C 第 2 轮：真走时球还在滚，按滚着的位置量，和往前查对不上）
      const route = this.host.spotRoute(to, from, ball);
      if (!route) {
        why?.push('route');
        continue;
      }
      let len = 0;
      let a0 = p;
      for (const q of route) {
        len += Math.hypot(q.x - a0.x, q.z - a0.z);
        a0 = q;
      }
      if (len <= max && (route.length === 1 || len <= straight * 1.6)) return route;
      why?.push('len' + len.toFixed(1));
    }
    return null;
  }
  /** 最后走过去用脚停住球（停不了就地说一句歇一歇） */
  private trapPlan(here = false) {
    const pet = this.host.pet!;
    const ball = this.host.ballStop() ?? this.host.ball()!;
    const p = pet.where();
    const d = Math.hypot(ball.x - p.x, ball.z - p.z);
    const back = this.host.height() * 0.3;
    // 追过去停球（项目经理 12-27 方案 C：一脚 + 追 + 停球）；追不到就原地转过去说
    if (!here && d > back + 0.15) {
      const route = this.trapRoute(ball, undefined, undefined, ROUTE_MAX + 0.3);
      if (route) {
        this.begin('trapGo');
        this.goV = this.host.rollSpeed();
        pet.setGagFace(null);
        if (pet.roomWalk(route, () => this.state === 'trapGo' && (pet.setGagFace(this.yawTo(ball)), this.begin('trap', 'ball-trap')))) return;
      }
    }
    pet.setGagFace(this.yawTo(ball));
    // 球不在脚边：不做踩球的样子（像在踩空气），站着看球说
    this.begin('trap', d > back + 0.4 ? 'ball-watch' : 'ball-trap');
  }

  /** 踢：自己玩滚 1.5～3 H（屋里小，按空出来多远收）；传球往镜头这边滚约 1.4 H，停在孩子够得着的地方 */
  private kickNow() {
    // 踢多远在挑方向时就定了（distFor），按停的地方查过下一脚站得进去
    this.kickV = this.dist / ROLL_K;
    // 起滚那一帧球挪到正好贴着脚：伸进去就往前挪、还差一点就往回挪（测试员皮球第 15 轮：快的几脚起滚帧还差 0.06～0.075）
    const g = this.host.footGap();
    this.host.kick(this.dir.dx, this.dir.dz, this.kickV, g !== null ? Math.max(-0.1, -g) : 0);
    const m0 = import.meta.env.DEV && prof.on ? performance.now() : 0;
    this.opts?.sfx('thump');
    if (m0) prof.lap('kSfx', m0);
    // 拨出来不算传球：看它停了再挑方向传回去
    if (this.nudge) {
      this.nudge = false;
      this.nudged = true;
      return;
    }
    this.kicks++;
    if (this.pass) this.countPass();
  }
  /** 传了一次：第 3 次、第 5 次说一句（第 5 次传完就歇，看完这一脚滚停）；说了返回 true */
  private countPass() {
    this.passes++;
    if (this.passes === 3) this.opts?.say('pass3');
    if (this.passes >= 5) {
      this.opts?.say('pass5');
      this.pass = false;
      this.kicks = this.maxKicks;
    }
    return this.passes === 3 || this.passes >= 5;
  }

  private pointer(e: PointerEvent) {
    if (!this.state) return;
    // 点球：交给场景（它会踢、调 childKick）；点别的：助手停下，球照滚
    const b = this.host.ballPage();
    if (b && Math.hypot(e.clientX - b[0], e.clientY - b[1]) < 70) return;
    this.end('other');
  }

  private end(how: 'self' | 'pass' | 'other' | 'lost') {
    const opts = this.opts;
    // 溜达去靠近点的路上被打断：当普通溜达走完，不停步（产品 12-26）
    const strolling = this.state === 'approach';
    this.backKick = null;
    this.stepKick = null;
    this.state = '';
    this.opts = null;
    window.removeEventListener('pointerdown', this.onDown, true);
    this.host.pet?.setGag('');
    this.host.pet?.setGagFace(null);
    this.host.pet?.setKickReach(null);
    // 被点别的、点助手收掉：正在往站位走的那段路也停下
    if ((how === 'other' || how === 'lost') && !strolling) this.host.pet?.stopWalk();
    this.doneAt = how === 'self' || how === 'pass' ? this.clock : -1e9;
    if (how === 'other' || how === 'lost') this.lastOpts = null;
    opts?.done(how);
  }
}
