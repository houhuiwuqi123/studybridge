/**
 * 把前端里“唯一的一份”定义导出给 Go 后端，避免两边各写一份对不上：
 *   ../backend/manifest/data/seed.json     菜单、角色、部门、AI 厂商、演示账号与家庭（后端首次启动时写入空表）
 *   ../backend/manifest/data/academy.json  星辰学院：四门课、知识星图（前置关系、挑战）、学一学微课
 *
 *   node scripts/export_seed.mjs
 *
 * 用 Vite 的 SSR 加载器读 TS 源码（能解析 @/ 别名），读完就退出。
 */
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../../backend/manifest/data');
mkdirSync(out, { recursive: true });

const vite = await createServer({ root: resolve(here, '..'), logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
try {
  const D = await vite.ssrLoadModule('/src/mock/data.ts');
  const A = await vite.ssrLoadModule('/src/utils/academy.ts');
  const L = await vite.ssrLoadModule('/src/utils/academyLessons.ts');
  const C = await vite.ssrLoadModule('/src/mock/course.ts');
  const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
  const seed = {
    depts: D.depts,
    menus: D.menus,
    roles: D.roles.map((r) => pick(r, ['id', 'name', 'role_key', 'sort', 'data_scope', 'status', 'remark', 'menu_ids'])),
    users: D.users.map((u) => pick(u, ['id', 'dept_id', 'username', 'password', 'nickname', 'email', 'phone', 'avatar', 'status', 'remark', 'role_ids'])),
    children: D.children.map((c) => pick(c, ['id', 'name', 'nickname', 'avatar', 'gender', 'grade', 'school', 'birthday', 'interests', 'parent_ids', 'sys_user_id', 'status'])),
    parents: D.parents.map((p) => pick(p, ['id', 'name', 'relation', 'phone', 'sys_user_id', 'remind_at', 'status'])),
    vendors: D.vendors,
    scenes: D.SCENES,
    // 探索工坊的挑战（星辰学院的情境挑战卡引用它们）：def 里按 kind 放 sim / make / ask
    lab_challenges: D.labChallenges.map((c) => ({ id: c.id, kind: c.kind, emoji: c.emoji, title: c.title, tag: c.tag, intro: c.intro, def: c.sim ?? c.make ?? c.ask ?? {}, status: c.status, sort: c.sort })),
    // 勋章、兴趣盲盒（平台内容）
    badges: D.badges,
    boxes: D.boxes.map((b) => ({ ...b, draw_count: 0 })),
    // 平台教材（三年级上册语数英）：单元、课、知识点
    course: { books: C.courseBooks, units: C.courseUnits, lessons: C.courseLessons, points: C.coursePoints },
  };
  writeFileSync(resolve(out, 'seed.json'), JSON.stringify(seed, null, 2));
  // 课本规则的对照用例：后端 internal/service/course/rules_test.go 用同一份教材数据跑一遍，结果必须一样
  const S = await vite.ssrLoadModule('/src/mock/lessonStudy.ts');
  const P = await vite.ssrLoadModule('/src/utils/practice.ts');
  const strip = (q) => ({ type: q.type, stem: q.stem, options: q.options, answer: q.answer, explain: q.explain, lang: q.lang, meaning: q.meaning, emoji: q.emoji });
  const subjectOf = (unitId) => C.courseBooks.find((b) => b.id === C.courseUnits.find((u) => u.id === unitId)?.book_id)?.subject ?? '';
  const TEXT = '小松鼠在树上搭了一个窝。秋天到了，小松鼠忙着收集松果，它把松果藏在树洞里。冬天来了，小松鼠躲在窝里，一点儿也不冷。小松鼠真聪明啊！';
  const scopes = C.courseUnits.flatMap((u) => [0, ...C.courseLessons.filter((l) => l.unit_id === u.id).map((l) => l.id)].map((lessonId) => ({ unit_id: u.id, lesson_id: lessonId })));
  const scopeOf = ({ unit_id, lesson_id }) => {
    const lesson = lesson_id ? C.courseLessons.find((l) => l.id === lesson_id) : null;
    const all = C.coursePoints.filter((x) => x.unit_id === unit_id).sort((a, b) => a.sort - b.sort);
    const hasLessons = C.courseLessons.some((l) => l.unit_id === unit_id);
    const points = lesson ? all.filter((x) => x.lesson_id === lesson.id) : hasLessons ? all.filter((x) => !x.lesson_id) : all;
    return { subject: subjectOf(unit_id), lesson, points, unitPoints: all.filter((x) => !x.lesson_id && !points.includes(x)) };
  };
  const judgeCases = [
    [{ type: 'fill', answer: ['1/2'] }, '0.5'], [{ type: 'fill', answer: ['24'] }, '２４。'], [{ type: 'fill', answer: ['3×4'] }, '3x4'], [{ type: 'fill', answer: ['12'] }, '13'],
    [{ type: 'dictation', stem: 'Apple', answer: [] }, ' apple '], [{ type: 'dictation', stem: '秋天', answer: ['秋天'] }, 'paper:1'], [{ type: 'dictation', stem: '秋天', answer: ['秋天'] }, '秋夭'],
    [{ type: 'order', answer: ['I like apples.'] }, 'i like apples'], [{ type: 'make', stem: '美丽', answer: ['美丽'], lang: 'zh-CN' }, '公园里的花很美丽。'], [{ type: 'make', stem: '美丽', answer: ['美丽'], lang: 'zh-CN' }, '美丽的'],
    [{ type: 'make', stem: 'happy', answer: ['happy'], lang: 'en-US' }, 'I am very happy today'], [{ type: 'choice', answer: ['2'] }, '2'], [{ type: 'listen', answer: ['1'] }, '0'],
  ].map(([q, a]) => ({ q: { options: [], explain: '', lang: 'zh-CN', ...q }, a, ok: P.judge({ options: [], explain: '', lang: 'zh-CN', ...q }, a) }));
  const fixture = {
    text: TEXT,
    points: C.coursePoints.map((p) => ({ id: p.id, questions: C.pointQuestions(p, subjectOf(p.unit_id)).map(strip) })),
    lessons: scopes.map((x) => {
      const s = scopeOf(x);
      return { ...x, plain: S.lessonQuestions({ ...s, enSentences: [], text: '' }).map(strip), with_text: S.lessonQuestions({ ...s, enSentences: [], text: TEXT }).map(strip) };
    }),
    guides: scopes.map((x) => {
      const s = scopeOf(x);
      const units = C.courseUnits.filter((u) => u.book_id === C.courseUnits.find((y) => y.id === x.unit_id).book_id).sort((a, b) => a.sort - b.sort);
      const order = (p) => units.findIndex((u) => u.id === p.unit_id) * 1e6 + (p.lesson_id ? (C.courseLessons.find((l) => l.id === p.lesson_id)?.sort ?? 0) + 1 : 0) * 1e3 + p.sort;
      const book = C.coursePoints.filter((p) => units.some((u) => u.id === p.unit_id)).sort((a, b) => order(a) - order(b));
      const whereOf = (p) => {
        const u = units.find((y) => y.id === p.unit_id);
        const l = p.lesson_id ? C.courseLessons.find((y) => y.id === p.lesson_id) : undefined;
        return l ? [l.no && /^\d+$/.test(l.no) ? `第 ${l.no} 课` : l.no, l.title].filter(Boolean).join(' ') : [u?.no, u?.title].filter(Boolean).join(' ');
      };
      return { ...x, guide: S.lessonGuide(s.points, s.lesson, s.subject, book, whereOf) };
    }),
    judge: judgeCases,
  };
  writeFileSync(resolve(here, '../../backend/internal/service/course/testdata/rules.json'), JSON.stringify(fixture));
  console.log('rules.json:', fixture.points.length, 'points,', fixture.lessons.length, 'lessons,', fixture.judge.length, 'judge cases');

  // 英语：读物库（公版）+ 平台原创短文（挂三年级上册的单元）、词典、不规则变化、词表
  const english = {
    series: D.enSeries,
    texts: D.enTexts.filter((t) => t.source !== 'family').map((t) => pick(t, ['id', 'book_id', 'unit_id', 'title', 'intro', 'sentences', 'glossary', 'source', 'series', 'level', 'origin'])),
    dict: Object.fromEntries(Object.entries(D.dictionary).map(([k, v]) => [k, [v.zh, v.phonetic]])),
    base: D.wordBase,
    wordlists: D.wordLists,
  };
  writeFileSync(resolve(out, 'english.json'), JSON.stringify(english));
  console.log('english.json:', english.texts.length, 'texts,', Object.keys(english.dict).length, 'words,', english.wordlists.length, 'wordlists');

  // 故事馆：平台故事、历史大事、自动化的题目池和默认设置、时期名称（运行记录里用）
  const AU = await vite.ssrLoadModule('/src/mock/auto.ts');
  const SU = await vite.ssrLoadModule('/src/utils/story.ts');
  const story = {
    stories: D.stories.map(({ read_count, created_on, ...s }) => s),
    events: D.historyEvents.map(({ created_on, ...e }) => e),
    topics: AU.STORY_TOPICS,
    auto: AU.storyAutoSetting,
    eras: SU.STORY_ERAS.map((e) => ({ key: e.key, cn: e.cn.name, world: e.world.name })),
  };
  writeFileSync(resolve(out, 'story.json'), JSON.stringify(story));
  console.log('story.json:', story.stories.length, 'stories,', story.events.length, 'events,', story.topics.length, 'topics');

  const academy = { courses: A.COURSES, graphs: A.GRAPHS, train_pass: A.TRAIN_PASS, lessons: L.LESSONS };
  writeFileSync(resolve(out, 'academy.json'), JSON.stringify(academy, null, 2));
  console.log('seed.json:', seed.menus.length, 'menus,', seed.roles.length, 'roles,', seed.users.length, 'users,', seed.course.books.length, 'books,', seed.course.points.length, 'points');
  console.log('academy.json:', Object.values(A.GRAPHS).flat().length, 'stars,', Object.keys(L.LESSONS).length, 'lessons');
} finally {
  await vite.close();
}
