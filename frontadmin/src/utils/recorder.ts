/**
 * 录一段声音（家人的声音）：麦克风 → MediaRecorder → 浏览器里转成 24kHz 单声道 16 位 WAV
 *   不需要服务器装 ffmpeg；本地语音服务克隆声音直接读这个 WAV
 */
export interface Recording {
  stop: () => Promise<Blob>;
  cancel: () => void;
}

export const canRecord = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start();
  const close = () => stream.getTracks().forEach((t) => t.stop());
  return {
    stop: () =>
      new Promise((resolve) => {
        rec.onstop = () => {
          close();
          resolve(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
        };
        rec.stop();
      }),
    cancel: () => {
      rec.onstop = null;
      if (rec.state !== 'inactive') rec.stop();
      close();
    },
  };
}

/** 任意录音（webm / ogg / mp4）→ 24kHz 单声道 16 位 WAV，顺便去掉开头结尾的静音；返回 WAV 和时长（秒） */
export async function toWav(blob: Blob, rate = 24000): Promise<{ wav: Blob; seconds: number }> {
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx: AudioContext = new Ctx();
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  await ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  let data = (await off.startRendering()).getChannelData(0);
  // 去掉开头结尾的静音（留 0.15 秒）
  const th = 0.02;
  let a = 0;
  let b = data.length - 1;
  while (a < b && Math.abs(data[a]) < th) a++;
  while (b > a && Math.abs(data[b]) < th) b--;
  const pad = Math.floor(rate * 0.15);
  data = data.subarray(Math.max(0, a - pad), Math.min(data.length, b + pad));
  const buf = new ArrayBuffer(44 + data.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + data.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i])) * 0x7fff, true);
  return { wav: new Blob([buf], { type: 'audio/wav' }), seconds: data.length / rate };
}
