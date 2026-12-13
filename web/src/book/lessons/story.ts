import { artUrl } from '../art';
import type { LessonSpread, PopAct, PopAsk, PopHomework, PopItem, PopLesson, PopStep, PopTask, Print } from '../types';

/**
 * 课本的图画书故事课（2026-12-07）：大模型写的脚本（后端 course_story，格式同 PopLesson）在演之前过一遍。
 * 大模型只用一小部分机关：立着的纸片（emoji / 素材库）、翻盖、小牌子、卡片；点一点、掀翻盖、找一找、选择题；出场、走动、跳、书包。
 * 不认识的东西去掉、坐标收进书页（别压住书页底下印的字）、引用了不存在的纸片的动作和任务去掉、选项序号不对的选择题去掉。
 * 去掉以后一页都不剩就返回 null（课本里照旧用白板课）。
 */

/** 图画书每页都摆正：整本书都看得到（和样课一样），不转书 */
const HOME = { pitch: 34, yaw: 0, pivot: [600, 460] as [number, number] };
/** 书页底下印字的地方：左页讲的话、右页要做的事，纸片的底边不能低于这条线 */
const LEFT_FLOOR = 600;
const RIGHT_FLOOR = 620;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max = 200): string => (typeof v === 'string' ? [...v.trim()].slice(0, max).join('') : typeof v === 'number' ? String(v) : '');
const num = (v: unknown, def: number, lo: number, hi: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
};
const color = (v: unknown, def: string) => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v.trim()) ? v.trim() : def);
/** 一个 emoji（可以带变体符、肤色、零宽连接） */
const isEmoji = (s: string) => s.length > 0 && s.length <= 16 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s);
/** 纸片素材：emoji:🍎 或素材库的 key（分类.名字） */
function assetKey(v: unknown): string {
  const s = str(v, 80);
  if (s.startsWith('emoji:')) return isEmoji(s.slice(6)) ? s : '';
  if (isEmoji(s)) return `emoji:${s}`;
  return /^[a-z]+\.[a-z0-9-]+$/i.test(s) ? s : '';
}
/** 整幅插图：代码画好的场景、素材库的场景插图；还没画的（scene:名字）不铺图，用纸的颜色 */
function artKey(v: unknown): string | undefined {
  const s = str(v, 80);
  if (s.startsWith('art:')) return artUrl(s.slice(4)) ? s : undefined;
  return /^scene\.[a-z0-9-]+$/i.test(s) ? s : undefined;
}

function print(v: unknown): Print | null {
  const p = obj(v);
  if (!p) return null;
  switch (p.t) {
    case 'title': {
      const text = str(p.text, 30);
      return text ? { t: 'title', text, sub: str(p.sub, 40) || undefined } : null;
    }
    case 'text': {
      const text = str(p.text, 160);
      const size = p.size === 'big' || p.size === 'small' ? p.size : 'normal';
      return text ? { t: 'text', text, size } : null;
    }
    case 'tip': {
      const text = str(p.text, 120);
      return text ? { t: 'tip', text } : null;
    }
    case 'list': {
      const items = arr(p.items).map((x) => str(x, 40)).filter(Boolean).slice(0, 6);
      return items.length ? { t: 'list', items } : null;
    }
  }
  return null;
}

/** 纸片：只认这几种，底边收进书页、不压住底下印的字 */
function item(v: unknown, used: Set<string>): PopItem | null {
  const m = obj(v);
  if (!m) return null;
  let id = str(m.id, 40) || undefined;
  if (id && used.has(id)) id = undefined;
  const rawX = num(m.x, 900, 0, 1200);
  const floor = rawX < 600 ? LEFT_FLOOR : RIGHT_FLOOR;
  /** 宽 w 的纸片放在原来那一页里：离页边、中缝各留一点 */
  const xIn = (w: number) => (rawX < 600 ? num(rawX, 300, 30 + w / 2, 590 - w / 2) : num(rawX, 900, 610 + w / 2, 1170 - w / 2));
  const base = { id, label: str(m.label, 8) || undefined, hidden: m.hidden === true || undefined };
  let it: PopItem | null = null;
  if (m.kind === 'stand') {
    const asset = assetKey(m.asset);
    if (!asset) return null;
    const w = num(m.w, 60, 24, 180);
    it = { kind: 'stand', ...base, asset, x: xIn(w), y: num(m.y, 420, w + 60, floor), w };
  } else if (m.kind === 'flap') {
    const w = num(m.w, 140, 80, 220);
    const h = num(m.h, 170, 80, 240);
    const under = print(m.under) ?? (str(m.under, 120) ? { t: 'text' as const, text: str(m.under, 120) } : null);
    const cover = str(m.cover, 8);
    if (!under || !cover || !id) return null;
    it = { kind: 'flap', ...base, x: xIn(w), y: num(m.y, 420, 120 + h / 2, floor - h / 2), w, h, cover, color: color(m.color, '#e0775a'), under };
  } else if (m.kind === 'sign') {
    const text = str(m.text, 10);
    if (!text) return null;
    const w = num(m.w, 90, 60, 200);
    it = { kind: 'sign', ...base, x: xIn(w), y: num(m.y, 560, 200, floor), text, w, color: color(m.color, '#fffaf0') };
  } else if (m.kind === 'panel') {
    const w = num(m.w, 160, 80, 300);
    const h = num(m.h, 120, 60, 260);
    const lines = arr(m.lines).map((s) => str(s, 16)).filter(Boolean).slice(0, 3);
    const emoji = str(m.emoji, 16);
    it = { kind: 'panel', ...base, x: xIn(w), y: num(m.y, 420, h + 40, floor), w, h, color: color(m.color, '#fbe7c6'), lines: lines.length ? lines : undefined, emoji: isEmoji(emoji) ? emoji : undefined };
  }
  if (it?.id) used.add(it.id);
  return it;
}

function point(v: unknown): [number, number] | undefined {
  const a = arr(v);
  if (a.length !== 2) return undefined;
  const x = num(a[0], 900, 40, 1160);
  return [x, num(a[1], 420, 140, x < 600 ? LEFT_FLOOR : RIGHT_FLOOR)];
}

/** 动作：引用的纸片要在这一页上 */
function act(v: unknown, ids: Set<string>, flaps: Set<string>): PopAct | null {
  const a = obj(v);
  if (!a) return null;
  const id = str(a.id, 40);
  switch (a.op) {
    case 'show':
    case 'hide':
    case 'hop':
      return ids.has(id) ? { op: a.op, id } : null;
    case 'open':
    case 'close':
      return flaps.has(id) ? { op: a.op, id } : null;
    case 'move': {
      const to = point(a.to);
      if (!ids.has(id) || !to) return null;
      return { op: 'move', id, to, from: point(a.from), ms: num(a.ms, 1200, 0, 4000), walk: a.walk === true || undefined };
    }
    case 'wait':
      return { op: 'wait', ms: num(a.ms, 600, 100, 3000) };
    case 'gain': {
      const emoji = str(a.emoji, 16);
      const name = str(a.name, 12);
      return isEmoji(emoji) && name ? { op: 'gain', emoji, name } : null;
    }
  }
  return null;
}
const acts = (v: unknown, ids: Set<string>, flaps: Set<string>) => arr(v).map((a) => act(a, ids, flaps)).filter((a): a is PopAct => !!a).slice(0, 12);

type StoryTask = Extract<PopTask, { type: 'tap' | 'open' | 'find' }>;
function task(v: unknown, stands: Set<string>, flaps: Set<string>, ids: Set<string>): StoryTask | undefined {
  const t = obj(v);
  if (!t) return undefined;
  const id = str(t.id, 40);
  if (t.type === 'tap' && stands.has(id)) return { type: 'tap', id, hint: str(t.hint, 24) || '点一点它' };
  if (t.type === 'open' && flaps.has(id)) return { type: 'open', id, hint: str(t.hint, 24) || '掀开翻盖看看' };
  if (t.type === 'find') {
    // 能点的东西：这一页立着的纸片，每样一个名字；要找的从里面挑，按顺序
    const seen = new Set<string>();
    const things = arr(t.things)
      .map((x) => obj(x))
      .map((x) => ({ id: x ? str(x.id, 40) : '', word: x ? str(x.word, 12) : '' }))
      .filter((x) => stands.has(x.id) && x.word && !seen.has(x.id) && !!seen.add(x.id))
      .slice(0, 8);
    const asks = [...new Set(arr(t.asks).map((x) => str(x, 40)))].filter((x) => things.some((y) => y.id === x)).slice(0, 4);
    if (things.length < 2 || !asks.length) return undefined;
    const who = str(t.who, 40);
    return { type: 'find', hint: str(t.hint, 24) || '找一找，点一点', who: ids.has(who) ? who : undefined, things, asks };
  }
  return undefined;
}

function ask(v: unknown, ids: Set<string>, flaps: Set<string>): PopAsk | undefined {
  const q = obj(v);
  if (!q) return undefined;
  const options: PopAsk['options'] = [];
  for (const o of arr(q.options).slice(0, 4)) {
    const m = obj(o);
    const text = str(m ? m.text : o, 20);
    const asset = m ? assetKey(m.asset) : '';
    if (asset) options.push({ asset, text: text || undefined });
    else if (text) options.push({ text });
    else return undefined; // 有一个选项坏了，序号就对不上了
  }
  const answer = typeof q.answer === 'number' ? q.answer : Number(q.answer);
  const text = str(q.q, 60);
  if (options.length < 2 || !Number.isInteger(answer) || answer < 0 || answer >= options.length || !text) return undefined;
  const wrong = options.map((_, i) => {
    const w = obj(arr(q.wrong)[i]);
    const say = w ? str(w.say, 60) : '';
    return i === answer || !say ? null : { say, acts: acts(w?.acts, ids, flaps).filter((a) => a.op === 'hop' || a.op === 'wait') };
  });
  return { q: text, options, answer, explain: str(q.explain, 80) || '答对了！', wrong: wrong.some(Boolean) ? wrong : undefined };
}

function spread(v: unknown, n: number): LessonSpread | null {
  const m = obj(v);
  if (!m) return null;
  const used = new Set<string>();
  const items = arr(m.items).map((x) => item(x, used)).filter((x): x is PopItem => !!x).slice(0, 24);
  const ids = new Set(items.map((x) => x.id).filter((x): x is string => !!x));
  const stands = new Set(items.filter((x) => x.kind === 'stand' && x.id).map((x) => x.id!));
  const flaps = new Set(items.filter((x) => x.kind === 'flap').map((x) => x.id!));
  const steps: PopStep[] = [];
  const visible = new Map(items.filter((x) => x.id).map((x) => [x.id!, !x.hidden]));
  for (const s of arr(m.steps).slice(0, 16)) {
    const o = obj(s);
    const say = o ? str(o.say, 80) : '';
    if (!o || !say) continue;
    const step: PopStep = { say };
    const who = str(o.who, 40);
    if (ids.has(who)) step.who = who;
    const focus = arr(o.focus).map((x) => str(x, 40)).filter((x) => ids.has(x));
    if (focus.length) step.focus = focus;
    const a = acts(o.acts, ids, flaps);
    if (a.length) step.acts = a;
    for (const x of a) if (x.op === 'show' || x.op === 'hide') visible.set(x.id, x.op === 'show');
    const q = ask(o.ask, ids, flaps);
    if (q) step.ask = q;
    else {
      const t = task(o.task, stands, flaps, ids);
      if (t) {
        step.task = t;
        // 要点的东西在这一步之前出场（找一找由播放器让所有能点的出场）
        if (t.type === 'find') for (const x of t.things) visible.set(x.id, true);
        else if (!visible.get(t.id)) {
          step.acts = [...(step.acts ?? []), { op: 'show', id: t.id }];
          visible.set(t.id, true);
        }
      }
    }
    steps.push(step);
  }
  if (!steps.length) return null;
  const title = str(m.title, 20) || `第 ${n} 页`;
  const left = obj(m.left);
  const prints = arr(left?.prints).map(print).filter((p): p is Print => !!p).slice(0, 4);
  if (!prints.some((p) => p.t === 'title')) prints.unshift({ t: 'title', text: title });
  return { title, art: artKey(m.art), left: { prints }, right: {}, items, view: HOME, steps };
}

function homework(v: unknown): PopHomework | null {
  const h = obj(v);
  const stem = h ? str(h.stem, 80) : '';
  if (!h || !stem) return null;
  if (h.type === 'judge') {
    const a = Number(h.answer);
    return a === 0 || a === 1 ? { type: 'judge', stem, answer: a, explain: str(h.explain, 80) || undefined } : null;
  }
  const options = arr(h.options).map((o) => str(o, 30)).filter(Boolean).slice(0, 4);
  const a = Number(h.answer);
  return options.length >= 2 && Number.isInteger(a) && a >= 0 && a < options.length ? { type: 'choice', stem, options, answer: a, explain: str(h.explain, 80) || undefined } : null;
}

/** 提前合成好的声音（后端取课时给的 这句话 → 地址）：只要本站 /media/lesson-voice/ 下的 */
function voiceMap(v: unknown): Record<string, string> | undefined {
  const m = obj(v);
  if (!m) return undefined;
  const out: Record<string, string> = {};
  for (const [k, u] of Object.entries(m)) if (typeof u === 'string' && /^\/media\/lesson-voice\/[0-9a-f]{2}\/[0-9a-f]{40}\.mp3$/.test(u)) out[k] = u;
  return Object.keys(out).length ? out : undefined;
}

/** 后端的故事课脚本（JSON 字符串或对象）→ 能演的图画书课；一页都演不了返回 null。voice：提前合成好的声音（取课时后端给的） */
export function storyLesson(raw: unknown, key: string, subject: string, voice?: unknown): PopLesson | null {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const m = obj(data);
  if (!m) return null;
  const spreads: LessonSpread[] = [];
  for (const s of arr(m.spreads).slice(0, 5)) {
    const sp = spread(s, spreads.length + 1);
    if (sp) spreads.push(sp);
  }
  if (!spreads.length) return null;
  return {
    key,
    subject,
    title: str(m.title, 30) || spreads[0].title,
    goal: str(m.goal, 120),
    layout: 'picture',
    spreads,
    homework: arr(m.homework).map(homework).filter((h): h is PopHomework => !!h).slice(0, 5),
    voice: voiceMap(voice),
  };
}
