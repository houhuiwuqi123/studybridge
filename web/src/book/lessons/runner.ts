import { reactive, watch } from 'vue';
import { prefetchSpeech, speak, stopSpeak } from '@/utils/speech';
import { angleDiff, isDirView } from '../views';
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
  view: View;
  vals: Record<string, number>;
  opened: Record<string, boolean>;
  focus: string[];
  busy: boolean;
  cur: Spread | null;
  closed: boolean;
}

export type Mode = 'interactive' | 'lecture';
export type Phase = 'idle' | 'say' | 'task' | 'ask' | 'end' | 'done';

const CANCEL = Symbol('cancel');
const PRAISE = ['做到了！', '真棒！', '太厉害了！', '对啦！'];
const RIGHT = ['答对啦！', '完全正确！', '你真会观察！'];

/**
 * 立体书讲课：一步一步讲（朗读 + 字幕），纸片跟着动；
 *   互动模式：遇到任务停下来等孩子动手（转书、掀翻盖、拧转盘……），遇到提问等孩子选，一页讲完等孩子翻页；
 *   讲座模式：任务替孩子做、提问倒数 3 秒公布答案，自动翻页。切换模式马上生效。
 */
export function useRunner(getBook: () => BookApi | null, opts: { voice: () => string; goSpread: (i: number, dir: 1 | -1) => Promise<void> }) {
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
    praise: '',
  });

  // ---------------------------------------------------------------- 可以随时打断的等待
  let epoch = 0;
  let aborts: (() => void)[] = [];
  const guard = <T>(p: Promise<T>) => {
    const e = epoch;
    return new Promise<T>((res, rej) => {
      aborts.push(() => rej(CANCEL));
      p.then((v) => (e === epoch ? res(v) : rej(CANCEL)), rej);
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
        stop = watch(
          cond,
          (v) => {
            if (v && !done) {
              done = true;
              res();
              queueMicrotask(() => stop?.());
            }
          },
          { immediate: true },
        );
        aborts.push(() => stop?.());
        if (done) stop();
      }),
    );
  }

  function say(text: string): Promise<void> {
    st.say = text;
    if (!text) return Promise.resolve();
    if (st.muted) return sleep(Math.min(9000, 800 + text.length * 170));
    return guard(
      new Promise<void>((res) => {
        let done = false;
        const fin = () => {
          if (!done) {
            done = true;
            res();
          }
        };
        speak(text, { voice: opts.voice() || undefined, onEnd: fin });
        // 万一朗读没有回音，也别卡住
        setTimeout(fin, 5000 + text.length * 400);
      }),
    );
  }
  const pickOne = (list: string[]) => list[Math.floor(Math.random() * list.length)];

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
      b.focus = [t.id];
      await sleep(700);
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

  // ---------------------------------------------------------------- 一步
  async function runStep(step: PopStep) {
    const b = getBook();
    if (!b) return;
    st.task = null;
    st.ask = null;
    st.praise = '';
    b.focus = step.focus ?? [];
    if (step.view) b.setView(step.view);
    // 动作一个接一个演，和朗读同时进行；都演完、读完再往下
    const acts = step.acts ?? [];
    const acting = (async () => {
      for (const a of acts) await act(a);
    })();
    acting.catch(() => undefined); // 被打断时不报“未处理”，下面 await 照样会抛出
    st.phase = 'say';
    b.setTalk(step.who ?? '');
    try {
      await say(step.say);
    } finally {
      b.setTalk('');
    }
    await acting;

    if (step.task) {
      const t = step.task;
      if (!taskDone(t)) {
        st.task = t;
        st.phase = 'task';
        st.tapped = '';
        if (st.mode === 'interactive') await until(() => taskDone(t) || st.mode === 'lecture');
        if (!taskDone(t)) await doTask(t);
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
      st.picked = -1;
      st.wrong = 0;
      st.revealed = false;
      st.phase = 'ask';
      if (st.mode === 'interactive') await until(() => st.picked === q.answer || st.revealed || st.mode === 'lecture');
      if (st.picked !== q.answer && !st.revealed) {
        // 讲座模式：倒数 3 秒公布答案
        for (st.countdown = 3; st.countdown > 0; st.countdown--) await sleep(900);
        st.revealed = true;
      }
      if (st.picked === q.answer && !st.revealed) await say(pickOne(RIGHT) + q.explain);
      else await say('答案是第 ' + (q.answer + 1) + ' 个。' + q.explain);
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
      if (b) {
        b.resetActors();
        for (const step of sp.steps.slice(0, st.k)) for (const a of step.acts ?? []) actNow(a);
      }
      prefetchSpeech(sp.steps.slice(st.k, st.k + 3).map((s) => ({ text: s.say, opts: { voice: opts.voice() || undefined } })));
      while (st.k < sp.steps.length) {
        await runStep(sp.steps[st.k]);
        st.k++;
        await sleep(350);
      }
      st.phase = 'end';
      st.playing = false;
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

  async function gotoSpread(i: number) {
    const lesson = st.lesson;
    if (!lesson) return;
    interrupt();
    const dir = i >= st.si ? 1 : -1;
    st.si = Math.max(0, Math.min(lesson.spreads.length, i));
    st.k = 0;
    st.task = null;
    st.ask = null;
    st.say = '';
    if (st.si >= lesson.spreads.length) {
      // 讲完了：翻到作业页
      st.phase = 'done';
      st.playing = false;
      await opts.goSpread(st.si, 1);
      void say(lesson.subject === 'academy' ? '讲完啦！最后是小检查：全部答对，这颗星就点亮了！' : '讲完啦！最后做一做作业，看看你都学会了没有。');
      return;
    }
    st.phase = 'idle';
    await opts.goSpread(st.si, dir as 1 | -1);
    void runFrom();
  }
  const nextSpread = () => gotoSpread(st.si + 1);

  return {
    st,
    start(lesson: PopLesson) {
      st.lesson = lesson;
      st.si = 0;
      st.k = 0;
      st.phase = 'idle';
      void runFrom();
    },
    stop() {
      interrupt();
      st.lesson = null;
      st.phase = 'idle';
      st.playing = false;
      st.say = '';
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
      st.k = Math.min(st.lesson.spreads[st.si].steps.length, st.k + 1);
      void runFrom();
    },
    nextSpread,
    prevSpread: () => gotoSpread(st.si - 1),
    gotoSpread,
    setMode(m: Mode) {
      st.mode = m;
    },
    toggleMute() {
      st.muted = !st.muted;
      if (st.muted) stopSpeak();
    },
    /** 孩子帮不上忙时：让助手替他做这一步 */
    help() {
      const t = st.task;
      if (t) void doTask(t).catch(() => undefined);
    },
    pick(i: number) {
      const q = st.ask;
      if (!q || st.revealed || st.picked === q.answer) return;
      st.picked = i;
      if (i === q.answer) return;
      st.wrong++;
      if (st.wrong >= 2) st.revealed = true;
      else {
        stopSpeak();
        void speak('再想想，换个方向看看？', { voice: opts.voice() || undefined });
      }
    },
    onTap(id?: string) {
      if (id) st.tapped = id;
    },
  };
}

export type Runner = ReturnType<typeof useRunner>;
