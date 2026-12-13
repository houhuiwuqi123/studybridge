import { PaperSound } from './vendor/paper-sound.js';
import { useTutorStore } from '@/store/tutor';

/**
 * 图画书的纸声（2026-12-09，papercraft 的程序合成纸声）：纸片立起来 / 倒下、掀翻盖、翻页、翻开封面。
 * 很轻、很闷、一次动作只响一声；家长在学习助手里关了音效、或者课上点了静音就不响。
 * iPad 要孩子点过屏幕才能出声：书上的第一次点击时 unlockPaper()
 */
let sfx: PaperSound | null = null;
let lessonMuted = false;

/** 课上的音效音量（0 = 不响：家长关了音效、点了静音、课上点了静音） */
export function fxVolume() {
  return lessonMuted ? 0 : volume();
}

function volume() {
  try {
    const t = useTutorStore();
    if (t.muted || !t.config.sfx_enabled) return 0;
    return Math.max(0, Math.min(1, (t.config.sfx_volume ?? 0.5) * 1.6));
  } catch {
    return 0.8;
  }
}

/** 课上的静音按钮 */
export function setPaperMuted(m: boolean) {
  lessonMuted = m;
  sfx?.setMuted(m);
}

export function unlockPaper() {
  const v = volume();
  if (!v || typeof window === 'undefined' || !(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext)) return;
  try {
    sfx ??= new PaperSound({ volume: v });
    sfx.unlock();
    if (lessonMuted) sfx.setMuted(true);
  } catch {
    sfx = null;
  }
}

/** size 0～1（翻页、封面最大）；up：立起来 / 掀开，false：倒下 / 盖回去；key：同一个动作只响一声 */
export function paperFlap(size: number, up = true, key?: string) {
  if (!sfx || lessonMuted || !volume()) return;
  sfx.flap({ size, up, key: key ?? null });
}
