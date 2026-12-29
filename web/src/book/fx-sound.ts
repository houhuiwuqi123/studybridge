import { fxVolume } from './sound';

/**
 * 故事课互动的音效（2026-12-13）：全部用 WebAudio 现场合成，不用下载音频文件。
 *   sfxWrong 点错：“嘟——嘟”往下走的蜂鸣，开头一声闷响，像被打断
 *   sfxRight 点对：一串往上的叮铃（buling，闪光），full=true 稍响一点（2026-12-14 用户要求去掉掌声）
 *   sfxCard  得到卡片：一阵往上刷的闪亮声 + 钟声和弦（“buling”）
 *   sfxName  卡片名字出来：叮、咚两声
 * 音量跟纸声一样（家长关了音效、课上点了静音就不响）。iPad 要点过屏幕才能出声：播放器在点击时调 unlockFx()
 */
let ac: AudioContext | null = null;
let noise: AudioBuffer | null = null;

export function unlockFx() {
  if (typeof window === 'undefined') return;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  try {
    if (!ac) {
      ac = new AC();
      // 白噪声（点错的闷响用），1 秒循环着取
      noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state !== 'running') void ac.resume();
    // iOS：在点击里放一小段空声音才算解锁
    const s = ac.createBufferSource();
    s.buffer = ac.createBuffer(1, 1, 22050);
    s.connect(ac.destination);
    s.start(0);
  } catch {
    ac = null;
  }
}

/** 能出声就给 [context, 总音量节点, 现在的时间] */
function begin(): [AudioContext, GainNode, number] | null {
  const v = fxVolume();
  if (!ac || !v) return null;
  if (ac.state !== 'running') void ac.resume();
  const out = ac.createGain();
  out.gain.value = v * 0.9;
  out.connect(ac.destination);
  return [ac, out, ac.currentTime + 0.01];
}

interface Tone {
  type?: OscillatorType;
  f0: number;
  f1?: number;
  at: number;
  dur: number;
  gain: number;
  attack?: number;
}
function tone(c: AudioContext, dest: AudioNode, t: Tone) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = t.type ?? 'sine';
  o.frequency.setValueAtTime(t.f0, t.at);
  if (t.f1) o.frequency.exponentialRampToValueAtTime(t.f1, t.at + t.dur * 0.8);
  const a = t.attack ?? 0.005;
  g.gain.setValueAtTime(0.0001, t.at);
  g.gain.linearRampToValueAtTime(t.gain, t.at + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t.at + t.dur);
  o.connect(g).connect(dest);
  o.start(t.at);
  o.stop(t.at + t.dur + 0.05);
}

/** 一小段滤过的噪声：type 滤波方式，f 中心频率（f1 扫到哪），dur 长度 */
function hiss(c: AudioContext, dest: AudioNode, at: number, dur: number, gain: number, type: BiquadFilterType, f: number, f1?: number, q = 1) {
  if (!noise) return;
  const s = c.createBufferSource();
  s.buffer = noise;
  const fl = c.createBiquadFilter();
  fl.type = type;
  fl.Q.value = q;
  fl.frequency.setValueAtTime(f, at);
  if (f1) fl.frequency.exponentialRampToValueAtTime(f1, at + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(gain, at + Math.min(0.004, dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(fl).connect(g).connect(dest);
  s.start(at, Math.random() * 0.8);
  s.stop(at + dur + 0.02);
}

export function sfxWrong() {
  const b = begin();
  if (!b) return;
  const [c, out, t] = b;
  // 方波太刺耳：过一道低通，听起来像老式答题器的“嘟嘟”
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1300;
  lp.connect(out);
  hiss(c, out, t, 0.07, 0.35, 'lowpass', 380);
  tone(c, lp, { type: 'square', f0: 233, f1: 207, at: t, dur: 0.15, gain: 0.2 });
  tone(c, lp, { type: 'square', f0: 185, f1: 147, at: t + 0.18, dur: 0.32, gain: 0.2 });
}

/** 叮铃往上走（闪光） */
function sparkle(c: AudioContext, out: AudioNode, t: number, gain: number) {
  [1318.5, 1568, 2093, 2637, 3136].forEach((f, i) => {
    tone(c, out, { f0: f, at: t + i * 0.055, dur: 0.55, gain });
    tone(c, out, { type: 'triangle', f0: f * 2.01, at: t + i * 0.055, dur: 0.3, gain: gain * 0.25 });
  });
}

export function sfxRight(full = true) {
  const b = begin();
  if (!b) return;
  const [c, out, t] = b;
  sparkle(c, out, t, full ? 0.1 : 0.08);
}

/**
 * 进屋：木门门闩轻轻“嗒”一声 + 一点暖的轻风（门开了一条缝），约 0.28 s（产品 12-29：不要吱呀、不要敲门；比答对的叮铃轻）。
 * 点下去那一刻放：WebAudio 在音频线程上，主线程卡着也照样响
 */
export function sfxDoor() {
  const b = begin();
  if (!b) return;
  const [c, out, t] = b;
  // 嗒：短促的木头声——高处一下细的“咔”，底下一下闷的木头
  hiss(c, out, t, 0.025, 0.22, 'bandpass', 2400, undefined, 3);
  tone(c, out, { type: 'triangle', f0: 210, f1: 150, at: t, dur: 0.07, gain: 0.12, attack: 0.002 });
  // 轻风：低通噪声从闷到亮一点，慢进慢出
  hiss(c, out, t + 0.04, 0.24, 0.07, 'lowpass', 500, 1400, 0.7);
}

export function sfxCard() {
  const b = begin();
  if (!b) return;
  const [c, out, t] = b;
  // 往上刷的一阵亮光声
  hiss(c, out, t, 0.32, 0.09, 'bandpass', 700, 6000, 2);
  for (let i = 0; i < 10; i++) tone(c, out, { f0: 1200 + i * 240, at: t + i * 0.024, dur: 0.32, gain: 0.05 });
  // 钟声和弦，左右各偏一点音高，听起来更亮
  for (const f of [1046.5, 1568, 2093, 2637]) {
    tone(c, out, { f0: f, at: t + 0.24, dur: 1.7, gain: 0.07, attack: 0.008 });
    tone(c, out, { f0: f * 1.004, at: t + 0.24, dur: 1.4, gain: 0.04, attack: 0.008 });
  }
}

export function sfxName() {
  const b = begin();
  if (!b) return;
  const [c, out, t] = b;
  tone(c, out, { f0: 1568, at: t, dur: 0.5, gain: 0.1 });
  tone(c, out, { f0: 2093, at: t + 0.12, dur: 0.7, gain: 0.1 });
  tone(c, out, { type: 'triangle', f0: 4186, at: t + 0.12, dur: 0.3, gain: 0.025 });
}
