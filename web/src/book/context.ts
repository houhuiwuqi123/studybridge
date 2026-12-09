import { inject, provide, type InjectionKey, type Ref } from 'vue';
import type { PopItem } from './types';

/**
 * 立体书里纸片之间共享的状态：机关的值（转盘角度、拉条格数）、翻盖开没开、提醒看哪几个、点了哪个
 */
export interface BookCtx {
  /** 纸片立起来的程度：0 平躺（合上 / 翻页时）、1 立直 */
  fold: Ref<number>;
  /** 转盘角度、拉条第几格（按纸片 id） */
  vals: Record<string, number>;
  opened: Record<string, boolean>;
  focus: Ref<string[]>;
  /** 讲故事：角色离开原位多远（dx, dy）、走过去用多久 */
  moves: Record<string, { dx: number; dy: number; ms: number }>;
  /** 出场 / 退场（没写的按纸片自己的 hidden） */
  shown: Record<string, boolean>;
  /** 正在说话的角色 */
  talk: Ref<string>;
  /** 找一找：纸片上方大字显示的名字（按纸片 id） */
  words: Record<string, string>;
  setVal: (id: string, v: number) => void;
  toggle: (id: string) => void;
  tap: (item: PopItem) => void;
}

const KEY: InjectionKey<BookCtx> = Symbol('book');
export const provideBook = (c: BookCtx) => provide(KEY, c);
export const useBook = () => inject(KEY)!;

/** 带动关系：谁被哪个转盘 / 拉条带着（drives 指向自己的那个机关的值） */
export function drivenValue(items: PopItem[] | undefined, id: string | undefined, vals: Record<string, number>): number | undefined {
  if (!id || !items) return undefined;
  const src = items.find((x) => (x.kind === 'wheel' || x.kind === 'pull') && x.drives === id);
  return src?.id !== undefined ? vals[src.id] : undefined;
}
