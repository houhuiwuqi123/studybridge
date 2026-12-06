/**
 * 前端演示模式：VITE_MOCK=true 时替换 axios 适配器，所有 /admin/* 接口由内存数据响应，
 * 无需启动后端即可体验全部页面。刷新页面数据重置。
 *
 * 演示账号：admin / admin123（超级管理员）、mama / 123456（家长）、xiaomi / 123456（孩子）
 */
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { idbDel, idbGet, idbSet } from '@/utils/filestore';
import { readMockPlaza } from '@/utils/collab';
import type { BookFile, ImportUnit } from '@/api/course';
import type { LabAttempt, LabStats } from '@/api/lab';
import { labAskReplyText } from './lab';
import * as D from './data';
import type { AutoRun } from '@/api/auto';
import * as A from './auto';
import { STORY_ERAS } from '@/utils/story';
import { addDays, parseYmd, starsOf, subjectMeta, weekStart, ymd } from '@/utils/study';
import { isObjective, judge } from '@/utils/practice';
import { hintFor, makeQuestions, nextQuestionId } from './questions';
import { discussReply, draftStory } from './stories';
import { makeVideoQuestions } from './videos';
import { EBOOK_HOME, orderedPoints, pointQuestions } from './course';
import { lessonGuide, lessonQuestions } from './lessonStudy';
import { isTip, structureContent, type StructureHint } from '@/utils/structure';
import { COURSES, GRAPHS, labChallengeNodes, nodeState, type CourseKey } from '@/utils/academy';
import { lessonOf } from '@/utils/academyLessons';
import type { LessonContent } from '@/api/course';
import type { Question } from '@/api/practice';
import { lookup, nextReview, REVIEW_ROUNDS, tokenize } from '@/utils/english';
import type { EnSentence, EnText } from '@/api/english';
import type { Video } from '@/api/video';
import { COMPLETE_RATIO } from '@/utils/video';
import type { Story } from '@/api/story';
import { byTimeline } from '@/utils/story';

// 请求参数来自页面，结构由各接口自行约定
type Params = any;
type Handler = (p: Params, ctx: Ctx) => any;
interface Ctx {
  user: (typeof D.users)[number] | null;
}

class BizError extends Error {
  constructor(msg: string, public code = 10001) {
    super(msg);
  }
}
const fail = (msg: string, code?: number): never => {
  throw new BizError(msg, code);
};

const now = () => Math.floor(Date.now() / 1000);
const nextId = (list: { id: number }[]) => list.reduce((m, x) => Math.max(m, x.id), 0) + 1;
const page = <T>(list: T[], p: Params) => {
  const n = Number(p.page) || 1;
  const size = Number(p.page_size) || 20;
  return { list: list.slice((n - 1) * size, n * size), pager: { page: n, page_size: size, total_rows: list.length } };
};
const has = (v: unknown) => v !== undefined && v !== null && v !== '';
const kw = (p: Params, ...fields: string[]) => (x: any) => !p.keyword || fields.some((f) => String(x[f] ?? '').includes(p.keyword));

// ---------------------------------------------------------------- 权限
const rolesOf = (u: Ctx['user']) => D.roles.filter((r) => u?.role_ids.includes(r.id));
const isSuper = (u: Ctx['user']) => rolesOf(u).some((r) => r.role_key === 'admin');
const permsOf = (u: Ctx['user']) => {
  if (isSuper(u)) return ['*:*:*'];
  const menuIds = new Set(rolesOf(u).flatMap((r) => r.menu_ids));
  return D.menus.filter((m) => menuIds.has(m.id) && m.perms).map((m) => m.perms);
};
const memberOf = (u: Ctx['user']) => (u ? D.members[u.id] : undefined);
/** 数据范围：家长只能看自己的孩子，孩子只能看自己 */
const visibleChildren = (u: Ctx['user']) => {
  const mem = memberOf(u);
  if (!mem || isSuper(u)) return D.children;
  if (mem.role === 'child') return D.children.filter((c) => c.id === mem.id);
  return D.children.filter((c) => c.parent_ids.includes(mem.id));
};
const childOr404 = (u: Ctx['user'], id: unknown) => visibleChildren(u).find((c) => c.id === Number(id)) ?? fail('孩子不存在或无权查看');

const tree = <T extends { id: number; parent_id: number }>(list: T[], parent = 0): (T & { children?: any[] })[] =>
  list
    .filter((x) => x.parent_id === parent)
    .map((x) => {
      const children = tree(list, x.id);
      return children.length ? { ...x, children } : { ...x };
    });

// ---------------------------------------------------------------- 统计
const childName = (id: number) => D.children.find((c) => c.id === id)?.nickname || D.children.find((c) => c.id === id)?.name || '';
const questionsOf = (taskId: number) => D.questions.filter((q) => q.task_id === taskId).sort((a, b) => a.sort - b.sort);
const taskOut = (t: D.MockTask) => ({
  ...t,
  // 课程库任务：知识点类型和单元（英语“课文精读”任务在学习空间直接跳到精读）
  ...(t.point_id ? (({ kind, unit_id }) => ({ point_kind: kind, unit_id }))(D.coursePoints.find((x) => x.id === t.point_id) ?? { kind: undefined, unit_id: undefined }) : {}),
  child_name: childName(t.child_id),
  question_count: D.questions.filter((q) => q.task_id === t.id).length,
  score: D.checkins.find((c) => c.task_id === t.id)?.score ?? null,
});
const saveTaskQuestions = (taskId: number, list: any[]) => {
  for (let i = D.questions.length - 1; i >= 0; i--) if (D.questions[i].task_id === taskId) D.questions.splice(i, 1);
  list.forEach((q, i) => D.questions.push({ ...q, id: q.id || nextQuestionId(), task_id: taskId, sort: i }));
  return list.length;
};
const accuracyOf = (cks: D.MockCheckin[]) => {
  const done = cks.filter((c) => c.total > 0);
  const total = done.reduce((s, c) => s + c.total, 0);
  return total ? Math.round((done.reduce((s, c) => s + c.correct, 0) / total) * 100) : null;
};

const streakOf = (childId: number) => {
  const dates = new Set(D.checkins.filter((c) => c.child_id === childId).map((c) => c.date));
  let day = ymd();
  if (!dates.has(day)) day = addDays(day, -1);
  let n = 0;
  while (dates.has(day)) {
    n++;
    day = addDays(day, -1);
  }
  return n;
};
const readStoryIds = (childId: number) => new Set(D.storyReads.filter((r) => r.child_id === childId).map((r) => r.story_id));
const storyItem = (st: Story, childId?: number) => {
  const { segments, ...rest } = st;
  const reads = childId ? D.storyReads.filter((r) => r.child_id === childId && r.story_id === st.id) : [];
  return {
    ...rest,
    segment_count: segments.length,
    question_count: segments.filter((x) => x.question).length,
    read: reads.length > 0,
    read_on: reads.reduce((m, r) => Math.max(m, r.created_on), 0),
  };
};
const storyReadOut = (r: (typeof D.storyReads)[number]) => {
  const st = D.stories.find((s) => s.id === r.story_id);
  return { ...r, child_name: childName(r.child_id), story_title: st?.title ?? '(已删除)', category: st?.category ?? 'history' };
};
const pointsOf = (childId: number) => D.children.find((c) => c.id === childId)?.points ?? 0;
const badgeProgress = (childId: number, b: (typeof D.badges)[number]) => {
  const done = D.tasks.filter((t) => t.child_id === childId && t.status === 2);
  switch (b.rule) {
    case 'streak':
      return Math.max(streakOf(childId), D.children.find((c) => c.id === childId)?.max_streak ?? 0);
    case 'tasks':
      return done.length;
    case 'subject':
      return done.filter((t) => t.subject === b.subject).length;
    case 'side':
      return done.filter((t) => t.track === 'side').length;
    case 'points':
      return pointsOf(childId);
    case 'perfect':
      return D.checkins.filter((c) => c.child_id === childId && c.total > 0 && c.correct === c.total).length;
    case 'mastered':
      return D.wrongs.filter((w) => w.child_id === childId && w.status === 1).length;
    case 'story':
      return readStoryIds(childId).size;
    case 'creature':
      return D.stories.filter((s) => s.creature && readStoryIds(childId).has(s.id)).length;
    case 'era':
      return new Set(D.stories.filter((s) => readStoryIds(childId).has(s.id)).map((s) => s.era)).size;
    case 'video':
      return new Set(D.videoWatches.filter((w) => w.child_id === childId && w.completed).map((w) => w.video_id)).size;
    default:
      return 0;
  }
};
const childBadgeOut = (cb: (typeof D.childBadges)[number]) => {
  const b = D.badges.find((x) => x.id === cb.badge_id)!;
  return { ...cb, child_name: childName(cb.child_id), name: b.name, icon: b.icon, level: b.level, description: b.description };
};
const subjectStats = (childId: number, from: string, to: string) => {
  const map = new Map<string, { subject: string; track: string; done: number; total: number }>();
  for (const t of D.tasks.filter((t) => t.child_id === childId && t.plan_date >= from && t.plan_date <= to)) {
    const k = t.track + t.subject;
    const s = map.get(k) ?? { subject: t.subject, track: t.track, done: 0, total: 0 };
    s.total++;
    if (t.status === 2) s.done++;
    map.set(k, s);
  }
  return [...map.values()].sort((a, b) => (a.track === b.track ? 0 : a.track === 'main' ? -1 : 1));
};

/** 打卡后按规则自动颁发勋章 */
const autoAward = (childId: number) => {
  const got = [];
  for (const b of D.badges.filter((b) => b.status && b.rule !== 'manual')) {
    if (D.childBadges.some((x) => x.child_id === childId && x.badge_id === b.id)) continue;
    if (badgeProgress(childId, b) >= b.threshold) {
      const cb = { id: nextId(D.childBadges), badge_id: b.id, child_id: childId, reason: '', awarded_on: now() };
      D.childBadges.push(cb);
      const c = D.children.find((c) => c.id === childId)!;
      c.points += b.points;
      got.push(childBadgeOut(cb));
    }
  }
  return got;
};

// ---------------------------------------------------------------- AI（演示用的固定话术）
const delay = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

// ---------------------------------------------------------------- 电子课本整理（演示：按页、只整理一次，用规则代替大模型，结果存在浏览器本地）
// 真实环境由后端做：每一页交给大模型整理后存库（见 backend/internal/service/course/content.go）
const DOC_KEY = 'doc-pages';
type DocPage = { status: 'queued' | 'running' | 'done' | 'failed'; content: LessonContent | null; raw?: { paras: string[]; notes: Record<string, string> }; hint?: StructureHint };
/** 电子课本（按文件）→ 页码 → 整理结果 */
const docStore: Record<string, Record<number, DocPage>> = {};
let docLoaded: Promise<void> | null = null;
const loadDocStore = () =>
  (docLoaded ??= idbGet<Record<string, Record<number, DocPage>>>(DOC_KEY)
    .then((v) => {
      for (const [k, pages] of Object.entries(v ?? {})) docStore[k] = Object.fromEntries(Object.entries(pages).filter(([, x]) => x.status === 'done'));
    })
    .catch(() => undefined));
const saveDocStore = () =>
  idbSet(DOC_KEY, Object.fromEntries(Object.entries(docStore).map(([k, pages]) => [k, Object.fromEntries(Object.entries(pages).filter(([, x]) => x.status === 'done').map(([n, x]) => [n, { status: x.status, content: x.content }]))]))).catch(() => undefined);
const docQueue: [string, number][] = [];
let docWorking = false;
const runDocQueue = async () => {
  if (docWorking) return;
  docWorking = true;
  try {
    while (docQueue.length) {
      const [k, n] = docQueue[0];
      const pg = docStore[k]?.[n];
      if (pg && pg.status === 'queued') {
        pg.status = 'running';
        await delay(300 + Math.min(900, (pg.raw?.paras.join('').length ?? 0) / 4));
        try {
          pg.content = structureContent(pg.raw ?? { paras: [], notes: {} }, pg.hint ?? { subject: '', lesson_kind: '', unit_title: '', title: '' });
          pg.status = 'done';
        } catch {
          pg.status = 'failed';
        }
        delete pg.raw;
        saveDocStore();
      }
      docQueue.shift();
    }
  } finally {
    docWorking = false;
  }
};
const docStateOf = (k: string) => {
  const pages = docStore[k] ?? {};
  const list = Object.values(pages);
  const done = list.filter((x) => x.status === 'done').length;
  const failed = list.filter((x) => x.status === 'failed').length;
  const status = !list.length ? 'none' : done + failed < list.length ? 'organizing' : failed ? 'partial' : 'done';
  return { status, total: list.length, done, failed, pages: Object.fromEntries(Object.entries(pages).map(([n, x]) => [n, x.status])), model_ready: true };
};
/** 一课的几页拼起来（同后端 course.Merge） */
const mergePages = (pages: LessonContent[]): LessonContent => {
  const out: LessonContent = { subject: '', pageType: 'empty', blocks: [], notes: {}, source: 'rules', built_on: 0 };
  let any = false;
  for (const c of pages) {
    out.subject ||= c.subject;
    out.built_on = Math.max(out.built_on, c.built_on);
    if (c.pageType !== 'content') {
      if (!any && out.pageType === 'empty') out.pageType = c.pageType;
      continue;
    }
    any = true;
    out.pageType = 'content';
    Object.assign(out.notes, c.notes);
    out.tips = [...(out.tips ?? []), ...(c.tips ?? [])];
    c.blocks.forEach((b, i) => {
      if (c.subject !== 'math' && b.t === 'para' && isTip(b.text)) {
        out.tips!.push(b.text.trim());
        return;
      }
      const last = out.blocks[out.blocks.length - 1];
      if (i === 0 && last?.t === 'para' && b.t === 'para' && !/[。！？”…；：]$/.test(last.text.trim())) last.text += b.text;
      else out.blocks.push({ ...b });
    });
  }
  return out;
};
// ---------------------------------------------------------------- 探索工坊
/** 足迹（不是分数）：碰过几个挑战、一共尝试几次、其中重来的几次、留下几件作品 / 想法 */
const labStats = (childId: number): LabStats => {
  const mine = D.labAttempts.filter((x) => x.child_id === childId);
  return { challenges: new Set(mine.map((x) => x.challenge_id)).size, attempts: mine.length, retries: mine.filter((x) => x.no > 1).length, works: mine.filter((x) => x.status === 'done').length };
};
/** 这一次尝试有没有达成目标：造物做成了、模拟撑到最后、大问题聊完 */
const attemptCompleted = (a: LabAttempt) => a.status === 'done' && (a.kind === 'make' ? a.make?.result === 'ok' : a.kind === 'sim' ? a.sim?.outcome === 'made' : !!a.ask?.final);
/** 星辰学院的进度（默认值） */
const gameOf = (childId: number) => {
  const g = D.labGames[childId] ?? { rover: { levels: [], designs: [] }, trainbot: { best: 0, examples: 0 }, stars: {}, thoughts: {}, learned: {}, cleared: {} };
  g.stars ??= {};
  g.thoughts ??= {};
  g.learned ??= {};
  g.cleared ??= {};
  return g;
};
/** 星辰学院：挑战所在的知识星还暗着（和它相连的还没点亮），就不能开始 */
const labLockedReason = (childId: number, challengeId: number) => {
  const c = D.labChallenges.find((x) => x.id === challengeId);
  if (!c) return '';
  const g = gameOf(childId);
  const at = labChallengeNodes(c.title);
  if (at.length && at.every(({ course, node }) => nodeState(node, g.stars[course] ?? []) === 'locked')) return `先点亮「${at[0].node.needs.map((id) => GRAPHS[at[0].course].find((n) => n.id === id)?.name).join('、')}」，这颗星才会亮起来`;
  return '';
};
const labChallengeOr404 = (id: unknown) => D.labChallenges.find((x) => x.id === Number(id) && x.status === 1) ?? fail('挑战不存在');
// ---------------------------------------------------------------- 内容自动化（演示：真实环境是后端每天跑一次的定时任务）
const autoRunOf = (runs: AutoRun[], added: number, note: string): AutoRun => {
  const run: AutoRun = { id: nextId(runs), at: now(), by: 'manual', added, note };
  runs.unshift(run);
  runs.splice(20);
  return run;
};
const nextMorning = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(6, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
};
const storyListItem = (s: Story) => {
  const { segments, ...rest } = s;
  return { ...rest, segment_count: segments.length, question_count: segments.filter((x) => x.question).length };
};
const tutorReply = (text: string, child?: (typeof D.children)[number]) => {
  const name = child?.nickname || '小朋友';
  if (/完成|做完|打卡/.test(text))
    return { reply: `哇，${name}太厉害了！🎉 坚持完成任务的你，就像一棵每天都在长高的小树。今天最有收获的是哪一个任务呀？`, follow_up: '要不要挑战一个兴趣盲盒？', effect: 'confetti' as const, points: 2 };
  if (/不想|累|烦|难/.test(text))
    return { reply: `${name}，累了就先深呼吸三次 🌬️ 我们把任务切成更小的一步，先做 5 分钟试试？你已经比昨天更棒了！`, follow_up: '先告诉我，哪一步最让你头疼？', effect: 'none' as const, points: 0 };
  if (/天空|蓝/.test(text))
    return { reply: '阳光其实藏着彩虹的七种颜色哦 🌈 照到空气里时，蓝色的光最爱"蹦来蹦去"，被撒满了整个天空，所以我们看到的天就是蓝色的！', follow_up: '那你猜猜，为什么傍晚的天空会变成橘红色？', effect: 'star' as const, points: 1 };
  if (/\d\s*\/\s*\d|分数|哪个大/.test(text))
    return { reply: '好问题！我们来想象两块一样大的披萨 🍕 一块切成 4 份拿走 3 份，另一块切成 3 份拿走 2 份。你觉得哪边剩下的更少，拿走的就更多？', follow_up: '试试把它们都变成 12 份，再比一比？', effect: 'none' as const, points: 0 };
  if (/故事/.test(text))
    return { reply: `从前有一只小恐龙叫"嘟嘟"，它特别想学会飞。它每天练习扇动小短手，虽然一直没飞起来，却练成了恐龙岛上跑得最快的冠军！🦖 ${name}，你觉得嘟嘟学到了什么？`, follow_up: '如果你是嘟嘟，你会想学什么本领？', effect: 'none' as const, points: 0 };
  if (/考考|题/.test(text))
    return { reply: '准备好了吗？🧐 小明有 12 颗糖，平均分给 4 个好朋友，每人分到几颗？想好了就告诉我！', follow_up: '答对了还有下一关哦', effect: 'none' as const, points: 0 };
  if (/^\s*3\s*颗?\s*$/.test(text)) return { reply: '答对啦！🌟 12 ÷ 4 = 3，你算得又快又准！', follow_up: '再来一道难一点的？', effect: 'star' as const, points: 3 };
  if (/今天|学什么/.test(text)) {
    const left = child ? D.tasks.filter((t) => t.child_id === child.id && t.plan_date === ymd() && t.status !== 2) : [];
    return {
      reply: left.length ? `今天还有 ${left.length} 个任务等着你：${left.slice(0, 3).map((t) => `「${t.title}」`).join('、')}。先从第一个开始吧，加油！💪` : '今天的任务都完成啦！可以去开一个兴趣盲盒，或者看看你的勋章墙 🏅',
      follow_up: '想先做哪一个？',
      effect: 'none' as const,
      points: 0,
    };
  }
  return { reply: `这个问题真有意思！🤔 ${name}，你自己是怎么想的呢？说说你的猜测，我们一起找答案。`, follow_up: '可以从身边的例子开始想一想', effect: 'none' as const, points: 0 };
};

// 初始数据中已满足条件的勋章先补发
D.children.forEach((c) => autoAward(c.id));

// ---------------------------------------------------------------- 视频
const videoPositions: Record<string, number> = {};
const videoQs = (videoId: number) => D.questions.filter((q) => q.video_id === videoId).sort((a, b) => a.sort - b.sort);
const videoItem = (v: Video, childId?: number) => {
  const ws = childId ? D.videoWatches.filter((w) => w.child_id === childId && w.video_id === v.id) : [];
  const scores = ws.map((w) => w.score).filter((x): x is number => x !== null);
  return {
    ...v,
    question_count: videoQs(v.id).length,
    ...(childId
      ? {
          done: ws.some((w) => w.completed),
          position: videoPositions[`${childId}_${v.id}`] ?? 0,
          watched: ws.reduce((s, w) => s + w.seconds, 0),
          best_score: scores.length ? Math.max(...scores) : null,
        }
      : {}),
  };
};
const videoWatchOut = (w: (typeof D.videoWatches)[number]) => {
  const v = D.videos.find((x) => x.id === w.video_id);
  return { ...w, child_name: childName(w.child_id), video_title: v?.title ?? '(已删除)', subject: v?.subject ?? '' };
};
const videoSettingOf = (childId: number) => {
  let st = D.videoSettings.find((x) => x.child_id === childId);
  if (!st) D.videoSettings.push((st = { child_id: childId, daily_minutes: 30, rest_minutes: 15, rest_seconds: 20, sources: ['bilibili', 'upload'] }));
  return st;
};
const todaySeconds = (childId: number) => D.videoWatches.filter((w) => w.child_id === childId && w.date === ymd()).reduce((s, w) => s + w.seconds, 0);
/** 今天这个视频的观看记录（同一天合并） */
const todayWatch = (childId: number, videoId: number) => {
  let w = D.videoWatches.find((x) => x.child_id === childId && x.video_id === videoId && x.date === ymd());
  if (!w) D.videoWatches.push((w = { id: nextId(D.videoWatches), child_id: childId, video_id: videoId, date: ymd(), seconds: 0, completed: false, score: null, correct: 0, total: 0, points: 0, modified_on: now() }));
  return w;
};
/** 看够时长没有：累计观看秒数达到时长的 80%（时长未填时打开即算） */
const watchedEnough = (childId: number, v: Video) => !v.duration || D.videoWatches.filter((w) => w.child_id === childId && w.video_id === v.id).reduce((s, w) => s + w.seconds, 0) >= v.duration * COMPLETE_RATIO;
const everCompleted = (childId: number, videoId: number) => D.videoWatches.some((x) => x.child_id === childId && x.video_id === videoId && x.completed);
const seriesSort = (a: Video, b: Video) => (a.series === b.series ? a.episode - b.episode || a.id - b.id : !a.series ? 1 : !b.series ? -1 : a.series.localeCompare(b.series, 'zh'));

// ---------------------------------------------------------------- 课程库
type Book = (typeof D.courseBooks)[number];
/** 一个家庭里所有家长的账号 id（家长账号看自己家；孩子账号看自己的家长） */
const familyUserIds = (u: Ctx['user']) => {
  const mem = memberOf(u);
  if (!u || !mem) return u ? [u.id] : [];
  const kids = mem.role === 'child' ? D.children.filter((c) => c.id === mem.id) : D.children.filter((c) => c.parent_ids.includes(mem.id));
  const parentIds = new Set(kids.flatMap((c) => c.parent_ids));
  return [...new Set([...D.parents.filter((x) => parentIds.has(x.id)).map((x) => x.sys_user_id), ...(mem.role === 'child' ? [] : [u.id])])];
};
const canManageCourse = (u: Ctx['user']) => permsOf(u).some((x) => x === '*:*:*' || x === 'course:manage:edit');
/** 平台教材所有人可见；家长导入的只有自己家（和管理员）可见 */
const bookVisible = (b: Book, u: Ctx['user']) => !b.owner_id || isSuper(u) || familyUserIds(u).includes(b.owner_id);
/** 管理员（有编辑教材权限）可以改所有教材；家长只能改自己家导入的 */
const bookEditable = (b: Book, u: Ctx['user']) => canManageCourse(u) || (!!b.owner_id && memberOf(u)?.role !== 'child' && familyUserIds(u).includes(b.owner_id));
const bookItem = (b: Book, u?: Ctx['user']) => {
  const unitIds = D.courseUnits.filter((x) => x.book_id === b.id).map((x) => x.id);
  return { ...b, unit_count: unitIds.length, point_count: D.coursePoints.filter((x) => unitIds.includes(x.unit_id)).length, editable: u ? bookEditable(b, u) : false };
};
/** 练习页题目：按课缓存（单元页用单元 id 取负数做 key） */
const lessonQuestionCache = new Map<number, { sig: number; list: Question[] }>();
const lessonKey = (p: Params) => (Number(p.lesson_id) || -Number(p.unit_id));
/** 一课（或一个单元页）用到的知识点 */
const lessonScope = (p: Params) => {
  const unit = D.courseUnits.find((u) => u.id === Number(p.unit_id)) ?? fail('单元不存在');
  const subject = D.courseBooks.find((b) => b.id === unit.book_id)?.subject ?? '';
  const lesson = Number(p.lesson_id) ? (D.courseLessons.find((l) => l.id === Number(p.lesson_id)) ?? fail('课不存在')) : null;
  const all = D.coursePoints.filter((x) => x.unit_id === unit.id).sort((a, b) => a.sort - b.sort);
  const hasLessons = D.courseLessons.some((l) => l.unit_id === unit.id);
  const points = lesson ? all.filter((x) => x.lesson_id === lesson.id) : hasLessons ? all.filter((x) => !x.lesson_id) : all;
  return { unit, subject, lesson, points, unitPoints: all.filter((x) => !x.lesson_id && !points.includes(x)) };
};
const bookOfUnit = (unitId: unknown) => D.courseBooks.find((b) => b.id === D.courseUnits.find((x) => x.id === Number(unitId))?.book_id);
/** 改教材内容前检查：p 是提交的数据（新增时带父级 id）；byId 表示 p.id 是要删除的那一行 */
const assertEditable = (u: Ctx['user'], type: 'book' | 'unit' | 'lesson' | 'point', p: Params) => {
  let b: Book | undefined;
  if (type === 'book') b = D.courseBooks.find((x) => x.id === Number(p.id));
  else if (type === 'unit') b = p.id ? bookOfUnit(p.id) : D.courseBooks.find((x) => x.id === Number(p.book_id));
  else {
    const row = p.id ? (type === 'lesson' ? D.courseLessons : D.coursePoints).find((x) => x.id === Number(p.id)) : undefined;
    b = bookOfUnit(row?.unit_id ?? p.unit_id);
  }
  if (!b) return fail('教材不存在');
  if (!bookEditable(b, u)) fail('平台教材由管理员维护；自己家导入的教材才能修改');
  return b;
};
/** 导入的教材 id 从这里开始编，避免和演示数据撞号 */
const IMPORT_ID_BASE = 100000;
const importId = (list: { id: number }[]) => Math.max(IMPORT_ID_BASE, nextId(list));
/** 导入的教材存在浏览器本地（演示模式刷新页面数据会重置，导入的内容不应该跟着丢） */
const IMPORTED_KEY = 'course:imported';
const persistImported = () => {
  const books = D.courseBooks.filter((b) => b.id >= IMPORT_ID_BASE);
  const units = D.courseUnits.filter((x) => books.some((b) => b.id === x.book_id));
  const ids = new Set(units.map((x) => x.id));
  const data = { books, units, lessons: D.courseLessons.filter((x) => ids.has(x.unit_id)), points: D.coursePoints.filter((x) => ids.has(x.unit_id)), hidden: hiddenBooks, deleted: deletedBooks };
  return idbSet(IMPORTED_KEY, JSON.parse(JSON.stringify(data))).catch(() => undefined);
};
/** 每个家庭从自己家移除（隐藏）的平台教材：家庭键 → 教材 id；平台教材是共用的，家长删的只是自己家的显示 */
const hiddenBooks: Record<number, number[]> = {};
/** 管理员删掉的演示教材（刷新后也不再出现） */
const deletedBooks: number[] = [];
const familyKey = (u: Ctx['user']) => {
  // 没有绑定账号的家长 sys_user_id 是 0，不算
  const ids = familyUserIds(u).filter(Boolean);
  return ids.length ? Math.min(...ids) : (u?.id ?? 0);
};
const childFamilyKey = (childId: number) => {
  const child = D.children.find((c) => c.id === childId);
  const ids = D.parents.filter((x) => child?.parent_ids.includes(x.id) && x.sys_user_id).map((x) => x.sys_user_id);
  return ids.length ? Math.min(...ids) : 0;
};
const isHidden = (key: number, bookId: number) => (hiddenBooks[key] ?? []).includes(bookId);
const restoreImported = (async () => {
  try {
    const saved = await idbGet<{ books: Book[]; units: typeof D.courseUnits; lessons: typeof D.courseLessons; points: typeof D.coursePoints; hidden?: Record<number, number[]>; deleted?: number[] }>(IMPORTED_KEY);
    if (!saved) return;
    Object.assign(hiddenBooks, saved.hidden ?? {});
    for (const id of saved.deleted ?? []) {
      deletedBooks.push(id);
      clearBook(id);
      const i = D.courseBooks.findIndex((b) => b.id === id);
      if (i >= 0) D.courseBooks.splice(i, 1);
    }
    D.courseBooks.push(...saved.books);
    D.courseUnits.push(...saved.units);
    D.courseLessons.push(...saved.lessons);
    D.coursePoints.push(...saved.points);
  } catch {
    /* 本地文件库不可用（隐私模式）时忽略 */
  }
})();
/** 清空一本教材的内容；已经排好的任务保留，但不再关联知识点 */
function clearBook(bookId: number) {
  const old = new Set(D.courseUnits.filter((x) => x.book_id === bookId).map((x) => x.id));
  const oldPoints = new Set(D.coursePoints.filter((x) => old.has(x.unit_id)).map((x) => x.id));
  D.tasks.filter((t) => t.point_id && oldPoints.has(t.point_id)).forEach((t) => (t.point_id = undefined));
  for (const table of [D.courseLessons, D.coursePoints] as { unit_id: number }[][]) for (let i = table.length - 1; i >= 0; i--) if (old.has(table[i].unit_id)) table.splice(i, 1);
  for (let i = D.courseUnits.length - 1; i >= 0; i--) if (old.has(D.courseUnits[i].id)) D.courseUnits.splice(i, 1);
}
/** 知识点进度由关联任务推出：最近一个没被跳过的任务，已完成 = 已学，未完成 = 已排课 */
const pointProgress = (childId: number, pointId: number) => {
  const t = D.tasks
    .filter((x) => x.child_id === childId && x.point_id === pointId && x.status !== 3)
    .sort((a, b) => b.status - a.status || b.plan_date.localeCompare(a.plan_date))[0];
  return {
    point_id: pointId,
    status: (t ? (t.status === 2 ? 2 : 1) : 0) as 0 | 1 | 2,
    task_id: t?.id ?? 0,
    plan_date: t?.plan_date ?? '',
    score: t ? (D.checkins.find((c) => c.task_id === t.id)?.score ?? null) : null,
  };
};

// ---------------------------------------------------------------- 英语精读
/** 家庭内容（家长录入的课文）：只有这个孩子的家长（和管理员录入的）可见 */
const familyVisible = (createdBy: number, childId: number) => {
  const child = D.children.find((c) => c.id === childId);
  const parentUserIds = D.parents.filter((x) => child?.parent_ids.includes(x.id)).map((x) => x.sys_user_id);
  return parentUserIds.includes(createdBy) || D.users.some((u) => u.id === createdBy && isSuper(u));
};
/** 是不是这个孩子家里的家长导入的 */
const familyOwns = (ownerId: number, childId: number) => {
  const child = D.children.find((c) => c.id === childId);
  return D.parents.some((x) => child?.parent_ids.includes(x.id) && x.sys_user_id === ownerId);
};
/** 家庭电子课本在本地文件库里的键：同一家庭（按第一位家长）同一册一份 */
const bookFileKey = (child: (typeof D.children)[number], bookId: unknown) => `bookfile:${[...child.parent_ids].sort((a, b) => a - b)[0] ?? 0}:${Number(bookId)}`;
/** 演示课文所有家庭可见；家长录入的课文只有这个孩子的家长可见 */
const textVisible = (t: EnText, childId: number) => t.source !== 'family' || familyVisible(t.created_by, childId);
/** 查词典：先按词尾变化找原形，再查不规则变化（went → go） */
const dictHit = (key: string) => lookup(D.dictionary, key) ?? (D.wordBase[key] && D.dictionary[D.wordBase[key]] ? { base: D.wordBase[key], entry: D.dictionary[D.wordBase[key]] } : null);
const textItem = (t: EnText) => {
  const { sentences, glossary, ...rest } = t;
  const u = D.courseUnits.find((x) => x.id === t.unit_id);
  const series = D.enSeries.find((x) => x.key === t.series);
  return { ...rest, sentence_count: sentences.length, unit_title: u ? [u.no, u.title].filter(Boolean).join(' ') : (series?.title ?? (t.source === 'family' ? '我家的读物' : '')) };
};
/** 单元重点词：课程库里这个单元的英语单词条目 */
const unitWords = (unitId: number) =>
  D.coursePoints
    .filter((x) => x.unit_id === unitId && x.kind === 'words')
    .flatMap((x) => x.items.map((i) => i.split('|')[0].trim().toLowerCase()))
    .filter(Boolean);
/** 粘贴的整段课文拆成句子：“Tom: Hello!” 识别说话人；中文翻译按词典逐词拼一个草稿（真实后端交给大模型） */
const splitSentences = (raw: string): EnSentence[] =>
  raw
    .replace(/\r/g, '')
    .split(/\n+/)
    .flatMap((line) => {
      const m = line.match(/^\s*([A-Z][A-Za-z ]{0,15}):\s*(.+)$/);
      const speaker = m ? m[1].trim() : '';
      const body = (m ? m[2] : line).trim();
      return (body.match(/[^.!?]+[.!?]*/g) ?? []).map((x) => x.trim()).filter(Boolean).map((en) => ({ speaker, en }));
    })
    .map(({ speaker, en }) => ({
      speaker,
      en,
      zh: tokenize(en)
        .filter((t) => t.word)
        .map((t) => lookup(D.dictionary, t.key)?.entry.zh.split('；')[0].replace(/（.*?）/g, '') ?? t.text)
        .join(' '),
    }));

const assistantMsgs: Record<number, any[]> = {};
const assistantChats: any[] = [];

// ---------------------------------------------------------------- 路由
const routes: Record<string, Handler> = {
  // ======== 认证
  'POST auth/login': (p) => {
    const u = D.users.find((x) => x.username === p.username && x.password === p.password);
    if (!u) fail('账号或密码错误');
    if (!u!.status) fail('账号已停用');
    // 和后端一致：孩子账号不登录后台（孩子用孩子端）
    if (D.children.some((c) => c.sys_user_id === u!.id)) fail('孩子账号不用登录：孩子在孩子端（小书屋）学习，请爸爸妈妈在小书屋右上角“登录”，把设备设置给孩子');
    u!.login_on = now();
    return { token: `mock-${u!.id}`, expire: now() + 43200 };
  },
  'GET auth/info': (_p, { user }) => {
    const mem = memberOf(user);
    const info = mem ? (mem.role === 'child' ? D.children.find((c) => c.id === mem.id) : D.parents.find((x) => x.id === mem.id)) : null;
    return {
      user: { ...user, dept_name: D.depts.find((d) => d.id === user!.dept_id)?.name ?? '' },
      roles: rolesOf(user).map((r) => r.role_key),
      role_names: rolesOf(user).map((r) => r.name),
      perms: permsOf(user),
      super: isSuper(user),
      member: mem && info ? { id: mem.id, role: mem.role, name: info.name, avatar: (info as any).avatar ?? '' } : null,
    };
  },
  'GET auth/routers': (_p, { user }) => {
    const menuIds = new Set(isSuper(user) ? D.menus.map((m) => m.id) : rolesOf(user).flatMap((r) => r.menu_ids));
    return tree(D.menus.filter((m) => menuIds.has(m.id) && m.type !== 'F' && m.status).sort((a, b) => a.sort - b.sort));
  },
  'POST auth/profile': (p, { user }) => Object.assign(user!, { nickname: p.nickname, email: p.email, phone: p.phone }) && null,
  'POST auth/password': (p, { user }) => {
    if (user!.password !== p.old_password) fail('旧密码不正确');
    user!.password = p.password;
    return null;
  },

  // ======== 系统管理
  'GET system/user/list': (p) =>
    page(
      D.users
        .filter(kw(p, 'username', 'nickname', 'phone'))
        .filter((u) => !has(p.status) || u.status === Number(p.status))
        .filter((u) => !has(p.dept_id) || u.dept_id === Number(p.dept_id))
        .map((u) => ({ ...u, password: undefined, dept_name: D.depts.find((d) => d.id === u.dept_id)?.name, roles: D.roles.filter((r) => u.role_ids.includes(r.id)).map((r) => ({ id: r.id, name: r.name })) })),
      p,
    ),
  'GET system/user/detail': (p) => ({ ...D.users.find((u) => u.id === Number(p.id)), password: undefined }),
  'POST system/user/add': (p) => {
    if (D.users.some((u) => u.username === p.username)) fail('账号已存在');
    D.users.push({ ...p, id: nextId(D.users), avatar: '', login_ip: '', login_on: 0, created_on: now(), role_ids: p.role_ids ?? [] } as any);
    return null;
  },
  'POST system/user/edit': (p) => Object.assign(D.users.find((u) => u.id === p.id)!, { ...p, password: D.users.find((u) => u.id === p.id)!.password }) && null,
  'POST system/user/remove': (p) => {
    p.ids.forEach((id: number) => D.users.splice(D.users.findIndex((u) => u.id === id), 1));
    return null;
  },
  'POST system/user/resetPwd': (p) => Object.assign(D.users.find((u) => u.id === p.id)!, { password: p.password }) && null,

  'GET system/role/list': (p) => page(D.roles.filter(kw(p, 'name', 'role_key')), p),
  'GET system/role/options': () => D.roles.map((r) => ({ id: r.id, name: r.name, role_key: r.role_key })),
  'GET system/role/detail': (p) => D.roles.find((r) => r.id === Number(p.id)),
  'POST system/role/add': (p) => D.roles.push({ ...p, id: nextId(D.roles), created_on: now(), menu_ids: p.menu_ids ?? [] } as any) && null,
  'POST system/role/edit': (p) => {
    const r = D.roles.find((x) => x.id === p.id)!;
    if (r.role_key === 'admin') fail('超级管理员角色不可修改');
    Object.assign(r, p);
    return null;
  },
  'POST system/role/remove': (p) => {
    p.ids.forEach((id: number) => id !== 1 && D.roles.splice(D.roles.findIndex((r) => r.id === id), 1));
    return null;
  },

  'GET system/menu/list': (p) => tree(D.menus.filter(kw({ keyword: p.name }, 'name')).sort((a, b) => a.sort - b.sort)),
  'GET system/menu/treeselect': () => tree([...D.menus].sort((a, b) => a.sort - b.sort)),
  'POST system/menu/add': (p) => D.menus.push({ ...p, id: nextId(D.menus), created_on: now() }) && null,
  'POST system/menu/edit': (p) => Object.assign(D.menus.find((m) => m.id === p.id)!, p) && null,
  'POST system/menu/remove': (p) => {
    if (D.menus.some((m) => m.parent_id === p.id)) fail('存在下级菜单，不能删除');
    D.menus.splice(D.menus.findIndex((m) => m.id === p.id), 1);
    return null;
  },

  // 服务监控：演示模式没有后端，给一份模拟数据（demo=true，页面上会标出来）
  'GET system/monitor/server': () => {
    const up = Math.floor(performance.now() / 1000);
    const wave = (base: number, amp: number) => Math.round((base + Math.sin(Date.now() / 7000) * amp) * 10) / 10;
    const svc = (key: string, name: string, status: string, detail: string, info: [string, string | number][] = [], latency_ms = 0) => ({ key, name, status, detail, latency_ms, info: info.map(([label, value]) => ({ label, value: String(value) })) });
    return {
      demo: true,
      checked_on: now(),
      server: { hostname: 'demo-server', os: 'windows', platform: 'Windows Server 2025', arch: 'amd64', cpus: 4, cpu_model: '演示 CPU', cpu_percent: wave(18, 8), uptime: 86400 * 3 + up, mem: { total: 16 * 2 ** 30, used: wave(7.2, 0.4) * 2 ** 30, percent: wave(45, 2.5) }, disk: { path: 'C:', total: 200 * 2 ** 30, used: 92 * 2 ** 30, percent: 46 }, go_version: 'go1.25', pid: 4242, started_on: now() - up, app_uptime: up, process: { rss: 48 * 2 ** 20, goroutines: 23, cpu_percent: 0.4 } },
      services: [
        svc('api', '后端接口', 'warn', '演示模式：没有连接后端，所有数据在浏览器里模拟', [['模式', '演示']]),
        svc('mysql', '业务库（MySQL）', 'off', '演示模式不连数据库'),
        svc('mysql_admin', '后台库（MySQL）', 'off', '演示模式不连数据库'),
        svc('redis', 'Redis', 'off', '演示模式不连 Redis'),
        svc('llm', '大模型', 'off', '演示模式：AI 回复是固定话术'),
        svc('rooms', '组队房间（WebSocket）', 'ok', '演示模式用浏览器标签页之间的广播代替', [['方式', 'BroadcastChannel']]),
        svc('content_queue', '学习页整理队列', 'ok', '空闲（演示模式在浏览器里整理）', [['排队中', 0]]),
        svc('storage', '文件存储', 'ok', '电子课本存在这台设备的浏览器里', [['位置', 'IndexedDB']]),
      ],
    };
  },
  'GET system/dept/list': (p) => tree(D.depts.filter(kw({ keyword: p.name }, 'name'))),
  'GET system/dept/treeselect': () => tree(D.depts),
  'POST system/dept/add': (p) => D.depts.push({ ...p, id: nextId(D.depts), created_on: now() }) && null,
  'POST system/dept/edit': (p) => Object.assign(D.depts.find((d) => d.id === p.id)!, p) && null,
  'POST system/dept/remove': (p) => {
    if (D.depts.some((d) => d.parent_id === p.id) || D.users.some((u) => u.dept_id === p.id)) fail('存在下级部门或用户，不能删除');
    D.depts.splice(D.depts.findIndex((d) => d.id === p.id), 1);
    return null;
  },

  // ======== 家庭成员
  'GET family/child/options': (_p, { user }) => visibleChildren(user).filter((c) => c.status).map((c) => ({ id: c.id, name: c.name, nickname: c.nickname, avatar: c.avatar, grade: c.grade, interests: c.interests })),
  'GET family/child/list': (p, { user }) =>
    page(
      visibleChildren(user)
        .filter(kw(p, 'name', 'nickname'))
        .filter((c) => !has(p.grade) || c.grade === Number(p.grade))
        .map((c) => ({
          ...c,
          parents: D.parents.filter((x) => c.parent_ids.includes(x.id)).map((x) => ({ id: x.id, name: x.name, relation: x.relation })),
          username: D.users.find((u) => u.id === c.sys_user_id)?.username,
          streak: streakOf(c.id),
          max_streak: Math.max(c.max_streak, streakOf(c.id)),
          badge_count: D.childBadges.filter((b) => b.child_id === c.id).length,
        })),
      p,
    ),
  'POST family/child/add': (p) => {
    const id = nextId(D.children);
    let sys_user_id = 0;
    if (p.username) {
      sys_user_id = nextId(D.users);
      D.users.push({ id: sys_user_id, dept_id: 2, username: p.username, password: p.password, nickname: p.nickname || p.name, email: '', phone: '', avatar: '', status: 1, remark: '', login_ip: '', login_on: 0, created_on: now(), role_ids: [3] });
      D.members[sys_user_id] = { id, role: 'child' };
    }
    D.children.push({ ...p, id, sys_user_id, points: 0, streak: 0, max_streak: 0, created_on: now() });
    return null;
  },
  'POST family/child/edit': (p) => Object.assign(D.children.find((c) => c.id === p.id)!, { ...p, sys_user_id: D.children.find((c) => c.id === p.id)!.sys_user_id }) && null,
  'POST family/child/remove': (p) => {
    p.ids.forEach((id: number) => D.children.splice(D.children.findIndex((c) => c.id === id), 1));
    return null;
  },
  'GET family/parent/list': (p) =>
    page(
      D.parents.filter(kw(p, 'name', 'phone')).map((x) => ({
        ...x,
        children: D.children.filter((c) => c.parent_ids.includes(x.id)).map((c) => ({ id: c.id, name: c.name })),
        username: D.users.find((u) => u.id === x.sys_user_id)?.username,
      })),
      p,
    ),
  'POST family/parent/add': (p) => {
    const id = nextId(D.parents);
    D.parents.push({ ...p, id, sys_user_id: 0, created_on: now() });
    D.children.forEach((c) => p.child_ids.includes(c.id) && c.parent_ids.push(id));
    return null;
  },
  'POST family/parent/edit': (p) => {
    Object.assign(D.parents.find((x) => x.id === p.id)!, { name: p.name, relation: p.relation, phone: p.phone, remind_at: p.remind_at, status: p.status });
    D.children.forEach((c) => {
      c.parent_ids = c.parent_ids.filter((x) => x !== p.id);
      if (p.child_ids.includes(c.id)) c.parent_ids.push(p.id);
    });
    return null;
  },
  'POST family/parent/remove': (p) => {
    p.ids.forEach((id: number) => D.parents.splice(D.parents.findIndex((x) => x.id === id), 1));
    return null;
  },

  // ======== 任务
  'GET task/list': (p, { user }) => {
    const visible = new Set(visibleChildren(user).map((c) => c.id));
    return page(
      D.tasks
        .filter((t) => visible.has(t.child_id) && t.track === p.track)
        .filter((t) => !has(p.child_id) || t.child_id === Number(p.child_id))
        .filter((t) => !has(p.week_start) || t.week_start === p.week_start)
        .filter((t) => !has(p.subject) || t.subject === p.subject)
        .filter((t) => !has(p.status) || t.status === Number(p.status))
        .filter(kw(p, 'title'))
        .sort((a, b) => b.plan_date.localeCompare(a.plan_date) || a.sort - b.sort)
        .map(taskOut),
      p,
    );
  },
  'POST task/add': (p, { user }) => {
    childOr404(user, p.child_id);
    D.tasks.push({ ...p, id: nextId(D.tasks), week_start: weekStart(p.plan_date), source: 'manual', status: 0, sort: 0, done_on: 0, created_on: now() });
    return null;
  },
  'POST task/edit': (p) => Object.assign(D.tasks.find((t) => t.id === p.id)!, { ...p, week_start: weekStart(p.plan_date) }) && null,
  'POST task/remove': (p) => {
    p.ids.forEach((id: number) => D.tasks.splice(D.tasks.findIndex((t) => t.id === id), 1));
    return null;
  },
  'POST task/status': (p) => Object.assign(D.tasks.find((t) => t.id === p.id)!, { status: p.status }) && null,
  'POST task/split': async (p) => {
    await delay(1200);
    const lines = String(p.outline)
      .split(/\n+/)
      .map((l) => l.replace(/^\s*(\d+[.、)]|[-*•])\s*/, '').trim())
      .filter((l) => l && !/^第.+[单元章]/.test(l));
    const items = lines.flatMap((l, i) => {
      const parts = l.length > 14 ? [`${l}（理解）`, `${l}（练习）`] : [l];
      return parts.map((title, j) => ({
        title,
        content: j === 0 ? `用生活中的例子理解「${l}」，说给家长听` : `完成 5 道「${l}」相关练习，错题订正`,
        minutes: j === 0 ? p.minutes_min : p.minutes_max,
        weight: 3 + ((i + j) % 2),
        plan_date: '',
      }));
    });
    items.forEach((it: any, i) => {
      it.plan_date = addDays(p.week_start, Math.min(4, Math.floor((i * 5) / Math.max(1, items.length))));
      if (p.gen_questions) it.questions = makeQuestions(p.subject, 0, 3 + (i % 2), undefined, i * 7 + 1);
    });
    return { items };
  },
  'POST task/batchAdd': (p, { user }) => {
    let added = 0;
    for (const cid of p.child_ids) {
      childOr404(user, cid);
      p.items.forEach(({ questions, ...it }: any, i: number) => {
        const id = nextId(D.tasks);
        D.tasks.push({ ...it, id, child_id: cid, track: p.track, subject: p.subject, points: 5, week_start: p.week_start, source: 'outline', status: 0, sort: i, done_on: 0, created_on: now() });
        if (questions?.length) saveTaskQuestions(id, questions.map((q: any) => ({ ...q, id: 0 })));
        added++;
      });
    }
    return { added };
  },
  'GET task/today': (p, { user }) => {
    childOr404(user, p.child_id);
    const list = D.tasks.filter((t) => t.child_id === Number(p.child_id) && t.plan_date === ymd()).sort((a, b) => a.sort - b.sort).map(taskOut);
    return { date: ymd(), main: list.filter((t) => t.track === 'main'), side: list.filter((t) => t.track === 'side') };
  },

  // ======== 支线：盲盒 / 愿望
  'GET side/box/list': (p) => page(D.boxes.filter(kw(p, 'title')).filter((b) => !has(p.category) || b.category === p.category), p),
  'POST side/box/add': (p) => D.boxes.push({ ...p, id: nextId(D.boxes), draw_count: 0, created_on: now() }) && null,
  'POST side/box/edit': (p) => Object.assign(D.boxes.find((b) => b.id === p.id)!, p) && null,
  'POST side/box/remove': (p) => {
    p.ids.forEach((id: number) => D.boxes.splice(D.boxes.findIndex((b) => b.id === id), 1));
    return null;
  },
  'POST side/box/draw': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const pool = D.boxes.filter((b) => b.status && (!p.category || b.category === p.category) && child.grade >= b.grade_min && child.grade <= b.grade_max);
    if (!pool.length) fail('这个类别还没有适合的盲盒，换一个试试');
    const item = pool[Math.floor(Math.random() * pool.length)];
    item.draw_count++;
    const task: D.MockTask = { id: nextId(D.tasks), child_id: child.id, track: 'side', subject: item.category, title: item.title, content: item.content, minutes: item.minutes, weight: item.difficulty, points: item.points, week_start: weekStart(), plan_date: ymd(), source: 'blindbox', status: 0, sort: 99, done_on: 0, created_on: now() };
    D.tasks.push(task);
    return { item, task: taskOut(task) };
  },
  'GET side/wish/list': (p, { user }) => {
    const visible = new Set(visibleChildren(user).map((c) => c.id));
    return page(
      D.wishes
        .filter((w) => visible.has(w.child_id))
        .filter((w) => !has(p.child_id) || w.child_id === Number(p.child_id))
        .filter((w) => !has(p.status) || w.status === Number(p.status))
        .sort((a, b) => b.created_on - a.created_on)
        .map((w) => ({ ...w, child_name: childName(w.child_id) })),
      p,
    );
  },
  'POST side/wish/add': (p, { user }) => {
    childOr404(user, p.child_id);
    D.wishes.push({ ...p, id: nextId(D.wishes), status: 0, points: 0, reply: '', task_id: 0, created_on: now(), audited_on: 0 });
    return null;
  },
  'POST side/wish/audit': (p) => {
    const w = D.wishes.find((x) => x.id === p.id)!;
    Object.assign(w, { status: p.status, points: p.points, reply: p.reply, audited_on: now() });
    if (p.status === 1) {
      const id = nextId(D.tasks);
      D.tasks.push({ id, child_id: w.child_id, track: 'side', subject: w.category, title: w.title, content: p.reply || w.reason, minutes: p.minutes, weight: 3, points: p.points, week_start: weekStart(p.plan_date), plan_date: p.plan_date, source: 'wish', status: 0, sort: 50, done_on: 0, created_on: now() });
      w.task_id = id;
    }
    return null;
  },

  // ======== 进度
  'POST progress/checkin': (p, { user }) => {
    const t = D.tasks.find((x) => x.id === p.task_id) ?? fail('任务不存在');
    childOr404(user, t.child_id);
    if (t.status === 2) fail('这个任务已经打过卡啦');
    t.status = 2;
    t.done_on = now();
    const bonus = p.mood >= 4 ? 1 : 0;
    D.checkins.push({ id: nextId(D.checkins), child_id: t.child_id, task_id: t.id, date: ymd(), minutes: p.minutes, mood: p.mood, note: p.note, points: t.points + bonus, score: null, correct: 0, total: 0, created_on: now() });
    const child = D.children.find((c) => c.id === t.child_id)!;
    child.points += t.points + bonus;
    const streak = streakOf(child.id);
    child.max_streak = Math.max(child.max_streak, streak);
    const today = D.tasks.filter((x) => x.child_id === child.id && x.plan_date === ymd());
    return { points: t.points + bonus, streak, new_badges: autoAward(child.id), all_done: today.every((x) => x.status === 2) };
  },
  'GET progress/list': (p, { user }) => {
    childOr404(user, p.child_id);
    return page(
      D.checkins
        .filter((c) => c.child_id === Number(p.child_id))
        .filter((c) => (p.date ? c.date === p.date : !p.month || c.date.startsWith(p.month)))
        .sort((a, b) => b.created_on - a.created_on)
        .map((c) => {
          const t = D.tasks.find((x) => x.id === c.task_id);
          return { ...c, child_name: childName(c.child_id), task_title: t?.title ?? '(已删除)', track: t?.track ?? 'main', subject: t?.subject ?? '' };
        }),
      p,
    );
  },
  'GET progress/calendar': (p, { user }) => {
    childOr404(user, p.child_id);
    const first = parseYmd(`${p.month}-01`);
    const n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return {
      days: Array.from({ length: n }, (_, i) => {
        const date = addDays(`${p.month}-01`, i);
        const list = D.tasks.filter((t) => t.child_id === Number(p.child_id) && t.plan_date === date);
        const cks = D.checkins.filter((c) => c.child_id === Number(p.child_id) && c.date === date);
        return { date, total: list.length, done: list.filter((t) => t.status === 2).length, minutes: cks.reduce((s, c) => s + c.minutes, 0) };
      }),
    };
  },
  'GET progress/board': (p, { user }) => {
    const c = childOr404(user, p.child_id);
    const today = ymd();
    const todayTasks = D.tasks.filter((t) => t.child_id === c.id && t.plan_date === today);
    const week = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(today, i - 6);
      const list = D.tasks.filter((t) => t.child_id === c.id && t.plan_date === date);
      return {
        date,
        main_done: list.filter((t) => t.track === 'main' && t.status === 2).length,
        side_done: list.filter((t) => t.track === 'side' && t.status === 2).length,
        total: list.length,
        minutes: D.checkins.filter((k) => k.child_id === c.id && k.date === date).reduce((s, k) => s + k.minutes, 0),
      };
    });
    const earned = D.childBadges.filter((b) => b.child_id === c.id);
    const next = D.badges
      .filter((b) => b.status && b.rule !== 'manual' && !earned.some((e) => e.badge_id === b.id))
      .map((b) => ({ badge: b, current: badgeProgress(c.id, b) }))
      .sort((a, b) => b.current / b.badge.threshold - a.current / a.badge.threshold)
      .slice(0, 3);
    return {
      child: { ...c, streak: streakOf(c.id), max_streak: Math.max(c.max_streak, streakOf(c.id)), badge_count: earned.length },
      today: {
        done: todayTasks.filter((t) => t.status === 2).length,
        total: todayTasks.length,
        minutes: D.checkins.filter((k) => k.child_id === c.id && k.date === today).reduce((s, k) => s + k.minutes, 0),
      },
      week,
      subjects: subjectStats(c.id, weekStart(), addDays(weekStart(), 6)),
      badges_recent: earned.sort((a, b) => b.awarded_on - a.awarded_on).slice(0, 6).map(childBadgeOut),
      next_badges: next,
    };
  },

  // ======== 练习
  'GET practice/questions': (p, { user }) => {
    const t = D.tasks.find((x) => x.id === Number(p.task_id)) ?? fail('任务不存在');
    childOr404(user, t.child_id);
    return { task: taskOut(t), questions: questionsOf(t.id) };
  },
  'POST practice/submit': (p, { user }) => {
    const t = D.tasks.find((x) => x.id === p.task_id) ?? fail('任务不存在');
    const child = childOr404(user, t.child_id);
    if (t.status === 2) fail('这个任务已经完成啦');
    const qs = questionsOf(t.id);
    let correct = 0;
    let sum = 0;
    let wrongAdded = 0;
    for (const q of qs) {
      const a = (p.answers as any[]).find((x) => x.question_id === q.id);
      // 选择 / 判断 / 填空 / 输入作答的听写由后端复核（第二次才答对得 60 分）；单词卡、本子自评的听写、跟读与背诵采用前端结果
      const objective = !!a && isObjective(q, a.answer);
      const ok = a ? (objective ? judge(q, a.answer) : !!a.correct) : false;
      const score = a ? (objective ? (ok ? (a.attempts > 1 ? 60 : 100) : 0) : Math.max(0, Math.min(100, Number(a.score) || 0))) : 0;
      sum += score;
      if (ok) correct++;
      else {
        const w = D.wrongs.find((x) => x.child_id === child.id && x.question_id === q.id);
        if (w) Object.assign(w, { wrong_count: w.wrong_count + 1, status: 0, last_answer: a?.answer ?? '', last_wrong_on: now(), mastered_on: 0 });
        else D.wrongs.push({ id: nextId(D.wrongs), child_id: child.id, question_id: q.id, last_answer: a?.answer ?? '', wrong_count: 1, status: 0, last_wrong_on: now(), mastered_on: 0 });
        wrongAdded++;
        // 英语单词卡“还不认识”：同时放进“我的单词”，按五轮复习
        const word = q.stem.trim().toLowerCase();
        if (q.type === 'word' && q.lang === 'en-US' && word && !D.wordBook.some((x) => x.child_id === child.id && x.word === word))
          D.wordBook.push({ id: nextId(D.wordBook), child_id: child.id, word, zh: q.meaning, phonetic: q.phonetic || (D.dictionary[word]?.phonetic ?? ''), sentence: q.example, text_id: 0, mark: 'meaning', note: '', stage: 0, next_review: addDays(ymd(), 1), last_review: 0, created_on: now() });
      }
    }
    const score = qs.length ? Math.round(sum / qs.length) : 0;
    const stars = starsOf(score);
    const points = t.points + (stars === 3 ? 3 : stars === 2 ? 1 : 0);
    t.status = 2;
    t.done_on = now();
    D.checkins.push({ id: nextId(D.checkins), child_id: child.id, task_id: t.id, date: ymd(), minutes: p.minutes, mood: p.mood, note: p.note, points, score, correct, total: qs.length, created_on: now() });
    child.points += points;
    const streak = streakOf(child.id);
    child.max_streak = Math.max(child.max_streak, streak);
    const today = D.tasks.filter((x) => x.child_id === child.id && x.plan_date === ymd());
    return { points, streak, new_badges: autoAward(child.id), all_done: today.every((x) => x.status === 2), correct, total: qs.length, score, stars, wrong_added: wrongAdded };
  },
  'POST practice/hint': async (p) => {
    await delay(700);
    const q = D.questions.find((x) => x.id === p.question_id) ?? fail('题目不存在');
    return { hint: hintFor(q) };
  },
  'GET question/list': (p) => questionsOf(Number(p.task_id)),
  'POST question/save': (p) => ({ saved: saveTaskQuestions(p.task_id, p.questions) }),
  'POST question/generate': async (p) => {
    await delay(1100);
    const t = D.tasks.find((x) => x.id === p.task_id) ?? fail('任务不存在');
    const subject = ['english', 'math', 'chinese'].includes(t.subject) ? t.subject : 'other';
    return { questions: makeQuestions(subject, t.id, p.count, p.types, Math.floor(Math.random() * 20)) };
  },

  // ======== 英语精读与我的单词
  'GET english/texts': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const term = new Date().getMonth() >= 7 || new Date().getMonth() === 0 ? 1 : 2;
    const books = D.courseBooks.filter((b) => b.subject === 'english' && b.grade === child.grade && b.status === 1);
    const book = books.find((b) => b.term === term) ?? books[0];
    const withLogs = (t: EnText) => {
      const logs = D.readLogs.filter((r) => r.child_id === child.id && r.text_id === t.id);
      return { ...textItem(t), read_count: logs.length, read_on: logs.reduce((m, r) => Math.max(m, r.created_on), 0) };
    };
    const family = D.enTexts.filter((t) => t.source === 'family' && !t.unit_id && textVisible(t, child.id)).map(withLogs);
    const series = D.enSeries.map((x) => ({ ...x, texts: D.enTexts.filter((t) => t.source === 'library' && t.series === x.key).map(withLogs) }));
    if (!book) return { book_id: 0, book_title: '', units: [], family, series };
    const units = D.courseUnits
      .filter((u) => u.book_id === book.id)
      .sort((a, b) => a.sort - b.sort)
      .map((u) => ({
        id: u.id,
        no: u.no,
        title: u.title,
        texts: D.enTexts
          .filter((t) => t.unit_id === u.id && textVisible(t, child.id))
          .map((t) => {
            const logs = D.readLogs.filter((r) => r.child_id === child.id && r.text_id === t.id);
            return { ...textItem(t), read_count: logs.length, read_on: logs.reduce((m, r) => Math.max(m, r.created_on), 0) };
          }),
      }));
    return { book_id: book.id, book_title: book.title, units, family, series };
  },
  'GET english/read/logs': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const logs = D.readLogs.filter((r) => r.child_id === child.id).sort((a, b) => a.created_on - b.created_on);
    const seen: Record<number, number> = {};
    const list = logs
      .map((r) => {
        const t = D.enTexts.find((x) => x.id === r.text_id);
        const u = t && D.courseUnits.find((x) => x.id === t.unit_id);
        seen[r.text_id] = (seen[r.text_id] ?? 0) + 1;
        return { ...r, text_title: t?.title ?? '(已删除的课文)', unit_title: u ? [u.no, u.title].filter(Boolean).join(' ') : t ? textItem(t).unit_title : '', nth: seen[r.text_id] };
      })
      .reverse();
    return { ...page(list, p), stats: { texts: Object.keys(seen).length, times: logs.length, seconds: logs.reduce((n, r) => n + r.seconds, 0) } };
  },
  'GET english/text/detail': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const t = D.enTexts.find((x) => x.id === Number(p.id) && textVisible(x, child.id)) ?? fail('课文不存在');
    // 本课出现的词：先查课文自己的释义，再查词典（按原形）
    const dict: Record<string, { zh: string; phonetic: string }> = {};
    for (const s of t.sentences)
      for (const tk of tokenize(s.en)) {
        if (!tk.word || dict[tk.key]) continue;
        const own = t.glossary[tk.key];
        const hit = dictHit(tk.key);
        if (own) dict[tk.key] = { zh: own, phonetic: hit?.entry.phonetic ?? '' };
        else if (hit) dict[tk.key] = hit.entry;
      }
    const keys = unitWords(t.unit_id);
    const marks = Object.fromEntries(D.wordBook.filter((w) => w.child_id === child.id).map((w) => [w.word, w.mark]));
    return { text: t, dict, keys, marks };
  },
  'POST english/read/finish': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const t = D.enTexts.find((x) => x.id === p.text_id) ?? fail('课文不存在');
    const first = !D.readLogs.some((r) => r.child_id === child.id && r.text_id === t.id);
    const points = first ? 5 : 0;
    const seconds = Math.max(0, Math.min(3600, Number(p.seconds) || 0));
    D.readLogs.push({ id: nextId(D.readLogs), child_id: child.id, text_id: t.id, seconds, points, created_on: now() });
    child.points += points;
    // 课程库排到的“课文精读”任务（同一单元、今天或之前、没完成）：读完自动打卡
    const task = D.tasks
      .filter((x) => x.child_id === child.id && x.status !== 2 && x.status !== 3 && x.plan_date <= ymd() && x.point_id)
      .find((x) => {
        const pt = D.coursePoints.find((c) => c.id === x.point_id);
        return pt?.kind === 'read' && pt.unit_id === t.unit_id;
      });
    let taskPoints = 0;
    if (task) {
      task.status = 2;
      task.done_on = now();
      taskPoints = task.points;
      D.checkins.push({ id: nextId(D.checkins), child_id: child.id, task_id: task.id, date: ymd(), minutes: Math.max(1, Math.round(seconds / 60)), mood: 4, note: '', points: taskPoints, score: null, correct: 0, total: 0, created_on: now() });
      child.points += taskPoints;
      child.max_streak = Math.max(child.max_streak, streakOf(child.id));
    }
    return { points: points + taskPoints, first_time: first, task_done: !!task };
  },
  'GET english/words': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const all = D.wordBook.filter((w) => w.child_id === child.id);
    const due = (w: (typeof all)[number]) => w.stage < REVIEW_ROUNDS && !!w.next_review && w.next_review <= ymd();
    const list = all
      .filter((w) => {
        switch (p.filter) {
          case 'due':
            return due(w);
          case 'meaning':
          case 'sound':
          case 'both':
            return w.mark === p.filter && w.stage < REVIEW_ROUNDS;
          case 'mastered':
            return w.stage >= REVIEW_ROUNDS;
          default:
            return true;
        }
      })
      .filter((w) => !p.keyword || w.word.includes(String(p.keyword).toLowerCase()) || w.zh.includes(p.keyword) || w.note.includes(p.keyword))
      .sort((a, b) => Number(due(b)) - Number(due(a)) || b.created_on - a.created_on);
    return { list, stats: { total: all.length, due: all.filter(due).length, mastered: all.filter((w) => w.stage >= REVIEW_ROUNDS).length } };
  },
  'POST english/word/mark': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const word = String(p.word).toLowerCase();
    const exist = D.wordBook.find((w) => w.child_id === child.id && w.word === word);
    if (exist && exist.mark === p.mark) {
      D.wordBook.splice(D.wordBook.indexOf(exist), 1);
      return { item: null, removed: true };
    }
    if (exist) {
      // 换了标记：重新开始五轮复习
      Object.assign(exist, { mark: p.mark, stage: 0, next_review: addDays(ymd(), 1), sentence: p.sentence || exist.sentence });
      return { item: exist, removed: false };
    }
    const item = { id: nextId(D.wordBook), child_id: child.id, word, zh: p.zh, phonetic: p.phonetic, sentence: p.sentence, text_id: p.text_id, mark: p.mark, note: '', stage: 0, next_review: addDays(ymd(), 1), last_review: 0, created_on: now() };
    D.wordBook.push(item);
    return { item, removed: false };
  },
  'POST english/word/note': (p) => Object.assign(D.wordBook.find((w) => w.id === p.id) ?? fail('单词不存在'), { note: String(p.note ?? '').slice(0, 100) }) && null,
  'POST english/word/remove': (p) => {
    D.wordBook.splice(D.wordBook.findIndex((w) => w.id === p.id), 1);
    return null;
  },
  'POST english/word/review': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    let advanced = 0;
    let mastered = 0;
    for (const r of p.results as { id: number; ok: boolean }[]) {
      const w = D.wordBook.find((x) => x.id === r.id && x.child_id === child.id);
      if (!w) continue;
      Object.assign(w, nextReview(w.stage, r.ok), { last_review: now() });
      if (r.ok) advanced++;
      if (w.stage >= REVIEW_ROUNDS) mastered++;
    }
    const points = advanced + mastered * 3;
    child.points += points;
    return { advanced, mastered, points };
  },
  // 词库：采集的常用词表
  'GET english/wordlists': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const mine = new Set(D.wordBook.filter((w) => w.child_id === child.id).map((w) => w.word));
    return D.wordLists.map((l) => {
      const words = l.words.map((w) => {
        const key = w.toLowerCase();
        const e = dictHit(key)?.entry;
        return { word: w, zh: e?.zh ?? '', phonetic: e?.phonetic ?? '', added: mine.has(key) };
      });
      return { key: l.key, title: l.title, total: words.length, added: words.filter((w) => w.added).length, words };
    });
  },
  'POST english/wordlist/add': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const l = D.wordLists.find((x) => x.key === p.key) ?? fail('词表不存在');
    const mine = new Set(D.wordBook.filter((w) => w.child_id === child.id).map((w) => w.word));
    const todo = l.words.filter((w) => !mine.has(w.toLowerCase())).slice(0, Math.min(20, Math.max(1, Number(p.count) || 10)));
    for (const w of todo) {
      const key = w.toLowerCase();
      const e = dictHit(key)?.entry;
      D.wordBook.push({ id: nextId(D.wordBook), child_id: child.id, word: key, zh: e?.zh ?? '', phonetic: e?.phonetic ?? '', sentence: '', text_id: 0, mark: 'both', note: '', stage: 0, next_review: ymd(), last_review: 0, created_on: now() });
    }
    return { added: todo.length };
  },
  // 读物库概览（管理端）
  'GET english/library': (_p, { user }) => {
    const item = (t: EnText) => ({ ...textItem(t), has_zh: t.sentences.every((x) => !!x.zh) });
    const fam = familyUserIds(user);
    return {
      series: D.enSeries.map((x) => ({ ...x, texts: D.enTexts.filter((t) => t.source === 'library' && t.series === x.key).map(item) })),
      dict_words: Object.keys(D.dictionary).length,
      mine: D.enTexts.filter((t) => t.source === 'family' && (isSuper(user) || fam.includes(t.created_by))).map(item),
    };
  },
  'GET english/text/preview': (p) => D.enTexts.find((x) => x.id === Number(p.id)) ?? fail('课文不存在'),
  'GET english/text/list': (p, { user }) => D.enTexts.filter((t) => t.unit_id === Number(p.unit_id) && (t.source === 'demo' || t.created_by === user!.id)),
  'POST english/text/save': (p, { user }) => {
    if (!p.sentences?.length) fail('课文至少要有一句');
    if (p.id) {
      const t = D.enTexts.find((x) => x.id === p.id) ?? fail('课文不存在');
      if (t.source !== 'family' && !isSuper(user)) fail('平台的课文只有管理员能修改');
      Object.assign(t, { title: p.title, intro: p.intro, sentences: p.sentences, glossary: p.glossary ?? {} });
      return { id: t.id };
    }
    // 可以挂到课本的某个单元，也可以不挂（unit_id = 0，显示在“我家的读物”）
    const unit = p.unit_id ? (D.courseUnits.find((u) => u.id === p.unit_id) ?? fail('单元不存在')) : null;
    // 家长导入的从 500 开始编号，不和读物库（1000 起）撞
    const id = Math.max(500, ...D.enTexts.filter((t) => t.id < 1000).map((t) => t.id + 1));
    D.enTexts.push({ id, book_id: unit?.book_id ?? 0, unit_id: unit?.id ?? 0, title: p.title, intro: p.intro ?? '', sentences: p.sentences, glossary: p.glossary ?? {}, source: 'family', series: '', level: 0, origin: p.origin ?? '', created_by: user!.id, created_on: now() });
    return { id };
  },
  'POST english/text/remove': (p, { user }) => {
    const t = D.enTexts.find((x) => x.id === p.id) ?? fail('课文不存在');
    if (t.source !== 'family') fail('平台读物不能删除');
    if (!familyUserIds(user).includes(t.created_by) && !isSuper(user)) fail('只能删除自己家导入的读物');
    D.enTexts.splice(D.enTexts.indexOf(t), 1);
    return null;
  },
  'POST english/text/annotate': async (p) => {
    await delay(900);
    return { sentences: splitSentences(String(p.raw ?? '')) };
  },

  // ======== 课程库
  // hidden=1 只返回自己家移除的平台教材（用来恢复）；默认不含它们
  'GET course/book/list': (p, { user }) =>
    D.courseBooks
      .filter((b) => bookVisible(b, user))
      .filter((b) => isHidden(familyKey(user), b.id) === (Number(p.hidden) === 1))
      .filter((b) => !has(p.subject) || b.subject === p.subject)
      .filter((b) => !has(p.grade) || b.grade === Number(p.grade))
      .filter((b) => !has(p.term) || b.term === Number(p.term))
      .sort((a, b) => a.grade - b.grade || a.term - b.term || a.sort - b.sort)
      .map((b) => bookItem(b, user)),
  'GET course/book/detail': (p, { user }) => {
    const b = D.courseBooks.find((x) => x.id === Number(p.id) && bookVisible(x, user)) ?? fail('教材不存在');
    const units = D.courseUnits
      .filter((u) => u.book_id === b.id)
      .sort((x, y) => x.sort - y.sort)
      .map((u) => ({
        ...u,
        lessons: D.courseLessons.filter((l) => l.unit_id === u.id).sort((x, y) => x.sort - y.sort),
        points: orderedPoints(b.id).filter((pt) => pt.unit_id === u.id),
      }));
    return { ...b, units, editable: bookEditable(b, user) };
  },
  // 从文件导入：前端已把 PDF 目录 / 表格解析成 单元 → 课 → 知识点；带 id 表示替换那本教材的内容
  'POST course/book/import': async (p, { user }) => {
    if (memberOf(user)?.role === 'child') fail('教材请爸爸妈妈来导入');
    // 带电子课本一起导入（multipart：payload + file）：先检查文件，不对就什么都不改
    const withFile = typeof p.payload === 'string';
    const fileChild = withFile ? childOr404(user, p.child_id) : null;
    if (withFile) {
      const f = p.file;
      if (!(f instanceof File) || (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name))) fail('只能上传 PDF 文件');
      p = { ...JSON.parse(p.payload), child_id: p.child_id, page_count: p.page_count, file: f };
    }
    const units = (p.units ?? []) as ImportUnit[];
    let book: Book;
    if (p.id) {
      book = assertEditable(user, 'book', p);
      Object.assign(book, p.book);
      clearBook(book.id);
    } else {
      book = { ...p.book, id: importId(D.courseBooks), ebook_url: EBOOK_HOME, status: 1, sort: D.courseBooks.length, created_on: now(), owner_id: isSuper(user) ? 0 : user!.id };
      D.courseBooks.push(book);
    }
    const marks: Record<string, number> = {};
    let lessons = 0;
    let points = 0;
    units.forEach((u, ui) => {
      const unit_id = importId(D.courseUnits);
      D.courseUnits.push({ id: unit_id, book_id: book.id, no: u.no ?? '', title: u.title, goal: u.goal ?? '', weeks: u.weeks || 2, sort: ui });
      if (u.pdf_page) marks[`u${unit_id}`] = u.pdf_page;
      let ps = 0;
      const addPoint = (pt: ImportUnit['points'][number], lesson_id: number) => {
        D.coursePoints.push({ id: importId(D.coursePoints), unit_id, lesson_id, kind: pt.kind, title: pt.title, detail: pt.detail ?? '', items: pt.items ?? [], minutes: pt.minutes || 10, level: pt.level || 1, sort: ps++ });
        points++;
      };
      (u.points ?? []).forEach((pt) => addPoint(pt, 0));
      (u.lessons ?? []).forEach((l, li) => {
        const lesson_id = importId(D.courseLessons);
        D.courseLessons.push({ id: lesson_id, unit_id, kind: l.kind, no: l.no ?? '', title: l.title, optional: !!l.optional, author: l.author ?? '', content: l.content ?? '', page: l.page ?? null, sort: li });
        if (l.pdf_page) marks[`l${lesson_id}`] = l.pdf_page;
        lessons++;
        (l.points ?? []).forEach((pt) => addPoint(pt, lesson_id));
      });
    });
    await persistImported();
    if (fileChild) {
      const key = bookFileKey(fileChild, book.id);
      const meta: BookFile = { id: Date.now(), book_id: book.id, name: p.file.name, size: p.file.size, page_count: Number(p.page_count) || 0, offset: 0, marks: { ...marks }, url: `idb:${key}:blob`, created_by: user!.id, created_on: now() };
      await idbSet(`${key}:blob`, p.file);
      await idbSet(key, meta);
    }
    return { id: book.id, units: units.length, lessons, points, marks, file: !!fileChild };
  },
  'POST course/book/save': (p, { user }) => {
    if (p.id) assertEditable(user, 'book', p);
    else if (!canManageCourse(user)) fail('请用“导入教材”添加');
    if (p.id) {
      Object.assign(D.courseBooks.find((b) => b.id === p.id) ?? fail('教材不存在'), p);
      return { id: p.id };
    }
    const id = nextId(D.courseBooks);
    D.courseBooks.push({ ...p, id, sort: D.courseBooks.length, created_on: now() });
    return { id };
  },
  // 从自己家移除 / 恢复平台教材：教材本身不动，别的家庭不受影响
  'POST course/book/hide': async (p, { user }) => {
    if (memberOf(user)?.role === 'child') fail('请爸爸妈妈来操作');
    const b = D.courseBooks.find((x) => x.id === Number(p.id) && bookVisible(x, user)) ?? fail('教材不存在');
    const key = familyKey(user);
    const list = (hiddenBooks[key] ?? []).filter((id) => id !== b.id);
    if (p.hidden) list.push(b.id);
    hiddenBooks[key] = list;
    await persistImported();
    return null;
  },
  'POST course/book/remove': (p, { user }) => {
    assertEditable(user, 'book', p);
    if (p.id < IMPORT_ID_BASE) deletedBooks.push(p.id);
    // 整本删除：单元、课、知识点一起删
    clearBook(p.id);
    D.courseBooks.splice(D.courseBooks.findIndex((b) => b.id === p.id), 1);
    persistImported();
    return null;
  },
  'POST course/unit/save': (p, { user }) => {
    assertEditable(user, 'unit', p);
    if (p.id) {
      Object.assign(D.courseUnits.find((u) => u.id === p.id) ?? fail('单元不存在'), p);
      return { id: p.id };
    }
    const id = nextId(D.courseUnits);
    D.courseUnits.push({ ...p, id, sort: D.courseUnits.filter((u) => u.book_id === p.book_id).length });
    return { id };
  },
  'POST course/unit/remove': (p, { user }) => {
    assertEditable(user, 'unit', p);
    if (D.courseLessons.some((l) => l.unit_id === p.id) || D.coursePoints.some((x) => x.unit_id === p.id)) fail('请先删除单元里的课和知识点');
    D.courseUnits.splice(D.courseUnits.findIndex((u) => u.id === p.id), 1);
    return null;
  },
  'POST course/lesson/save': (p, { user }) => {
    assertEditable(user, 'lesson', p);
    if (p.id) {
      Object.assign(D.courseLessons.find((l) => l.id === p.id) ?? fail('课不存在'), p);
      return { id: p.id };
    }
    const id = nextId(D.courseLessons);
    D.courseLessons.push({ ...p, id, sort: D.courseLessons.filter((l) => l.unit_id === p.unit_id).length });
    return { id };
  },
  'POST course/lesson/remove': (p, { user }) => {
    assertEditable(user, 'lesson', p);
    if (D.coursePoints.some((x) => x.lesson_id === p.id)) fail('请先删除这一课的知识点');
    D.courseLessons.splice(D.courseLessons.findIndex((l) => l.id === p.id), 1);
    return null;
  },
  'POST course/point/save': (p, { user }) => {
    assertEditable(user, 'point', p);
    if (p.id) {
      Object.assign(D.coursePoints.find((x) => x.id === p.id) ?? fail('知识点不存在'), p);
      return { id: p.id };
    }
    const id = nextId(D.coursePoints);
    D.coursePoints.push({ ...p, id, sort: D.coursePoints.filter((x) => x.unit_id === p.unit_id && x.lesson_id === p.lesson_id).length + 100 });
    return { id };
  },
  'POST course/point/remove': (p, { user }) => {
    assertEditable(user, 'point', p);
    // 已排课的任务保留，只是不再关联知识点
    D.tasks.filter((t) => t.point_id === p.id).forEach((t) => (t.point_id = undefined));
    D.coursePoints.splice(D.coursePoints.findIndex((x) => x.id === p.id), 1);
    return null;
  },
  'POST course/sort': (p) => {
    const table = p.type === 'unit' ? D.courseUnits : p.type === 'lesson' ? D.courseLessons : D.coursePoints;
    (p.ids as number[]).forEach((id, i) => {
      const row = (table as { id: number; sort: number }[]).find((x) => x.id === id);
      if (row) row.sort = i;
    });
    return null;
  },
  // 家庭上传的电子课本：文件和信息都存在浏览器本地文件库（演示）；后端应存对象存储 + course_book_file 表
  'GET course/book/file': async (p, { user }) => (await idbGet<BookFile>(bookFileKey(childOr404(user, p.child_id), p.book_id))) ?? null,
  'POST course/book/file/upload': async (p, { user }) => {
    const child = childOr404(user, p.child_id);
    if (memberOf(user)?.role === 'child') fail('电子课本请爸爸妈妈上传');
    const file = p.file;
    if (!(file instanceof File)) return fail('请选择 PDF 文件');
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) fail('只能上传 PDF 文件');
    const key = bookFileKey(child, p.book_id);
    const meta: BookFile = { id: Date.now(), book_id: Number(p.book_id), name: file.name, size: file.size, page_count: Number(p.page_count) || 0, offset: 0, marks: {}, url: `idb:${key}:blob`, created_by: user!.id, created_on: now() };
    await idbSet(`${key}:blob`, file);
    await idbSet(key, meta);
    return meta;
  },
  'POST course/book/file/setting': async (p, { user }) => {
    const child = childOr404(user, p.child_id);
    if (memberOf(user)?.role === 'child') fail('请爸爸妈妈来设置');
    const key = bookFileKey(child, p.book_id);
    const meta = (await idbGet<BookFile>(key)) ?? fail('还没有上传电子课本');
    if (has(p.offset)) meta.offset = Number(p.offset);
    if (p.marks) Object.assign(meta.marks, p.marks);
    if (p.key) {
      if (Number(p.page) > 0) meta.marks[p.key] = Number(p.page);
      else delete meta.marks[p.key];
    }
    await idbSet(key, meta);
    return meta;
  },
  'POST course/book/file/remove': async (p, { user }) => {
    const key = bookFileKey(childOr404(user, p.child_id), p.book_id);
    await idbDel(key);
    await idbDel(`${key}:blob`);
    return null;
  },
  // ======== 我的课本：学习页（知识总结 + 注意事项）、练习页
  'GET course/lesson/guide': (p, { user }) => {
    childOr404(user, p.child_id);
    const { points, lesson, subject, unit } = lessonScope(p);
    // 整本书的知识点按课本顺序排好，用来找“前面学过 / 后面会学”
    const units = D.courseUnits.filter((u) => u.book_id === unit.book_id).sort((a, b) => a.sort - b.sort);
    const order = (x: (typeof D.coursePoints)[number]) => {
      const ui = units.findIndex((u) => u.id === x.unit_id);
      const l = x.lesson_id ? D.courseLessons.find((y) => y.id === x.lesson_id) : undefined;
      return ui * 1e6 + (l ? l.sort + 1 : 0) * 1e3 + x.sort;
    };
    const book = D.coursePoints.filter((x) => units.some((u) => u.id === x.unit_id)).sort((a, b) => order(a) - order(b));
    const whereOf = (x: (typeof D.coursePoints)[number]) => {
      const u = units.find((y) => y.id === x.unit_id);
      const l = x.lesson_id ? D.courseLessons.find((y) => y.id === x.lesson_id) : undefined;
      return l ? [l.no && /^\d+$/.test(l.no) ? `第 ${l.no} 课` : l.no, l.title].filter(Boolean).join(' ') : [u?.no, u?.title].filter(Boolean).join(' ');
    };
    return lessonGuide(points, lesson, subject, book, whereOf);
  },
  'POST course/lesson/practice': async (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const s = lessonScope(p);
    const enSentences = s.subject === 'english' ? D.enTexts.filter((t) => t.unit_id === Number(p.unit_id) && t.source !== 'family').flatMap((t) => t.sentences) : [];
    const key = lessonKey(p);
    // 同一课的题目留着（错题本要按题目找回来），换了电子课本文字就重新出
    const sig = String(p.text ?? '').length;
    let qs = lessonQuestionCache.get(key);
    if (!qs || qs.sig !== sig) {
      if (p.text) await delay(600);
      const made = lessonQuestions({ subject: s.subject, points: s.points, unitPoints: s.unitPoints, lesson: s.lesson, enSentences, text: String(p.text ?? '').slice(0, 6000) }).map((x, i) => ({ ...x, id: nextQuestionId(), lesson_id: key, sort: i }));
      D.questions.push(...made);
      qs = { sig, list: made };
      lessonQuestionCache.set(key, qs);
    }
    const last = D.lessonPractices.filter((x) => x.child_id === child.id && x.lesson_key === key).sort((a, b) => b.created_on - a.created_on)[0] ?? null;
    return { questions: qs.list, last };
  },
  'POST course/lesson/practice/submit': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const key = lessonKey(p);
    const qs = lessonQuestionCache.get(key)?.list ?? fail('题目已经过期，请重新打开练习');
    let correct = 0;
    let sum = 0;
    let wrongAdded = 0;
    for (const q of qs) {
      const a = (p.answers as any[]).find((x) => x.question_id === q.id);
      const objective = !!a && isObjective(q, a.answer);
      const ok = a ? (objective ? judge(q, a.answer) : !!a.correct) : false;
      sum += a ? (objective ? (ok ? (a.attempts > 1 ? 60 : 100) : 0) : Math.max(0, Math.min(100, Number(a.score) || 0))) : 0;
      if (ok) correct++;
      else if (a) {
        const w = D.wrongs.find((x) => x.child_id === child.id && x.question_id === q.id);
        if (w) Object.assign(w, { wrong_count: w.wrong_count + 1, status: 0, last_answer: a.answer ?? '', last_wrong_on: now(), mastered_on: 0 });
        else D.wrongs.push({ id: nextId(D.wrongs), child_id: child.id, question_id: q.id, last_answer: a.answer ?? '', wrong_count: 1, status: 0, last_wrong_on: now(), mastered_on: 0 });
        wrongAdded++;
      }
    }
    const score = qs.length ? Math.round(sum / qs.length) : 0;
    const rec = { id: nextId(D.lessonPractices), child_id: child.id, lesson_key: key, score, stars: starsOf(score), correct, total: qs.length, created_on: now() };
    D.lessonPractices.push(rec);
    return { ...rec, wrong_added: wrongAdded };
  },

  // ======== 电子课本整理：按页、只整理一次
  'GET course/book/doc': async (p, { user }) => {
    const child = childOr404(user, p.child_id);
    await loadDocStore();
    const meta = await idbGet<BookFile>(bookFileKey(child, p.book_id));
    return meta ? docStateOf(String(meta.id)) : { status: 'none', total: 0, done: 0, failed: 0, pages: {}, model_ready: true };
  },
  'POST course/book/organize': async (p, { user }) => {
    const child = childOr404(user, p.child_id);
    if (memberOf(user)?.role === 'child') fail('请爸爸妈妈来整理电子课本');
    await loadDocStore();
    const meta = (await idbGet<BookFile>(bookFileKey(child, p.book_id))) ?? fail('还没有上传电子课本');
    const k = String(meta.id);
    const pages = (docStore[k] ??= {});
    let queued = 0;
    for (const x of p.pages as { page: number; raw: DocPage['raw']; hint: StructureHint }[]) {
      const cur = pages[x.page];
      if (cur && cur.status !== 'failed') continue; // 整理过的页不再整理
      pages[x.page] = { status: 'queued', content: null, raw: x.raw, hint: x.hint };
      docQueue.push([k, x.page]);
      queued++;
    }
    runDocQueue();
    return { ...docStateOf(k), queued };
  },
  'GET course/lesson/content': async (p, { user }) => {
    const child = childOr404(user, p.child_id);
    await loadDocStore();
    const meta = await idbGet<BookFile>(bookFileKey(child, p.book_id));
    const from = Number(p.from);
    const to = Number(p.to);
    if (!meta || !from || to < from) return { status: 'none', content: null };
    const pages = docStore[String(meta.id)] ?? {};
    const list = Array.from({ length: to - from + 1 }, (_, i) => pages[from + i]);
    const done = list.filter((x) => x?.status === 'done');
    if (done.length === list.length) return { status: 'done', content: mergePages(done.map((x) => x!.content!)), done: done.length, total: list.length };
    if (list.some((x) => x && (x.status === 'queued' || x.status === 'running'))) return { status: 'working', content: null, done: done.length, total: list.length };
    if (list.some((x) => x?.status === 'failed')) return { status: 'failed', content: null, done: done.length, total: list.length };
    return { status: 'none', content: null, done: done.length, total: list.length };
  },

  'GET course/progress': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    return orderedPoints(Number(p.book_id)).map((pt) => pointProgress(child.id, pt.id));
  },
  'GET course/child/books': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    return D.courseBooks
      .filter((b) => b.status === 1 && (b.owner_id ? familyOwns(b.owner_id, child.id) : b.grade === child.grade) && !isHidden(childFamilyKey(child.id), b.id))
      .sort((a, b) => a.grade - b.grade || a.term - b.term || a.sort - b.sort)
      .map((b) => {
        const prog = orderedPoints(b.id).map((pt) => pointProgress(child.id, pt.id).status);
        return { ...bookItem(b), done: prog.filter((s) => s === 2).length, planned: prog.filter((s) => s === 1).length };
      });
  },
  'POST course/plan/preview': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const days = [...new Set((p.weekdays as number[]).filter((d) => d >= 1 && d <= 7))].sort();
    if (!days.length) fail('请至少选择一天');
    const dates: string[] = [];
    for (let w = 0; w < Math.min(Math.max(1, Number(p.weeks) || 1), 8); w++) for (const d of days) dates.push(addDays(p.week_start, w * 7 + d - 1));
    const future = dates.filter((d) => d >= ymd());
    const items: any[] = [];
    const left: Record<number, number> = {};
    for (const s of p.subjects as { book_id: number; per_day: number }[]) {
      const book = D.courseBooks.find((b) => b.id === s.book_id);
      if (!book || !s.per_day) continue;
      let queue = orderedPoints(book.id).filter((pt) => pointProgress(child.id, pt.id).status === 0);
      const startUnit = p.start_unit_ids?.[book.id];
      if (startUnit) {
        const order = D.courseUnits.filter((u) => u.book_id === book.id).sort((a, b) => a.sort - b.sort).map((u) => u.id);
        const from = order.indexOf(Number(startUnit));
        if (from >= 0) queue = queue.filter((pt) => order.indexOf(pt.unit_id) >= from);
      }
      for (const date of future) {
        for (let k = 0; k < s.per_day && queue.length; k++) {
          const pt = queue.shift()!;
          const unit = D.courseUnits.find((u) => u.id === pt.unit_id)!;
          const lesson = D.courseLessons.find((l) => l.id === pt.lesson_id);
          items.push({
            point_id: pt.id,
            book_id: book.id,
            subject: book.subject,
            plan_date: date,
            title: pt.title,
            content: pt.detail + (lesson ? `（${lesson.title}）` : ''),
            minutes: pt.minutes,
            weight: pt.level === 2 ? 4 : pt.level === 3 ? 2 : 3,
            unit_title: [unit.no, unit.title].filter(Boolean).join(' '),
            lesson_title: lesson ? [lesson.no, lesson.title].filter(Boolean).join(' ') : '',
            question_count: pointQuestions(pt, book.subject).length,
          });
        }
      }
      left[book.id] = queue.length;
    }
    items.sort((a, b) => a.plan_date.localeCompare(b.plan_date));
    return { items, left };
  },
  'POST course/plan/apply': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    let added = 0;
    let questions = 0;
    for (const it of p.items as any[]) {
      const pt = D.coursePoints.find((x) => x.id === it.point_id);
      // 已经排过的知识点跳过（防止重复提交）
      if (!pt || pointProgress(child.id, pt.id).status !== 0) continue;
      const id = nextId(D.tasks);
      const sort = D.tasks.filter((t) => t.child_id === child.id && t.plan_date === it.plan_date).length;
      D.tasks.push({ id, child_id: child.id, track: 'main', subject: it.subject, title: it.title, content: it.content, minutes: it.minutes, weight: it.weight, points: 5, week_start: weekStart(it.plan_date), plan_date: it.plan_date, source: 'course', point_id: pt.id, status: 0, sort, done_on: 0, created_on: now() });
      questions += saveTaskQuestions(id, pointQuestions(pt, it.subject));
      added++;
    }
    return { added, questions };
  },

  // ======== 视频库
  'GET video/hall': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const setting = videoSettingOf(child.id);
    const list = D.videos
      .filter((v) => v.status === 1 && setting.sources.includes(v.source))
      .sort(seriesSort)
      .map((v) => videoItem(v, child.id));
    return { list, today: { seconds: todaySeconds(child.id) }, setting, stats: { done: list.filter((v) => v.done).length, total: list.length } };
  },
  'GET video/detail': (p) => D.videos.find((v) => v.id === Number(p.id)) ?? fail('视频不存在'),
  'GET video/questions': (p) => videoQs(Number(p.id)),
  'POST video/watch': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const v = D.videos.find((x) => x.id === p.video_id) ?? fail('视频不存在');
    const setting = videoSettingOf(child.id);
    // 后端按每天的限制截断：超出的部分不再累计；单次上报最多 1 小时
    const left = setting.daily_minutes ? Math.max(0, setting.daily_minutes * 60 - todaySeconds(child.id)) : Infinity;
    const add = Math.min(Math.max(0, Math.round(Number(p.seconds) || 0)), 3600, left);
    const w = todayWatch(child.id, v.id);
    if (w.seconds === 0 && add > 0) v.view_count++;
    w.seconds += add;
    w.modified_on = now();
    videoPositions[`${child.id}_${v.id}`] = Math.max(0, Number(p.position) || 0);
    let points = 0;
    let badges: ReturnType<typeof autoAward> = [];
    // 没有练习题：看够时长即完成，第一次完成加积分
    if (!videoQs(v.id).length && !w.completed && watchedEnough(child.id, v)) {
      const first = !everCompleted(child.id, v.id);
      w.completed = true;
      if (first) {
        points = v.points;
        w.points += points;
        child.points += points;
        badges = autoAward(child.id);
      }
    }
    return { today_seconds: todaySeconds(child.id), points, new_badges: badges };
  },
  'POST video/finish': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const v = D.videos.find((x) => x.id === p.video_id) ?? fail('视频不存在');
    if (!watchedEnough(child.id, v)) fail('先把视频看完再来答题吧');
    const qs = videoQs(v.id);
    let correct = 0;
    let sum = 0;
    let wrongAdded = 0;
    for (const q of qs) {
      const a = (p.answers as any[]).find((x) => x.question_id === q.id);
      // 判分规则同任务练习：客观题后端复核，跟读 / 单词卡等采信前端
      const objective = !!a && isObjective(q, a.answer);
      const ok = a ? (objective ? judge(q, a.answer) : !!a.correct) : false;
      sum += a ? (objective ? (ok ? (a.attempts > 1 ? 60 : 100) : 0) : Math.max(0, Math.min(100, Number(a.score) || 0))) : 0;
      if (ok) correct++;
      else {
        const wr = D.wrongs.find((x) => x.child_id === child.id && x.question_id === q.id);
        if (wr) Object.assign(wr, { wrong_count: wr.wrong_count + 1, status: 0, last_answer: a?.answer ?? '', last_wrong_on: now(), mastered_on: 0 });
        else D.wrongs.push({ id: nextId(D.wrongs), child_id: child.id, question_id: q.id, last_answer: a?.answer ?? '', wrong_count: 1, status: 0, last_wrong_on: now(), mastered_on: 0 });
        wrongAdded++;
      }
    }
    const score = qs.length ? Math.round(sum / qs.length) : 100;
    const stars = starsOf(score);
    const first = !everCompleted(child.id, v.id);
    // 第一次完成：视频积分，三星再加 2 分
    const points = first ? v.points + (stars === 3 ? 2 : 0) : 0;
    const w = todayWatch(child.id, v.id);
    Object.assign(w, { completed: true, score: Math.max(w.score ?? 0, score), correct, total: qs.length, points: w.points + points, modified_on: now() });
    child.points += points;
    return { points, first_time: first, correct, total: qs.length, score, stars, wrong_added: wrongAdded, new_badges: autoAward(child.id) };
  },
  'GET video/list': (p) =>
    page(
      D.videos
        .filter(kw(p, 'title', 'summary', 'series'))
        .filter((v) => !has(p.subject) || v.subject === p.subject)
        .filter((v) => !has(p.source) || v.source === p.source)
        .filter((v) => !has(p.series) || v.series === p.series)
        .sort(seriesSort)
        .map((v) => videoItem(v)),
      p,
    ),
  'GET video/series': () => [...new Set(D.videos.map((v) => v.series).filter(Boolean))],
  'POST video/add': (p) => D.videos.push({ ...p, id: nextId(D.videos), view_count: 0, created_on: now() }) && null,
  'POST video/edit': (p) => Object.assign(D.videos.find((v) => v.id === p.id) ?? fail('视频不存在'), p) && null,
  'POST video/remove': (p) => {
    D.videos.splice(D.videos.findIndex((v) => v.id === p.id), 1);
    for (let i = D.questions.length - 1; i >= 0; i--) if (D.questions[i].video_id === p.id) D.questions.splice(i, 1);
    return null;
  },
  'POST video/upload': async (p) => {
    const file = p.file;
    if (!(file instanceof File)) return fail('请选择视频文件');
    if (!file.type.startsWith('video/')) fail('只能上传视频文件');
    await delay(600);
    // 演示：文件只保存在当前页面，刷新后失效；后端应存到对象存储并返回地址
    return { url: URL.createObjectURL(file), name: file.name, size: file.size };
  },
  'POST video/questions/save': (p) => {
    for (let i = D.questions.length - 1; i >= 0; i--) if (D.questions[i].video_id === p.id) D.questions.splice(i, 1);
    (p.questions as any[]).forEach((q, i) => D.questions.push({ ...q, id: q.id || nextQuestionId(), task_id: 0, video_id: p.id, sort: i }));
    return { saved: p.questions.length };
  },
  'POST video/questions/generate': async (p) => {
    await delay(1000);
    const v = D.videos.find((x) => x.id === p.id) ?? fail('视频不存在');
    if (!v.words.length && !v.sentences.length) fail('先给视频填写重点单词或句子，AI 才能按视频内容出题');
    return { questions: makeVideoQuestions(v, p.types, p.count, Math.floor(Math.random() * 50)) };
  },
  'GET video/watches': (p, { user }) => {
    const kids = visibleChildren(user).map((c) => c.id);
    return page(
      D.videoWatches
        .filter((w) => kids.includes(w.child_id) && (!has(p.child_id) || w.child_id === Number(p.child_id)))
        .sort((a, b) => b.modified_on - a.modified_on)
        .map(videoWatchOut),
      p,
    );
  },
  'GET video/setting': (p, { user }) => ({ ...videoSettingOf(childOr404(user, p.child_id).id) }),
  'POST video/setting/save': (p, { user }) => {
    const st = videoSettingOf(childOr404(user, p.child_id).id);
    if (!p.sources?.length) fail('至少允许一种视频来源');
    Object.assign(st, { daily_minutes: p.daily_minutes, rest_minutes: p.rest_minutes, rest_seconds: p.rest_seconds, sources: p.sources });
    return null;
  },

  // ======== 故事馆
  // ======== 内容自动化：故事
  'GET story/auto': () => ({ setting: A.storyAutoSetting, runs: A.storyAutoRuns, pending: D.stories.filter((x) => x.status === 0).length, next_at: nextMorning() }),
  'POST story/auto/save': (p) => {
    Object.assign(A.storyAutoSetting, p);
    return null;
  },
  'POST story/auto/run': async (p) => {
    const setting = A.storyAutoSetting;
    const count = Math.max(1, Math.min(10, Number(p.count) || setting.per_week));
    await delay(1200);
    const have = new Set(D.stories.map((x) => x.title));
    // 每个“时代 × 中外”现在有几篇：少的先补
    const gap = (era: string, region: string) => D.stories.filter((x) => x.era === era && x.region === region).length;
    const interests = D.children.flatMap((c) => c.interests);
    const pool = A.STORY_TOPICS.filter((t) => !have.has(t.topic) && (!setting.categories.length || setting.categories.includes(t.category)))
      .map((t) => ({ t, w: (setting.fill_gaps ? -gap(t.era, t.region) * 10 : 0) + (setting.by_interest && t.tags.some((g) => interests.some((i) => g.includes(i) || i.includes(g))) ? 5 : 0) + Math.random() }))
      .sort((a, b) => b.w - a.w)
      .slice(0, count);
    if (!pool.length) fail('题目池里的故事都写过了，可以在设置里放宽故事类型');
    const added = pool.map(({ t }) => {
      const draft = draftStory(t.topic, t.category, 3, t.region, t.era);
      const story = { ...draft, year: t.year, tags: t.tags, status: setting.publish === 'auto' ? 1 : 0, id: nextId(D.stories), read_count: 0, created_on: now() } as Story;
      D.stories.push(story);
      return story;
    });
    const byEra = new Map<string, number>();
    for (const x of added) {
      const k = `${STORY_ERAS.find((e) => e.key === x.era)?.[x.region]?.name ?? x.era} · ${x.region === 'cn' ? '中国' : '世界'}`;
      byEra.set(k, (byEra.get(k) ?? 0) + 1);
    }
    const run = autoRunOf(A.storyAutoRuns, added.length, `补了 ${added.length} 篇：${[...byEra].map(([k, n]) => `${k} ${n}`).join('、')}${setting.publish === 'review' ? '（在待审核里）' : ''}`);
    return { added: added.map(storyListItem), run };
  },
  'POST story/publish': (p) => {
    let count = 0;
    for (const s of D.stories) if ((p.ids as number[]).includes(s.id) && s.status === 0) (s.status = 1), count++;
    return { count };
  },

  // ======== 内容自动化：视频
  'GET video/auto': () => ({
    setting: A.videoAutoSetting,
    sources: A.videoSources,
    runs: A.videoAutoRuns,
    no_questions: D.videos.filter((v) => !videoQs(v.id).length).length,
    pending: D.videos.filter((v) => v.status === 0).length,
    next_at: nextMorning(),
  }),
  'POST video/auto/save': (p) => {
    Object.assign(A.videoAutoSetting, p);
    return null;
  },
  'POST video/source/save': (p) => {
    const url = String(p.url ?? '').trim();
    if (!/bilibili\.com|b23\.tv/.test(url)) fail('请粘贴 B 站合集、UP 主空间或收藏夹的链接');
    const exist = p.id ? A.videoSources.find((x) => x.id === p.id) : undefined;
    const data = { url, name: String(p.name || '').trim() || 'B 站订阅', subject: p.subject || 'english', grade_min: Number(p.grade_min) || 1, grade_max: Number(p.grade_max) || 6, enabled: p.enabled !== false };
    if (exist) Object.assign(exist, data);
    else A.videoSources.push({ ...data, id: nextId(A.videoSources), count: 0, last_at: 0 });
    return { id: exist?.id ?? A.videoSources[A.videoSources.length - 1].id };
  },
  'POST video/source/remove': (p) => {
    A.videoSources.splice(A.videoSources.findIndex((x) => x.id === p.id), 1);
    return null;
  },
  'POST video/auto/run': async (p) => {
    const setting = A.videoAutoSetting;
    const sources = A.videoSources.filter((x) => x.enabled && (!p.source_id || x.id === p.source_id));
    if (!sources.length) fail('还没有打开的订阅源');
    await delay(1500);
    const added: Video[] = [];
    const notes: string[] = [];
    for (const src of sources) {
      const eps = (A.DEMO_EPISODES[src.subject] ?? A.DEMO_EPISODES.english).filter((e) => !D.videos.some((v) => v.title === e.title));
      const take = eps.slice(0, 1);
      for (const e of take) {
        const v: Video = {
          id: nextId(D.videos), title: e.title, cover: e.cover, cover_url: '', summary: e.summary, subject: src.subject, source: 'bilibili', bvid: '', page: 1, file_url: '', file_name: '', file_size: 0,
          duration: 180 + Math.floor(Math.random() * 120), series: src.name, episode: src.count + 1, grade_min: src.grade_min, grade_max: src.grade_max, points: 5,
          words: setting.extract ? e.words : [], sentences: setting.extract ? e.sentences : [], status: setting.publish === 'auto' ? 1 : 0, view_count: 0, created_on: now(),
        };
        D.videos.push(v);
        let qn = 0;
        if (setting.questions && (v.words.length || v.sentences.length)) {
          const qs = makeVideoQuestions(v, v.words.length ? ['listen', 'match', 'order'] : ['choice', 'read'], 3).map((q, i) => ({ ...q, id: nextQuestionId(), video_id: v.id, task_id: 0, sort: i }));
          D.questions.push(...qs);
          qn = qs.length;
        }
        src.count++;
        added.push(v);
        notes.push(`${src.name}：新增 1 集${setting.extract ? `，提取 ${v.words.length} 个单词、${v.sentences.length} 个句子` : ''}${qn ? `，出了 ${qn} 道题` : ''}`);
      }
      src.last_at = now();
      if (!take.length) notes.push(`${src.name}：没有新视频`);
    }
    const run = autoRunOf(A.videoAutoRuns, added.length, notes.join('；') + (added.length && setting.publish === 'review' ? '（在待审核里）' : ''));
    return { added: added.map((v) => videoItem(v)), run };
  },
  'POST video/questions/fill': async () => {
    await delay(1200);
    let count = 0;
    for (const v of D.videos) {
      if (videoQs(v.id).length || (!v.words.length && !v.sentences.length)) continue;
      const qs = makeVideoQuestions(v, v.words.length ? ['listen', 'match', 'order'] : ['choice', 'read'], 3).map((q, i) => ({ ...q, id: nextQuestionId(), video_id: v.id, task_id: 0, sort: i }));
      D.questions.push(...qs);
      count++;
    }
    return { count };
  },
  'POST video/publish': (p) => {
    let count = 0;
    for (const v of D.videos) if ((p.ids as number[]).includes(v.id) && v.status === 0) (v.status = 1), count++;
    return { count };
  },

  'GET story/hall': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const list = D.stories.filter((s) => s.status === 1).sort(byTimeline).map((s) => storyItem(s, child.id));
    const fit = list.filter((s) => !s.read && child.grade >= s.grade_min && child.grade <= s.grade_max);
    const today = fit.length ? fit[Number(ymd().slice(-2)) % fit.length] : (list.find((s) => !s.read) ?? null);
    const withCreature = list.filter((s) => s.creature);
    const events = D.historyEvents.filter((e) => e.status === 1).sort(byTimeline);
    return { list, today, events, stats: { read: list.filter((s) => s.read).length, total: list.length, creatures: withCreature.filter((s) => s.read).length, creature_total: withCreature.length } };
  },
  'GET story/detail': (p) => D.stories.find((s) => s.id === Number(p.id)) ?? fail('故事不存在'),
  'GET story/creatures': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    return D.stories
      .filter((s) => s.creature && s.status === 1)
      .map((s) => {
        const r = D.storyReads.filter((x) => x.child_id === child.id && x.story_id === s.id).sort((a, b) => a.created_on - b.created_on)[0];
        return { ...s.creature!, story_id: s.id, story_title: s.title, unlocked: !!r, unlocked_on: r?.created_on ?? 0 };
      });
  },
  'POST story/discuss': async (p, { user }) => {
    childOr404(user, p.child_id);
    await delay(900);
    const st = D.stories.find((s) => s.id === p.story_id) ?? fail('故事不存在');
    const qn = st.segments.map((x) => x.question).find((x) => x?.prompt === p.prompt);
    return { reply: discussReply(String(p.answer ?? ''), qn?.ai_hint ?? '') };
  },
  'POST story/finish': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const st = D.stories.find((s) => s.id === p.story_id) ?? fail('故事不存在');
    const first = !D.storyReads.some((r) => r.child_id === child.id && r.story_id === st.id);
    // 后端按题目答案复核：因果 / 推理算正确率，预测题记猜中数
    let correct = 0;
    let total = 0;
    let predicted = 0;
    for (const a of p.answers as { segment: number; choice: number }[]) {
      const qn = st.segments[a.segment]?.question;
      if (!qn || qn.kind === 'open') continue;
      if (qn.kind === 'predict') predicted += a.choice === qn.answer ? 1 : 0;
      else {
        total++;
        correct += a.choice === qn.answer ? 1 : 0;
      }
    }
    const points = first ? st.points : 0;
    D.storyReads.push({ id: nextId(D.storyReads), child_id: child.id, story_id: st.id, correct, total, predicted, thoughts: p.thoughts ?? [], minutes: p.minutes, points, created_on: now() });
    st.read_count++;
    child.points += points;
    return { points, first_time: first, correct, total, creature: first ? st.creature : null, new_badges: autoAward(child.id) };
  },
  'GET story/list': (p) =>
    page(
      D.stories
        .filter(kw(p, 'title', 'summary'))
        .filter((s) => !has(p.category) || s.category === p.category)
        .filter((s) => !has(p.region) || s.region === p.region)
        .filter((s) => !has(p.era) || s.era === p.era)
        .sort(byTimeline)
        .map((s) => storyItem(s)),
      p,
    ),
  'POST story/add': (p) => D.stories.push({ ...p, id: nextId(D.stories), read_count: 0, created_on: now() }) && null,
  'POST story/edit': (p) => Object.assign(D.stories.find((s) => s.id === p.id) ?? fail('故事不存在'), p) && null,
  'POST story/remove': (p) => {
    D.stories.splice(D.stories.findIndex((s) => s.id === p.id), 1);
    return null;
  },
  'POST story/generate': async (p) => {
    await delay(1200);
    return draftStory(String(p.topic), p.category, Number(p.grade) || 3, p.region, p.era);
  },
  'GET story/event/list': (p) =>
    page(
      D.historyEvents
        .filter(kw(p, 'title', 'desc'))
        .filter((e) => !has(p.region) || e.region === p.region)
        .filter((e) => !has(p.era) || e.era === p.era)
        .sort(byTimeline),
      p,
    ),
  'POST story/event/add': (p) => D.historyEvents.push({ ...p, id: nextId(D.historyEvents), created_on: now() }) && null,
  'POST story/event/edit': (p) => Object.assign(D.historyEvents.find((e) => e.id === p.id) ?? fail('事件不存在'), p) && null,
  'POST story/event/remove': (p) => {
    D.historyEvents.splice(D.historyEvents.findIndex((e) => e.id === p.id), 1);
    return null;
  },
  'GET story/reads': (p, { user }) => {
    const kids = visibleChildren(user).map((c) => c.id);
    const list = D.storyReads
      .filter((r) => kids.includes(r.child_id) && (!has(p.child_id) || r.child_id === Number(p.child_id)))
      .sort((a, b) => b.created_on - a.created_on)
      .map(storyReadOut);
    return page(list, p);
  },

  // ======== 星辰学院：游戏沙盒的进度（编程关卡、自己设计的关卡、训练机器人的最好成绩）
  'GET lab/game/progress': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    // 返回副本：直接给出存着的对象，页面拿到同一个引用就看不出变化
    return structuredClone(gameOf(child.id));
  },
  'POST lab/star/light': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const course = String(p.course);
    const node = GRAPHS[course as CourseKey]?.find((n) => n.id === p.node) ?? fail('没有这颗星');
    const g = gameOf(child.id);
    const lit = g.stars[course] ?? [];
    if (nodeState(node, lit) === 'locked') fail('先点亮和它相连的星');
    if (!(g.learned[course] ?? []).includes(node.id)) fail('先完成“学一学”');
    if (!p.challenge) fail('先完成一个情境挑战');
    if (!lit.includes(node.id)) g.stars[course] = [...lit, node.id];
    const first = !lit.includes(node.id) || !g.cleared[`${course}:${node.id}`];
    g.cleared[`${course}:${node.id}`] = String(p.challenge).slice(0, 60);
    if (first || p.thought)
      D.labStarEvents.unshift({ child_id: child.id, course, node: node.id, challenge: String(p.challenge).slice(0, 60), thought: String(p.thought ?? '').slice(0, 800), team: Array.isArray(p.team) ? p.team.slice(0, 6).map(String) : [], at: now() });
    if (p.thought) g.thoughts[`${course}:${node.id}`] = String(p.thought).slice(0, 800);
    D.labGames[child.id] = g;
    return structuredClone(g);
  },
  'GET lab/star/lesson': async (p, { user }) => {
    childOr404(user, p.child_id);
    const node = GRAPHS[p.course as CourseKey]?.find((n) => n.id === p.node) ?? fail('没有这颗星');
    await delay(300);
    // 演示：手写示例；接大模型后按孩子年龄、兴趣现场生成同样格式的微课
    return lessonOf(String(p.course), node.id) ?? fail('这颗星的微课还在生成');
  },
  'POST lab/star/learn': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const course = String(p.course);
    const node = GRAPHS[course as CourseKey]?.find((n) => n.id === p.node) ?? fail('没有这颗星');
    const g = gameOf(child.id);
    if (nodeState(node, g.stars[course] ?? []) === 'locked') fail('先点亮和它相连的星');
    const learned = g.learned[course] ?? [];
    if (!learned.includes(node.id)) g.learned[course] = [...learned, node.id];
    if (p.thought) g.thoughts[`${course}:${node.id}`] = String(p.thought).slice(0, 800);
    D.labGames[child.id] = g;
    return structuredClone(g);
  },
  // 演示：没有大模型备课，学一学直接看图文版；导师用简单的规则回一句
  'GET lab/star/talk': (p, { user }) => {
    childOr404(user, p.child_id);
    return { status: 'none', talk: null, error: '', model_ready: false, can_draw: false, band: 'mid' };
  },
  'POST lab/ai/mentor': async (p, { user }) => {
    childOr404(user, p.child_id);
    await delay(600);
    if (p.reply) return { wrap: '你又多想了一步，这就是工程师的样子！', retry: false, ai: false };
    const plan = String(p.plan ?? '');
    if (plan.trim().length < 6) return { praise: '先别急着交，你一定有自己的想法！', followup: '试着写“我会先……”', retry: true, ai: false };
    return { praise: '你已经写出了自己的办法，很好！', checks: { knowledge: true, concrete: plan.length >= 30, risk: /如果|万一|可能/.test(plan) }, followup: '如果你的办法没成功，最可能是哪里出了问题？你会怎么改？', retry: false, ai: false };
  },
  'POST lab/ai/scenario': async (p, { user }) => {
    childOr404(user, p.child_id);
    const node = GRAPHS[p.course as CourseKey]?.find((n) => n.id === p.node) ?? fail('没有这颗星');
    await delay(900);
    // 演示：按知识点套情境模板（每次随机一个场景）；接大模型后按孩子的年龄、兴趣、知识点现场生成
    const places = ['2049 年的火星基地', '深海研究站“蓝鲸号”', '正在穿越小行星带的飞船', '南极科考站'];
    const place = places[Math.floor(Math.random() * places.length)];
    const base = {
      title: p.title || `${node.name}情境挑战`,
      scene: `你在${place}。今天遇到了一个和“${node.name}”有关的难题：${node.desc}大家都在等一个办法。`,
      task: p.team ? '每人认领一个角色，把自己那部分想清楚写下来，最后一起交出团队方案。' : '用你现在知道的，设计一个解决办法。可以画下来、做出来，或者讲给学习助手听。',
      question: node.question,
    };
    if (!p.team) return base;
    return {
      ...base,
      roles: [
        { key: 'eng', icon: '🔧', name: '工程师', job: '提出具体怎么做' },
        { key: 'sci', icon: '🔬', name: '科学家', job: '说明为什么这样能行' },
        { key: 'skeptic', icon: '🤔', name: '质疑者', job: '找出方案可能出错的地方' },
        { key: 'cap', icon: '🧭', name: '队长', job: '把大家的想法整理成最终方案' },
      ],
    };
  },
  // 演示模式没有 WebSocket 服务端：前端自己记下进队伍和发出的话（接后端后由服务端记录）
  'GET lab/plaza': (p, { user }) => {
    const child = p.child_id ? childOr404(user, p.child_id) : null;
    const me = child ? child.nickname || child.name : '';
    const now = Date.now();
    const rooms = Object.entries(readMockPlaza())
      .map(([code, r]) => {
        const members = Object.values(r.members).filter((m) => now - m.seen < 10000);
        return { code, course: r.course, node: r.node, host: r.host, since: r.since, members: members.map((m) => ({ name: m.name, avatar: m.avatar })), full: members.length >= 4, mine: members.some((m) => m.name === me) };
      })
      .filter((r) => r.members.length)
      .sort((a, b) => b.since - a.since);
    return { rooms, max: 4 };
  },
  'POST lab/room/log': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const code = String(p.code ?? '').toUpperCase().slice(0, 8);
    let r = D.labRooms.find((x) => x.child_id === child.id && x.code === code);
    if (!r) D.labRooms.unshift((r = { child_id: child.id, code, at: now(), last_at: now(), messages: [] }));
    r.last_at = now();
    if (p.kind === 'chat' && p.text) r.messages.push({ name: child.nickname || child.name, avatar: child.avatar, text: String(p.text).slice(0, 200), flags: Array.isArray(p.flags) ? p.flags.map(String) : [], at: now() });
    return null;
  },
  'GET lab/star/report': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const g = gameOf(child.id);
    const events = D.labStarEvents
      .filter((e) => e.child_id === child.id)
      .map((e) => ({ ...e, name: GRAPHS[e.course as CourseKey]?.find((n) => n.id === e.node)?.name ?? e.node }));
    const rooms = D.labRooms
      .filter((r) => r.child_id === child.id)
      .map((r) => ({ code: r.code, at: r.at, last_at: r.last_at, messages: r.messages, mates: [...new Set(events.filter((e) => e.at >= r.at - 60).flatMap((e) => e.team))] }));
    return {
      courses: COURSES.map((c) => ({ key: c.key, name: c.name, icon: c.icon, color: c.color, lit: g.stars[c.key] ?? [], learned: g.learned[c.key] ?? [], total: GRAPHS[c.key].length })),
      events,
      rooms,
    };
  },
  'POST lab/game/save': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const cur = gameOf(child.id);
    if (p.rover) cur.rover = p.rover;
    if (p.trainbot) cur.trainbot = p.trainbot;
    if (p.library) cur.library = p.library;
    D.labGames[child.id] = cur;
    return null;
  },

  // ======== 探索工坊（没有日程、不打分：没有任何积分和成绩；每个挑战可以反复尝试）
  'GET lab/hall': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const mine = D.labAttempts.filter((x) => x.child_id === child.id);
    const list = D.labChallenges
      .filter((c) => c.status === 1)
      .sort((a, b) => a.sort - b.sort)
      .map((c) => {
        const own = mine.filter((x) => x.challenge_id === c.id);
        return { ...c, attempts: own.length, doing: own.some((x) => x.status === 'doing'), last_on: Math.max(0, ...own.map((x) => x.modified_on)), completed: own.some(attemptCompleted) };
      });
    return { list, stats: labStats(child.id) };
  },
  'GET lab/history': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    return D.labAttempts.filter((x) => x.child_id === child.id && x.challenge_id === Number(p.challenge_id)).sort((a, b) => b.no - a.no);
  },
  'POST lab/attempt/start': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const c = labChallengeOr404(p.challenge_id);
    const locked = labLockedReason(child.id, c.id);
    if (locked) fail(locked);
    const own = D.labAttempts.filter((x) => x.child_id === child.id && x.challenge_id === c.id);
    const doing = own.find((x) => x.status === 'doing');
    if (doing && !p.restart) return doing;
    // 重新开始：做到一半的那次不算数，直接放下
    if (doing) D.labAttempts.splice(D.labAttempts.indexOf(doing), 1);
    const a: LabAttempt = { id: nextId(D.labAttempts), child_id: child.id, challenge_id: c.id, kind: c.kind, no: own.filter((x) => x.status === 'done').length + 1, status: 'doing', created_on: now(), modified_on: now() };
    D.labAttempts.push(a);
    return a;
  },
  'POST lab/attempt/save': (p, { user }) => {
    const a = D.labAttempts.find((x) => x.id === Number(p.id)) ?? fail('记录不存在');
    childOr404(user, a.child_id);
    if (a.status === 'done') fail('这一次已经记下来了，想再试就开始新的一次');
    if (a.kind === 'sim') a.sim = p.sim;
    if (a.kind === 'make') a.make = p.make;
    if (a.kind === 'ask') a.ask = p.ask;
    a.status = p.status === 'done' ? 'done' : 'doing';
    a.modified_on = now();
    return a;
  },
  'POST lab/ask/reply': async (p, { user }) => {
    childOr404(user, p.child_id);
    const c = labChallengeOr404(p.challenge_id);
    if (!c.ask) fail('这个挑战不是大问题');
    await delay(600);
    return { reply: labAskReplyText(c, { side: String(p.side ?? ''), step: Number(p.step) || 0, text: String(p.text ?? '') }) };
  },
  'POST lab/photo': async (p, { user }) => {
    childOr404(user, p.child_id);
    if (!(p.file instanceof File) || !p.file.type.startsWith('image/')) return fail('请选一张照片');
    // 演示：照片只保存在当前页面，刷新后失效；后端应存到对象存储并返回地址
    return { url: URL.createObjectURL(p.file) };
  },
  'GET lab/attempts': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    const list = D.labAttempts
      .filter((x) => x.child_id === child.id && (!has(p.kind) || x.kind === p.kind))
      .sort((a, b) => b.modified_on - a.modified_on || b.no - a.no)
      .map((x) => ({ ...x, challenge: D.labChallenges.find((c) => c.id === x.challenge_id)! }));
    return { ...page(list, p), stats: labStats(child.id) };
  },

  // ======== 错题本
  'GET wrong/list': (p, { user }) => {
    childOr404(user, p.child_id);
    const all = D.wrongs
      .filter((w) => w.child_id === Number(p.child_id))
      .map((w) => {
        const q = D.questions.find((x) => x.id === w.question_id);
        if (q?.video_id) {
          const v = D.videos.find((x) => x.id === q.video_id);
          return { ...w, question: q, task_title: v ? `🎬 ${v.title}` : '(已删除的视频)', subject: v?.subject ?? '' };
        }
        if (q?.lesson_id) {
          const lk = q.lesson_id;
          const l = lk > 0 ? D.courseLessons.find((x) => x.id === lk) : undefined;
          const u = D.courseUnits.find((x) => x.id === (l ? l.unit_id : -lk));
          const b = D.courseBooks.find((x) => x.id === u?.book_id);
          return { ...w, question: q, task_title: `📖 ${l ? [l.no, l.title].filter(Boolean).join(' ') : (u?.title ?? '课本')} · 课本练习`, subject: b?.subject ?? '' };
        }
        const t = q ? D.tasks.find((x) => x.id === q.task_id) : undefined;
        return q ? { ...w, question: q, task_title: t?.title ?? '(已删除)', subject: t?.subject ?? '' } : null;
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
    const list = all
      .filter((w) => !has(p.status) || w.status === Number(p.status))
      .filter((w) => !has(p.subject) || w.subject === p.subject)
      .sort((a, b) => (p.order === 'review' ? b.wrong_count - a.wrong_count || a.last_wrong_on - b.last_wrong_on : b.last_wrong_on - a.last_wrong_on));
    return { ...page(list, p), stats: { pending: all.filter((w) => w.status === 0).length, mastered: all.filter((w) => w.status === 1).length } };
  },
  'POST wrong/review': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    let mastered = 0;
    for (const r of p.results) {
      const w = D.wrongs.find((x) => x.id === r.id && x.child_id === child.id);
      if (!w) continue;
      if (r.correct) {
        Object.assign(w, { status: 1, mastered_on: now() });
        mastered++;
      } else Object.assign(w, { wrong_count: w.wrong_count + 1, last_answer: r.answer, last_wrong_on: now() });
    }
    child.points += mastered * 2;
    autoAward(child.id);
    return { mastered, points: mastered * 2 };
  },
  'POST wrong/remove': (p) => {
    p.ids.forEach((id: number) => D.wrongs.splice(D.wrongs.findIndex((w) => w.id === id), 1));
    return null;
  },

  // ======== 勋章
  'GET badge/list': (p) => page(D.badges.map((b) => ({ ...b, awarded_count: D.childBadges.filter((x) => x.badge_id === b.id).length })), p),
  'POST badge/add': (p) => D.badges.push({ ...p, id: nextId(D.badges), created_on: now() }) && null,
  'POST badge/edit': (p) => Object.assign(D.badges.find((b) => b.id === p.id)!, p) && null,
  'POST badge/remove': (p) => {
    p.ids.forEach((id: number) => D.badges.splice(D.badges.findIndex((b) => b.id === id), 1));
    return null;
  },
  'POST badge/award': (p, { user }) => {
    const b = D.badges.find((x) => x.id === p.badge_id)!;
    let awarded = 0;
    for (const cid of p.child_ids) {
      childOr404(user, cid);
      if (D.childBadges.some((x) => x.child_id === cid && x.badge_id === b.id)) continue;
      D.childBadges.push({ id: nextId(D.childBadges), badge_id: b.id, child_id: cid, reason: p.reason, awarded_on: now() });
      D.children.find((c) => c.id === cid)!.points += b.points;
      awarded++;
    }
    return { awarded };
  },
  'GET badge/child': (p, { user }) => {
    const c = childOr404(user, p.child_id);
    return {
      list: D.badges
        .filter((b) => b.status)
        .map((b) => {
          const e = D.childBadges.find((x) => x.child_id === c.id && x.badge_id === b.id);
          return { ...b, awarded_count: 0, earned_on: e?.awarded_on ?? 0, reason: e?.reason ?? '', current: badgeProgress(c.id, b) };
        }),
    };
  },

  // ======== 亲子反馈
  'GET feedback/daily': (p, { user }) => {
    const c = childOr404(user, p.child_id);
    const list = D.tasks.filter((t) => t.child_id === c.id && t.plan_date === p.date).sort((a, b) => (a.track === b.track ? a.sort - b.sort : a.track === 'main' ? -1 : 1));
    const cks = D.checkins.filter((k) => k.child_id === c.id && k.date === p.date);
    const cm = D.comments[`${c.id}_${p.date}`];
    return {
      date: p.date,
      child_id: c.id,
      done: list.filter((t) => t.status === 2).length,
      total: list.length,
      minutes: cks.reduce((s, k) => s + k.minutes, 0),
      points: cks.reduce((s, k) => s + k.points, 0),
      accuracy: accuracyOf(cks),
      wrong_added: D.wrongs.filter((w) => w.child_id === c.id && ymd(new Date(w.last_wrong_on * 1000)) === p.date).length,
      mood: cks.length ? cks.reduce((s, k) => s + k.mood, 0) / cks.length : 0,
      tasks: list.map(taskOut),
      stories: D.storyReads.filter((r) => r.child_id === c.id && ymd(new Date(r.created_on * 1000)) === p.date).map(storyReadOut),
      videos: D.videoWatches.filter((w) => w.child_id === c.id && w.date === p.date).map(videoWatchOut),
      checkins: cks.map((k) => ({ ...k, child_name: c.name, task_title: '', track: 'main', subject: '' })),
      comment: cm?.comment ?? '',
      liked: cm?.liked ?? false,
      parent_name: cm?.parent_name ?? '',
      commented_on: cm?.commented_on ?? 0,
    };
  },
  'POST feedback/comment': (p, { user }) => {
    D.comments[`${p.child_id}_${p.date}`] = { comment: p.comment, liked: p.liked, parent_name: user!.nickname, commented_on: now() };
    return null;
  },
  'GET feedback/weekly/list': (p, { user }) => {
    childOr404(user, p.child_id);
    return page(D.weeklies.filter((w) => w.child_id === Number(p.child_id)).sort((a, b) => b.week_start.localeCompare(a.week_start)), p);
  },
  'POST feedback/weekly/generate': async (p, { user }) => {
    const c = childOr404(user, p.child_id);
    await delay(1500);
    const end = addDays(p.week_start, 6);
    const list = D.tasks.filter((t) => t.child_id === c.id && t.plan_date >= p.week_start && t.plan_date <= end);
    const cks = D.checkins.filter((k) => k.child_id === c.id && k.date >= p.week_start && k.date <= end);
    const subjects = subjectStats(c.id, p.week_start, end);
    const best = [...subjects].sort((a, b) => b.done / (b.total || 1) - a.done / (a.total || 1))[0];
    const weak = [...subjects].sort((a, b) => a.done / (a.total || 1) - b.done / (b.total || 1))[0];
    const done = list.filter((t) => t.status === 2).length;
    const rate = list.length ? Math.round((done / list.length) * 100) : 0;
    const old = D.weeklies.find((w) => w.child_id === c.id && w.week_start === p.week_start);
    const report = {
      id: old?.id ?? nextId(D.weeklies),
      child_id: c.id,
      child_name: c.nickname || c.name,
      week_start: p.week_start,
      week_end: end,
      stats: {
        done,
        total: list.length,
        minutes: cks.reduce((s, k) => s + k.minutes, 0),
        streak: streakOf(c.id),
        points: cks.reduce((s, k) => s + k.points, 0),
        badges: D.childBadges.filter((b) => b.child_id === c.id && b.awarded_on >= parseYmd(p.week_start).getTime() / 1000).length,
        accuracy: accuracyOf(cks),
        wrong_pending: D.wrongs.filter((w) => w.child_id === c.id && w.status === 0).length,
      },
      subjects,
      summary: `本周${c.nickname}共完成 **${done}** 个任务，完成率 **${rate}%**。${best ? `其中${subjectMeta(best.subject).label}表现最稳定，` : ''}打卡时的心情以“开心”为主，说明任务难度比较合适。\n\n${weak && weak !== best ? `${subjectMeta(weak.subject).label}有几次没有按时完成，可能是任务安排在了比较累的晚上，建议调整到下午精力更好的时段。` : ''}`,
      highlights: [`完成率 ${rate}%，${rate >= 80 ? '非常棒！' : '继续加油！'}`, best ? `${subjectMeta(best.subject).emoji} ${subjectMeta(best.subject).label}完成 ${best.done}/${best.total}` : '按时完成了主线任务', cks.some((k) => k.note) ? `主动写下学习感受：“${cks.find((k) => k.note)!.note}”` : '每次打卡都认真记录了心情'],
      suggestions: [weak ? `${subjectMeta(weak.subject).label}的任务可以拆得更小，每次 10 分钟` : '保持现在的节奏', `结合 TA 喜欢的「${c.interests[0] ?? '兴趣'}」安排 1~2 个支线任务作为奖励`, '每天睡前花 3 分钟和孩子聊聊今天最有收获的一件事'],
      guidance: old?.guidance ?? '',
      status: 1,
      created_on: now(),
    };
    if (old) Object.assign(old, report);
    else D.weeklies.push(report);
    return report;
  },
  'POST feedback/weekly/guidance': (p) => Object.assign(D.weeklies.find((w) => w.id === p.id)!, { guidance: p.guidance, status: 2 }) && null,

  // ======== AI：模型
  'GET ai/model/list': () => ({ list: D.providers, vendors: D.vendors }),
  'POST ai/model/add': (p) => D.providers.push({ ...p, id: nextId(D.providers), api_key: '****' + String(p.api_key).slice(-3), is_default: 0, call_count: 0, fail_count: 0, last_used_on: 0, last_error: '', created_on: now() }) && null,
  'POST ai/model/edit': (p) => {
    const m = D.providers.find((x) => x.id === p.id)!;
    Object.assign(m, { ...p, api_key: p.api_key ? '****' + String(p.api_key).slice(-3) : m.api_key });
    return null;
  },
  'POST ai/model/remove': (p) => D.providers.splice(D.providers.findIndex((x) => x.id === p.id), 1) && null,
  'POST ai/model/default': (p) => D.providers.forEach((x) => (x.is_default = x.id === p.id ? 1 : 0)),
  // 演示模式不连厂商：返回推荐列表
  'POST ai/model/models': async (p) => {
    await delay(500);
    const v = D.vendors.find((x) => x.value === p.vendor);
    if (!v?.models?.length) fail('演示模式读不到这个厂商的模型列表，请手动填写');
    return v!.models!.map((m) => ({ value: m, label: m }));
  },
  'POST ai/model/test': async () => {
    await delay(800);
    return { reply: '你好！我是演示模式下的模型，连接正常 ✅', ms: 800 };
  },
  'GET ai/log/list': (p) => {
    const since = now() - (Number(p.days) || 1) * 86400;
    const list = D.logs.filter((l) => l.created_on >= since && (!has(p.scene) || l.scene === p.scene) && (!has(p.ok) || l.ok === Number(p.ok)));
    return { ...page(list, p), scenes: D.SCENES };
  },
  'GET ai/log/detail': (p) => ({ ...D.logs.find((l) => l.id === Number(p.id)), request: '[system] 你是「小智」……\n[user] 为什么天空是蓝色的？', response: '阳光其实藏着彩虹的七种颜色哦……' }),
  'GET ai/log/stats': (p) => {
    const since = now() - (Number(p.days) || 1) * 86400;
    const list = D.logs.filter((l) => l.created_on >= since);
    const sum = (ls: typeof list) => ({
      calls: ls.length,
      fails: ls.filter((l) => !l.ok).length,
      input_tokens: ls.reduce((s, l) => s + l.input_tokens, 0),
      output_tokens: ls.reduce((s, l) => s + l.output_tokens, 0),
      avg_ms: ls.length ? ls.reduce((s, l) => s + l.duration_ms, 0) / ls.length : 0,
    });
    return {
      total: sum(list),
      by_scene: D.SCENES.map((s) => ({ scene: s.value, scene_name: s.label, ...sum(list.filter((l) => l.scene === s.value)) })).filter((s) => s.calls),
      by_model: [],
    };
  },

  // ======== AI：学习助手
  'GET ai/tutor/config': (p, { user }) => {
    if (!Number(p.child_id)) return {};
    const c = childOr404(user, p.child_id);
    return D.tutorConfig[c.id] ?? {};
  },
  'GET ai/tutor/pet': (p, { user }) => {
    const c = childOr404(user, p.child_id);
    return D.tutorPets[c.id] ?? { state: null, updated: 0 };
  },
  'POST ai/tutor/pet/save': (p, { user }) => {
    const c = childOr404(user, p.child_id);
    const cur = D.tutorPets[c.id];
    if (cur && cur.updated > Number(p.updated)) return { applied: false, ...cur };
    D.tutorPets[c.id] = { state: p.state, updated: Number(p.updated) || Date.now() };
    return { applied: true, updated: D.tutorPets[c.id].updated };
  },
  'POST ai/tutor/save': (p, { user }) => {
    const c = childOr404(user, p.child_id);
    // 同时用到所有孩子：只改这个账号能看到的孩子
    const ids = p.all ? visibleChildren(user).map((x) => x.id) : [c.id];
    for (const id of ids) D.tutorConfig[id] = { ...p.config };
    return { count: ids.length };
  },
  'POST ai/tutor/chat': async (p, { user }) => {
    const c = childOr404(user, p.child_id);
    await delay(700 + Math.random() * 600);
    return tutorReply(p.text, c);
  },
  'POST ai/tutor/preview': async (p, { user }) => {
    await delay(900);
    const c = (p.child_id && visibleChildren(user).find((x) => x.id === Number(p.child_id))) || D.children[0];
    const system = String(p.config.system_prompt || '')
      .replace(/\{\{tutor_name\}\}/g, p.config.name)
      .replace(/\{\{child_name\}\}/g, c.nickname)
      .replace(/\{\{grade\}\}/g, `${c.grade}年级`)
      .replace(/\{\{interests\}\}/g, c.interests.join('、'))
      .replace(/\{\{max_chars\}\}/g, String(p.config.max_chars))
      .replace(/\{\{today_tasks\}\}/g, '朗读《荷花》第一段、认识几分之一');
    return { ...tutorReply(p.text, c), system, ms: 900 };
  },

  // ======== AI：助手
  'GET ai/assistant/chats': () => ({ list: assistantChats, models: D.providers.map((m) => ({ id: m.id, name: m.name, vendor: m.vendor, model: m.model, is_default: m.is_default })) }),
  'GET ai/assistant/tools': () => [
    { name: 'list_children', description: '查询孩子档案与成长数据', write: false, perms: 'family:child:list' },
    { name: 'list_tasks', description: '按孩子 / 周次查询任务', write: false, perms: 'task:main:list' },
    { name: 'add_tasks', description: '批量新增任务', write: true, perms: 'task:main:add' },
    { name: 'award_badge', description: '为孩子颁发勋章', write: true, perms: 'growth:badge:award' },
  ],
  'POST ai/assistant/create': (p) => {
    const chat = { id: nextId(assistantChats), title: '新对话', provider_id: p.provider_id, allow_write: 0, message_count: 0, created_on: now(), modified_on: now() };
    assistantChats.unshift(chat);
    assistantMsgs[chat.id] = [];
    return chat;
  },
  'POST ai/assistant/update': (p) => Object.assign(assistantChats.find((c) => c.id === p.id), p) && null,
  'POST ai/assistant/remove': (p) => assistantChats.splice(assistantChats.findIndex((c) => c.id === p.id), 1) && null,
  'GET ai/assistant/messages': (p) => ({ chat: assistantChats.find((c) => c.id === Number(p.id)), list: assistantMsgs[Number(p.id)] ?? [] }),
  'POST ai/assistant/send': (p) => {
    const chat = assistantChats.find((c) => c.id === p.id);
    if (chat.title === '新对话') chat.title = String(p.text).slice(0, 20);
    const msg = { id: Date.now(), role: 'user', text: p.text, thinking: '', model: '', usage: [0, 0], created_on: now(), tool_calls: [], results: [] };
    assistantMsgs[p.id].push(msg);
    return msg;
  },
  'POST ai/assistant/step': async (p) => {
    await delay(1000);
    const rows = D.children.map((c) => {
      const week = D.tasks.filter((t) => t.child_id === c.id && t.week_start === weekStart());
      return `| ${c.nickname} | ${week.filter((t) => t.status === 2).length}/${week.length} | ${streakOf(c.id)} 天 | ${c.points} |`;
    });
    const msg = {
      id: Date.now(),
      role: 'assistant',
      text: `（演示模式）本周概况：\n\n| 孩子 | 本周完成 | 连续打卡 | 积分 |\n| --- | --- | --- | --- |\n${rows.join('\n')}\n\n接入真实后端与模型后，我可以调用任务、勋章、周报等接口帮你完成操作。`,
      thinking: '',
      model: 'mock',
      usage: [320, 120],
      created_on: now(),
      tool_calls: [],
      results: [],
    };
    assistantMsgs[p.id].push(msg);
    return { messages: [msg], done: true };
  },
};

// ---------------------------------------------------------------- 适配器
const formParams = (form: FormData) => {
  const out: Record<string, FormDataEntryValue> = {};
  form.forEach((v, k) => (out[k] = v));
  return out;
};
export const mockAdapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
  const url = (config.url ?? '').replace(/^\/+/, '').split('?')[0];
  const method = (config.method ?? 'get').toUpperCase();
  const params: Params =
    method === 'GET'
      ? { ...(config.params ?? {}) }
      : config.data instanceof FormData
        ? formParams(config.data)
        : typeof config.data === 'string'
          ? JSON.parse(config.data || '{}')
          : (config.data ?? {});
  const respond = (body: unknown, status = 200) => ({ data: body, status, statusText: 'OK', headers: {}, config, request: {} });

  await restoreImported;
  await delay(120 + Math.random() * 180);
  const handler = routes[`${method} ${url}`];
  if (!handler) return respond({ code: 404, msg: `演示模式未实现接口：${method} ${url}` });

  const auth = String(config.headers?.Authorization ?? '');
  const user = D.users.find((u) => auth === `Bearer mock-${u.id}`) ?? null;
  if (!user && url !== 'auth/login') return respond({ code: 70001, msg: '登录已过期，请重新登录' }, 401);

  try {
    const data = await handler(params, { user });
    // 手动微调导入的教材后，同样存到本地
    if (method === 'POST' && /^course\/(unit|lesson|point|sort|book\/save)/.test(url)) persistImported();
    return respond({ code: 0, msg: 'ok', data: data ?? null });
  } catch (e) {
    if (e instanceof BizError) return respond({ code: e.code, msg: e.message });
    console.error('[mock]', method, url, e);
    return respond({ code: 500, msg: `演示接口出错：${(e as Error).message}` });
  }
};
