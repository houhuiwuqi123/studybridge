/**
 * 演示数据（VITE_MOCK=true 时使用）。菜单与角色也是后端 sys_menu / sys_role 初始数据的参考
 */
import { addDays, parseYmd, weekStart, ymd } from '@/utils/study';
import type { Question } from '@/api/practice';
import { makeQuestions, nextQuestionId } from './questions';
export { stories, storyReads } from './stories';
export { labChallenges, labAttempts } from './lab';
export { historyEvents } from './history';
export { videos, videoSettings, videoWatches } from './videos';
import { videoQuestionSeeds } from './videos';
export { courseBooks, courseUnits, courseLessons, coursePoints } from './course';
export { dictionary, enSeries, wordBase, wordLists } from './english';
import { buildTexts, libraryTexts, seedWords } from './english';
import { courseUnits as CU } from './course';
import { courseBooks, courseLessons, coursePoints, orderedPoints, pointQuestions } from './course';
const pointQuestionsOf = (pointId: number, subject: string) => {
  const p = coursePoints.find((x) => x.id === pointId);
  return p ? pointQuestions(p, subject) : [];
};

const now = () => Math.floor(Date.now() / 1000);
const T0 = now() - 86400 * 30;

// ---------------------------------------------------------------- 菜单（RBAC）
export interface MockMenu {
  id: number;
  parent_id: number;
  name: string;
  type: 'M' | 'C' | 'F';
  path: string;
  component: string;
  perms: string;
  icon: string;
  sort: number;
  visible: number;
  status: number;
  created_on: number;
}

let sort = 0;
const m = (id: number, parent_id: number, type: MockMenu['type'], name: string, path = '', component = '', perms = '', icon = ''): MockMenu => ({
  id,
  parent_id,
  name,
  type,
  path,
  component,
  perms,
  icon,
  sort: ++sort,
  visible: 1,
  status: 1,
  created_on: T0,
});

export const menus: MockMenu[] = [
  m(1, 0, 'C', '学习空间', 'study/space', 'study/space/index', 'study:space:view', 'rocket'),
  // 星辰学院（AD ASTRA）：四门核心课程（人工智能与编程 / 应用科学与工程 / 机器人与设计 / 伦理与哲学），游戏沙盒、实时协同；没有年级、不打分
  m(9, 0, 'C', '星辰学院', 'lab/hall', 'lab/hall/index', 'lab:hall:view', 'rocket'),
  // 分组菜单：子页面用绝对路径，保留原来的地址
  m(7, 0, 'M', '课本同步', 'sync', '', '', 'book'),
  m(4, 7, 'C', '我的课本', '/course/book', 'course/book/index', 'course:book:view', 'school'),
  m(401, 4, 'F', '上传电子课本', '', '', 'course:text:edit'),
  m(5, 7, 'C', '英语精读', '/english/read', 'english/read/index', 'english:read:view', 'document-text'),
  m(6, 7, 'C', '我的单词', '/english/words', 'english/words/index', 'english:words:view', 'star'),
  m(8, 0, 'M', '课外拓展', 'explore', '', '', 'sparkles'),
  m(2, 8, 'C', '故事馆', '/story/hall', 'story/hall/index', 'story:hall:view', 'library'),
  m(3, 8, 'C', '视频库', '/video/hall', 'video/hall/index', 'video:hall:view', 'film'),
  m(10, 0, 'M', '任务中心', 'task', '', '', 'list'),
  m(11, 10, 'C', '主线任务', 'main', 'task/main/index', 'task:main:list', 'school'),
  m(111, 11, 'F', '新增', '', '', 'task:main:add'),
  m(112, 11, 'F', '修改', '', '', 'task:main:edit'),
  m(113, 11, 'F', '删除', '', '', 'task:main:remove'),
  m(114, 11, 'F', 'AI 拆解大纲', '', '', 'task:main:split'),
  m(12, 10, 'C', '支线任务', 'side', 'task/side/index', 'task:side:list', 'gift'),
  m(121, 12, 'F', '新增', '', '', 'task:side:add'),
  m(122, 12, 'F', '修改 / 盲盒管理', '', '', 'task:side:edit'),
  m(123, 12, 'F', '删除', '', '', 'task:side:remove'),
  m(124, 12, 'F', '愿望审核', '', '', 'task:wish:audit'),
  m(17, 10, 'C', '自动排课', 'plan', 'task/plan/index', 'course:plan:view', 'calendar'),
  m(171, 17, 'F', '确认排课', '', '', 'course:plan:apply'),
  // 内容管理：孩子端各栏目的内容维护（子菜单用绝对路径，保留原来的地址）
  m(18, 0, 'M', '内容管理', 'content', '', '', 'folder'),
  m(15, 18, 'C', '课程库', '/task/course', 'task/course/index', 'course:manage:list', 'library'),
  m(151, 15, 'F', '编辑教材内容', '', '', 'course:manage:edit'),
  m(152, 15, 'F', '导入教材', '', '', 'course:manage:import'),
  m(16, 18, 'C', '英语读物', '/task/entext', 'task/entext/index', 'english:text:list', 'document-text'),
  m(161, 16, 'F', '导入读物', '', '', 'english:text:edit'),
  m(13, 18, 'C', '故事管理', '/task/story', 'task/story/index', 'story:manage:list', 'book'),
  m(131, 13, 'F', '新增', '', '', 'story:manage:add'),
  m(132, 13, 'F', '修改', '', '', 'story:manage:edit'),
  m(133, 13, 'F', '删除', '', '', 'story:manage:remove'),
  m(14, 18, 'C', '视频管理', '/task/video', 'task/video/index', 'video:manage:list', 'film'),
  m(141, 14, 'F', '新增', '', '', 'video:manage:add'),
  m(142, 14, 'F', '修改', '', '', 'video:manage:edit'),
  m(143, 14, 'F', '删除', '', '', 'video:manage:remove'),
  m(144, 14, 'F', '观看设置', '', '', 'video:setting:edit'),
  m(20, 0, 'M', '成长记录', 'growth', '', '', 'trophy'),
  m(21, 20, 'C', '打卡记录', 'checkin', 'growth/checkin/index', 'growth:checkin:list', 'calendar'),
  m(24, 20, 'C', '学习足迹', 'footprint', 'growth/footprint/index', 'growth:footprint:list', 'pulse'),
  m(22, 20, 'C', '勋章墙', 'badge', 'growth/badge/index', 'growth:badge:list', 'ribbon'),
  m(221, 22, 'F', '勋章管理', '', '', 'growth:badge:edit'),
  m(222, 22, 'F', '颁发勋章', '', '', 'growth:badge:award'),
  m(23, 20, 'C', '错题本', 'wrong', 'growth/wrong/index', 'growth:wrong:list', 'book'),
  m(231, 23, 'F', '移除错题', '', '', 'growth:wrong:remove'),
  m(30, 0, 'M', '亲子反馈', 'feedback', '', '', 'heart'),
  m(31, 30, 'C', '每日反馈', 'daily', 'feedback/daily/index', 'feedback:daily:list', 'chatbubbles'),
  m(311, 31, 'F', '写反馈', '', '', 'feedback:daily:comment'),
  m(32, 30, 'C', '学习周报', 'weekly', 'feedback/weekly/index', 'feedback:weekly:list', 'newspaper'),
  m(321, 32, 'F', '生成周报', '', '', 'feedback:weekly:generate'),
  m(40, 0, 'M', '家庭设置', 'family', '', '', 'people'),
  m(41, 40, 'C', '孩子档案', 'child', 'family/child/index', 'family:child:list', 'happy'),
  m(411, 41, 'F', '新增', '', '', 'family:child:add'),
  m(412, 41, 'F', '修改', '', '', 'family:child:edit'),
  m(413, 41, 'F', '删除', '', '', 'family:child:remove'),
  // 学习助手设置：地址仍是 /ai/tutor
  m(51, 40, 'C', '学习助手', '/ai/tutor', 'ai/tutor/index', 'ai:tutor:config', 'happy'),
  m(511, 51, 'F', '保存设置', '', '', 'ai:tutor:edit'),
  m(512, 51, 'F', '与学习助手对话', '', '', 'ai:tutor:chat'),
  m(42, 40, 'C', '家长账户', 'parent', 'family/parent/index', 'family:parent:list', 'people-circle'),
  m(421, 42, 'F', '管理', '', '', 'family:parent:edit'),
  m(50, 0, 'M', 'AI 中心', 'ai', '', '', 'sparkles'),
  m(52, 50, 'C', 'AI 助手', 'assistant', 'ai/assistant/index', 'ai:assistant:use', 'assistant'),
  m(53, 50, 'C', '模型管理', 'model', 'ai/model/index', 'ai:model:list', 'chip'),
  m(531, 53, 'F', '管理', '', '', 'ai:model:edit'),
  m(54, 50, 'C', '调用日志', 'log', 'ai/log/index', 'ai:log:list', 'document-text'),
  m(90, 0, 'M', '系统管理', 'system', '', '', 'settings'),
  m(91, 90, 'C', '用户管理', 'user', 'system/user/index', 'system:user:list', 'person'),
  m(911, 91, 'F', '新增', '', '', 'system:user:add'),
  m(912, 91, 'F', '修改', '', '', 'system:user:edit'),
  m(913, 91, 'F', '删除', '', '', 'system:user:remove'),
  m(914, 91, 'F', '重置密码', '', '', 'system:user:resetPwd'),
  m(92, 90, 'C', '角色管理', 'role', 'system/role/index', 'system:role:list', 'shield'),
  m(921, 92, 'F', '新增', '', '', 'system:role:add'),
  m(922, 92, 'F', '修改', '', '', 'system:role:edit'),
  m(923, 92, 'F', '删除', '', '', 'system:role:remove'),
  m(93, 90, 'C', '菜单管理', 'menu', 'system/menu/index', 'system:menu:list', 'menu'),
  m(931, 93, 'F', '新增', '', '', 'system:menu:add'),
  m(932, 93, 'F', '修改', '', '', 'system:menu:edit'),
  m(933, 93, 'F', '删除', '', '', 'system:menu:remove'),
  m(94, 90, 'C', '部门管理', 'dept', 'system/dept/index', 'system:dept:list', 'git-network'),
  m(941, 94, 'F', '新增', '', '', 'system:dept:add'),
  m(942, 94, 'F', '修改', '', '', 'system:dept:edit'),
  m(943, 94, 'F', '删除', '', '', 'system:dept:remove'),
  m(95, 90, 'C', '服务监控', 'monitor', 'system/monitor/index', 'system:monitor:view', 'pulse'),
];

/**
 * 孩子用的页面已经搬到孩子端（web/，地址相同），后台侧边栏不再显示（visible=0，路由和权限照旧，直接打开地址还能用）：
 * 学习空间、星辰学院、英语精读、我的单词、故事馆、视频库（课外拓展整个目录）。我的课本留着：家长在那里上传、对齐电子课本。
 * 老库由后端启动时的一次性升级处理（backend/internal/cmd/bootstrap.go 的 upgrades，只做一次，之后管理员改回来不会被覆盖）
 */
export const KID_MOVED_MENUS = [1, 9, 5, 6, 8, 2, 3];
for (const x of menus) if (KID_MOVED_MENUS.includes(x.id)) x.visible = 0;

const ids = (from: number[], ...extra: number[]) => menus.filter((x) => from.some((f) => x.id === f || x.parent_id === f || menus.find((p) => p.id === x.parent_id)?.parent_id === f)).map((x) => x.id).concat(extra);

export const roles = [
  { id: 1, name: '超级管理员', role_key: 'admin', sort: 1, data_scope: 1, status: 1, remark: '拥有全部权限', created_on: T0, menu_ids: menus.map((x) => x.id) },
  {
    id: 2,
    name: '家长',
    role_key: 'parent',
    sort: 2,
    data_scope: 4,
    status: 1,
    remark: '管理自己孩子的任务、反馈与勋章',
    created_on: T0,
    menu_ids: ids([1, 9, 7, 8, 10, 18, 20, 30], 40, 41, 51, 511, 512).filter((id) => id !== 151),
  },
  { id: 3, name: '孩子', role_key: 'child', sort: 3, data_scope: 4, status: 1, remark: '儿童模式：学习空间、探索工坊、英语精读、我的单词、我的课本、故事馆、视频库、勋章墙、错题本、学习助手', created_on: T0, menu_ids: [1, 9, 7, 4, 5, 6, 8, 2, 3, 20, 22, 23, 512] },
];

export const depts = [
  { id: 1, parent_id: 0, name: 'Study Bridges', sort: 0, leader: '管理员', phone: '', email: '', status: 1, created_on: T0 },
  { id: 2, parent_id: 1, name: '家庭用户', sort: 1, leader: '', phone: '', email: '', status: 1, created_on: T0 },
  { id: 3, parent_id: 1, name: '教研组', sort: 2, leader: '', phone: '', email: '', status: 1, created_on: T0 },
];

export const users = [
  { id: 1, dept_id: 1, username: 'admin', password: 'admin123', nickname: '管理员', email: '', phone: '', avatar: '', status: 1, remark: '', login_ip: '127.0.0.1', login_on: now() - 3600, created_on: T0, role_ids: [1] },
  { id: 2, dept_id: 2, username: 'mama', password: '123456', nickname: '小米妈妈', email: '', phone: '13800000001', avatar: '', status: 1, remark: '', login_ip: '', login_on: now() - 7200, created_on: T0, role_ids: [2] },
  { id: 3, dept_id: 2, username: 'xiaomi', password: '123456', nickname: '小米', email: '', phone: '', avatar: '', status: 1, remark: '', login_ip: '', login_on: now() - 9000, created_on: T0, role_ids: [3] },
];

// ---------------------------------------------------------------- 家庭
export const children = [
  { id: 1, name: '王小米', nickname: '小米', avatar: '🐯', gender: 2, grade: 3, school: '实验小学', birthday: '2017-05-12', interests: ['恐龙', '画画', '人工智能'], parent_ids: [1, 2], sys_user_id: 3, status: 1, points: 386, streak: 6, max_streak: 12, created_on: T0 },
  { id: 2, name: '王小豆', nickname: '豆豆', avatar: '🐼', gender: 1, grade: 5, school: '实验小学', birthday: '2015-09-03', interests: ['编程', '太空', '足球'], parent_ids: [1], sys_user_id: 0, status: 1, points: 520, streak: 3, max_streak: 21, created_on: T0 },
];
export const parents = [
  { id: 1, name: '李红', relation: '妈妈', phone: '13800000001', sys_user_id: 2, remind_at: '20:30', status: 1, created_on: T0 },
  { id: 2, name: '王强', relation: '爸爸', phone: '13800000002', sys_user_id: 0, remind_at: '', status: 1, created_on: T0 },
];
/** sys_user → 家庭成员 */
export const members: Record<number, { id: number; role: 'child' | 'parent' }> = { 2: { id: 1, role: 'parent' }, 3: { id: 1, role: 'child' } };

// ---------------------------------------------------------------- 任务
const MAIN_POOL: Record<string, [string, string][]> = {
  chinese: [
    ['朗读《荷花》第一段', '读 3 遍，注意停顿和语气，圈出 2 个喜欢的词语'],
    ['认读本课 8 个生字', '组词并各造一个句子'],
    ['仿写比喻句', '用“像……”写 2 个句子，描写身边的事物'],
    ['古诗《望天门山》背诵', '先理解意思，再分句背诵'],
  ],
  math: [
    ['认识几分之一', '用折纸的方法找到 1/2、1/4，并画出来'],
    ['比较几分之一的大小', '完成课本第 92 页做一做'],
    ['同分母分数加法', '完成 6 道练习题，说说计算方法'],
    ['两位数乘两位数口算', '10 道口算，限时 5 分钟'],
  ],
  english: [
    ['Unit 5 单词跟读', 'animal 类 8 个单词，跟读 3 遍并默写'],
    ['句型 What’s this? 练习', '用家里的 5 样东西和家长问答'],
    ['听力小练习', '听录音完成 Let’s check'],
  ],
};

export interface MockTask {
  id: number;
  child_id: number;
  track: 'main' | 'side';
  subject: string;
  title: string;
  content: string;
  minutes: number;
  weight: number;
  points: number;
  week_start: string;
  plan_date: string;
  source: 'manual' | 'outline' | 'blindbox' | 'wish' | 'course';
  point_id?: number;
  status: 0 | 1 | 2 | 3;
  sort: number;
  done_on: number;
  created_on: number;
}
export interface MockCheckin {
  id: number;
  child_id: number;
  task_id: number;
  date: string;
  minutes: number;
  mood: number;
  note: string;
  points: number;
  score: number | null;
  correct: number;
  total: number;
  created_on: number;
}
export interface MockWrong {
  id: number;
  child_id: number;
  question_id: number;
  last_answer: string;
  wrong_count: number;
  status: 0 | 1;
  last_wrong_on: number;
  mastered_on: number;
}

export const tasks: MockTask[] = [];
export const checkins: MockCheckin[] = [];
export const questions: Question[] = [];
export const wrongs: MockWrong[] = [];

const NOTES = ['', '', '有点难，但是我做出来了！', '今天学得很开心', '', '妈妈陪我一起做的', ''];
(() => {
  const today = ymd();
  let id = 0;
  let cid = 0;
  for (const child of children) {
    for (let back = 20; back >= -3; back--) {
      const date = addDays(today, -back);
      const dow = parseYmd(date).getDay();
      const subjects = dow === 0 || dow === 6 ? ['math', 'english'] : ['chinese', 'math', 'english'];
      const list: MockTask[] = [];
      subjects.forEach((s, i) => {
        const pool = MAIN_POOL[s];
        const [title, content] = pool[(back + 20 + i + child.id) % pool.length];
        list.push({ id: ++id, child_id: child.id, track: 'main', subject: s, title, content, minutes: 10 + ((back + i) % 2) * 5, weight: 3 + (i % 2), points: 5, week_start: weekStart(date), plan_date: date, source: 'outline', status: 0, sort: i, done_on: 0, created_on: T0 });
      });
      if (back % 2 === 0) {
        list.push({ id: ++id, child_id: child.id, track: 'side', subject: child.id === 1 ? 'art' : 'ai', title: child.id === 1 ? '画一张恐龙图鉴' : '用积木编程让小车走迷宫', content: '完成后拍照给爸爸妈妈看', minutes: 30, weight: 2, points: 8, week_start: weekStart(date), plan_date: date, source: 'blindbox', status: 0, sort: 9, done_on: 0, created_on: T0 });
      }
      for (const t of list) {
        // 过去的任务大多已完成；今天完成一部分
        const done = back > 0 ? (back * 7 + t.id) % 6 !== 0 : back === 0 && t.sort === 0 && subjects.length > 2;
        if (done) {
          t.status = 2;
          const ts = Math.floor(new Date(`${date}T19:${String(10 + (t.id % 40)).padStart(2, '0')}:00`).getTime() / 1000);
          t.done_on = ts;
          checkins.push({ id: ++cid, child_id: child.id, task_id: t.id, date, minutes: t.minutes + ((t.id % 3) - 1) * 2, mood: 3 + (t.id % 3), note: NOTES[t.id % NOTES.length], points: t.points, score: null, correct: 0, total: 0, created_on: ts });
        }
      }
      tasks.push(...list);
    }
  }
})();

// 三年级的小米：主线任务换成课程库里按顺序排好的知识点（演示“已学到哪里”）
(() => {
  const grade3 = children.find((c) => c.grade === 3);
  if (!grade3) return;
  for (const book of courseBooks.filter((b) => b.grade === 3)) {
    const points = orderedPoints(book.id);
    const list = tasks.filter((t) => t.child_id === grade3.id && t.track === 'main' && t.subject === book.subject).sort((a, b) => (a.plan_date < b.plan_date ? -1 : a.plan_date > b.plan_date ? 1 : a.sort - b.sort));
    // 演示：大约学到全书的 40%（之前的任务保持原样，当作开始用课程库之前的安排）
    const recent = list.slice(-Math.ceil(points.length * 0.4));
    recent.forEach((t, i) => {
      const p = points[i];
      if (!p) return;
      const lesson = courseLessons.find((l) => l.id === p.lesson_id);
      Object.assign(t, { point_id: p.id, title: p.title, content: p.detail + (lesson ? `（${lesson.title}）` : ''), minutes: p.minutes, weight: p.level === 2 ? 4 : 3, source: 'course' });
    });
  }
})();

// 最近一周起的主线任务配上练习题；已完成的补上练习成绩与错题
(() => {
  const from = addDays(ymd(), -6);
  for (const t of tasks.filter((x) => x.track === 'main' && x.plan_date >= from)) {
    const fromPoint = t.point_id ? pointQuestionsOf(t.point_id, t.subject) : null;
    if (fromPoint && !fromPoint.length) continue;
    const qs = (fromPoint ?? makeQuestions(t.subject, t.id, 4)).map((q) => ({ ...q, id: nextQuestionId(), task_id: t.id }));
    questions.push(...qs);
    const ck = checkins.find((c) => c.task_id === t.id);
    if (!ck) continue;
    let correct = 0;
    let sum = 0;
    qs.forEach((q, i) => {
      const ok = (t.id + i) % 5 !== 0;
      if (ok) {
        correct++;
        sum += q.type === 'read' || q.type === 'recite' ? 85 : 100;
      } else {
        wrongs.push({
          id: wrongs.length + 1,
          child_id: t.child_id,
          question_id: q.id,
          last_answer: q.type === 'choice' || q.type === 'listen' ? String((Number(q.answer[0]) + 1) % q.options.length) : q.type === 'match' ? 'mistakes:4' : q.type === 'order' ? [...(q.options.length ? q.options : q.answer[0].split(' '))].reverse().join(q.lang === 'en-US' ? ' ' : '') : q.type === 'judge' ? (q.answer[0] === '1' ? '0' : '1') : q.type === 'word' ? 'unknown' : q.type === 'fill' ? '5' : q.type === 'dictation' ? (q.lang === 'en-US' ? q.stem.slice(0, -1) : q.stem.slice(0, 1)) : '',
          wrong_count: 1 + (t.id % 2),
          status: t.id % 7 === 0 ? 1 : 0,
          last_wrong_on: ck.created_on,
          mastered_on: t.id % 7 === 0 ? ck.created_on + 86400 : 0,
        });
      }
    });
    Object.assign(ck, { score: Math.round(sum / qs.length), correct, total: qs.length });
  }
})();

// 视频的练习题
questions.push(...videoQuestionSeeds());

export const boxes = [
  { id: 1, category: 'history', title: '给恐龙排个“年代表”', content: '查一查三叠纪、侏罗纪、白垩纪分别有哪些恐龙，画一条时间轴', minutes: 30, difficulty: 2, points: 10, grade_min: 2, grade_max: 6, status: 1, draw_count: 4, created_on: T0 },
  { id: 2, category: 'ai', title: '教电脑认水果', content: '用 Teachable Machine 拍 3 种水果的照片，训练一个识别模型', minutes: 40, difficulty: 3, points: 15, grade_min: 4, grade_max: 9, status: 1, draw_count: 2, created_on: T0 },
  { id: 3, category: 'art', title: '树叶拼贴画', content: '捡 10 片不同形状的树叶，拼出一只小动物', minutes: 30, difficulty: 1, points: 8, grade_min: 1, grade_max: 4, status: 1, draw_count: 6, created_on: T0 },
  { id: 4, category: 'science', title: '会跳舞的盐', content: '在保鲜膜上撒盐，靠近敲锅，观察声音让盐粒跳动', minutes: 20, difficulty: 1, points: 8, grade_min: 1, grade_max: 6, status: 1, draw_count: 3, created_on: T0 },
  { id: 5, category: 'history', title: '我是小小兵马俑讲解员', content: '读一篇兵马俑的故事，用 1 分钟给家人讲解', minutes: 25, difficulty: 2, points: 10, grade_min: 2, grade_max: 6, status: 1, draw_count: 1, created_on: T0 },
  { id: 6, category: 'music', title: '用水杯做音阶', content: '8 个杯子装不同高度的水，敲出 do re mi', minutes: 25, difficulty: 1, points: 8, grade_min: 1, grade_max: 6, status: 1, draw_count: 2, created_on: T0 },
  { id: 7, category: 'ai', title: '和 学习助手玩 20 个问题', content: '心里想一个动物，让学习助手只能问是 / 不是来猜', minutes: 15, difficulty: 1, points: 6, grade_min: 1, grade_max: 9, status: 1, draw_count: 5, created_on: T0 },
];

export const wishes = [
  { id: 1, child_id: 1, category: 'science', title: '想养一盆多肉植物', reason: '想观察它每天长多少', status: 0, points: 0, reply: '', task_id: 0, created_on: now() - 5000, audited_on: 0 },
  { id: 2, child_id: 2, category: 'ai', title: '学做一个会说话的机器人', reason: '看到同学做了一个，好酷', status: 0, points: 0, reply: '', task_id: 0, created_on: now() - 86400, audited_on: 0 },
  { id: 3, child_id: 1, category: 'art', title: '学画水彩', reason: '', status: 1, points: 15, reply: '周六我们一起去买颜料！', task_id: 0, created_on: now() - 86400 * 4, audited_on: now() - 86400 * 3 },
];

export const badges = [
  { id: 1, name: '起步新星', icon: '🌱', description: '完成第一个任务', rule: 'tasks', subject: '', threshold: 1, points: 5, level: 1, status: 1, created_on: T0 },
  { id: 2, name: '坚持三天', icon: '🔥', description: '连续打卡 3 天', rule: 'streak', subject: '', threshold: 3, points: 10, level: 1, status: 1, created_on: T0 },
  { id: 3, name: '坚持之星', icon: '🌟', description: '连续打卡 7 天', rule: 'streak', subject: '', threshold: 7, points: 30, level: 2, status: 1, created_on: T0 },
  { id: 4, name: '月度学霸', icon: '🏆', description: '连续打卡 30 天', rule: 'streak', subject: '', threshold: 30, points: 100, level: 3, status: 1, created_on: T0 },
  { id: 5, name: '数学小达人', icon: '🧮', description: '完成 20 个数学任务', rule: 'subject', subject: 'math', threshold: 20, points: 20, level: 2, status: 1, created_on: T0 },
  { id: 6, name: '阅读小书虫', icon: '📚', description: '完成 15 个语文任务', rule: 'subject', subject: 'chinese', threshold: 15, points: 20, level: 2, status: 1, created_on: T0 },
  { id: 7, name: '英语小喇叭', icon: '🔤', description: '完成 15 个英语任务', rule: 'subject', subject: 'english', threshold: 15, points: 20, level: 2, status: 1, created_on: T0 },
  { id: 8, name: '探索家', icon: '🧭', description: '完成 5 个支线任务', rule: 'side', subject: '', threshold: 5, points: 15, level: 1, status: 1, created_on: T0 },
  { id: 9, name: '积分富翁', icon: '💎', description: '累计 500 积分', rule: 'points', subject: '', threshold: 500, points: 50, level: 3, status: 1, created_on: T0 },
  { id: 11, name: '全对小能手', icon: '🎯', description: '练习全对 3 次', rule: 'perfect', subject: '', threshold: 3, points: 20, level: 2, status: 1, created_on: T0 },
  { id: 13, name: '故事大王', icon: '📚', description: '读完 5 个故事', rule: 'story', subject: '', threshold: 5, points: 20, level: 2, status: 1, created_on: T0 },
  { id: 14, name: '山海经探险家', icon: '🐉', description: '收集 5 只异兽', rule: 'creature', subject: '', threshold: 5, points: 30, level: 3, status: 1, created_on: T0 },
  { id: 15, name: '时光旅行家', icon: '🕰️', description: '读过 5 个不同时代的故事', rule: 'era', subject: '', threshold: 5, points: 30, level: 3, status: 1, created_on: T0 },
  { id: 16, name: '小小观影家', icon: '🎬', description: '看完 5 个学习视频', rule: 'video', subject: '', threshold: 5, points: 20, level: 2, status: 1, created_on: T0 },
  { id: 12, name: '错题克星', icon: '🦸', description: '掌握 10 道错题', rule: 'mastered', subject: '', threshold: 10, points: 30, level: 2, status: 1, created_on: T0 },
  { id: 10, name: '家务小帮手', icon: '🦉', description: '家长颁发：主动帮忙做家务', rule: 'manual', subject: '', threshold: 0, points: 10, level: 1, status: 1, created_on: T0 },
];
export const childBadges: { id: number; badge_id: number; child_id: number; reason: string; awarded_on: number }[] = [
  { id: 1, badge_id: 1, child_id: 1, reason: '', awarded_on: T0 + 86400 },
  { id: 2, badge_id: 2, child_id: 1, reason: '', awarded_on: T0 + 86400 * 5 },
  { id: 3, badge_id: 6, child_id: 1, reason: '', awarded_on: now() - 86400 * 2 },
  { id: 4, badge_id: 10, child_id: 1, reason: '周末帮奶奶择菜', awarded_on: now() - 86400 },
  { id: 5, badge_id: 1, child_id: 2, reason: '', awarded_on: T0 + 86400 },
  { id: 6, badge_id: 2, child_id: 2, reason: '', awarded_on: T0 + 86400 * 3 },
  { id: 7, badge_id: 3, child_id: 2, reason: '', awarded_on: T0 + 86400 * 9 },
  { id: 8, badge_id: 9, child_id: 2, reason: '', awarded_on: now() - 86400 * 3 },
];

export const comments: Record<string, { comment: string; liked: boolean; parent_name: string; commented_on: number }> = {
  [`1_${addDays(ymd(), -1)}`]: { comment: '昨天的古诗背得很流利，妈妈为你骄傲！', liked: true, parent_name: '李红', commented_on: now() - 50000 },
};

export const weeklies: any[] = [];
/** 星辰学院：点亮记录（家长端成长报告用；演示预置两条） */
export const labStarEvents: { child_id: number; course: string; node: string; challenge: string; thought: string; team: string[]; at: number }[] = [
  { child_id: 1, course: 'ai', node: 'command', challenge: '火星车：第一次出发', thought: '', team: [], at: Math.floor(Date.now() / 1000) - 86400 },
  { child_id: 1, course: 'ai', node: 'data', challenge: '数据：团队任务', thought: '【数据：团队任务】我看的视频、走的步数，都会被记下来', team: ['🐼 豆豆'], at: Math.floor(Date.now() / 1000) - 2 * 86400 },
];
/** 星辰学院：组过的队伍和聊天（演示预置一支；接后端后由 WebSocket 服务端记录全队的消息） */
export const labRooms: { child_id: number; code: string; at: number; last_at: number; messages: { name: string; avatar: string; text: string; flags: string[]; at: number }[] }[] = [
  {
    child_id: 1,
    code: 'K7XM',
    at: Math.floor(Date.now() / 1000) - 2 * 86400 - 600,
    last_at: Math.floor(Date.now() / 1000) - 2 * 86400,
    messages: [
      { name: '豆豆', avatar: '🐼', text: '我来当工程师！', flags: [], at: Math.floor(Date.now() / 1000) - 2 * 86400 - 500 },
      { name: '小米', avatar: '🐯', text: '好主意 👍 我当科学家', flags: [], at: Math.floor(Date.now() / 1000) - 2 * 86400 - 480 },
      { name: '豆豆', avatar: '🐼', text: '加我微信***', flags: ['contact'], at: Math.floor(Date.now() / 1000) - 2 * 86400 - 300 },
      { name: '小米', avatar: '🐯', text: '我们成功啦 🎉', flags: [], at: Math.floor(Date.now() / 1000) - 2 * 86400 - 20 },
    ],
  },
];
/** 星辰学院游戏沙盒的进度（按孩子） */
// 演示：孩子 1 已经点亮了几颗知识星，进去就能看到点亮 / 可以探索 / 暗着三种状态
export const labGames: Record<number, import('@/api/lab').GameProgress> = {
  1: { rover: { levels: [1], designs: [] }, trainbot: { best: 0, examples: 0 }, stars: { ai: ['data', 'command'], science: ['observe', 'structure'] }, learned: { ai: ['data', 'command'], science: ['observe', 'structure'] }, cleared: {}, thoughts: { 'ai:data': '我看的视频、走的步数，都会被记下来' } },
};
/** “我的课本”练习页的成绩（课本学习照常打分） */
export const lessonPractices: { id: number; child_id: number; lesson_key: number; score: number; stars: number; correct: number; total: number; created_on: number }[] = [];

// ---------------------------------------------------------------- 英语精读与我的单词
/** 演示短文挂到三年级上册英语的 Unit 1 ~ Unit 6 */
export const enTexts = [
  ...buildTexts((n) => {
    const book = courseBooks.find((b) => b.subject === 'english' && b.grade === 3 && b.term === 1);
    const unit = book && CU.find((u) => u.book_id === book.id && u.no === `Unit ${n}`);
    return book && unit ? { book_id: book.id, unit_id: unit.id } : null;
  }),
  // 读物库：采集的公版分级读物
  ...libraryTexts,
];
export const wordBook = seedWords(1);
/** 精读记录（学习足迹） */
export const readLogs: { id: number; child_id: number; text_id: number; seconds: number; points: number; created_on: number }[] = [
  { id: 1, child_id: 1, text_id: 1, seconds: 420, points: 5, created_on: Math.floor(Date.now() / 1000) - 86400 * 6 },
  { id: 2, child_id: 1, text_id: 2, seconds: 380, points: 5, created_on: Math.floor(Date.now() / 1000) - 86400 * 3 },
];

// ---------------------------------------------------------------- AI
export const providers = [
  { id: 1, name: 'Claude', vendor: 'anthropic', base_url: '', api_key: 'sk-ant-****Xq2', model: 'claude-sonnet-5-5', max_tokens: 4096, is_default: 1, status: 1, remark: '', call_count: 128, fail_count: 2, last_used_on: now() - 600, last_error: '', created_on: T0 },
  { id: 2, name: 'DeepSeek', vendor: 'deepseek', base_url: '', api_key: 'sk-****9a1', model: 'deepseek-chat', max_tokens: 4096, is_default: 0, status: 1, remark: '备用', call_count: 12, fail_count: 0, last_used_on: now() - 86400, last_error: '', created_on: T0 },
];
export const vendors = [
  { value: 'anthropic', label: 'Anthropic Claude', base_url: 'https://api.anthropic.com', model: 'claude-opus-5-5', models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'] },
  { value: 'openai', label: 'OpenAI', base_url: 'https://api.openai.com/v1', model: 'gpt-4o-mini', models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'] },
  { value: 'deepseek', label: 'DeepSeek', base_url: 'https://api.deepseek.com', model: 'deepseek-chat', models: ['deepseek-chat', 'deepseek-reasoner'] },
  { value: 'qwen', label: '通义千问', base_url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', models: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwen-long'] },
  { value: 'custom', label: 'OpenAI 兼容接口', base_url: '', model: '', hint: '填写账号可用的模型名' },
];
export const SCENES = [
  { value: 'tutor_chat', label: '学习助手对话' },
  { value: 'outline_split', label: '大纲拆解' },
  { value: 'weekly_report', label: '周报生成' },
  { value: 'assistant', label: 'AI 助手' },
];
export const logs = Array.from({ length: 46 }, (_, i) => {
  const sc = SCENES[i % 5 === 0 ? 1 : i % 7 === 0 ? 2 : i % 4 === 0 ? 3 : 0];
  return {
    id: 46 - i,
    provider_id: i % 9 === 0 ? 2 : 1,
    provider_name: i % 9 === 0 ? 'DeepSeek' : 'Claude',
    model: i % 9 === 0 ? 'deepseek-chat' : 'claude-sonnet-5-5',
    scene: sc.value,
    scene_name: sc.label,
    admin_id: 1,
    ok: i % 23 === 5 ? 0 : 1,
    error: i % 23 === 5 ? 'request timeout after 60s' : '',
    input_tokens: 600 + ((i * 137) % 900),
    output_tokens: 80 + ((i * 53) % 300),
    duration_ms: 1200 + ((i * 331) % 4000),
    created_on: now() - i * 3100,
  };
});

/** 每个孩子的学习助手设置（没有的用默认）；演示：豆豆用的是机器人 */
/** 学习助手养成状态的同步副本（真实环境存在后端 tutor_pet 表） */
export const tutorPets: Record<number, { state: any; updated: number }> = {};
export const tutorConfig: Record<number, Record<string, any>> = {
  2: { name: '小 Bit', avatar: 'robot', greeting: '嘿，豆豆！今天想一起搞定什么？', tts_voice: 'style:sunny', tts_rate: 1.02, tts_pitch: 1, strictness: 2 },
};
