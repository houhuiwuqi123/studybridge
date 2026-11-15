/**
 * 前端演示模式：VITE_MOCK=true 时替换 axios 适配器，所有 /admin/* 接口由内存数据响应，
 * 无需启动后端即可体验全部页面。刷新页面数据重置。
 *
 * 演示账号：admin / admin123（超级管理员）、mama / 123456（家长）、xiaomi / 123456（孩子）
 */
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import * as D from './data';
import { addDays, parseYmd, starsOf, subjectMeta, weekStart, ymd } from '@/utils/study';
import { isObjective, judge } from '@/utils/practice';
import { hintFor, makeQuestions, nextQuestionId } from './questions';
import { discussReply, draftStory } from './stories';
import { makeVideoQuestions } from './videos';
import { orderedPoints, pointQuestions } from './course';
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
const bookItem = (b: (typeof D.courseBooks)[number]) => {
  const unitIds = D.courseUnits.filter((u) => u.book_id === b.id).map((u) => u.id);
  return { ...b, unit_count: unitIds.length, point_count: D.coursePoints.filter((x) => unitIds.includes(x.unit_id)).length };
};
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
/** 演示课文所有家庭可见；家长录入的课文只有这个孩子的家长可见 */
const textVisible = (t: EnText, childId: number) => {
  if (t.source === 'demo') return true;
  const child = D.children.find((c) => c.id === childId);
  const parentUserIds = D.parents.filter((x) => child?.parent_ids.includes(x.id)).map((x) => x.sys_user_id);
  return parentUserIds.includes(t.created_by) || D.users.some((u) => u.id === t.created_by && isSuper(u));
};
const textItem = (t: EnText) => {
  const { sentences, glossary, ...rest } = t;
  const u = D.courseUnits.find((x) => x.id === t.unit_id);
  return { ...rest, sentence_count: sentences.length, unit_title: u ? [u.no, u.title].filter(Boolean).join(' ') : '' };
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
    if (!book) return { book_id: 0, book_title: '', units: [] };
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
    return { book_id: book.id, book_title: book.title, units };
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
        const hit = lookup(D.dictionary, tk.key);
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
  'GET english/text/list': (p, { user }) => D.enTexts.filter((t) => t.unit_id === Number(p.unit_id) && (t.source === 'demo' || t.created_by === user!.id)),
  'POST english/text/save': (p, { user }) => {
    if (!p.sentences?.length) fail('课文至少要有一句');
    if (p.id) {
      const t = D.enTexts.find((x) => x.id === p.id) ?? fail('课文不存在');
      if (t.source === 'demo' && !isSuper(user)) fail('演示课文只有管理员能修改，可以新建一篇自己的');
      Object.assign(t, { title: p.title, intro: p.intro, sentences: p.sentences, glossary: p.glossary ?? {} });
      return { id: t.id };
    }
    const unit = D.courseUnits.find((u) => u.id === p.unit_id) ?? fail('单元不存在');
    const id = nextId(D.enTexts);
    D.enTexts.push({ id, book_id: unit.book_id, unit_id: unit.id, title: p.title, intro: p.intro ?? '', sentences: p.sentences, glossary: p.glossary ?? {}, source: isSuper(user) ? 'demo' : 'family', created_by: user!.id, created_on: now() });
    return { id };
  },
  'POST english/text/remove': (p, { user }) => {
    const t = D.enTexts.find((x) => x.id === p.id) ?? fail('课文不存在');
    if (t.created_by !== user!.id && !isSuper(user)) fail('只能删除自己录入的课文');
    D.enTexts.splice(D.enTexts.indexOf(t), 1);
    return null;
  },
  'POST english/text/annotate': async (p) => {
    await delay(900);
    return { sentences: splitSentences(String(p.raw ?? '')) };
  },

  // ======== 课程库
  'GET course/book/list': (p) =>
    D.courseBooks
      .filter((b) => !has(p.subject) || b.subject === p.subject)
      .filter((b) => !has(p.grade) || b.grade === Number(p.grade))
      .filter((b) => !has(p.term) || b.term === Number(p.term))
      .sort((a, b) => a.grade - b.grade || a.term - b.term || a.sort - b.sort)
      .map(bookItem),
  'GET course/book/detail': (p) => {
    const b = D.courseBooks.find((x) => x.id === Number(p.id)) ?? fail('教材不存在');
    const units = D.courseUnits
      .filter((u) => u.book_id === b.id)
      .sort((x, y) => x.sort - y.sort)
      .map((u) => ({
        ...u,
        lessons: D.courseLessons.filter((l) => l.unit_id === u.id).sort((x, y) => x.sort - y.sort),
        points: orderedPoints(b.id).filter((pt) => pt.unit_id === u.id),
      }));
    return { ...b, units };
  },
  'POST course/book/save': (p) => {
    if (p.id) {
      Object.assign(D.courseBooks.find((b) => b.id === p.id) ?? fail('教材不存在'), p);
      return { id: p.id };
    }
    const id = nextId(D.courseBooks);
    D.courseBooks.push({ ...p, id, sort: D.courseBooks.length, created_on: now() });
    return { id };
  },
  'POST course/book/remove': (p) => {
    if (D.courseUnits.some((u) => u.book_id === p.id)) fail('请先删除这本教材里的单元');
    D.courseBooks.splice(D.courseBooks.findIndex((b) => b.id === p.id), 1);
    return null;
  },
  'POST course/unit/save': (p) => {
    if (p.id) {
      Object.assign(D.courseUnits.find((u) => u.id === p.id) ?? fail('单元不存在'), p);
      return { id: p.id };
    }
    const id = nextId(D.courseUnits);
    D.courseUnits.push({ ...p, id, sort: D.courseUnits.filter((u) => u.book_id === p.book_id).length });
    return { id };
  },
  'POST course/unit/remove': (p) => {
    if (D.courseLessons.some((l) => l.unit_id === p.id) || D.coursePoints.some((x) => x.unit_id === p.id)) fail('请先删除单元里的课和知识点');
    D.courseUnits.splice(D.courseUnits.findIndex((u) => u.id === p.id), 1);
    return null;
  },
  'POST course/lesson/save': (p) => {
    if (p.id) {
      Object.assign(D.courseLessons.find((l) => l.id === p.id) ?? fail('课不存在'), p);
      return { id: p.id };
    }
    const id = nextId(D.courseLessons);
    D.courseLessons.push({ ...p, id, sort: D.courseLessons.filter((l) => l.unit_id === p.unit_id).length });
    return { id };
  },
  'POST course/lesson/remove': (p) => {
    if (D.coursePoints.some((x) => x.lesson_id === p.id)) fail('请先删除这一课的知识点');
    D.courseLessons.splice(D.courseLessons.findIndex((l) => l.id === p.id), 1);
    return null;
  },
  'POST course/point/save': (p) => {
    if (p.id) {
      Object.assign(D.coursePoints.find((x) => x.id === p.id) ?? fail('知识点不存在'), p);
      return { id: p.id };
    }
    const id = nextId(D.coursePoints);
    D.coursePoints.push({ ...p, id, sort: D.coursePoints.filter((x) => x.unit_id === p.unit_id && x.lesson_id === p.lesson_id).length + 100 });
    return { id };
  },
  'POST course/point/remove': (p) => {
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
  'GET course/progress': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    return orderedPoints(Number(p.book_id)).map((pt) => pointProgress(child.id, pt.id));
  },
  'GET course/child/books': (p, { user }) => {
    const child = childOr404(user, p.child_id);
    return D.courseBooks
      .filter((b) => b.status === 1 && b.grade === child.grade)
      .sort((a, b) => a.term - b.term || a.sort - b.sort)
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

  // ======== AI：导师
  'GET ai/tutor/config': () => D.tutorConfig,
  'POST ai/tutor/save': (p) => Object.assign(D.tutorConfig, p) && null,
  'POST ai/tutor/chat': async (p, { user }) => {
    const c = childOr404(user, p.child_id);
    await delay(700 + Math.random() * 600);
    return tutorReply(p.text, c);
  },
  'POST ai/tutor/preview': async (p) => {
    await delay(900);
    const c = D.children[0];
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

  await delay(120 + Math.random() * 180);
  const handler = routes[`${method} ${url}`];
  if (!handler) return respond({ code: 404, msg: `演示模式未实现接口：${method} ${url}` });

  const auth = String(config.headers?.Authorization ?? '');
  const user = D.users.find((u) => auth === `Bearer mock-${u.id}`) ?? null;
  if (!user && url !== 'auth/login') return respond({ code: 70001, msg: '登录已过期，请重新登录' }, 401);

  try {
    const data = await handler(params, { user });
    return respond({ code: 0, msg: 'ok', data: data ?? null });
  } catch (e) {
    if (e instanceof BizError) return respond({ code: e.code, msg: e.message });
    console.error('[mock]', method, url, e);
    return respond({ code: 500, msg: `演示接口出错：${(e as Error).message}` });
  }
};
