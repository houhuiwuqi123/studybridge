import { markRaw } from 'vue';
import { COURSES, GRAPHS, nodeState, type Course, type CourseKey, type KNode } from '@/utils/academy';
import type { Lesson } from '@/utils/academyLessons';
import StarMapPage from './pages/StarMapPage.vue';
import type { LessonSpread, PopHomework, PopItem, PopLesson, PopStep, Print, Spread } from './types';

/**
 * 星辰学院做成一本立体书（参考 The Folded Atlas 的讲法：翻开时纸板布景立起来、纸偶出场说话、关键处停下来让孩子动手、
 * 学完在星图上盖章）。内容就是星辰学院原来的：四门课 → 知识星图 → 每颗星一节课（情境、核心、真实任务、谁在做、动手做、小检查）。
 *   第一页：四颗星辰（四门课）
 *   每门课：一张星图，点亮的星盖着金色印章，能学的星发光，还锁着的是灰的
 *   每颗星：一节立体书课（starLesson 按课的内容自动排成几跨页），最后的小检查全对就点亮
 * 课的内容以后由大模型按孩子年龄生成（接口 lab/star/lesson，格式不变），这里只负责排成立体书
 */

export interface AcademyProgress {
  /** 点亮了的知识星（课程 → 知识点 id） */
  stars: Record<string, string[]>;
  /** 学完了的（课程 → 知识点 id） */
  learned: Record<string, string[]>;
}

const NIGHT = '#22305a';
const PAPER = '#fbf5e9';
const BOT = 'bot';
const KID = 'kid';

/** 每门课的布景：远处的背景板颜色 + 中间立着的道具 */
const SCENE: Record<CourseKey, { sky: string; props: PopItem[] }> = {
  ai: {
    sky: '#2c3e66',
    props: [
      { kind: 'stand', asset: 'academy.screen', x: 760, y: 360, w: 150 },
      { kind: 'stand', asset: 'decor.star', x: 1110, y: 250, w: 40, lift: 150 },
    ],
  },
  science: {
    sky: '#7a4a2a',
    props: [
      { kind: 'stand', asset: 'academy.gears', x: 1080, y: 360, w: 130 },
      { kind: 'stand', asset: 'academy.bulb', x: 750, y: 350, w: 70, lift: 60 },
    ],
  },
  robot: {
    sky: '#a9522f',
    props: [
      { kind: 'stand', asset: 'academy.rover', x: 830, y: 380, w: 170 },
      { kind: 'stand', asset: 'academy.rock', x: 1090, y: 360, w: 110 },
      { kind: 'stand', asset: 'academy.planet', x: 1060, y: 250, w: 110, lift: 140 },
    ],
  },
  ethics: {
    sky: '#2f6b55',
    props: [
      { kind: 'stand', asset: 'academy.scale', x: 900, y: 360, w: 140 },
      { kind: 'stand', asset: 'nature.tree', x: 720, y: 330, w: 100 },
      { kind: 'stand', asset: 'nature.bush', x: 1110, y: 360, w: 100 },
    ],
  },
};

/** 远处的背景板：一块立起来、稍微往后仰的深色卡纸（夜空 / 火星 / 树林），像纸剧场的后幕 */
const backdrop = (color: string, lines?: string[]): PopItem => ({ kind: 'panel', x: 900, y: 240, w: 560, h: 230, color, pattern: 'stars', angle: 78, lines });

const plateNo = (c: Course, n: number) => `${c.code} · PLATE ${String(n).padStart(2, '0')}`;

// ---------------------------------------------------------------- 第一页：四颗星辰
export function atlasSpread(p: AcademyProgress): Spread {
  // 四门课排成一条弯弯的轨道，从近到远
  const spots: [number, number][] = [
    [760, 640],
    [1060, 590],
    [800, 380],
    [1080, 330],
  ];
  const items: PopItem[] = COURSES.map((c, i) => {
    const total = GRAPHS[c.key].length;
    const lit = (p.stars[c.key] ?? []).length;
    return {
      kind: 'panel',
      x: spots[i][0],
      y: spots[i][1],
      w: 190,
      h: 150,
      color: c.color,
      pattern: 'stars',
      emoji: c.icon,
      lines: [c.name, `点亮 ${lit} / ${total}`],
      go: `course:${c.key}`,
    } as PopItem;
  });
  items.push(
    { kind: 'stand', asset: 'academy.rocket', x: 1150, y: 760, w: 60 },
    { kind: 'stand', asset: 'academy.planet', x: 690, y: 200, w: 120, lift: 120 },
    { kind: 'stand', asset: 'decor.star', x: 940, y: 170, w: 46, lift: 200 },
    { kind: 'stand', id: BOT, asset: 'academy.bot', x: 940, y: 760, w: 64, label: '小星', say: '我是小星！四颗星辰就是四门课，点一颗，打开它的星图。' },
  );
  const lit = COURSES.reduce((s, c) => s + (p.stars[c.key] ?? []).length, 0);
  const total = COURSES.reduce((s, c) => s + GRAPHS[c.key].length, 0);
  return {
    key: 'academy',
    title: '星辰学院',
    left: {
      bg: PAPER,
      prints: [
        { t: 'kicker', text: 'AD ASTRA · 星辰学院' },
        { t: 'title', text: '四颗星辰', sub: '每一颗都是一门课' },
        { t: 'text', text: '每门课是一张星图。星图上的每颗星是一个知识点：学会它、在小检查里全答对，它就亮起来，和它连着的星也能去学了。' },
        { t: 'list', items: COURSES.map((c) => `${c.icon} ${c.name}——${c.tagline}`) },
        { t: 'tip', text: lit ? `你已经点亮了 ${lit} / ${total} 颗星。` : '点右边的一颗星辰，从第一颗星开始吧！' },
      ],
    },
    right: { bg: NIGHT },
    items,
    view: { pitch: 44, yaw: 0, pivot: [900, 480] },
    free: { yaw: [-25, 25], pitch: [20, 60], spring: true },
  };
}

// ---------------------------------------------------------------- 每门课：星图
export function courseSpread(key: CourseKey, p: AcademyProgress): Spread {
  const c = COURSES.find((x) => x.key === key)!;
  const nodes = GRAPHS[key];
  const lit = p.stars[key] ?? [];
  const learned = p.learned[key] ?? [];
  // 星图坐标（0~1）→ 右页里的坐标
  const at = (n: KNode): [number, number] => [80 + n.x * 440, 160 + n.y * 520];
  const items: PopItem[] = nodes.map((n) => {
    const st = nodeState(n, lit);
    const [x, y] = at(n);
    const need = n.needs
      .filter((id) => !lit.includes(id))
      .map((id) => nodes.find((m) => m.id === id)?.name)
      .filter(Boolean)
      .join('、');
    return {
      kind: 'stand',
      id: `star-${n.id}`,
      asset: st === 'lit' ? 'academy.star-lit' : st === 'open' ? 'academy.star-open' : 'academy.star-locked',
      x: 600 + x,
      y: y + 22,
      w: st === 'lit' ? 66 : 58,
      label: n.name,
      ...(st === 'locked' ? { say: `「${n.name}」还锁着：先点亮「${need}」。` } : { go: `star:${key}:${n.id}` }),
    } as PopItem;
  });
  const done = nodes.filter((n) => lit.includes(n.id)).length;
  const next = nodes.find((n) => nodeState(n, lit) === 'open');
  items.push({
    kind: 'stand',
    id: BOT,
    asset: 'academy.bot',
    x: 120,
    y: 740,
    w: 60,
    label: '小星',
    say: next ? `下一颗可以学「${next.name}」：${next.desc}` : '这张星图全亮了！去别的星辰看看吧。',
  });
  return {
    key: `course:${key}`,
    title: c.name,
    left: {
      bg: PAPER,
      prints: [
        { t: 'kicker', text: `${c.code} · ${c.en}`, color: c.color },
        { t: 'title', text: `${c.icon} ${c.name}`, sub: c.tagline },
        { t: 'text', text: `这张星图有 ${nodes.length} 颗星，你点亮了 ${done} 颗${learned.length > done ? `，学过 ${learned.length} 颗` : ''}。` },
        next ? { t: 'note', icon: '✨', title: `下一颗：${next.name}`, text: next.desc, color: '#fff4c9' } : { t: 'note', icon: '🏆', title: '全部点亮', text: '这门课的星都亮了。过几天回来复习，星星会一直亮着。', color: '#e3f4e1' },
        { t: 'tip', text: '点一颗发光的星，打开它的立体书课。灰色的星，要先点亮连着它的星。' },
      ],
    },
    right: {
      bg: NIGHT,
      component: markRaw(StarMapPage),
      props: { nodes: nodes.map((n) => ({ id: n.id, x: at(n)[0], y: at(n)[1], needs: n.needs, lit: lit.includes(n.id) })), color: c.color, plate: plateNo(c, 1) },
    },
    items,
    view: { pitch: 30, yaw: 0, pivot: [900, 440] },
    free: { yaw: [-20, 20], pitch: [10, 55], spring: true },
  };
}

// ---------------------------------------------------------------- 每颗星：一节立体书课
/** 把一句长话切成一句一句（朗读和字幕一段不要太长） */
function sentences(text: string, max = 60): string[] {
  // 不用正则的“后行断言”：iPad 上旧一点的 Safari（16.4 以前）不认识，整页都会打不开
  const parts = (text.match(/[^。！？!?]+[。！？!?]*/g) ?? []).map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  for (const s of parts) {
    const last = out[out.length - 1];
    if (last && last.length + s.length <= max) out[out.length - 1] = last + s;
    else out.push(s);
  }
  return out.length ? out : [text];
}

export function starLesson(key: CourseKey, node: KNode, l: Lesson, kidName = '你'): PopLesson {
  const c = COURSES.find((x) => x.key === key)!;
  const scene = SCENE[key];
  const plate = (i: number) => `${c.code} · ${node.en} · PLATE ${String(i).padStart(2, '0')}`;
  const kid: PopItem = { kind: 'stand', id: KID, asset: 'person.kid-green', x: 1080, y: 690, w: 54, label: kidName, hidden: true };
  const bot: PopItem = { kind: 'stand', id: BOT, asset: 'academy.bot', x: 760, y: 680, w: 66, label: '小星', hidden: true };
  const spreads: LessonSpread[] = [];

  // 1. 故事开场：布景立起来，孩子和小星走进来，小星把问题抛出来
  const hook = sentences(l.hook);
  spreads.push({
    title: '故事',
    left: {
      bg: PAPER,
      prints: [
        { t: 'kicker', text: plate(1), color: c.color },
        { t: 'title', text: node.name, sub: `${c.icon} ${c.name} · 一颗知识星` },
        { t: 'text', text: l.hook },
        { t: 'note', icon: '🤔', title: '想一想', text: node.question, color: '#fff4c9' },
      ],
    },
    right: { bg: '#f3ead7' },
    items: [backdrop(scene.sky), ...scene.props, kid, bot],
    view: { pitch: 46, yaw: -10, pivot: [900, 520] },
    free: { yaw: [-60, 60], pitch: [15, 75] },
    steps: [
      {
        say: hook[0],
        acts: [
          { op: 'move', id: KID, to: [1220, 790], ms: 0 },
          { op: 'show', id: KID },
          { op: 'move', id: KID, to: [1080, 690], ms: 1600, walk: true },
        ],
      },
      ...hook.slice(1).map((s): PopStep => ({ say: s })),
      {
        say: `嗨，我是小星！今天我们一起去认识「${node.name}」这颗星。`,
        who: BOT,
        acts: [{ op: 'move', id: BOT, to: [640, 780], ms: 0 }, { op: 'show', id: BOT }, { op: 'move', id: BOT, to: [760, 680], ms: 1400, walk: true }, { op: 'hop', id: BOT }],
      },
      { say: `先想一想：${node.question}`, who: BOT, focus: [KID] },
      { say: '想好了吗？点一点小星，我们去找答案。', task: { type: 'tap', id: BOT, hint: '点一点小星' } },
    ],
  });

  // 2. 原来是这样：每个要点藏在一个翻盖下面，掀一个讲一个
  const points = l.points.slice(0, 3);
  const flapX = points.length === 3 ? [720, 900, 1080] : points.length === 2 ? [790, 1010] : [900];
  const COLORS = ['#4a90d9', '#e85d4a', '#5bb36a'];
  const NUM = ['①', '②', '③'];
  const leftPrints: Print[] = [
    { t: 'kicker', text: plate(2), color: c.color },
    { t: 'title', text: '原来是这样', sub: node.desc },
  ];
  if (l.words?.length) leftPrints.push({ t: 'cards', items: l.words.slice(0, 4).map((w) => ({ term: w.term, en: w.en, def: w.def })) });
  else leftPrints.push({ t: 'tip', text: '右边有几个翻盖，掀开一个，小星讲一个。' });
  spreads.push({
    title: '原来是这样',
    left: { bg: PAPER, prints: leftPrints },
    right: { bg: '#f3ead7' },
    items: [
      backdrop(scene.sky, [node.name]),
      ...points.map((pt, i): PopItem => ({ kind: 'flap', id: `pt${i}`, x: flapX[i], y: 560, w: 170, h: 240, cover: NUM[i], color: COLORS[i], under: { t: 'text', text: pt, size: 'small' } })),
      { ...bot, hidden: false, x: 1140, y: 760, w: 56 },
    ],
    view: { pitch: 38, yaw: 0, pivot: [900, 520] },
    free: { yaw: [-40, 40], pitch: [10, 70] },
    steps: points.flatMap((pt, i): PopStep[] => [
      { say: i === 0 ? `「${node.name}」有 ${points.length} 个小秘密，藏在翻盖下面。先掀开第一个。` : `再掀开第 ${i + 1} 个。`, focus: [`pt${i}`], task: { type: 'open', id: `pt${i}`, hint: `掀开 ${NUM[i]} 号翻盖` } },
      { say: pt, who: BOT, focus: [`pt${i}`] },
    ]),
  });

  // 3. 真实任务：一件真实发生过的事，先猜再揭晓（预测 → 观察 → 解释）
  const m = l.mission;
  if (m) {
    const setup = sentences(m.setup);
    spreads.push({
      title: '真实任务',
      left: {
        bg: PAPER,
        prints: [
          { t: 'kicker', text: `真实任务 · ${m.tag}`, color: '#e85d4a' },
          { t: 'title', text: m.title },
          { t: 'text', text: m.setup, size: 'small' },
          { t: 'note', icon: '❓', title: '你猜呢？', text: m.ask, color: '#fde3dc' },
        ],
      },
      right: { bg: '#e9eef7' },
      items: [
        backdrop(NIGHT),
        { kind: 'stand', id: 'rocket', asset: 'academy.rocket', x: 900, y: 470, w: 100 },
        { kind: 'stand', asset: 'academy.planet', x: 1080, y: 250, w: 110, lift: 150 },
        { kind: 'stand', asset: 'decor.star', x: 720, y: 240, w: 40, lift: 180 },
        { kind: 'flap', id: 'reveal', x: 900, y: 680, w: 420, h: 150, cover: '揭晓：真实发生了什么', color: '#2c3e66', under: { t: 'text', text: m.reveal, size: 'small' } },
        { ...bot, hidden: false, x: 680, y: 560, w: 56 },
      ],
      view: { pitch: 42, yaw: 8, pivot: [900, 480] },
      free: { yaw: [-50, 50], pitch: [10, 72] },
      steps: [
        { say: `这是一件真实发生过的事：${m.title}。`, focus: ['rocket'], acts: [{ op: 'hop', id: 'rocket' }] },
        ...setup.map((s): PopStep => ({ say: s })),
        { say: '你先猜一猜。', ask: { q: m.ask, options: m.options.map((t) => ({ text: t })), answer: m.answer, explain: '' } },
        { say: '掀开下面的盖子，看看真实发生了什么。', focus: ['reveal'], task: { type: 'open', id: 'reveal', hint: '掀开“揭晓”' } },
        ...sentences(m.reveal).map((s): PopStep => ({ say: s, focus: ['reveal'] })),
      ],
    });
  }

  // 4. 谁在做这件事 + 再深一点
  if (l.role || l.deeper) {
    const items: PopItem[] = [backdrop(scene.sky), ...scene.props.slice(0, 1)];
    const steps: PopStep[] = [];
    if (l.role) {
      items.push({ kind: 'panel', id: 'role', x: 760, y: 560, w: 220, h: 200, color: '#fff6e2', pattern: 'dots', emoji: '🧑‍🚀', lines: [l.role.name] });
      steps.push({ say: `真实的工作里，有人每天都在做这件事：${l.role.name}。`, focus: ['role'] }, ...sentences(l.role.does).map((s): PopStep => ({ say: s, focus: ['role'] })));
    }
    if (l.deeper) {
      items.push({ kind: 'flap', id: 'deeper', x: 1040, y: 580, w: 220, h: 260, cover: '再深一点', color: '#8e6cc9', under: { t: 'text', text: l.deeper, size: 'small' } });
      steps.push({ say: '还想知道更多吗？掀开「再深一点」。', focus: ['deeper'], task: { type: 'open', id: 'deeper', hint: '掀开“再深一点”' } }, ...sentences(l.deeper).map((s): PopStep => ({ say: s, who: BOT, focus: ['deeper'] })));
    }
    items.push({ ...kid, hidden: false, x: 900, y: 740, w: 50 });
    spreads.push({
      title: '谁在做',
      left: {
        bg: PAPER,
        prints: [
          { t: 'kicker', text: plate(4), color: c.color },
          { t: 'title', text: '真实世界里', sub: `「${node.name}」用在哪儿` },
          ...(l.role ? [{ t: 'note', icon: '🧑‍🔧', title: l.role.name, text: l.role.does, color: '#e9f2fb' } as Print] : []),
          { t: 'tip', text: l.deeper ? '右边“再深一点”是给想多知道一些的你准备的。' : '长大以后，你也可以做这样的工作。' },
        ],
      },
      right: { bg: '#f3ead7' },
      items,
      view: { pitch: 40, yaw: -6, pivot: [900, 520] },
      free: { yaw: [-40, 40], pitch: [10, 70] },
      steps,
    });
  }

  // 5. 动手做：拉条一格一格拉过去（准备 → 动手 → 说说发现）
  spreads.push({
    title: '动手做',
    left: {
      bg: PAPER,
      prints: [
        { t: 'kicker', text: plate(5), color: c.color },
        { t: 'title', text: '动手做', sub: '在家就能做' },
        { t: 'text', text: l.tryit },
        { t: 'tip', text: '做完拍张照，请爸爸妈妈帮你记下来，作品会放到书屋的作品架上。' },
      ],
    },
    right: { bg: '#f3ead7' },
    items: [
      backdrop(scene.sky),
      { kind: 'stand', asset: 'academy.bulb', x: 760, y: 360, w: 66, lift: 60 },
      { kind: 'pull', id: 'go', x: 900, y: 650, len: 420, stops: ['准备', '动手', '说说发现'], color: c.color },
      { ...kid, hidden: false, x: 1060, y: 520, w: 56 },
      { ...bot, hidden: false, x: 760, y: 530, w: 56 },
    ],
    view: { pitch: 40, yaw: 0, pivot: [900, 520] },
    free: { yaw: [-40, 40], pitch: [10, 70] },
    steps: [
      ...sentences(l.tryit).map((s, i): PopStep => ({ say: i === 0 ? `轮到你动手了：${s}` : s, who: BOT })),
      { say: '准备好了就拉一下拉条，一格一格拉到「说说发现」。', focus: ['go'], task: { type: 'set', id: 'go', value: 2, hint: '把拉条拉到“说说发现”' } },
      { say: '做完以后，把你的发现讲给爸爸妈妈听，也可以讲给我听！', who: BOT, acts: [{ op: 'hop', id: KID }] },
    ],
  });

  // 6. 小检查：作业页（全部答对就点亮这颗星）
  const quizzes = [l.quiz, ...(l.quizzes ?? [])].filter(Boolean).slice(0, 4);
  const homework: PopHomework[] = quizzes.map((q) => ({ type: 'choice', stem: q.q, options: q.options, answer: q.answer, explain: q.why }));
  return {
    key: `academy:${key}:${node.id}`,
    subject: 'academy',
    title: node.name,
    goal: node.desc,
    spreads,
    homework,
  };
}

export const nodeOf = (key: string, id: string) => (GRAPHS as Record<string, KNode[]>)[key]?.find((n) => n.id === id);
export const isCourse = (k: string): k is CourseKey => COURSES.some((c) => c.key === k);
