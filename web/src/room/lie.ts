/**
 * 屋里躺一躺（产品 helper-talk-1231 A，设计总监 STYLE 15.7；试玩开关后面）。时间跟场景时钟走（RoomScene 每帧调 update）。
 *
 * 在地毯上仰面躺着、睁眼望天花板、两只脚翘着晃；犯困时半闭眼、脚基本不晃、打 1 个哈欠。不冒 Zzz、不算睡着。
 * - 躺下 1.6 s（站定 → 坐下 → 往后倒 → 脚翘起）；躺 20～40 s（犯困 30～60 s）；自己起来 ≤ 2.5 s（坐起 → 小跳站起 → 伸懒腰）
 * - 点它：≤ 1 s 坐起来站好（不伸懒腰），useHelper 说“嗯？你叫我呀～”、弹菜单
 * - 拎起来、孩子的球冲它踢过来、出门、进课：直接收掉（球那条：收掉后照常接球）
 * - 减少动态：躺下、起来都用 0.4 s 平滑插过去（不一帧换姿势），躺着不晃脚（设计总监拍板）
 */

export type LieLine = 'down' | 'sleepy' | 'up';
export type LieHow = 'self' | 'tap' | 'held' | 'ball' | 'lost';
export type LieHost = {
  pet: {
    setGag(k: string): void;
    setGagFace(a: number | null): void;
    setNapSide(s: number): void;
    readonly gagFaced: boolean;
    /** 脸看得见（转回朝镜头了） */
    readonly faceShown: boolean;
  } | null;
};
export type LieOpts = {
  reduced: boolean;
  sleepy: boolean;
  say: (line: LieLine) => void;
  /** 收完了（how：self 自己起来、tap 被点、held 被拎、ball 球冲过来、lost 中途没了 / 出门） */
  done: (how: LieHow) => void;
};

/** 测试用（__room.lieTest）：躺多久（秒，[最短, 最长]；犯困另一档） */
export const lieTest = { dur: [20, 40] as [number, number], sleepyDur: [30, 60] as [number, number] };

const DOWN = 1.6;
/** 自己起来：坐起 0.5 + 小跳站起 0.4 → 迈步转回朝镜头（最多 0.8 s）→ 伸懒腰 0.75，合计 ≤ 2.5 s（设计总监 15.7 c7g） */
const UP = 0.9;
const FACE_MAX_T = 0.8;
const STRETCH = 0.75;
const QUICK = 0.9;
const CALM = 0.4;

export class LieShow {
  private opts: LieOpts | null = null;
  private state: '' | 'turn' | 'down' | 'lie' | 'up' | 'face' | 'stretch' = '';
  private t = 0;
  private dur = 0;
  private upDur = 0;
  private how: LieHow = 'self';

  constructor(private host: LieHost) {}

  get active() {
    return this.state !== '';
  }
  /** 正躺着（不在躺下 / 起来的过程里）：这时可以讲小知识 */
  get lying() {
    return this.state === 'lie';
  }

  /**
   * face：先转到哪个朝向再躺（和镜头垂直，身子长轴顺着屏幕横向，设计总监 15.7）；side：往哪边（1 / −1），头在 face 的背后那头
   */
  start(opts: LieOpts, face: number, side: number) {
    const pet = this.host.pet;
    if (this.state || !pet) return false;
    this.opts = opts;
    const [a, b] = opts.sleepy ? lieTest.sleepyDur : lieTest.dur;
    this.dur = a + Math.random() * (b - a);
    pet.setNapSide(side);
    pet.setGagFace(face);
    this.begin('turn', '');
    return true;
  }

  /** 孩子点 / 戳 / 摸它：一下就起来（≤ 1 s）。在躺返回 true */
  tap() {
    if (!this.state) return false;
    // 还在转身没躺下：直接算起来了
    // 已经站起来在转身 / 伸懒腰：也直接收掉（再演“起来”会一下躺回去）
    if (this.state === 'turn' || this.state === 'face' || this.state === 'stretch') this.end('tap');
    else if (this.state !== 'up') this.getUp('tap');
    return true;
  }
  /** 拎起来、球冲过来、出门：马上收掉（不演起来） */
  /** 已经站起来了（转回正脸 / 伸懒腰）：这时点它算平常的点（产品 c7j） */
  get standing() {
    return this.state === 'face' || this.state === 'stretch';
  }
  stop(how: LieHow = 'lost') {
    if (this.state) this.end(how);
  }

  update(dt: number) {
    if (!this.state) return;
    if (!this.host.pet) return this.end('lost');
    this.t += dt;
    const reduced = !!this.opts?.reduced;
    switch (this.state) {
      case 'turn':
        // 原地迈步转过去（最多等 2.5 s，转不到也躺）
        if (!this.host.pet.gagFaced && this.t < 2.5) return;
        this.begin('down', reduced ? 'lie-calm' : 'lie-down');
        return;
      case 'down':
        if (this.t < (reduced ? CALM : DOWN)) return;
        this.begin('lie', this.opts?.sleepy ? 'lie-sleepy' : reduced ? 'lie-still' : 'lie');
        // 夜里（犯困）躺下也是一半时候说“好困……”；起来不说，只打哈欠（产品 c7j）
        if (Math.random() < 0.5) this.opts?.say(this.opts.sleepy ? 'sleepy' : 'down');
        return;
      case 'lie':
        if (this.t >= this.dur) this.getUp('self');
        return;
      case 'up':
        if (this.t < this.upDur) return;
        if (this.how === 'self' && !reduced) {
          // 站起来了：放开朝向，按平常的迈步转回朝镜头，转到了再伸懒腰
          this.host.pet.setGagFace(null);
          this.begin('face', '');
          return;
        }
        if (this.how === 'self' && !this.opts?.sleepy && Math.random() < 0.5) this.opts?.say('up');
        return this.end(this.how);
      case 'face':
        if (!this.host.pet.faceShown && this.t < FACE_MAX_T) return;
        this.begin('stretch', 'lie-stretch');
        return;
      case 'stretch':
        if (this.t < STRETCH) return;
        if (!this.opts?.sleepy && Math.random() < 0.5) this.opts?.say('up');
        return this.end('self');
    }
  }

  dispose() {
    this.stop('lost');
  }

  info() {
    return { state: this.state, t: +this.t.toFixed(3), dur: +this.dur.toFixed(2), sleepy: !!this.opts?.sleepy, reduced: !!this.opts?.reduced };
  }

  // ------------------------------------------------------------
  private begin(s: LieShow['state'], gag: string) {
    this.state = s;
    this.t = 0;
    this.host.pet?.setGag(gag);
  }
  private getUp(how: 'self' | 'tap') {
    this.how = how;
    const reduced = !!this.opts?.reduced;
    this.upDur = reduced ? CALM : how === 'tap' ? QUICK : UP;
    this.begin('up', reduced ? 'lie-calm-up' : how === 'tap' ? 'lie-quick' : 'lie-up');
  }
  private end(how: LieHow) {
    const opts = this.opts;
    this.state = '';
    this.opts = null;
    this.host.pet?.setGag('');
    this.host.pet?.setGagFace(null);
    opts?.done(how);
  }
}
