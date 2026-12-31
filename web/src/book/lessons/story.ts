import type { StageArt, StageSceneData } from '../stage/scenes/data';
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

// ---------------------------------------------------------------- 3D 纸艺舞台（2026-12-13）
/** 故事发生的那一块地面（和 stage/scenes/data.ts、校园操场一样）：跨页坐标 1200 × 800 对着它 */
const AREA = { x0: -14, x1: 16, z0: -14, z1: 6 };
/** 做好的场景和它们的地点（和 stage/scenes 里一样；这里不引 three，抄一份地点表） */
const BUILTIN: Record<string, Record<string, [number, number]>> = {
  schoolyard: { 升旗台前: [3.5, -3.4], 操场中间: [1.0, 0.8], 跑道上: [2.0, 4.3], 长椅旁: [-7.0, 1.8], 路灯下: [-5.4, -1.0], 樱花树下: [-8.0, -6.2], 花坛边: [8.6, -1.6], 教学楼前: [-7.0, -15.5] },
};
/** 正在读的这一课的地点表（纸片写 at: 地点名 时换成坐标） */
let SPOTS: Record<string, [number, number]> = {};
/** 正在读的这一课在 3D 舞台上演（写了 stage）：纸片不按 2D 书页收（中缝、页边、底边），只收进整个场地 */
let ON_STAGE = false;
const ART_URL = /^\/media\/stage-art\/[0-9a-f]{2}\/[0-9a-f]{40}\.(webp|png|jpg)$/;
const ART_KEY = /^[a-z0-9-]{1,40}$/;

/** 素材表：key → 图（素材库合成好的纸艺图） */
function artTable(v: unknown): Record<string, StageArt> | undefined {
  const m = obj(v);
  if (!m) return undefined;
  const out: Record<string, StageArt> = {};
  for (const [k, x] of Object.entries(m).slice(0, 80)) {
    const a = obj(x);
    const url = a ? str(a.url, 120) : '';
    if (!a || !ART_KEY.test(k) || !ART_URL.test(url)) continue;
    out[k] = { url, h: num(a.h, 2, 0.3, 12), name: str(a.name, 16) || undefined, cross: a.cross === true || undefined };
  }
  return Object.keys(out).length ? out : undefined;
}
const xz = (v: unknown): [number, number] | null => {
  const a = arr(v);
  return a.length === 2 && typeof a[0] === 'number' && typeof a[1] === 'number' ? [num(a[0], 0, -50, 55), num(a[1], 0, -50, 28)] : null;
};
/** 数据场景（scenes/data.ts）：只留认得的、用得上 art 表里图的 */
function sceneData(v: unknown, art: Record<string, StageArt>): StageSceneData | undefined {
  const m = obj(v);
  if (!m) return undefined;
  const spots: Record<string, [number, number]> = {};
  for (const [k, p] of Object.entries(obj(m.spots) ?? {}).slice(0, 12)) {
    const q = xz(p);
    if (q && str(k, 12)) spots[str(k, 12)] = q;
  }
  if (!Object.keys(spots).length) return undefined;
  const g = obj(m.ground) ?? {};
  const pieces: StageSceneData['pieces'] = [];
  for (const x of arr(m.pieces).slice(0, 60)) {
    const p = obj(x);
    const at = p ? xz([p.x, p.z]) : null;
    if (!p || !at || !art[str(p.art, 40)]) continue;
    const id = str(p.id, 40);
    pieces.push({ art: str(p.art, 40), x: at[0], z: at[1], h: typeof p.h === 'number' ? num(p.h, 2, 0.3, 14) : undefined, yaw: typeof p.yaw === 'number' ? num(p.yaw, 0, -3.2, 3.2) : undefined, flip: p.flip === true || undefined, id: id ? `place.${id.replace(/^place\./, '')}` : undefined, name: str(p.name, 8) || undefined });
  }
  const fill = arr(m.fill)
    .slice(0, 8)
    .map((x) => obj(x))
    .filter((f): f is Obj => !!f && !!art[str(f.art, 40)])
    .map((f) => ({ art: str(f.art, 40), weight: num(f.weight, 1, 0.1, 10), h: typeof f.h === 'number' ? num(f.h, 2, 0.3, 12) : undefined }));
  const patches = arr(g.patches)
    .slice(0, 8)
    .map((x) => obj(x))
    .filter((x): x is Obj => !!x)
    .map((x) => ({ pts: arr(x.pts).slice(0, 40).map(xz).filter((q): q is [number, number] => !!q), color: color(x.color, '#efe2c2') }))
    .filter((x) => x.pts.length >= 3);
  const ground = {
    art: art[str(g.art, 40)] ? str(g.art, 40) : undefined,
    tile: num(g.tile, 16, 2, 60),
    tint: color(g.tint, '#d9dcb0'),
    washes: arr(g.washes).map((c) => color(c, '')).filter(Boolean).slice(0, 4),
    patches,
  };
  return { name: str(m.name, 20) || '场景', ground, spots, pieces, fill, home: str(m.home, 12) || undefined };
}
/** 纸片写了 at（地点名，dx / dz 在旁边挪一点）：换成跨页坐标 */
function atSpot(m: Obj): Obj {
  const p = SPOTS[str(m.at, 12)];
  if (!p) return m;
  const x = p[0] + num(m.dx, 0, -8, 8);
  const z = p[1] + num(m.dz, 0, -8, 8);
  return { ...m, x: Math.round(((x - AREA.x0) / (AREA.x1 - AREA.x0)) * 1200), y: Math.round(((z - AREA.z0) / (AREA.z1 - AREA.z0)) * 800) };
}

/** 纸片：只认这几种，底边收进书页、不压住底下印的字 */
function item(v: unknown, used: Set<string>): PopItem | null {
  const m0 = obj(v);
  if (!m0) return null;
  const m = atSpot(m0);
  // 3D 舞台上没有中缝、也没有书页底边，只收进整个场地（测试 12-23：中间的纸片被推挤在一起、第二排被挪）。
  // 写 x / y 的也一样（测试 12-25：《池塘边的余数》第 2 页翻盖 x 628 被当成右页、推到 665，盖住左边那张；本机舞台课 56 张纸片被这样挪过）
  const onStage = m !== m0 || ON_STAGE;
  let id = str(m.id, 40) || undefined;
  if (id && used.has(id)) id = undefined;
  const rawX = num(m.x, 900, 0, 1200);
  const floor = rawX < 600 ? LEFT_FLOOR : RIGHT_FLOOR;
  /** 宽 w 的纸片放在原来那一页里：离页边、中缝各留一点 */
  const xIn = (w: number) =>
    onStage ? num(rawX, 600, w / 2, 1200 - w / 2) : rawX < 600 ? num(rawX, 300, 30 + w / 2, 590 - w / 2) : num(rawX, 900, 610 + w / 2, 1170 - w / 2);
  /** 底边：书页上收进 lo～floor；舞台上只收进场地 */
  const yIn = (v: unknown, d: number, lo: number, hi: number) => (onStage ? num(v, d, 0, 800) : num(v, d, lo, hi));
  const base = { id, label: str(m.label, 14) || undefined, hidden: m.hidden === true || undefined };
  let it: PopItem | null = null;
  if (m.kind === 'stand') {
    const asset = assetKey(m.asset);
    if (!asset) return null;
    const w = num(m.w, 60, 24, 180);
    it = { kind: 'stand', ...base, asset, x: xIn(w), y: yIn(m.y, 420, w + 60, floor), w };
  } else if (m.kind === 'flap') {
    const w = num(m.w, 140, 80, 220);
    const h = num(m.h, 170, 80, 240);
    const under = print(m.under) ?? (str(m.under, 120) ? { t: 'text' as const, text: str(m.under, 120) } : null);
    const cover = str(m.cover, 8);
    if (!under || !cover || !id) return null;
    it = { kind: 'flap', ...base, x: xIn(w), y: yIn(m.y, 420, 120 + h / 2, floor - h / 2), w, h, cover, color: color(m.color, '#e0775a'), under };
  } else if (m.kind === 'sign') {
    const text = str(m.text, 10);
    if (!text) return null;
    const w = num(m.w, 90, 60, 200);
    it = { kind: 'sign', ...base, x: xIn(w), y: yIn(m.y, 560, 200, floor), text, w, color: color(m.color, '#fffaf0') };
  } else if (m.kind === 'panel') {
    const w = num(m.w, 160, 80, 300);
    const h = num(m.h, 120, 60, 260);
    const lines = arr(m.lines).map((s) => str(s, 16)).filter(Boolean).slice(0, 3);
    const emoji = str(m.emoji, 16);
    it = { kind: 'panel', ...base, x: xIn(w), y: yIn(m.y, 420, h + 40, floor), w, h, color: color(m.color, '#fbe7c6'), lines: lines.length ? lines : undefined, emoji: isEmoji(emoji) ? emoji : undefined };
  }
  if (it?.id) used.add(it.id);
  return it;
}

function point(v: unknown): [number, number] | undefined {
  const a = arr(v);
  if (a.length !== 2) return undefined;
  // 舞台课：走到哪也不按书页收
  if (ON_STAGE) return [num(a[0], 600, 0, 1200), num(a[1], 420, 0, 800)];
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

type StoryTask = Extract<PopTask, { type: 'tap' | 'open' | 'find' | 'count' }>;
/** 数一数的前缀：字母开头、2～20 位（太短的像 t 会把 tulip1 和 tree1 一起数进去，架构师 12-23） */
/** 数一数没写提示时（和后端 story_voice 的默认句一字不差） */
export const COUNT_HINT = '一个一个点着数';
const COUNT_PREFIX = /^[A-Za-z][A-Za-z0-9_-]{1,19}$/;
function task(v: unknown, tappable: Set<string>, flaps: Set<string>, ids: Set<string>, items: PopItem[] = [], visible = new Map<string, boolean>()): StoryTask | undefined {
  const t = obj(v);
  if (!t) return undefined;
  const id = str(t.id, 40);
  if (t.type === 'tap' && tappable.has(id)) return { type: 'tap', id, hint: str(t.hint, 24) || '点一点它' };
  if (t.type === 'open' && flaps.has(id)) return { type: 'open', id, hint: str(t.hint, 24) || '掀开翻盖看看' };
  if (t.type === 'find') {
    // 能点的东西：这一页立着的纸片和面板，每样一个名字；要找的从里面挑，按顺序
    const seen = new Set<string>();
    const things = arr(t.things)
      .map((x) => obj(x))
      .map((x) => ({ id: x ? str(x.id, 40) : '', word: x ? str(x.word, 16) : '' }))
      .filter((x) => tappable.has(x.id) && x.word && !seen.has(x.id) && !!seen.add(x.id))
      .slice(0, 8);
    const asks = [...new Set(arr(t.asks).map((x) => str(x, 40)))].filter((x) => things.some((y) => y.id === x)).slice(0, 4);
    if (things.length < 2 || !asks.length) return undefined;
    const who = str(t.who, 40);
    return { type: 'find', hint: str(t.hint, 24) || '找一找，点一点', who: ids.has(who) ? who : undefined, things, asks };
  }
  if (t.type === 'count') {
    // 和后端 checkStory 的 count(prefix) 同一个数法：这一步 acts 演完后看得见的、立着的、id 以 prefix 开头（id 不重复）
    const prefix = str(t.prefix, 20);
    if (!COUNT_PREFIX.test(prefix)) return undefined;
    // 读书的顺序：一排一排（底边差 < 40 算同一排，书页上 / 舞台上越远的排越靠上），排里从左到右（产品 第 10 条第 2 轮）
    const list = items.filter((x) => x.kind === 'stand' && x.id && x.id.startsWith(prefix) && visible.get(x.id)).sort((a, b) => a.y - b.y);
    const rows: (typeof list)[] = [];
    for (const it of list) {
      const r = rows[rows.length - 1];
      if (r && it.y - r[0].y < 40) r.push(it);
      else rows.push([it]);
    }
    const things = rows.flatMap((r) => r.sort((a, b) => a.x - b.x)).map((x) => x.id!);
    if (things.length < 2 || things.length > 20) return undefined;
    const who = str(t.who, 40);
    // 英语课用英文数（产品方案第 9 节 C）：点一下读 one、two……，数完说“Seven apples!”；unit 和后端 EnCountUnit 同一个规则
    if (t.lang === 'en') {
      const u = str(t.unit, 16);
      return { type: 'count', hint: str(t.hint, 24) || COUNT_HINT, things, unit: /^[A-Za-z][A-Za-z ]*$/.test(u) ? u : 'things', who: ids.has(who) ? who : undefined, lang: 'en' };
    }
    const unit = str(t.unit, 4);
    return {
      type: 'count',
      hint: str(t.hint, 24) || COUNT_HINT,
      things,
      unit: unit && [...unit].length <= 2 ? unit : '个',
      who: ids.has(who) ? who : undefined,
    };
  }
  return undefined;
}

function ask(v: unknown, ids: Set<string>, flaps: Set<string>): PopAsk | undefined {
  const q = obj(v);
  if (!q) return undefined;
  const options: PopAsk['options'] = [];
  for (const o of arr(q.options).slice(0, 4)) {
    const m = obj(o);
    const text = str(m ? m.text : o, 40); // 英语课的句子选项要 40 字（产品方案第 9 节 B）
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
  return { q: text, options, answer, explain: str(q.explain, 80) || '答对了！', wrong: wrong.some(Boolean) ? wrong : undefined, guess: q.guess === true || undefined };
}

function spread(v: unknown, n: number): LessonSpread | null {
  const m = obj(v);
  if (!m) return null;
  const used = new Set<string>();
  const items = arr(m.items).map((x) => item(x, used)).filter((x): x is PopItem => !!x).slice(0, 24);
  const ids = new Set(items.map((x) => x.id).filter((x): x is string => !!x));
  // 能点一点、找一找的：立着的纸片、面板、字牌（舞台上都能点，director 的 pick；产品 12-31：原来只认立牌，
  // 英语拼读“点那张单词卡”、语文《长城》《朱德的扁担》点字牌这些步的任务都被悄悄丢掉）
  const tappable = new Set(items.filter((x) => (x.kind === 'stand' || x.kind === 'panel' || x.kind === 'sign') && x.id).map((x) => x.id!));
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
      const t = task(o.task, tappable, flaps, ids, items, visible);
      if (t) {
        step.task = t;
        // 要点的东西在这一步之前出场（找一找由播放器让所有能点的出场；数一数数的本来就是看得见的）
        if (t.type === 'find') for (const x of t.things) visible.set(x.id, true);
        else if (t.type !== 'count' && !visible.get(t.id)) {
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
  const place = str(m.place, 12) || undefined;
  return { title, art: artKey(m.art), left: { prints }, right: {}, items, view: HOME, steps, place };
}

function homework(v: unknown): PopHomework | null {
  const h = obj(v);
  const stem = h ? str(h.stem, 80) : '';
  if (!h || !stem) return null;
  if (h.type === 'judge') {
    const a = Number(h.answer);
    return a === 0 || a === 1 ? { type: 'judge', stem, answer: a, explain: str(h.explain, 80) || undefined } : null;
  }
  const options = arr(h.options).map((o) => str(o, 40)).filter(Boolean).slice(0, 4);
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
  // 3D 舞台：stage 写做好的场景名，或者写成数据场景（要和 art 素材表一起）
  const stageArt = artTable(m.art);
  const stageScene = obj(m.stage) ? sceneData(m.stage, stageArt ?? {}) : undefined;
  const stageKey = typeof m.stage === 'string' && BUILTIN[m.stage] ? m.stage : undefined;
  SPOTS = stageScene?.spots ?? (stageKey ? BUILTIN[stageKey] : {});
  ON_STAGE = !!(stageScene || stageKey);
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
    learned: arr(m.learned).map((x) => str(x, 45)).filter(Boolean).slice(0, 3),
    layout: 'picture',
    spreads,
    homework: arr(m.homework).map(homework).filter((h): h is PopHomework => !!h).slice(0, 5),
    voice: voiceMap(voice),
    stage: stageKey,
    stageScene,
    stageArt,
  };
}
