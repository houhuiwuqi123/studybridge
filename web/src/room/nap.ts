/**
 * 睡懒觉（新主线第 2 块 ③，试玩开关后面）。
 *   玩法：产品 art-work/product/helper-play-1226.md 第二节（含“12-26 点几下醒”）；分镜：设计总监 helper-look-1226.md 3.1。
 * 时间跟场景时钟走（RoomScene 每帧调 update）。
 *
 * 当天第一次打开书屋时它在院子小屋门口坐着睡：Zzz、气泡“呼……噜……”。
 * - 点（戳、摸也算）第 1 下：翻个身、Zzz 噗掉、“唔……再睡一会儿……”；8 s 内第 2 下：醒（伸懒腰 → 揉眼 → 站起来 → 打招呼 + 起床那句）
 * - 翻身那 1.2 s 里点了算第 2 下，翻完马上醒；醒的过程中点不算；睡着点不弹菜单
 * - 拎起来：直接醒，只说被拎的话；孩子点房子进屋：2 s 后自己醒、“等等我！我也要进去！”、跟进屋
 * - 60 s 没人叫：自己醒，“咦，你来啦？我刚醒～”
 * - 减少动态：翻身只收 Zzz、出那句；醒直接换平常站姿说起床那句
 */

export type NapLine = 'more' | 'wake' | 'self' | 'enter';
type P = { x: number; z: number };
export type NapHost = {
  pet: {
    napAt(p: P, reduced: boolean): void;
    napEnd(): void;
    setNapSide(s: number): void;
    zzzPoof(): void;
    setGag(k: string): void;
  } | null;
};
export type NapOpts = {
  reduced: boolean;
  say: (line: NapLine) => void;
  /** 醒完了（how：tap 叫醒、self 自己醒、enter 跟进屋、held 被拎起来、lost 中途没了） */
  done: (how: 'tap' | 'self' | 'enter' | 'held' | 'lost') => void;
};

/** 测试用（__room.napTest）：多久不点重来、多久自己醒、进屋后多久醒 */
export const napTest = { reset: 8, self: 60, enter: 2 };
/** 醒的几格（分镜 3～6）：伸懒腰 1.2 → 揉眼 0.8 → 站起来 0.6 → 打招呼 1.5 */
const WAKE: [string, number][] = [
  ['nap-stretch', 1.2],
  ['nap-rub', 0.8],
  ['nap-up', 0.6],
  ['wave', 1.5],
];
/** 减少动态时醒（设计总监睡懒觉第 1 轮）：0.4 s 平滑站起来、招手 1 个来回，不伸懒腰、不揉眼、不跳 */
const WAKE_CALM: [string, number][] = [
  ['nap-calm', 0.4],
  ['wave-calm', 0.8],
];

export class NapShow {
  private opts: NapOpts | null = null;
  private state: '' | 'sleep' | 'roll' | 'wake' | 'enterWait' = '';
  private t = 0;
  private clock = 0;
  private startAt = 0;
  private taps = 0;
  private lastTap = -1e9;
  private side = 1;
  private wakeAfterRoll = false;
  private step = 0;
  private why: 'tap' | 'self' = 'tap';
  private then: (() => void) | null = null;

  constructor(private host: NapHost) {}

  /** 睡着或正在醒（这时点它不弹菜单） */
  get active() {
    return this.state !== '';
  }
  get asleep() {
    return this.state === 'sleep' || this.state === 'roll';
  }

  start(spot: P, opts: NapOpts) {
    const pet = this.host.pet;
    if (this.state || !pet) return false;
    this.opts = opts;
    this.side = Math.random() < 0.5 ? 1 : -1;
    this.taps = 0;
    this.lastTap = -1e9;
    this.wakeAfterRoll = false;
    this.startAt = this.clock;
    pet.napAt(spot, opts.reduced);
    pet.setNapSide(this.side);
    this.begin('sleep', 'nap');
    return true;
  }

  /** 孩子点了 / 戳了 / 摸了它：算一下。睡着或在醒都返回 true（不弹菜单） */
  tap() {
    if (!this.state) return false;
    // 双击（戳）只算 1 下：同一下手势里先到的 tap、后到的 poke 隔不到 0.35 s
    if (this.clock - this.lastTap < 0.35) return true;
    if (this.state === 'roll') {
      this.lastTap = this.clock;
      this.wakeAfterRoll = true;
      return true;
    }
    if (this.state !== 'sleep') return true;
    if (this.clock - this.lastTap > napTest.reset) this.taps = 0;
    this.taps++;
    this.lastTap = this.clock;
    if (this.taps >= 2) this.wake('tap');
    else this.roll();
    return true;
  }

  /** 被拎起来：直接醒，不说起床那句（被拎的话 useHelper 照常说） */
  held() {
    if (this.state) this.end('held');
  }

  /** 孩子点房子进屋：2 s 后醒、喊一句、跟进屋（then 里让它进屋） */
  enter(then: () => void) {
    if (!this.asleep) return false;
    this.then = then;
    this.begin('enterWait', 'nap');
    return true;
  }

  stop() {
    if (this.state) this.end('lost');
  }

  update(dt: number) {
    this.clock += dt;
    if (!this.state) return;
    if (!this.host.pet) return this.end('lost');
    this.t += dt;
    switch (this.state) {
      case 'sleep':
        if (this.clock - this.startAt >= napTest.self) this.wake('self');
        return;
      case 'roll':
        if (this.t < (this.opts?.reduced ? 0.3 : 1.2)) return;
        this.host.pet.setNapSide(this.side);
        if (this.wakeAfterRoll) return this.wake('tap');
        this.begin('sleep', 'nap');
        return;
      case 'enterWait':
        if (this.t < napTest.enter) return;
        this.opts?.say('enter');
        return this.end('enter');
      case 'wake': {
        const steps = this.steps();
        const [, dur] = steps[this.step];
        if (this.t < dur) return;
        this.step++;
        if (this.step >= steps.length) return this.end(this.why);
        this.wakeStep();
        return;
      }
    }
  }

  dispose() {
    this.end('lost');
  }

  info() {
    return { state: this.state, t: +this.t.toFixed(3), taps: this.taps, side: this.side, step: this.state === 'wake' ? this.steps()[this.step]?.[0] : null, since: +(this.clock - this.startAt).toFixed(2) };
  }
  private steps() {
    return this.opts?.reduced ? WAKE_CALM : WAKE;
  }

  // ------------------------------------------------------------
  private begin(s: NapShow['state'], gag: string) {
    this.state = s;
    this.t = 0;
    this.host.pet?.setGag(gag);
  }

  /** 第 1 下：翻个身（换一边歪）、Zzz 噗掉、“唔……再睡一会儿……” */
  private roll() {
    this.side = -this.side;
    this.host.pet?.zzzPoof();
    this.opts?.say('more');
    if (this.opts?.reduced) {
      // 减少动态：不翻身、不眯眼，只收掉 Zzz、出那句
      this.side = -this.side;
      this.begin('roll', 'nap');
      return;
    }
    this.host.pet?.setNapSide(this.side);
    this.begin('roll', 'nap-roll');
  }

  private wake(why: 'tap' | 'self') {
    this.why = why;
    this.host.pet?.zzzPoof();
    this.step = 0;
    this.state = 'wake';
    this.wakeStep();
  }

  private wakeStep() {
    const [gag] = this.steps()[this.step];
    this.t = 0;
    // 打招呼那一格（减少动态：点下去那一帧）：Zzz 收掉，出起床那句
    if (gag === 'wave' || gag === 'nap-calm') {
      this.host.pet?.napEnd();
      this.opts?.say(this.why === 'self' ? 'self' : 'wake');
    }
    this.host.pet?.setGag(gag);
  }

  private end(how: 'tap' | 'self' | 'enter' | 'held' | 'lost') {
    const opts = this.opts;
    const then = this.then;
    this.state = '';
    this.opts = null;
    this.then = null;
    this.host.pet?.napEnd();
    this.host.pet?.setGag('');
    opts?.done(how);
    if (how === 'enter') then?.();
  }
}
