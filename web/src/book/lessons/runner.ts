import { WORD_HI } from '../context';
import { reactive, watch } from 'vue';
import { speak, stopSpeak } from '@/utils/speech';
import { angleDiff, isDirView } from '../views';
import { setPaperMuted } from '../sound';
import type { Dir, PopAct, PopAsk, PopLesson, PopStep, PopTask, Spread, View } from '../types';

/** Book.vue 暴露出来的东西（组件实例上的 ref 已经自动解包） */
export interface BookApi {
  open: (s: Spread) => Promise<void>;
  go: (s: Spread, dir?: 1 | -1) => Promise<void>;
  replace: (s: Spread) => void;
  setView: (v: View | Dir) => void;
  tweenVal: (id: string, to: number, ms?: number) => Promise<void>;
  move: (id: string, to?: [number, number], from?: [number, number], ms?: number, walk?: boolean) => Promise<void>;
  show: (id: string, on: boolean) => Promise<void>;
  hop: (id: string) => Promise<void>;
  setTalk: (id: string) => void;
  resetActors: () => void;
  placeNow: (id: string, to: [number, number]) => void;
  shown: Record<string, boolean>;
  /** 找一找：纸片上方大字显示的名字 */
  words: Record<string, string>;
  view: View;
  vals: Record<string, number>;
  opened: Record<string, boolean>;
  focus: string[];
  busy: boolean;
  cur: Spread | null;
  closed: boolean;
}

export type Mode = 'interactive' | 'lecture';
export type Phase = 'idle' | 'say' | 'task' | 'ask' | 'end' | 'finish' | 'done';

const CANCEL = Symbol('cancel');
// 讲课时书自己说的话。故事课的声音是提前合成的（后端 course/story_voice.go 按这些话和拼句子的方式列出要合成的句子），改了要两边一起改
const PRAISE = ['做到了！', '真棒！', '太厉害了！', '对啦！'];
const RIGHT = ['答对啦！', '完全正确！', '你真会观察！'];
const FOUND = ['找到啦！', '对啦！', '真会找！'];
// 数一数（打磨第 10 条）：只有这一课有数一数时才进 StoryLines（后端 story_voice.go 一字不差）
export const COUNTED = '这个数过啦。';
export const COUNT_LEFT = '还有没数到的，找一找。';
export const COUNT_WRONG = '不是这个哦。';
/** 一到二十的读法（数到几读几） */
export const CN_NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十'];
/** 数完说的那句：“数到 5，一共 5 朵！” */
export const countTotal = (n: number, unit: string) => `数到 ${n}，一共 ${n} ${unit}！`;
/** 英文数一数（英语课 lang:'en'；后端 story_voice.go 的 runnerNumsEn、countTotalEn 一字不差，慢读合成） */
export const EN_NUMS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
export const countTotalEn = (n: number, unit: string) => `${EN_NUMS[n - 1][0].toUpperCase()}${EN_NUMS[n - 1].slice(1)} ${unit}!`;
const GUESSED = '你猜好啦，我们掀开看看！';
/** 学过的课停在封面，8 秒没动助手说的话（产品 12-22；后端 runnerFixed 里也有） */
export const LEARNED_INVITE = '这课你学过啦，想再听一遍就点这里。';
/** 读选项时前面那半句（2026-12-22 打磨清单第 7 条：选项要读出来，不认字的孩子也能选）；后端 story_voice.go 的 runnerOptNo 一样 */
export const OPT_NO = ['第 1 个，', '第 2 个，', '第 3 个，', '第 4 个，'];
/** 一个选项读出来的样子：有字读“第 1 个，xx”，只有图读“第 1 个” */
/** 作业页读的固定句（后端 story_voice.go 的 runnerHomework 一样） */
export const JUDGE_ASK = '对，还是错？';
export const RIGHT_AGAIN = '对啦！改对了！';
export const answerIs = (opt: string) => `答案是“${opt}”。`;
export const optSay = (i: number, text?: string) => (text ? [OPT_NO[i], text] : [OPT_NO[i]]);
/** 故事讲完的纸条（2026-12-22 打磨第 9 条；后端 story_voice.go 的 runnerFixed 一样，一字不差） */
export const LEARNED_HEAD = '今天我学会了！';
export const STORY_END = '故事讲完啦！';
export const BADGE_ASK = '点一下徽章，把它挂到书屋的荣誉墙上！';
export const BADGE_HUNG = '挂好啦！回到书屋就能看到它。';
export const GO_HOMEWORK = '我们去做一做作业吧！';

/** 这一课的故事徽章：最后一页里最后一个 gain（没有就是 null） */
export function finalGain(lesson: PopLesson): (PopAct & { op: 'gain' }) | null {
  const last = lesson.spreads[lesson.spreads.length - 1];
  let got: (PopAct & { op: 'gain' }) | null = null;
  for (const s of last?.steps ?? []) for (const a of s.acts ?? []) if (a.op === 'gain') got = a;
  return got;
}

/**
 * 立体书讲课：一步一步讲（朗读 + 字幕），纸片跟着动；
 *   互动模式：遇到任务停下来等孩子动手（转书、掀翻盖、拧转盘……），遇到提问等孩子选，一页讲完等孩子翻页；
 *   讲座模式：任务替孩子做、提问倒数 3 秒公布答案，自动翻页。切换模式马上生效。
 */
/** 互动反馈（播放器在孩子刚点的地方演）：good 点对（闪光 + 叮铃）、small 找到一样（只闪光）、bad 点错（红叉 + 打断的蜂鸣） */
export type Fx = 'good' | 'small' | 'bad';

export function useRunner(
  getBook: () => BookApi | null,
  opts: {
    voice: () => string;
    goSpread: (i: number, dir: 1 | -1) => Promise<void>;
    fx?: (kind: Fx) => void;
    /** 这一课讲完后真的有作业页（没有就不说“最后做一做作业”） */
    hasHomework?: () => boolean;
    /** 故事徽章演到了（最后一页最后一个 gain，真的演出来时；往回跳步补书包、⏭ 跳过都不算） */
    onBadge?: (a: { emoji: string; name: string }) => void;
  },
) {
  const fx = (k: Fx) => opts.fx?.(k);
  // 新的一课声音是开着的（上一课的静音不带过来）
  setPaperMuted(false);
  const st = reactive({
    lesson: null as PopLesson | null,
    si: 0,
    k: 0,
    mode: 'interactive' as Mode,
    muted: false,
    playing: false,
    phase: 'idle' as Phase,
    say: '',
    task: null as PopTask | null,
    ask: null as PopAsk | null,
    picked: -1,
    wrong: 0,
    revealed: false,
    countdown: 0,
    tapped: '',
    /** 任务提示换成这一句（找一找：现在要找的东西） */
    taskHint: '',
    /** 找一找：已经找到的纸片 */
    found: [] as string[],
    /** 数一数：已经数过的纸片（按数的先后） */
    counted: [] as string[],
    /** 数一数：孩子点了“帮我做”，助手从停下的地方接着数 */
    helping: false,
    praise: '',
    /** 书包：故事里一路得到的东西（gain） */
    bag: [] as { emoji: string; name: string }[],
    /** 刚放进书包的那样（屏幕中间闪一下） */
    justGot: null as { emoji: string; name: string } | null,
    /** 提问卡上的一句：选错时为什么不对 */
    note: '',
    /** “帮我做”出现了没有（2026-12-21 S2：点错过一次或 8 秒没动才出现；找一找一直有） */
    helpReady: false,
    /** 20 秒没动：“帮我做” / “按住看图”亮起来轻轻跳（S1） */
    nudge: false,
    /** 8 秒没动的换角度任务：对应的按钮闪一下 */
    nudgeView: '' as string,
    /** 学习助手小头像冒出来的提醒（孩子 8 秒没动时，S9）；孩子一动就收起 */
    remind: '',
    /** 提问卡正在读第几个选项（那个亮一下）；-1 没在读 */
    reading: -1,
    /** 讲完过的页（没讲完过的页往后滑不翻，S4） */
    doneSpreads: [] as number[],
    /**
     * 故事讲完的纸条（打磨第 9 条）：lines 今天学会的话、lit 读到第几句（-1 还没读）、badge 故事徽章、
     * step 走到哪（read 读句子 → badge 等孩子点徽章 → button 出“去做作业”按钮）、hung 挂好了没有
     */
    finish: null as null | {
      lines: string[];
      lit: number;
      badge: { emoji: string; name: string } | null;
      step: 'read' | 'badge' | 'button';
      hung: boolean;
      /** 正在读第几句（读完 -1：读过的都是“读过了”，不留黄底） */
      cur: number;
    },
  });
  // ---------------------------------------------------------------- 孩子不动有人管（S1）
  /** 孩子最后一次动手（点、拖、选）的时间：播放器在孩子按下屏幕时调 poke() */
  let lastPoke = Date.now();
  /**
   * 等孩子的时候盯着：8 秒没动做 remind（重说提示、要点的跳一下），20 秒没动做 long（亮起“帮我做”）；
   * 孩子一动就重新计时、又能再提醒。讲座模式、暂停时不管。返回停掉的函数（打断时也会停）
   */
  function idleWatch(remind: () => void, long: () => void) {
    lastPoke = Date.now();
    let r = false;
    let l = false;
    const iv = window.setInterval(() => {
      if (st.mode !== 'interactive') return;
      const idle = Date.now() - lastPoke;
      if (idle < 8000) {
        r = l = false;
        return;
      }
      if (!r) {
        r = true;
        remind();
      }
      if (idle >= 20000 && !l) {
        l = true;
        long();
      }
    }, 500);
    const stop = () => {
      clearInterval(iv);
      st.nudge = false;
      st.nudgeView = '';
      st.remind = '';
    };
    aborts.push(stop);
    return stop;
  }
  /** 选错时演后果把书转走了：记下原来的角度，答完转回来 */
  let turnedFrom: View | null = null;
  /** 第几次选：选错的那句说完时，只处理最近一次选的 */
  let pickToken = 0;
  let gotTimer = 0;
  /** 这一课的故事徽章这次真的演到了（跳过那一步不算） */
  let badgeGot = false;
  function gain(a: { emoji: string; name: string }, show: boolean) {
    if (!st.bag.some((x) => x.name === a.name)) st.bag.push({ emoji: a.emoji, name: a.name });
    if (!show) return;
    // 全屏出一张卡（GotCard），2 秒后出名字；点一下或 5.2 秒后收进书包
    st.justGot = { emoji: a.emoji, name: a.name };
    clearTimeout(gotTimer);
    gotTimer = window.setTimeout(() => (st.justGot = null), 5200);
    readGot(st.justGot);
  }
  /**
   * 卡片名字出来时读名字（产品 12-22）：这一步的话还在讲就等讲完；讲的话里已经说过这个名字就不读；孩子已经点卡片收起来了也不读
   */
  function readGot(card: { name: string }) {
    if (st.say.includes(card.name)) return;
    void (async () => {
      await sleep(2000); // 名字 2 秒后才出来（GotCard）
      await until(() => talk.n === 0 || st.justGot !== card);
      if (st.justGot !== card) return;
      await voice([card.name]);
    })().catch(() => undefined);
  }
  /** 点一点：点错了几次（每个任务重新数） */
  let tapMiss = 0;
  /** 到第 si 页第 k 步之前，书包里该有的东西（往回翻、跳步时重新算） */
  function bagAt(lesson: PopLesson, si: number, k: number) {
    st.bag = [];
    lesson.spreads.forEach((sp, i) => {
      if (i > si) return;
      const steps = i < si ? sp.steps : sp.steps.slice(0, k);
      for (const s of steps) for (const a of s.acts ?? []) if (a.op === 'gain') gain(a, false);
    });
  }

  // ---------------------------------------------------------------- 可以随时打断的等待
  let epoch = 0;
  let aborts: (() => void)[] = [];
  const guard = <T>(p: Promise<T>) => {
    const e = epoch;
    return new Promise<T>((res, rej) => {
      const ab = () => rej(CANCEL);
      aborts.push(ab);
      // 等完了就把自己从 aborts 里摘掉（架构师 数一数第 1 轮可以等 2：原来要到 interrupt 才清，帮着数 20 个约堆 260 个）
      const off = () => {
        const i = aborts.indexOf(ab);
        if (i >= 0) aborts.splice(i, 1);
      };
      p.then(
        (v) => {
          off();
          if (e === epoch) res(v);
          else rej(CANCEL);
        },
        (err) => {
          off();
          rej(err);
        },
      );
    });
  };
  const sleep = (ms: number) => guard(new Promise<void>((r) => setTimeout(r, ms)));
  function interrupt() {
    epoch++;
    const list = aborts;
    aborts = [];
    list.forEach((f) => f());
    stopSpeak();
  }
  /** 等到条件成立 */
  function until(cond: () => boolean) {
    return guard(
      new Promise<void>((res) => {
        let done = false;
        let stop: (() => void) | null = null;
        const ab = () => stop?.();
        stop = watch(
          cond,
          (v) => {
            if (v && !done) {
              done = true;
              res();
              queueMicrotask(() => {
                stop?.();
                const i = aborts.indexOf(ab);
                if (i >= 0) aborts.splice(i, 1);
              });
            }
          },
          { immediate: true },
        );
        aborts.push(ab);
        if (done) stop();
      }),
    );
  }

  /**
   * 朗读的参数：故事课带着提前合成好的声音（lesson.voice：这句话 → 地址，CosyVoice 3），只放这个；没合成的句子不出声。
   * parts：拼起来的句子分段读，每段对得上提前合成的一句
   */
  function speakOpts(parts?: string[]) {
    const pre = st.lesson?.voice;
    return { parts, preset: pre ? (t: string) => pre[t] : undefined };
  }

  /** 正在讲的话有几句（读书包卡片的名字要等讲完；要能 watch，所以是 reactive） */
  const talk = reactive({ n: 0 });
  function say(text: string, parts?: string[]): Promise<void> {
    st.say = text;
    if (!text) return Promise.resolve();
    if (st.muted) return sleep(Math.min(9000, 800 + text.length * 170));
    talk.n++;
    return guard(
      new Promise<void>((res) => {
        let done = false;
        const fin = () => {
          if (!done) {
            done = true;
            talk.n--;
            res();
          }
        };
        speak(text, { ...speakOpts(parts), onEnd: fin });
        // 万一朗读没有回音，也别卡住（服务器慢时前端最多等 8 秒才改用浏览器语音，所以至少等 9 秒）
        setTimeout(fin, 9000 + text.length * 400);
      }),
    );
  }
  const pickOne = (list: string[]) => list[Math.floor(Math.random() * list.length)];
  /** 读一句但不换字幕（读选项）：读完或被打断（孩子选了、跳步）就往下 */
  function voice(parts: string[]): Promise<void> {
    const text = parts.join('');
    if (st.muted) return sleep(Math.min(4000, 600 + text.length * 170));
    return guard(
      new Promise<void>((res) => {
        speak(text, { ...speakOpts(parts), onEnd: res });
        setTimeout(res, 9000 + text.length * 400);
      }),
    );
  }
  /**
   * 说完问题按顺序读选项，读到哪个哪个亮（讲座模式、点点看模式都读）。
   * 点点看模式边读边能点：一点选项马上停读、判对错，不算听（用户 01-01 第 2 次定：照原来默认读，点答案就判，不触发朗读；
   * 8f7a3f5 改成不读以后，一二年级纯文字选项只能瞎猜，产品设计师不通过）；要再听一个点选项角上的 🔊
   */
  /** 孩子点了 🔊 自己听：顺着读就停下，不抢他的 */
  let optManual = 0;
  async function readOptions(q: PopAsk) {
    const m = optManual;
    try {
      for (let i = 0; i < q.options.length; i++) {
        if (st.picked >= 0 || st.ask !== q || optManual !== m) break;
        st.reading = i;
        await voice(optSay(i, q.options[i].text));
        if (optManual !== m) return;
        await sleep(250);
      }
    } finally {
      if (optManual === m) st.reading = -1;
    }
  }

  // ---------------------------------------------------------------- 任务
  function taskDone(t: PopTask): boolean {
    const b = getBook();
    if (!b) return false;
    switch (t.type) {
      case 'view':
        return isDirView(b.view, t.dir);
      case 'open':
        return !!b.opened[t.id];
      case 'tap':
        return st.tapped === t.id;
      case 'find':
        return t.asks.every((id) => st.found.includes(id));
      case 'count':
        return t.things.every((id) => st.counted.includes(id));
      case 'set': {
        const it = b.cur?.items?.find((x) => x.id === t.id);
        const v = b.vals[t.id] ?? 0;
        return it?.kind === 'wheel' ? Math.abs(angleDiff(v, t.value)) <= 25 : Math.round(v) === t.value;
      }
    }
  }
  async function doTask(t: PopTask) {
    const b = getBook();
    if (!b) return;
    if (t.type === 'find') {
      // 帮我做：替孩子点现在要找的那个
      const id = t.asks.find((x) => !st.found.includes(x));
      if (id) st.tapped = id;
      return;
    }
    if (t.type === 'count') {
      // 帮我做：助手从孩子停下的地方接着数（runCount 里每个数字 1.0～1.6 秒，要让孩子看着数）；按钮收起、提醒停掉（产品 第 10 条第 1 轮）
      st.helping = true;
      st.helpReady = false;
      st.nudge = false;
      st.remind = '';
      return;
    }
    if (t.type === 'view') {
      b.setView(t.dir);
      await sleep(1100);
    } else if (t.type === 'open') {
      b.opened[t.id] = true;
      await sleep(900);
    } else if (t.type === 'set') {
      await guard(b.tweenVal(t.id, t.value, 1300));
      await sleep(300);
    } else {
      // 点一点：替孩子点（藏着的先让它出场），点完任务才算做完
      b.shown[t.id] = true;
      b.focus = [t.id];
      await sleep(700);
      st.tapped = t.id;
    }
  }
  async function act(a: PopAct) {
    const b = getBook();
    if (!b) return;
    if (a.op === 'view') b.setView(a.view);
    else if (a.op === 'set') await guard(b.tweenVal(a.id, a.value, 1000));
    else if (a.op === 'move') await guard(b.move(a.id, a.to, a.from, a.ms ?? 1400, a.walk));
    else if (a.op === 'show' || a.op === 'hide') await guard(b.show(a.id, a.op === 'show'));
    else if (a.op === 'hop') await guard(b.hop(a.id));
    else if (a.op === 'wait') await sleep(a.ms);
    else if (a.op === 'gain') {
      // 故事徽章演到就存（产品 12-22：“挂上”只是仪式）
      if (st.lesson && a === finalGain(st.lesson)) {
        badgeGot = true;
        opts.onBadge?.(a);
      }
      // 等卡片收进书包再往下演
      gain(a, true);
      await until(() => !st.justGot);
    }
    else b.opened[a.id] = a.op === 'open';
  }
  /** 往回跳步 / 从中间开始讲：前面几步的动作直接摆到结果 */
  function actNow(a: PopAct) {
    const b = getBook();
    if (!b) return;
    if (a.op === 'set') b.vals[a.id] = a.value;
    else if (a.op === 'move' && a.to) b.placeNow(a.id, a.to);
    else if (a.op === 'show' || a.op === 'hide') b.shown[a.id] = a.op === 'show';
    else if (a.op === 'open' || a.op === 'close') b.opened[a.id] = a.op === 'open';
  }
  /** 演完“选错的后果”以后，把书转回这一步原来的角度 */
  function turnBack() {
    const b = getBook();
    const v = turnedFrom;
    turnedFrom = null;
    if (b && v) b.setView(v);
  }
  /** 说一句插话（选错、拉错时）：打断上一句插话，不打断讲课流程；onEnd 在说完或被打断时调用一次 */
  function aside(text: string, onEnd?: () => void, parts?: string[]) {
    st.say = text;
    stopSpeak();
    let done = false;
    const fin = () => {
      if (done) return;
      done = true;
      onEnd?.();
    };
    if (st.muted) {
      if (onEnd) window.setTimeout(fin, 800 + text.length * 170);
      return;
    }
    speak(text, { ...speakOpts(parts), onEnd: fin });
    // 朗读没回音也别卡住
    if (onEnd) window.setTimeout(fin, 9000 + text.length * 400);
  }

  /** 点一点时点错了：红叉 + 蜂鸣，打断正在说的话；第一次说一句提示，第二次起要点的那个跳一下、一闪一闪 */
  function wrongTap(t: Extract<PopTask, { type: 'tap' }>) {
    fx('bad');
    stopSpeak();
    tapMiss++;
    st.helpReady = true;
    const b = getBook();
    if (tapMiss === 1) aside(`不是这个哦，${t.hint}。`, undefined, ['不是这个哦。', t.hint]);
    else if (b) {
      b.focus = [t.id];
      void guard(b.hop(t.id)).catch(() => undefined);
    }
  }

  // ---------------------------------------------------------------- 找一找
  /**
   * 角色一样一样地要，孩子在画面里点（参考 Papermorph 的 listen-and-find）：
   *   点到别的：出红叉、响一声蜂鸣（onTap 里），那样东西跳一下、头上冒出名字、念出来，再问一遍；错第 2 次要找的跳一下，第 3 次起一闪一闪；
   *   5 秒没动静要找的跳一下，20 秒还没找到角色说“看，在这儿！”算找到（不会卡住）；讲座模式直接一个个指出来
   */
  async function runFind(t: Extract<PopTask, { type: 'find' }>, who: string) {
    const b = getBook();
    if (!b) return;
    const wordOf = (id: string) => t.things.find((x) => x.id === id)?.word ?? '';
    const asking = (text: string) => {
      b.setTalk(t.who ?? who);
      return say(text).finally(() => b.setTalk(''));
    };
    // 要点的东西都先出场
    for (const x of t.things) b.shown[x.id] = true;
    st.found = [];
    let wordTimer = 0;
    const flash = (id: string, word: string) => {
      b.words[id] = word;
      clearTimeout(wordTimer);
      // 点错的那个名字过一会儿收起来；找到的一直留着
      wordTimer = window.setTimeout(() => {
        if (!st.found.includes(id)) delete b.words[id];
      }, 1600);
    };
    aborts.push(() => clearTimeout(wordTimer));
    for (const id of t.asks) {
      if (st.found.includes(id)) continue;
      const word = wordOf(id);
      st.taskHint = `找一找：${word}`;
      st.tapped = '';
      await asking(`${word}在哪里？点一点它。`);
      let misses = 0;
      let waited = 0;
      while (!st.found.includes(id)) {
        if (st.mode === 'lecture') {
          b.focus = [id];
          await sleep(900);
          st.tapped = id;
        }
        // 等孩子点；每 5 秒提醒一下，20 秒还没找到就指给他看
        let timedOut = false;
        const timer = window.setTimeout(() => (timedOut = true), 5000);
        aborts.push(() => clearTimeout(timer));
        try {
          await until(() => !!st.tapped || timedOut || st.mode === 'lecture');
        } finally {
          clearTimeout(timer);
        }
        const hit = st.tapped;
        st.tapped = '';
        if (!hit) {
          if (st.mode === 'lecture') continue;
          waited += 5;
          if (waited >= 20) {
            b.focus = [id];
            await asking(`看，${word}在这儿！`);
            st.found.push(id);
          } else void guard(b.hop(id)).catch(() => undefined);
          continue;
        }
        waited = 0;
        if (hit === id) {
          st.found.push(id);
          break;
        }
        const other = wordOf(hit);
        if (!other) continue; // 点到的不是这一页要认的东西
        misses++;
        flash(hit, other);
        void guard(b.hop(hit)).catch(() => undefined);
        await say(other);
        if (misses >= 3) b.focus = [id];
        else if (misses === 2) void guard(b.hop(id)).catch(() => undefined);
        await asking(`${word}在哪儿呢？`);
      }
      // 找到了：跳一下、名字留在头上、念出来
      b.focus = [];
      b.words[id] = word;
      void guard(b.hop(id)).catch(() => undefined);
      const cheer = st.mode === 'interactive' ? pickOne(FOUND) : '';
      await say(`${word}！${cheer}`, cheer ? [word, cheer] : [word]);
    }
    st.taskHint = '';
  }

  // ---------------------------------------------------------------- 数一数
  /** 这一课第一次点到数过的才说“这个数过啦。” */
  let countedSaid = false;
  /**
   * 点到一个（孩子点的、帮我做 / 讲座模式替他点的都走这里，在 onTap 里当场记，不靠 st.tapped：
   * 孩子连着点不会少数，架构师 12-23）。数过的跳一下；不该数的红叉（角色等有名字牌的不理）
   */
  function countTap(t: Extract<PopTask, { type: 'count' }>, id: string, byKid: boolean) {
    const b = getBook();
    if (!b) return;
    if (t.things.includes(id)) {
      if (st.counted.includes(id)) {
        void guard(b.hop(id)).catch(() => undefined);
        if (byKid && !countedSaid) {
          countedSaid = true;
          aside(COUNTED);
        }
        return;
      }
      st.counted.push(id);
      const n = st.counted.length;
      b.words[id] = String(n);
      if (b.focus.includes(id)) b.focus = [];
      fx('small');
      void guard(b.hop(id)).catch(() => undefined);
      const done = n >= t.things.length;
      // 数满的那一刻先出任务（再点不会掐断“一共几”）
      if (done) st.phase = 'say';
      // 读数字：打断上一个，孩子点得快就跟着快；数满的那个读完再说“一共几”（runCount 里等）
      const word = (t.lang === 'en' ? EN_NUMS : CN_NUMS)[n - 1];
      st.say = word;
      stopSpeak();
      // 每个数字都记什么时候开始读：帮着数时等它读完再数下一个，数满时读完再说“一共几”
      const mine = (lastNum = Date.now());
      if (st.muted) lastNum = 0;
      else speak(word, { ...speakOpts([word]), onEnd: () => lastNum === mine && (lastNum = 0) });
      return;
    }
    if (!byKid) return;
    const it = b.cur?.items?.find((x) => x.id === id);
    // 不该数的：立着的、不在要数的里面、没有名字牌（角色有名字牌：不算错，没有反应）
    if (it && it.kind === 'stand' && !it.label) {
      fx('bad');
      st.helpReady = true;
      aside(`${COUNT_WRONG}${t.hint}。`, undefined, [COUNT_WRONG, t.hint]);
    }
  }
  /**
   * 帮我做 / 讲解 / 8 秒提醒 / 滑动时跳一下的“下一个”（产品 第 10 条第 2 轮）：things 已按读书的顺序排好（一排一排、排里从左到右），
   * 从孩子最后点的那个往后找没数过的，找到底回到开头补漏的；还没数就从第一个开始
   */
  function countNext(t: Extract<PopTask, { type: 'count' }>) {
    const last = st.counted[st.counted.length - 1];
    const from = last ? t.things.indexOf(last) + 1 : 0;
    for (let k = 0; k < t.things.length; k++) {
      const id = t.things[(from + k) % t.things.length];
      if (!st.counted.includes(id)) return id;
    }
    return undefined;
  }
  /** 上一个数字什么时候开始读的（0 = 读完了 / 静音）：帮着数、说“一共几”前等它读完 */
  let lastNum = 0;
  async function runCount(t: Extract<PopTask, { type: 'count' }>, who: string) {
    const b = getBook();
    if (!b) return;
    st.counted = [];
    st.helping = false;
    countedSaid = false;
    st.taskHint = t.hint;
    const next = () => countNext(t);
    // 8 秒没动：下一个没数过的跳一下、一闪一闪；一个都没数重说提示，数了一部分说“还有没数到的”
    const stopIdle = idleWatch(
      () => {
        st.helpReady = true;
        const id = next();
        if (id) {
          b.focus = [id];
          void guard(b.hop(id)).catch(() => undefined);
        }
        const text = st.counted.length ? COUNT_LEFT : t.hint;
        st.remind = text;
        aside(text);
      },
      () => (st.nudge = true),
    );
    try {
      while (st.counted.length < t.things.length) {
        if (st.mode === 'lecture' || st.helping) {
          // 至少 1.0 秒，再等这个数字读完，最多 1.6 秒（“十一”～“二十”两个字，0.7 秒会被切断：产品 第 10 条第 1 轮）
          const t0 = Date.now();
          await sleep(1000);
          while (lastNum && Date.now() - t0 < 1600) await sleep(50);
          const id = next();
          if (id) {
            lastPoke = Date.now();
            countTap(t, id, false);
          }
          continue;
        }
        await until(() => st.counted.length >= t.things.length || st.mode === 'lecture' || st.helping);
      }
    } finally {
      stopIdle();
      st.taskHint = '';
      st.helping = false;
    }
    b.focus = [];
    // 最后那个数字读完再说（静音时稍停一下）
    const t0 = Date.now();
    // lastNum 不是响应式的、时间也不会触发 watch：按时间轮询，不能用 until（测试 12-23：数完卡住，总数那句不出来）
    while (lastNum && Date.now() - t0 < 1200) await sleep(50);
    if (st.muted) await sleep(500);
    fx('good');
    const last = st.counted[st.counted.length - 1];
    if (last) {
      // 最后数到的那个数字签强调（设计总监 数一数第 1 轮）
      b.words[WORD_HI] = last;
      void guard(b.hop(last)).catch(() => undefined);
    }
    const n = t.things.length;
    // 镜头只在换页时动（engine.setShot），数一数到“一共几”说完都不动；setTalk 只挪景深焦点
    b.setTalk(t.who ?? who);
    try {
      // 不再说“真棒”：“一共几”这句本身就是具体的夸奖（产品 第 10 条）
      const total = t.lang === 'en' ? countTotalEn(n, t.unit) : countTotal(n, t.unit);
      await say(total, [total]);
    } finally {
      b.setTalk('');
    }
  }

  // ---------------------------------------------------------------- 一步
  async function runStep(step: PopStep) {
    const b = getBook();
    if (!b) return;
    st.task = null;
    st.ask = null;
    st.praise = '';
    st.helpReady = false;
    st.nudge = false;
    st.nudgeView = '';
    b.focus = step.focus ?? [];
    if (step.view) b.setView(step.view);
    // 动作一个接一个演，和朗读同时进行；都演完、读完再往下
    const acts = step.acts ?? [];
    // 先定谁在说话再开演：第一个 hop 一开始就按头顶那一摞（名字牌 + 说话三个点）定跳多高（测试员 3428d2c：1024 小红边说边跳，名字牌离书名条只剩 5）
    b.setTalk(step.who ?? '');
    const acting = (async () => {
      for (const a of acts) await act(a);
    })();
    acting.catch(() => undefined); // 被打断时不报“未处理”，下面 await 照样会抛出
    st.phase = 'say';
    try {
      await say(step.say);
    } finally {
      b.setTalk('');
    }
    await acting;

    if (step.task?.type === 'count') {
      const t = step.task;
      st.task = t;
      st.phase = 'task';
      try {
        await runCount(t, step.who ?? '');
      } finally {
        st.task = null;
      }
    } else if (step.task?.type === 'find') {
      const t = step.task;
      st.task = t;
      st.phase = 'task';
      st.helpReady = true;
      try {
        await runFind(t, step.who ?? '');
      } finally {
        st.taskHint = '';
      }
      st.task = null;
      if (st.mode === 'interactive') {
        fx('good');
        st.praise = '全都找到啦！';
        await say(st.praise);
      }
    } else if (step.task) {
      const t = step.task;
      if (!taskDone(t)) {
        st.task = t;
        st.phase = 'task';
        st.tapped = '';
        tapMiss = 0;
        // 拉条停在不对的格子上：停稳了（0.6 秒）就说说为什么不对
        let stopWrong: (() => void) | null = null;
        if (t.type === 'set' && t.wrong) {
          const said = new Set<number>();
          let timer = 0;
          const w = watch(
            () => Math.round(b.vals[t.id] ?? 0),
            (v) => {
              clearTimeout(timer);
              const text = t.wrong?.[v];
              if (v === t.value || !text) return;
              timer = window.setTimeout(() => {
                if (st.task !== t || st.mode !== 'interactive') return;
                // 同一个格子第二次只提示一句短的
                st.helpReady = true;
                aside(said.has(v) ? '这个试过啦，换一个。' : text);
                said.add(v);
              }, 600);
            },
          );
          stopWrong = () => {
            clearTimeout(timer);
            w();
          };
          aborts.push(stopWrong);
        }
        // 8 秒没动：重说提示、要点的东西跳一下（换角度就让那个按钮闪），“帮我做”出现；20 秒：“帮我做”亮起来
        const stopIdle = idleWatch(
          () => {
            st.helpReady = true;
            if (t.type === 'view') st.nudgeView = t.dir;
            else {
              b.focus = [t.id];
              if (t.type === 'tap') b.shown[t.id] = true;
              void guard(b.hop(t.id)).catch(() => undefined);
            }
            st.remind = t.hint;
            aside(t.hint);
          },
          () => (st.nudge = true),
        );
        try {
          if (st.mode === 'interactive') await until(() => taskDone(t) || st.mode === 'lecture');
        } finally {
          stopWrong?.();
          stopIdle();
        }
        // 孩子自己做到的：闪光 + 叮铃（点一点在 onTap 里已经演过了）
        const byKid = taskDone(t);
        if (!byKid) await doTask(t);
        else if (t.type !== 'tap') fx('good');
        st.task = null;
        if (st.mode === 'interactive') {
          st.praise = pickOne(PRAISE);
          await say(st.praise);
        }
      }
    }

    if (step.ask) {
      const q = step.ask;
      st.ask = q;
      st.note = '';
      st.picked = -1;
      st.wrong = 0;
      st.revealed = false;
      st.phase = 'ask';
      if (st.mode === 'lecture') await readOptions(q);
      else {
        // 不 await 读完：读的时候孩子就能点，点了（pick 里停读）马上往下判；8 秒没动的提醒等读完或点了再开始计
        const picked = until(() => st.picked >= 0 || st.mode === 'lecture' || st.ask !== q);
        const reading = readOptions(q);
        picked.catch(() => undefined);
        reading.catch(() => undefined);
        await Promise.race([reading, picked]);
      }
      if (q.guess) {
        // 猜一猜（S3）：选什么都接住，不判对错，接着往下揭晓
        if (st.mode === 'interactive') {
          const stopIdle = idleWatch(
            () => {
              st.remind = q.q;
              aside(step.say || q.q);
            },
            () => (st.nudge = true),
          );
          try {
            await until(() => st.picked >= 0 || st.mode === 'lecture');
          } finally {
            stopIdle();
          }
        }
        stopSpeak();
        if (st.picked >= 0) await say(GUESSED);
        else await sleep(1200);
        st.ask = null;
        b.focus = [];
        return;
      }
      if (st.mode === 'interactive') {
        // 8 秒没动重说一遍问题；20 秒“按住看图”亮起来，再说一遍
        const again = () => {
          st.remind = q.q;
          aside(step.say || q.q);
        };
        const stopIdle = idleWatch(again, () => {
          st.nudge = true;
          again();
        });
        try {
          await until(() => st.picked === q.answer || st.revealed || st.mode === 'lecture');
        } finally {
          stopIdle();
        }
      }
      if (st.picked !== q.answer && !st.revealed) {
        // 讲座模式：倒数 3 秒公布答案
        for (st.countdown = 3; st.countdown > 0; st.countdown--) await sleep(900);
        st.revealed = true;
      }
      stopSpeak();
      turnBack();
      const head = st.picked === q.answer && !st.revealed ? pickOne(RIGHT) : `答案是第 ${q.answer + 1} 个。`;
      await say(head + q.explain, [head, q.explain]);
      await sleep(400);
      st.ask = null;
    }
    b.focus = [];
  }

  async function runFrom() {
    interrupt();
    const lesson = st.lesson;
    if (!lesson) return;
    st.playing = true;
    try {
      const sp = lesson.spreads[st.si];
      const b = getBook();
      // 选错演后果把书转走了、还没转回来就跳步 / 暂停：先转回来
      turnBack();
      bagAt(lesson, st.si, st.k);
      if (b) {
        b.resetActors();
        for (const step of sp.steps.slice(0, st.k)) {
          for (const a of step.acts ?? []) actNow(a);
          // 找一找让能点的东西都出场了
          if (step.task?.type === 'find') for (const x of step.task.things) b.shown[x.id] = true;
        }
      }
      st.finish = null;
      while (st.k < sp.steps.length) {
        await runStep(sp.steps[st.k]);
        st.k++;
        await sleep(350);
      }
      // 最后一页讲完：出“今天我学会了”纸条（星辰学院的书不出，它有自己的检查）
      if (st.si === lesson.spreads.length - 1 && lesson.subject !== 'academy' && (lesson.learned?.length || (badgeGot && finalGain(lesson)))) {
        await runFinish(lesson);
        return;
      }
      st.phase = 'end';
      st.playing = false;
      if (!st.doneSpreads.includes(st.si)) st.doneSpreads.push(st.si);
      if (st.mode === 'lecture') {
        await sleep(1400);
        await nextSpread();
      } else {
        await until(() => st.mode === 'lecture');
        await nextSpread();
      }
    } catch (e) {
      if (e !== CANCEL) throw e;
    }
  }

  /**
   * 故事讲完的纸条（产品 12-22 打磨第 9 条）：标题 → 一句一句读今天学会的（读到哪句哪句亮）→ 点徽章挂上荣誉墙
   * （8 秒没动重说一次、20 秒没动助手替孩子挂；讲座模式 1.5 秒自己挂）→ 出“去做作业”按钮（讲座模式 1.4 秒后自己翻）
   */
  async function runFinish(lesson: PopLesson, skip = false) {
    const lines = lesson.learned ?? [];
    // 用 ⏭ 跳过了发徽章那步：徽章没给、没存，纸条上也不出（测试 12-23：出了徽章又说“挂好啦”，墙上却没有）
    const g = badgeGot ? finalGain(lesson) : null;
    st.phase = 'finish';
    st.playing = false;
    if (!st.doneSpreads.includes(st.si)) st.doneSpreads.push(st.si);
    st.finish = { lines, lit: skip ? lines.length - 1 : -1, badge: g ? { emoji: g.emoji, name: g.name } : null, step: 'read', hung: false, cur: -1 };
    // 纸条上点 ⏭：字幕别停在点之前那句（测试 12-23）
    if (skip) st.say = '';
    const f = st.finish;
    // 徽章、按钮一出纸条就在（用户 01-01：原来要把学会的一句句读完才出徽章，这十几秒孩子什么也点不了，像卡住了）；
    // 读的时候点了徽章就不往下读了，直接挂上
    if (!skip) {
      await say(lines.length ? LEARNED_HEAD : STORY_END);
      for (let i = 0; i < lines.length && !f.hung; i++) {
        f.lit = i;
        f.cur = i;
        await say(lines[i]);
        // 读完这句：250 ms 变“读过了”，停 300 ms 再往下（设计总监 第 1 轮）
        f.cur = -1;
        await sleep(550);
      }
    }
    f.cur = -1;
    if (f.hung && !skip) {
      // 读的时候就点了徽章
      f.lit = lines.length - 1;
      f.step = 'badge';
      fx('good');
      await say(BADGE_HUNG);
    } else if (f.badge && !f.hung) {
      f.step = 'badge';
      if (skip) f.hung = true;
      else {
        void say(BADGE_ASK);
        const stop = idleWatch(
          () => {
            st.nudge = true;
            void say(BADGE_ASK);
          },
          () => (f.hung = true),
        );
        await until(() => f.hung || st.mode === 'lecture');
        stop();
        if (!f.hung) {
          await sleep(1500);
          f.hung = true;
        }
        fx('good');
        await say(BADGE_HUNG);
      }
    }
    f.step = 'button';
    if (st.mode === 'lecture') {
      await sleep(1400);
      await nextSpread();
      return;
    }
    const stop = idleWatch(
      () => {
        st.nudge = true;
        if (opts.hasHomework ? opts.hasHomework() : lesson.homework.length > 0) void say(GO_HOMEWORK);
      },
      () => undefined,
    );
    await until(() => st.mode === 'lecture');
    stop();
    await sleep(1400);
    await nextSpread();
  }

  async function gotoSpread(i: number) {
    const lesson = st.lesson;
    if (!lesson) return;
    interrupt();
    // 换页了：上一页演后果前的角度不用再转回去
    turnedFrom = null;
    const dir = i >= st.si ? 1 : -1;
    st.si = Math.max(0, Math.min(lesson.spreads.length, i));
    st.k = 0;
    st.task = null;
    st.ask = null;
    st.say = '';
    st.finish = null;
    if (st.si >= lesson.spreads.length) {
      // 讲完了：翻到作业页
      st.phase = 'done';
      st.playing = false;
      await opts.goSpread(st.si, 1);
      if (lesson.subject === 'academy') void say('讲完啦！接下来做个小检查。');
      else if (opts.hasHomework ? opts.hasHomework() : lesson.homework.length > 0) void say('讲完啦！最后做一做作业，看看你都学会了没有。');
      return;
    }
    st.phase = 'idle';
    await opts.goSpread(st.si, dir as 1 | -1);
    void runFrom();
  }
  const nextSpread = () => gotoSpread(st.si + 1);

  return {
    st,
    countNext: () => (st.task?.type === 'count' ? countNext(st.task) : undefined),
    /** 从第 si 页开始讲（接着讲：前面的页算讲完过，能往回翻、往后快翻） */
    start(lesson: PopLesson, si = 0) {
      st.lesson = lesson;
      badgeGot = false;
      st.si = Math.max(0, Math.min(si, lesson.spreads.length - 1));
      st.k = 0;
      st.doneSpreads = Array.from({ length: st.si }, (_, i) => i);
      st.phase = 'idle';
      void runFrom();
    },
    stop() {
      interrupt();
      st.lesson = null;
      st.phase = 'idle';
      st.playing = false;
      st.say = '';
      clearTimeout(gotTimer);
      st.justGot = null;
    },
    pause() {
      interrupt();
      st.playing = false;
    },
    resume: () => void runFrom(),
    replay() {
      st.k = 0;
      void runFrom();
    },
    prevStep() {
      st.k = Math.max(0, st.k - 1);
      void runFrom();
    },
    nextStep() {
      if (!st.lesson) return;
      // 纸条上点 ⏭：直接到“挂好了、出按钮”
      if (st.phase === 'finish') {
        const lesson = st.lesson;
        interrupt();
        void runFinish(lesson, true).catch((e) => {
          if (e !== CANCEL) throw e;
        });
        return;
      }
      st.k = Math.min(st.lesson.spreads[st.si].steps.length, st.k + 1);
      void runFrom();
    },
    nextSpread,
    /** 纸条上点徽章：挂上荣誉墙 */
    hangBadge() {
      const f = st.finish;
      if (!f || (f.step !== 'badge' && f.step !== 'read') || f.hung) return;
      lastPoke = Date.now();
      f.hung = true;
      // 还在一句句读：停下，runFinish 接着说“挂好啦”
      if (f.step === 'read') stopSpeak();
    },
    /** 纸条上点一句：再读一遍（不影响往下走） */
    replayLine(i: number) {
      const line = st.finish?.lines[i];
      if (!line) return;
      lastPoke = Date.now();
      void voice([line]).catch(() => undefined);
    },
    prevSpread: () => gotoSpread(st.si - 1),
    gotoSpread,
    setMode(m: Mode) {
      st.mode = m;
    },
    toggleMute() {
      st.muted = !st.muted;
      if (st.muted) stopSpeak();
      setPaperMuted(st.muted);
    },
    /** 孩子帮不上忙时：让助手替他做这一步 */
    help() {
      const t = st.task;
      if (t) void doTask(t).catch(() => undefined);
    },
    /** 点选项角上的 🔊：再读一遍这个选项，不算选 */
    readOpt(i: number) {
      const q = st.ask;
      const o = q?.options[i];
      if (!o) return;
      lastPoke = Date.now();
      optManual++;
      st.reading = i;
      const parts = optSay(i, o.text);
      const fin = () => {
        if (st.reading === i) st.reading = -1;
      };
      if (st.muted) {
        window.setTimeout(fin, 1200);
        return;
      }
      speak(parts.join(''), { ...speakOpts(parts), onEnd: fin });
    },
    pick(i: number) {
      const q = st.ask;
      lastPoke = Date.now();
      st.reading = -1;
      if (q?.guess) {
        if (st.picked < 0) {
          optManual++;
          stopSpeak();
          st.picked = i;
          fx('small');
        }
        return;
      }
      if (!q || st.revealed || st.picked === q.answer) return;
      // 点了就判：正在读的选项、提醒、🔊 读的马上停（顺着读也不再往下读），选对接着说“答对啦”、选错说为什么
      optManual++;
      stopSpeak();
      st.picked = i;
      if (i === q.answer) {
        fx('good');
        return;
      }
      fx('bad');
      st.wrong++;
      const w = q.wrong?.[i];
      const e = epoch;
      const token = ++pickToken;
      // 选错的后果：先演出来（比如把书转过去，让孩子自己看到），同时说为什么
      const b = getBook();
      if (w?.acts?.length && b) {
        turnedFrom ??= { ...b.view };
        void (async () => {
          for (const a of w.acts ?? []) await act(a);
        })().catch(() => undefined);
      }
      // 那句话说完（或被打断）：书转回原来的角度让孩子再选；错两次就公布答案。跳步、暂停、又选了一次的都不算
      const after = () => {
        if (e !== epoch || token !== pickToken || st.ask !== q) return;
        turnBack();
        if (st.wrong >= 2 && st.picked !== q.answer) st.revealed = true;
      };
      const text = w ? w.say : st.wrong < 2 ? '再想想，再仔细看看图。' : '';
      st.note = text;
      if (text) aside(text, after);
      else after();
    },
    onTap(id?: string) {
      if (!id) return;
      const t = st.task;
      if (t && st.phase === 'task' && st.mode === 'interactive') {
        if (t.type === 'tap') {
          if (id === t.id) fx('good');
          else wrongTap(t);
        } else if (t.type === 'find') {
          const want = t.asks.find((x) => !st.found.includes(x));
          if (id === want) fx('small');
          else if (t.things.some((x) => x.id === id)) fx('bad');
        } else if (t.type === 'count') {
          lastPoke = Date.now();
          countTap(t, id, true);
          return;
        }
      }
      st.tapped = id;
    },
    /** 孩子按下屏幕（点、拖、转）：重新计时，不用提醒（S1） */
    poke() {
      lastPoke = Date.now();
      st.nudge = false;
      st.nudgeView = '';
      st.remind = '';
    },
    /** 这一页能不能往后翻：讲座模式、讲完过的页、已经讲到页尾都能翻（S4） */
    canTurn() {
      return st.mode === 'lecture' || st.phase === 'end' || st.phase === 'done' || st.doneSpreads.includes(st.si);
    },
    /** 卡片名字出来以后孩子点一下：收进书包，接着讲 */
    closeGot() {
      clearTimeout(gotTimer);
      st.justGot = null;
    },
  };
}

export type Runner = ReturnType<typeof useRunner>;
