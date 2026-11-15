/**
 * 浏览器语音能力封装：
 *   语音识别 SpeechRecognition（Chrome / Edge / Safari 支持，需 HTTPS 或 localhost）
 *   语音朗读 speechSynthesis（主流浏览器均支持）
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
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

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
  /** 默认 zh-CN；英语单词、句子用 en-US */
  lang?: string;
  voice?: string;
  rate?: number;
  pitch?: number;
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

export function zhVoices(): SpeechSynthesisVoice[] {
  if (!canSpeak) return [];
  return speechSynthesis.getVoices().filter((v) => /^zh|cmn/i.test(v.lang));
}

/** 英语语音：优先美式 */
function enVoices(): SpeechSynthesisVoice[] {
  if (!canSpeak) return [];
  return speechSynthesis
    .getVoices()
    .filter((v) => /^en/i.test(v.lang))
    .sort((a, b) => Number(/en-US/i.test(b.lang)) - Number(/en-US/i.test(a.lang)));
}

/** 语音列表异步加载，加载完成后回调 */
export function onVoicesReady(cb: () => void) {
  if (!canSpeak) return;
  if (speechSynthesis.getVoices().length) cb();
  speechSynthesis.addEventListener('voiceschanged', cb, { once: true });
}

export function speak(text: string, opts: SpeakOptions = {}) {
  if (!canSpeak) {
    opts.onEnd?.();
    return;
  }
  speechSynthesis.cancel();
  const lang = opts.lang ?? 'zh-CN';
  const u = new SpeechSynthesisUtterance(plain(text));
  u.lang = lang;
  u.rate = opts.rate ?? 1;
  u.pitch = opts.pitch ?? 1.1;
  const voices = lang.startsWith('en') ? enVoices() : zhVoices();
  const voice = voices.find((v) => v.name === opts.voice) ?? voices[0];
  if (voice) u.voice = voice;
  u.onend = () => opts.onEnd?.();
  u.onerror = () => opts.onEnd?.();
  speechSynthesis.speak(u);
}

export function stopSpeak() {
  if (canSpeak) speechSynthesis.cancel();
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
