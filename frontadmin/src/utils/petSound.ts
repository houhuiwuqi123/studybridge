/**
 * 学习助手的小音效：用 Web Audio 现场合成（不需要音频文件），每个音不到半秒
 *   声音只在孩子点了、拖了、喂了之后才响；浏览器要求先有一次点击才能出声，所以第一次用到时才创建
 */
export type PetSound = 'pop' | 'squeak' | 'giggle' | 'purr' | 'munch' | 'boing' | 'whee' | 'dizzy' | 'win' | 'no' | 'yawn' | 'msg' | 'tap' | 'ding' | 'thump';

/** 不同形象的嗓音高低：个头小的尖一点，机器人和恐龙低一点 */
const VOICE: Record<string, number> = { owl: 0.9, fox: 1.05, cat: 1.25, rabbit: 1.35, panda: 0.85, dino: 0.75, robot: 0.7 };

let ctx: AudioContext | null = null;
const audio = () => {
  if (ctx) return ctx;
  const Ctor: typeof AudioContext | undefined = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
};
// iPad / iPhone：音效的 AudioContext 要在手指抬起（touchend / click）里恢复一次才出声，按下（pointerdown）时不算。
// Safari 16.4+：把声音类型设成“播放”，开了静音模式也能听到音效（和朗读一样）
if (typeof navigator !== 'undefined') {
  const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (s) s.type = 'playback';
}
if (typeof document !== 'undefined') {
  const EVENTS = ['touchend', 'click', 'keydown'] as const;
  const wake = () => {
    const ac = audio();
    if (!ac) return;
    const off = () => EVENTS.forEach((e) => document.removeEventListener(e, wake, true));
    if (ac.state === 'running') return off();
    ac.resume().then(() => ac.state === 'running' && off(), () => undefined);
  };
  EVENTS.forEach((e) => document.addEventListener(e, wake, true));
}

/**
 * 先把 AudioContext 建好（建出来是 suspended，不出声；孩子第一下点屏幕照旧 resume）：第一次出声不用再现建
 * （测试员帧耗时第 3 轮：每页第一次出声 11～155 ms 落在踢球那帧，助手踢第一脚卡一下；项目经理 / 架构师 12-29）。
 * 页面立好以后空闲时调一次
 */
export function warmPetSound() {
  if (ctx || typeof window === 'undefined') return;
  // 建好以后先放一个音量 0 的极短音：第一次出声不用再现建节点（测试员帧耗时第 4 轮：先建以后第一次出声还 1.1～4.9 ms）。
  // suspended 时它不出声也不占时间线，孩子第一下点屏幕 resume 后早就过期了
  const go = () => {
    const ac = audio();
    if (!ac) return;
    // 四种波形各一个（只先建 sine 时，踢球声 thump 的 triangle 第一次用还 1.3～4.2 ms：测试员帧耗时第 5 轮，架构师 12-29）
    const g = ac.createGain();
    g.gain.value = 0;
    g.connect(ac.destination);
    for (const type of ['sine', 'triangle', 'square', 'sawtooth'] as const) {
      const osc = ac.createOscillator();
      osc.type = type;
      osc.connect(g);
      osc.start();
      osc.stop(ac.currentTime + 0.01);
    }
  };
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(go, { timeout: 3000 });
  else setTimeout(go, 1500);
}

interface Note {
  /** 开始时间（秒，相对现在） */
  at: number;
  /** 起始频率 → 结束频率 */
  from: number;
  to: number;
  dur: number;
  type?: OscillatorType;
  gain?: number;
}
const N = (at: number, from: number, to: number, dur: number, type: OscillatorType = 'sine', gain = 1): Note => ({ at, from, to, dur, type, gain });

const SOUNDS: Record<PetSound, Note[]> = {
  pop: [N(0, 520, 880, 0.07)],
  squeak: [N(0, 700, 1300, 0.09), N(0.1, 1200, 800, 0.1)],
  giggle: [N(0, 760, 920, 0.07), N(0.09, 860, 1040, 0.07), N(0.18, 960, 1180, 0.07), N(0.27, 860, 1000, 0.09)],
  purr: [N(0, 180, 200, 0.12, 'triangle'), N(0.13, 200, 220, 0.12, 'triangle'), N(0.26, 190, 230, 0.16, 'triangle')],
  munch: [N(0, 300, 180, 0.07, 'triangle'), N(0.14, 320, 190, 0.07, 'triangle'), N(0.28, 340, 200, 0.07, 'triangle')],
  boing: [N(0, 260, 620, 0.12), N(0.12, 620, 380, 0.14)],
  whee: [N(0, 500, 1500, 0.35)],
  dizzy: [N(0, 900, 500, 0.16), N(0.16, 800, 440, 0.16), N(0.32, 700, 380, 0.2)],
  win: [N(0, 660, 660, 0.09), N(0.1, 830, 830, 0.09), N(0.2, 990, 990, 0.09), N(0.3, 1320, 1320, 0.2)],
  no: [N(0, 420, 330, 0.14, 'triangle'), N(0.16, 330, 250, 0.2, 'triangle')],
  yawn: [N(0, 420, 620, 0.25), N(0.25, 620, 260, 0.4)],
  // 收到消息：清脆的“叮咚”两声
  msg: [N(0, 1046, 1046, 0.12), N(0.13, 784, 784, 0.22)],
  // 敲屏幕（孩子端书屋，设计总监 STYLE 15）：“咚”轻得像敲玻璃杯；碎那一下是一声清脆短的“叮”，不是哗啦声
  tap: [N(0, 1700, 1600, 0.06, 'sine', 0.6), N(0, 3400, 3200, 0.035, 'sine', 0.2)],
  ding: [N(0, 2100, 2080, 0.24, 'sine', 0.7), N(0, 4200, 4160, 0.12, 'sine', 0.25)],
  // 助手踢皮球：轻轻的“嘭”
  thump: [N(0, 190, 95, 0.13, 'sine', 0.9), N(0, 380, 200, 0.05, 'triangle', 0.3)],
};

/**
 * 播放一个音效
 * @param volume 0~1
 * @param avatar 形象（决定嗓音高低）
 */
/** 队伍聊天收到新消息的提示音：不跟形象变调；1.2 秒内连着来的只响一次 */
let lastMsg = 0;
export function messageDing(volume = 0.6) {
  const now = Date.now();
  if (now - lastMsg < 1200) return;
  lastMsg = now;
  petSound('msg', volume, '');
}

export function petSound(name: PetSound, volume = 0.5, avatar = 'owl') {
  if (volume <= 0) return;
  const ac = audio();
  if (!ac) return;
  // iOS 切到后台、来电、锁屏后是 interrupted（不是 suspended），也要恢复
  if (ac.state !== 'running') ac.resume().catch(() => undefined);
  const pitch = VOICE[avatar] ?? 1;
  const t0 = ac.currentTime + 0.01;
  for (const n of SOUNDS[name]) {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = n.type ?? 'sine';
    osc.frequency.setValueAtTime(n.from * pitch, t0 + n.at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, n.to * pitch), t0 + n.at + n.dur);
    // 很快起音、慢慢收掉，听起来圆润不刺耳
    const peak = 0.22 * volume * (n.gain ?? 1);
    g.gain.setValueAtTime(0.0001, t0 + n.at);
    g.gain.exponentialRampToValueAtTime(peak, t0 + n.at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t0 + n.at);
    osc.stop(t0 + n.at + n.dur + 0.03);
  }
}
