import { reactive } from 'vue';
import { assetsByKeys } from '@/api/asset';
import type { PopItem, PopStep, Print, Spread } from './types';
import { artUrl } from './art';

/**
 * 素材缓存：页面脚本里按 key 引用素材库，用到哪些一次取回来，之后都从内存里拿。
 * SVG 转成 data: 地址给 <img> 和 CSS 遮罩用（<img> 里的 SVG 不会执行任何脚本）
 */
export interface LoadedAsset {
  url: string;
  ratio: number;
  name: string;
}

export const assetCache = reactive<Record<string, LoadedAsset | null>>({});
const pending = new Set<string>();

const base = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

/**
 * 学习助手当纸偶：素材库里没有每种助手的图，用它的表情符号画在一张奶油色纸片上（emoji:🦉）；
 * 自定义形象直接用图片地址（img:https://...）
 */
/** 学习助手做成纸偶的素材（星辰学院的书里现在不放助手；课本的立体书课以后可能用） */
export const helperAsset = (emoji: string, imageUrl = '') => (imageUrl ? `img:${imageUrl}` : `emoji:${emoji}`);
function localAsset(k: string): LoadedAsset | null {
  if (k.startsWith('art:')) {
    const url = artUrl(k.slice(4));
    return url ? { url, ratio: 1.5, name: k.slice(4) } : null;
  }
  if (k.startsWith('img:')) return { url: k.slice(4), ratio: 1, name: '学习助手' };
  if (!k.startsWith('emoji:')) return null;
  const e = k.slice(6).replace(/[<>&"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140"><ellipse cx="60" cy="132" rx="34" ry="6" fill="#8a6a44" opacity="0.25"/><rect x="6" y="6" width="108" height="122" rx="40" fill="#fffaf0" stroke="#e7d6b8" stroke-width="3"/><text x="60" y="88" font-size="72" text-anchor="middle" font-family="Apple Color Emoji,Segoe UI Emoji,Noto Color Emoji,sans-serif">${e}</text></svg>`;
  return { url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), ratio: 120 / 140, name: '学习助手' };
}

/**
 * 代码画的插图转成一张 JPEG 位图（1800 × 1200，iPad 高清屏够用）：翻页时 12 条纸 × 正反面都要画插图，位图比 SVG 省事得多。
 * 转不成（旧 Safari 认为画布“不干净”）就继续用 SVG
 */
function rasterize(k: string, svgUrl: string) {
  const img = new Image();
  img.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = 1800;
      c.height = 1200;
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(
        (b) => {
          const a = assetCache[k];
          if (b && a) assetCache[k] = { ...a, url: URL.createObjectURL(b) };
        },
        'image/jpeg',
        0.9,
      );
    } catch {
      /* 继续用 SVG */
    }
  };
  img.src = svgUrl;
}

export async function loadAssets(keys: string[]) {
  for (const k of keys)
    if (k && !(k in assetCache) && (k.startsWith('emoji:') || k.startsWith('img:') || k.startsWith('art:'))) {
      assetCache[k] = localAsset(k);
      const art = assetCache[k];
      if (k.startsWith('art:') && art) rasterize(k, art.url);
      // 自定义形象的图片：读到实际宽高比再换上，不拉变形
      if (k.startsWith('img:')) {
        const img = new Image();
        img.onload = () => {
          const a = assetCache[k];
          if (a && img.naturalWidth && img.naturalHeight) assetCache[k] = { ...a, ratio: img.naturalWidth / img.naturalHeight };
        };
        img.src = k.slice(4);
      }
    }
  const need = [...new Set(keys)].filter((k) => k && !(k in assetCache) && !pending.has(k));
  if (!need.length) return;
  need.forEach((k) => pending.add(k));
  try {
    for (let i = 0; i < need.length; i += 100) {
      const part = need.slice(i, i + 100);
      const list = await assetsByKeys(part);
      for (const a of list) {
        const url = a.kind === 'svg' && a.svg ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(a.svg) : a.url.startsWith('/') ? base + a.url : a.url;
        assetCache[a.key] = { url, ratio: Number(a.ratio) || 1, name: a.name };
      }
      // 素材库里没有的：记成 null，显示成一张写着名字的白纸片
      for (const k of part) if (!(k in assetCache)) assetCache[k] = null;
    }
  } catch {
    need.forEach((k) => {
      if (!(k in assetCache)) assetCache[k] = null;
    });
  } finally {
    need.forEach((k) => pending.delete(k));
  }
}

const printAssets = (p?: Print) => (p && p.t === 'img' ? [p.asset] : []);

/** 一跨页用到的素材 */
export function spreadAssets(s: Spread): string[] {
  const keys: string[] = [];
  const add = (it: PopItem) => {
    if (it.kind === 'stand' || it.kind === 'flat') keys.push(it.asset);
    if (it.kind === 'box') keys.push(...Object.values(it.faces).filter((x): x is string => !!x));
    if (it.kind === 'flap') keys.push(...printAssets(it.under));
  };
  (s.items ?? []).forEach(add);
  for (const p of [...(s.left.prints ?? []), ...(s.right.prints ?? [])]) keys.push(...printAssets(p));
  for (const a of [s.art, s.left.art, s.right.art]) if (a) keys.push(a);
  // 讲课的跨页还带着步骤：选择题选项里的图（emoji:🍐）也先备好，不然提问卡上是空白框
  for (const st of (s as Spread & { steps?: PopStep[] }).steps ?? []) for (const o of st.ask?.options ?? []) if ('asset' in o) keys.push(o.asset);
  return keys;
}
