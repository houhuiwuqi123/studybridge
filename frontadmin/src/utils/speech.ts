/**
 * 浏览器语音能力封装：
 *   语音识别 SpeechRecognition（Chrome / Edge / Safari 支持，需 HTTPS 或 localhost）
 *   朗读只放提前用 CosyVoice 3 合成好的声音（2026-12-13 定：不用浏览器自带的语音，也不再让服务器现合成）
 */

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
};

const RecognitionCtor: (new () => Recognition) | undefined =
  typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : undefined;

export const canRecognize = !!RecognitionCtor;
/** 能不能放声音（提前合成好的声音用 <audio> 播） */
export const canSpeak = typeof Audio !== 'undefined';

const ERRORS: Record<string, string> = {
  'not-allowed': '没有麦克风权限，请在浏览器地址栏允许使用麦克风',
  'service-not-allowed': '没有麦克风权限，请在浏览器地址栏允许使用麦克风',
  'no-speech': '没有听到声音，再说一次吧',
  'audio-capture': '没有找到麦克风',
  network: '语音识别需要联网，请检查网络',
};

export interface Recognizer {
  start(): void;
  stop(): void;
  abort(): void;
}

/**
 * 语音识别：默认说完一句自动结束；continuous 为 true 时一直听到调用 stop()（背诵长段落）
 *   onText(text, final) 中间结果与最终结果都会回调，text 为从开始到现在的全部文字
 */
export function createRecognizer(
  handlers: {
    onText: (text: string, final: boolean) => void;
    onEnd: () => void;
    onError: (msg: string) => void;
  },
  lang: string = 'zh-CN',
  continuous = false,
): Recognizer | null {
  if (!RecognitionCtor) return null;
  const rec = new RecognitionCtor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = continuous;
  rec.maxAlternatives = 1;
  rec.onresult = (e: any) => {
    let text = '';
    let final = false;
    for (let i = 0; i < e.results.length; i++) {
      text += e.results[i][0].transcript;
      final = e.results[i].isFinal;
    }
    handlers.onText(text, final);
  };
  rec.onerror = (e: any) => {
    if (e.error !== 'aborted') handlers.onError(ERRORS[e.error] || `语音识别出错（${e.error}）`);
  };
  rec.onend = handlers.onEnd;
  return rec;
}

// ---------------------------------------------------------------- 朗读
export interface SpeakOptions {
  /** lang、voice、rate、pitch：以前选浏览器 / 服务器声音用的，现在声音只有 CosyVoice 3 一种，留着不报错、不起作用 */
  lang?: string;
  voice?: string;
  rate?: number;
  pitch?: number;
  /**
   * 播放倍速（讲一讲的 1.5×）：服务器的声音按原来的语速合成、播放时加快，换倍速不用重新合成；
   */
  playbackRate?: number;
  /**
   * 分成这几段读（字幕是整句，声音一段一段接着放）：故事课里拼起来的句子（“答对啦！”+ 讲解）每段都有提前合成好的声音。
   * 不写就整句当一段
   */
  parts?: string[];
  /** 提前合成好的声音（故事课用 CosyVoice 合成好、随课导入的）：这一段有的话直接放它，不用再合成 */
  preset?: (text: string) => string | undefined;
  onEnd?: () => void;
}

/** 去掉 Markdown 符号与 emoji，避免读出“星号” */
const plain = (s: string) =>
  s
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[*_`#>|~]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .trim();

/** /media/... 接上接口地址（开发时网页和后端不在一个端口） */
const mediaUrl = (u: string) => (/^https?:/.test(u) ? u : String(import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '') + u);

// 只用一个 <audio>：手机浏览器要求声音由点击“解锁”，第一次点页面时用一段无声的声音解锁它，以后就能直接播放。
// iPad / iPhone 的 Safari 只在手指抬起（touchend、click）时算“用户点了”，手指按下（pointerdown）时 play() 会被拒，
// 所以 touchend / click 也要挂；真的播成功了才算解锁（没成功下次点再试）
const player: HTMLAudioElement | null = typeof Audio !== 'undefined' ? new Audio() : null;
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
if (player && typeof document !== 'undefined') {
  const EVENTS = ['touchend', 'click', 'pointerdown', 'keydown'] as const;
  const unlock = () => {
    // 正在播着声音（这次点击前已经解锁了）就不打断它
    if (!player.paused && player.src && player.src !== SILENT) return done();
    player.src = SILENT;
    player
      .play()
      .then(done)
      .catch(() => undefined);
  };
  const done = () => EVENTS.forEach((e) => document.removeEventListener(e, unlock, true));
  EVENTS.forEach((e) => document.addEventListener(e, unlock, true));
}
let speakSeq = 0;
/** 播一段服务器合成的声音，播完（或出错、被打断）时 resolve；false 表示没播成 */
function playUrl(url: string, my: number, rate = 1): Promise<boolean> {
  return new Promise((resolve) => {
    if (!player || my !== speakSeq) return resolve(false);
    let settled = false;
    const end = (ok: boolean) => {
      if (settled) return;
      settled = true;
      player.onended = player.onerror = null;
      resolve(ok);
    };
    player.onended = () => end(true);
    player.onerror = () => end(false);
    player.src = mediaUrl(url);
    // 加快播放时保持音调（不变成“小黄人”声音）
    player.preservesPitch = true;
    player.playbackRate = Math.max(0.5, Math.min(2, rate));
    player.play().catch(() => end(false));
  });
}

/**
 * 朗读：只放提前用 CosyVoice 3 合成好的声音（2026-12-13 定：声音只保留 CosyVoice 3 一种，故事课确认后在本机合成、随课导入）。
 *   没有提前合成好的句子（聊天回复、练习题……）不出声：停这句话读完大概要的时间再 onEnd，课照常一页页往下走。
 *   新的朗读会打断正在读的；onEnd 在读完（或被打断）时调用一次
 */
/** 正在读的那一段的结束回调：被新的朗读或 stopSpeak 打断时也要调用 */
let currentEnd: (() => void) | null = null;
const finishCurrent = () => {
  const f = currentEnd;
  currentEnd = null;
  f?.();
};
/** 没有声音的句子停多久：一个字大约 0.2 秒，最少 0.8 秒、最多 8 秒 */
const quietMs = (t: string) => Math.min(8000, Math.max(800, t.length * 200));
const quiet = (ms: number, my: number) => new Promise<void>((r) => setTimeout(r, my === speakSeq ? ms : 0));
export function speak(text: string, options: SpeakOptions = {}) {
  const my = ++speakSeq;
  finishCurrent();
  player?.pause();
  // onEnd 只调用一次
  let called = false;
  const end = () => {
    if (called) return;
    called = true;
    if (currentEnd === end) currentEnd = null;
    options.onEnd?.();
  };
  currentEnd = end;
  const clean = plain(text);
  if (!clean) return end();
  // 提前合成好的声音按原句找（去掉符号以前的样子）
  const raw = options.parts?.filter((t) => plain(t)) ?? [];
  const parts = raw.length ? raw : [text];
  void (async () => {
    for (const t of parts) {
      const url = options.preset?.(t);
      const ok = url ? await playUrl(url, my, options.playbackRate ?? 1) : false;
      if (my !== speakSeq) return;
      if (!ok) await quiet(quietMs(plain(t)) / (options.playbackRate ?? 1), my);
      if (my !== speakSeq) return;
    }
    end();
  })();
}

/** 以前让服务器提前合成；现在声音都是故事课确认后提前合成好的，这里不用做什么（留着给老的调用） */
export function prefetchSpeech(_list: { text: string; opts?: SpeakOptions }[]) {}

/** 有没有正在读的（等别的话读完再读用） */
export const isSpeaking = () => currentEnd !== null;

export function stopSpeak() {
  speakSeq++;
  finishCurrent();
  player?.pause();
}

// ---------------------------------------------------------------- 麦克风音量（声波动画）
/**
 * 打开麦克风并持续回调各频段音量（0~1）。返回关闭函数；拿不到麦克风时返回 null，调用方改用模拟动画
 */
export async function listenLevels(bars: number, onLevels: (levels: number[]) => void): Promise<(() => void) | null> {
  if (!navigator.mediaDevices?.getUserMedia) return null;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return null;
  }
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx: AudioContext = new Ctx();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 128;
  analyser.smoothingTimeConstant = 0.7;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  // 人声主要集中在低频，只取前 2/3 的频段
  const usable = Math.floor(data.length * 0.66);
  let raf = 0;
  const tick = () => {
    analyser.getByteFrequencyData(data);
    const levels: number[] = [];
    for (let i = 0; i < bars; i++) {
      const from = Math.floor((i / bars) * usable);
      const to = Math.max(from + 1, Math.floor(((i + 1) / bars) * usable));
      let sum = 0;
      for (let j = from; j < to; j++) sum += data[j];
      levels.push(sum / (to - from) / 255);
    }
    onLevels(levels);
    raf = requestAnimationFrame(tick);
  };
  tick();
  return () => {
    cancelAnimationFrame(raf);
    stream.getTracks().forEach((t) => t.stop());
    ctx.close();
  };
}
