import { getQuiet, post } from './request';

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
/** 浏览器有没有自带的朗读 */
const hasBrowserVoice = typeof window !== 'undefined' && 'speechSynthesis' in window;
/** 能不能朗读：浏览器自带的，或者服务器合成后用 <audio> 播 */
export const canSpeak = hasBrowserVoice || typeof Audio !== 'undefined';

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
  /**
   * 播放倍速（讲一讲的 1.5×）：服务器的声音按原来的语速合成、播放时加快，换倍速不用重新合成；
   * 浏览器语音没法这样，就乘到 rate 上
   */
  playbackRate?: number;
  /**
   * 分成这几段读（字幕是整句，声音一段一段接着放）：故事课里拼起来的句子（“答对啦！”+ 讲解）每段都有提前合成好的声音。
   * 不写就按句子切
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

/** 合成得比较自然的语音：Edge 浏览器联网时提供的 Online (Natural) 系列、Chrome 的 Google 语音；其余是系统自带的老式语音 */
export const isNaturalVoice = (v: SpeechSynthesisVoice) => /natural|neural|online|google/i.test(v.name);
/** 优先顺序（靠前的优先） */
const ZH_ORDER = [/xiaoyi/i, /xiaoxiao/i, /yunxia/i, /yunxi(?!a)/i, /yunjian/i, /yunyang/i, /google/i, /lili/i, /tingting/i, /yu-?shu/i, /li-?mu/i];
/**
 * iPad / iPhone / Mac 上的苹果语音：高级（premium）、增强（enhanced）版比默认的压缩版自然很多；
 * 还有一批“趣味”语音（Eddy、Flo、Grandma、Zarvox……）特别像机器人，排到最后，别默认用上
 */
const NOVELTY = /(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|kathy|fred|ralph)/i;
const appleRank = (v: SpeechSynthesisVoice) => {
  const id = `${v.voiceURI} ${v.name}`;
  if (NOVELTY.test(v.name)) return 400;
  if (/premium|高级/i.test(id)) return -60;
  if (/enhanced|增强/i.test(id)) return -40;
  return 0;
};
const zhRank = (v: SpeechSynthesisVoice) => {
  const i = ZH_ORDER.findIndex((re) => re.test(v.name));
  // 自然的在前；普通话在方言、粤语、台湾口音前面
  return appleRank(v) + (isNaturalVoice(v) ? 0 : 100) + (/zh[-_]CN/i.test(v.lang) && !/liaoning|shaanxi|dialect/i.test(v.name + v.lang) ? 0 : 50) + (i < 0 ? 20 : i);
};
/** 中文语音，最合适的排在前面 */
export function zhVoices(): SpeechSynthesisVoice[] {
  if (!hasBrowserVoice) return [];
  return speechSynthesis
    .getVoices()
    .filter((v) => /^zh|cmn/i.test(v.lang))
    .sort((a, b) => zhRank(a) - zhRank(b));
}

/**
 * 声音风格：一种风格 = 用哪个人的声音 + 语速 + 音调。设置里存成 `style:<key>`，换了设备也能用
 *   match 按顺序找这台设备上有的语音；都没有时用最合适的那个，只靠语速和音调区分
 */
export interface VoiceStyle {
  key: string;
  emoji: string;
  name: string;
  desc: string;
  match: RegExp[];
  rate: number;
  pitch: number;
}
export const VOICE_STYLES: VoiceStyle[] = [
  { key: 'lively', emoji: '🌈', name: '活泼伙伴', desc: '轻快爱笑，像同桌', match: [/xiaoyi/i, /xiaoxiao/i], rate: 1.05, pitch: 1.15 },
  { key: 'gentle', emoji: '🌙', name: '温柔姐姐', desc: '慢一点，柔一点', match: [/xiaoxiao/i, /xiaoyi/i], rate: 0.92, pitch: 1 },
  { key: 'kid', emoji: '🧒', name: '小男孩', desc: '童声，像一起玩的小伙伴', match: [/yunxia/i, /xiaoyi/i], rate: 1, pitch: 1.2 },
  { key: 'sunny', emoji: '☀️', name: '阳光哥哥', desc: '开朗，有精神', match: [/yunxi(?!a)/i, /yunjian/i], rate: 1.02, pitch: 1 },
  { key: 'teacher', emoji: '🎓', name: '沉稳老师', desc: '不急不慢，讲得清楚', match: [/yunjian/i, /yunyang/i, /yunxi(?!a)/i], rate: 0.9, pitch: 0.95 },
  { key: 'story', emoji: '📖', name: '讲故事的人', desc: '娓娓道来，适合听故事', match: [/yunyang/i, /xiaoxiao/i], rate: 0.85, pitch: 1 },
  { key: 'elf', emoji: '🧚', name: '俏皮精灵', desc: '尖尖的，快快的', match: [/xiaoyi/i, /xiaoxiao/i], rate: 1.15, pitch: 1.5 },
  { key: 'bear', emoji: '🐻', name: '憨憨大熊', desc: '低低的，慢慢的', match: [/yunjian/i, /yunxi(?!a)/i, /yunyang/i], rate: 0.82, pitch: 0.7 },
  { key: 'northeast', emoji: '😄', name: '东北老铁', desc: '东北口音，特别逗', match: [/xiaobei/i, /liaoning/i], rate: 1, pitch: 1 },
  { key: 'shaanxi', emoji: '🍜', name: '陕西乡党', desc: '陕西口音，憨厚亲切', match: [/xiaoni/i, /shaanxi/i], rate: 1, pitch: 1 },
];
export const styleOf = (voice?: string) => (voice?.startsWith('style:') ? VOICE_STYLES.find((x) => x.key === voice.slice(6)) : undefined);
/** 按设置找到要用的语音：风格 → 这台设备上匹配的人声；具体名字 → 那个语音；都没有 → 最合适的一个 */
const pickZhVoice = (voice?: string) => {
  const voices = zhVoices();
  const style = styleOf(voice);
  if (style) {
    for (const re of style.match) {
      const hit = voices.find((v) => re.test(v.name));
      if (hit) return hit;
    }
    return voices[0];
  }
  return voices.find((v) => v.name === voice) ?? voices[0];
};

/** 英语语音：优先美式 */
function enVoices(): SpeechSynthesisVoice[] {
  if (!hasBrowserVoice) return [];
  return speechSynthesis
    .getVoices()
    .filter((v) => /^en/i.test(v.lang))
    // 苹果的趣味语音最后、高级 / 增强版在前；美式在前；同样口音里真人感的在前；苹果上 Samantha 最自然
    .sort(
      (a, b) =>
        appleRank(a) - appleRank(b) ||
        Number(/en-US/i.test(b.lang)) - Number(/en-US/i.test(a.lang)) ||
        Number(isNaturalVoice(b)) - Number(isNaturalVoice(a)) ||
        Number(/samantha|ava|allison/i.test(b.name)) - Number(/samantha|ava|allison/i.test(a.name)),
    );
}

/** 语音列表异步加载，加载完成后回调 */
export function onVoicesReady(cb: () => void) {
  if (!hasBrowserVoice) return;
  if (speechSynthesis.getVoices().length) cb();
  speechSynthesis.addEventListener('voiceschanged', cb, { once: true });
}

/** 上一次 speechSynthesis.cancel() 的时间 */
let lastCancelAt = 0;
const cancelVoice = () => {
  if (!hasBrowserVoice) return;
  // 真的有在读的才记时间（没在读时 cancel 不会让下一句被吞，也不用等）
  if (speechSynthesis.speaking || speechSynthesis.pending) lastCancelAt = Date.now();
  speechSynthesis.cancel();
};
/** 浏览器自带的语音（没开服务器朗读、或服务器合成失败时用）；my：是哪一次朗读（等待期间被打断就不读了） */
function browserSpeak(text: string, opts: SpeakOptions, onEnd?: () => void, my = speakSeq) {
  const done = onEnd ?? opts.onEnd;
  if (!hasBrowserVoice) {
    done?.();
    return;
  }
  if (speechSynthesis.speaking || speechSynthesis.pending) cancelVoice();
  // Safari：刚 cancel() 马上 speak() 有时整段被吞掉，离上次 cancel 不到 120ms 就等够再读
  const wait = 120 - (Date.now() - lastCancelAt);
  if (wait > 0) {
    setTimeout(() => (my === speakSeq ? browserSpeakNow(text, opts, done) : done?.()), wait);
    return;
  }
  browserSpeakNow(text, opts, done);
}
function browserSpeakNow(text: string, opts: SpeakOptions, done?: () => void) {
  const lang = opts.lang ?? 'zh-CN';
  const voice = lang.startsWith('en') ? enVoices()[0] : pickZhVoice(opts.voice);
  // 按句排队读：整段交给浏览器，Chrome 读到十几秒常常会突然停下
  const parts = splitSpeech(text);
  parts.forEach((t, i) => {
    const u = new SpeechSynthesisUtterance(t);
    u.lang = lang;
    u.rate = (opts.rate ?? 1) * (opts.playbackRate ?? 1);
    // 系统自带的老式语音（iPad 上就是）硬调音调会很“机器人”：只调一点点；真人感的语音照设置调
    const pitch = opts.pitch ?? 1;
    u.pitch = voice && isNaturalVoice(voice) ? pitch : 1 + (pitch - 1) * 0.3;
    if (voice) u.voice = voice;
    if (i === parts.length - 1) u.onend = () => done?.();
    // 被打断（cancel）时每一句都会报错：只回调一次由调用方保证
    u.onerror = () => done?.();
    speechSynthesis.speak(u);
  });
  if (!parts.length) done?.();
}

// ---------------------------------------------------------------- 服务器朗读（后端 service/tts：Azure 语音 / OpenAI 兼容）
// 所有设备听到同一个真人感声音；合成过的话服务器存着，再读不用等。参考 VoiceStudio 做了“声音设计”：
// 每种声音风格在服务器上用哪个声音、什么说话风格（Azure 的 express-as）、给 OpenAI 的语气说明。

interface Role {
  voice: string;
  mood?: string;
  style: string;
  /** 在风格本身的音调上再加减（Hz） */
  pitch?: number;
}
/** 声音设计：风格 key → 服务器上的声音 */
const ROLES: Record<string, Role> = {
  lively: { voice: 'zh-CN-XiaoyiNeural', mood: 'cheerful', style: '活泼爱笑的小姑娘，像小学生的同桌，语速轻快' },
  gentle: { voice: 'zh-CN-XiaoxiaoNeural', mood: 'gentle', style: '温柔亲切的大姐姐，慢一点、柔一点' },
  kid: { voice: 'zh-CN-YunxiaNeural', style: '天真可爱的小男孩，像一起玩的小伙伴' },
  sunny: { voice: 'zh-CN-YunxiNeural', mood: 'cheerful', style: '开朗有精神的大哥哥' },
  teacher: { voice: 'zh-CN-YunyangNeural', mood: 'narration-relaxed', style: '给小学生讲课的老师：沉稳、清楚、不急不慢，亲切但不幼稚' },
  story: { voice: 'zh-CN-XiaoxiaoNeural', mood: 'affectionate', style: '给孩子讲故事的人，娓娓道来，有起伏' },
  elf: { voice: 'zh-CN-XiaoyiNeural', mood: 'cheerful', style: '俏皮的小精灵，声音尖尖的、说得快快的', pitch: 10 },
  bear: { voice: 'zh-CN-YunjianNeural', style: '憨憨的大熊，低低的、慢慢的', pitch: -6 },
  northeast: { voice: 'zh-CN-liaoning-XiaobeiNeural', style: '东北口音，热情幽默' },
  shaanxi: { voice: 'zh-CN-shaanxi-XiaoniNeural', style: '陕西口音，憨厚亲切' },
};
/** 设置里存的是具体的浏览器语音名时，按名字找对应的服务器声音 */
const NAME_TO_VOICE: [RegExp, string][] = [
  [/xiaoxiao/i, 'zh-CN-XiaoxiaoNeural'],
  [/xiaoyi/i, 'zh-CN-XiaoyiNeural'],
  [/yunxia/i, 'zh-CN-YunxiaNeural'],
  [/yunxi(?!a)/i, 'zh-CN-YunxiNeural'],
  [/yunjian/i, 'zh-CN-YunjianNeural'],
  [/yunyang/i, 'zh-CN-YunyangNeural'],
  [/xiaobei|liaoning/i, 'zh-CN-liaoning-XiaobeiNeural'],
  [/xiaoni|shaanxi/i, 'zh-CN-shaanxi-XiaoniNeural'],
];

interface TtsItem {
  text: string;
  voice: string;
  rate_pct: number;
  pitch_hz: number;
  mood?: string;
  style?: string;
}
/** 朗读参数 → 服务器请求（语速、音调从浏览器的倍数换成百分比和赫兹） */
function ttsItem(text: string, opts: SpeakOptions): TtsItem {
  const en = (opts.lang ?? 'zh-CN').startsWith('en');
  const key = opts.voice?.startsWith('style:') ? opts.voice.slice(6) : '';
  const role = ROLES[key];
  const named = !key && opts.voice ? NAME_TO_VOICE.find(([re]) => re.test(opts.voice!))?.[1] : undefined;
  const clone = opts.voice?.startsWith('clone:') ? opts.voice : '';
  const voice = clone || (en ? (key === 'kid' || key === 'elf' ? 'en-US-AnaNeural' : 'en-US-JennyNeural') : (role?.voice ?? named ?? 'zh-CN-XiaoxiaoNeural'));
  const rate = opts.rate ?? 1;
  const pitch = opts.pitch ?? 1;
  return {
    text,
    voice,
    rate_pct: Math.round((rate - 1) * 100),
    pitch_hz: Math.round((pitch - 1) * 40) + (en ? 0 : (role?.pitch ?? 0)),
    mood: en ? undefined : role?.mood,
    style: en ? 'Speak clearly and warmly, like a friendly English teacher for young kids.' : role?.style,
  };
}

/** 现在服务器用哪个引擎：local / azure / openai / browser（问一次记住；问不到当 browser，一分钟后再问） */
let enginePromise: Promise<string> | null = null;
export function ttsEngine(): Promise<string> {
  if (!enginePromise) {
    enginePromise = getQuiet<{ engine: string }>('tts/config')
      .then((r) => r.engine || 'browser')
      .catch(() => {
        setTimeout(() => (enginePromise = null), 60000);
        return 'browser';
      });
  }
  return enginePromise;
}

/** 服务器朗读的状态（设置页显示）：configured 配置上选的引擎，down 它暂停的原因 */
export const ttsStatus = () =>
  getQuiet<{ engine: string; configured: string; down: string; clone: boolean }>('tts/config').catch(() => ({ engine: 'browser', configured: 'browser', down: '', clone: false }));

/** 服务器这一批一句都没合成出来（引擎坏了、没余额……）：这几分钟先只用浏览器语音，不再每句都去等服务器 */
function useBrowserForAWhile() {
  enginePromise = Promise.resolve('browser');
  setTimeout(() => (enginePromise = null), 5 * 60000);
}

/** 服务器合成过的地址记在这里：同一句再读不用再问 */
const urlCache = new Map<string, string>();
const cacheKey = (x: TtsItem) => JSON.stringify(x);
async function ttsUrls(items: TtsItem[]): Promise<string[]> {
  const need = items.filter((x) => !urlCache.has(cacheKey(x)));
  if (need.length) {
    for (let i = 0; i < need.length; i += 24) {
      const part = need.slice(i, i + 24);
      const r = await post<{ urls: string[] }>('tts', { items: part }, { timeout: 60000, quiet: true } as never);
      part.forEach((x, k) => r.urls[k] && urlCache.set(cacheKey(x), r.urls[k]));
    }
  }
  return items.map((x) => urlCache.get(cacheKey(x)) ?? '');
}
/** /media/... 接上接口地址（开发时网页和后端不在一个端口） */
const mediaUrl = (u: string) => (/^https?:/.test(u) ? u : String(import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '') + u);

/** 长文字按句切成不超过 180 字的段（服务器一段一段合成，先合成好的先读） */
export function splitSpeech(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const s of text.match(/[^。！？!?；;\n]+[。！？!?；;]*|\n+/g) ?? [text]) {
    const t = s.trim();
    if (!t) continue;
    if ((cur + t).length > 180 && cur) {
      out.push(cur);
      cur = '';
    }
    cur += t.length > 180 ? t.slice(0, 180) : t;
  }
  if (cur) out.push(cur);
  return out;
}

// 只用一个 <audio>：手机浏览器要求声音由点击“解锁”，第一次点页面时用一段无声的声音解锁它，以后就能直接播放。
// iPad / iPhone 的 Safari 只在手指抬起（touchend、click）时算“用户点了”，手指按下（pointerdown）时 play() 会被拒，
// 所以 touchend / click 也要挂；真的播成功了才算解锁（没成功下次点再试）。浏览器语音（speechSynthesis）在 iOS 上也要先在点击里读一句才放行
const player: HTMLAudioElement | null = typeof Audio !== 'undefined' ? new Audio() : null;
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
if (player && typeof document !== 'undefined') {
  const EVENTS = ['touchend', 'click', 'pointerdown', 'keydown'] as const;
  let voiceUnlocked = false;
  const unlock = (e: Event) => {
    // 浏览器语音：Safari 不认手指按下，只在抬起 / 点击 / 按键时解锁（按下时试了就白用掉这一次）
    if (hasBrowserVoice && !voiceUnlocked && e.type !== 'pointerdown') {
      voiceUnlocked = true;
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
    }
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
 * 朗读：服务器开了朗读就用服务器合成的真人感声音，按句一段段读；没开、合成失败、被浏览器拦了播放，就用浏览器自带的语音
 *   新的朗读会打断正在读的；onEnd 在读完（或被打断）时调用一次
 */
/** 正在读的那一段的结束回调：被新的朗读或 stopSpeak 打断时也要调用（和浏览器语音被 cancel 时一样） */
let currentEnd: (() => void) | null = null;
/** 服务器合成一段最多等多久（毫秒） */
const SLOW_MS = 8000;
const finishCurrent = () => {
  const f = currentEnd;
  currentEnd = null;
  f?.();
};
export function speak(text: string, options: SpeakOptions = {}) {
  const my = ++speakSeq;
  finishCurrent();
  player?.pause();
  cancelVoice();
  // onEnd 只调用一次（浏览器语音被打断时自己还会再回调一次）
  let called = false;
  const end = () => {
    if (called) return;
    called = true;
    if (currentEnd === end) currentEnd = null;
    options.onEnd?.();
  };
  currentEnd = end;
  const opts = { ...options, onEnd: end };
  const clean = plain(text);
  if (!clean) {
    opts.onEnd?.();
    return;
  }
  // 提前合成好的声音按原句找（去掉符号以前的样子）
  const raw = options.parts?.filter((t) => plain(t)) ?? [];
  const presets = (raw.length ? raw : [text]).map((t) => options.preset?.(t) ?? '');
  void (async () => {
    const engine = await ttsEngine();
    if (my !== speakSeq) return;
    // 服务器没开朗读，但这句有提前合成好的声音：照样放
    if (!player || (engine === 'browser' && !presets.some(Boolean))) return browserSpeak(clean, opts);
    const parts = raw.length ? raw.map(plain) : presets[0] ? [clean] : splitSpeech(clean);
    // 每段单独请求、一起发出去：第一段合成好就先读，后面的边读边合成
    const urls = parts.map((t, i) =>
      presets[i] ? Promise.resolve(presets[i]) : engine === 'browser' ? Promise.resolve('') : ttsUrls([ttsItem(t, opts)]).then((u) => u[0] ?? '').catch(() => ''),
    );
    for (let i = 0; i < parts.length; i++) {
      // 服务器迟迟不给（语音服务刚重启在加载模型、CPU 正忙、卡住了……）：最多等 SLOW_MS，再等孩子就以为没声音了，这一段先用浏览器语音读
      const url = await Promise.race([urls[i], new Promise<null>((r) => setTimeout(() => r(null), SLOW_MS))]);
      if (my !== speakSeq) return;
      if (url === null) {
        // 第一段就等超时：服务器这会儿多半卡着，这几分钟先用浏览器语音，后面的句子不用每句再空等
        if (i === 0) useBrowserForAWhile();
        await new Promise<void>((r) => browserSpeak(parts[i], opts, r));
        continue;
      }
      const ok = url ? await playUrl(url, my, opts.playbackRate ?? 1) : false;
      if (my !== speakSeq) return;
      // 第一段就没合成出来：服务器多半用不了，这几分钟先用浏览器语音
      if (!ok && i === 0 && !url && engine !== 'browser') useBrowserForAWhile();
      // 这一段没播成：用浏览器语音读这一段
      if (!ok) await new Promise<void>((r) => browserSpeak(parts[i], opts, r));
    }
    if (my === speakSeq) opts.onEnd?.();
  })();
}

/**
 * 提前合成：交给服务器后台排队合成，马上返回（讲一讲一打开就把整节课交过去，读到时直接播）。
 *   本地语音服务在 CPU 上合成，普通朗读和声音差不多一样长、家人的声音要两三倍，所以要早点交
 */
export function prefetchSpeech(list: { text: string; opts?: SpeakOptions }[]) {
  void ttsEngine().then((engine) => {
    if (engine === 'browser') return;
    const items = list.flatMap((x) => splitSpeech(plain(x.text)).map((t) => ttsItem(t, x.opts ?? {}))).filter((x) => !urlCache.has(cacheKey(x)));
    for (let i = 0; i < items.length; i += 120) post('tts', { items: items.slice(i, i + 120), warm: true }, { quiet: true } as never).catch(() => undefined);
  });
}

export function stopSpeak() {
  speakSeq++;
  finishCurrent();
  player?.pause();
  cancelVoice();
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
