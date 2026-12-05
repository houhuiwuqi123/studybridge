import { reactive } from 'vue';
import { assetsByKeys } from '@/api/asset';
import type { PopItem, Print, Spread } from './types';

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

export async function loadAssets(keys: string[]) {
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
  return keys;
}
