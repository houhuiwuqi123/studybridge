import type { VideoSource } from '@/api/video';
import { CATEGORIES, SUBJECTS } from './study';

export const VIDEO_SOURCES: Record<VideoSource, { label: string; emoji: string; tip: string }> = {
  bilibili: { label: 'B 站', emoji: '📺', tip: '粘贴 B 站视频链接或 BV 号，用 B 站官方播放器嵌入播放' },
  upload: { label: '上传文件', emoji: '📁', tip: '上传自己拥有版权的视频（mp4 / webm），播放进度准确' },
};
export const videoSourceOptions = (Object.keys(VIDEO_SOURCES) as VideoSource[]).map((v) => ({ label: `${VIDEO_SOURCES[v].emoji} ${VIDEO_SOURCES[v].label}`, value: v }));

/** 视频库的学科：语数英 + 兴趣类别 */
export const videoSubjectOptions = [...SUBJECTS, ...CATEGORIES].map((s) => ({ label: `${s.emoji} ${s.label}`, value: s.value }));

/** 看到时长的这个比例算看完 */
export const COMPLETE_RATIO = 0.8;
export const ACCEPT_VIDEO = 'video/mp4,video/webm,video/ogg';
/** 上传文件大小上限（字节） */
export const MAX_VIDEO_SIZE = 500 * 1024 * 1024;

const BV = /BV[0-9A-Za-z]{10}/;

/**
 * 解析 B 站链接或 BV 号：支持
 *   BV1xx411c7XX
 *   https://www.bilibili.com/video/BV1xx411c7XX/?p=2
 *   https://m.bilibili.com/video/BV1xx411c7XX?p=3
 *   B 站分享的嵌入代码 <iframe src="//player.bilibili.com/player.html?bvid=BV...&p=2">
 * b23.tv 短链要在浏览器里打开后复制完整地址（前端无法跨域展开短链）
 */
export function parseBilibili(input: string): { bvid: string; page: number } | null {
  const s = input.trim();
  const m = s.match(BV);
  if (!m) return null;
  const p = s.match(/[?&](?:p|page)=(\d+)/);
  return { bvid: m[0], page: p ? Math.max(1, Number(p[1])) : 1 };
}
export const isShortLink = (input: string) => /b23\.tv/i.test(input);

/** B 站官方外链播放器：关闭自动播放和弹幕，t 为开始秒数 */
export const bilibiliPlayer = (bvid: string, page = 1, t = 0) =>
  `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid)}&p=${page}&autoplay=0&danmaku=0&high_quality=1${t > 0 ? `&t=${Math.floor(t)}` : ''}`;
export const bilibiliPage = (bvid: string, page = 1) => `https://www.bilibili.com/video/${bvid}${page > 1 ? `?p=${page}` : ''}`;

/** 秒 → 3:05 / 1:02:03 */
export function clock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}
/** 3:05 / 1:02:03 / 185 → 秒；格式不对返回 null */
export function parseClock(text: string): number | null {
  const s = text.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  if (!/^\d+(:\d{1,2}){1,2}$/.test(s)) return null;
  return s.split(':').reduce((sum, x) => sum * 60 + Number(x), 0);
}
/** 秒 → “12 分钟” / “不到 1 分钟” */
export const minutesText = (sec: number) => (sec < 60 ? '不到 1 分钟' : `${Math.round(sec / 60)} 分钟`);
export const fileSize = (n: number) => (n >= 1024 * 1024 * 1024 ? `${(n / 1024 / 1024 / 1024).toFixed(1)} GB` : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

/** 读取本地视频文件的时长（秒） */
export function readDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => resolve(Number.isFinite(v.duration) ? Math.round(v.duration) : 0);
    v.onerror = () => resolve(0);
    v.src = url;
  });
}
