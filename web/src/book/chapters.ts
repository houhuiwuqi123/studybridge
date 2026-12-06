import { markRaw, reactive } from 'vue';
import type { CourseBookDetail, CourseBookItem, CourseLesson } from '@/api/course';
import BookIndexPage from './pages/BookIndexPage.vue';
import HomeworkPage from './pages/HomeworkPage.vue';
import type { PanelItem, PopItem, PopLesson, Spread } from './types';

/**
 * 书里的各章：书桌（课本）、一本书的目录、还没做好的章节、一节立体书课。
 * go 是“点了去哪”：room / desk / book:<id> / sample:observe / story / academy / video / words / growth / back
 */

export const SUBJECT_COLOR: Record<string, string> = { chinese: '#e8604c', math: '#4a90d9', english: '#5bb36a' };
export const SUBJECT_NAME: Record<string, string> = { chinese: '语文', math: '数学', english: '英语' };
const TERM = ['', '上册', '下册'];
const GRADE = ['', '一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '七年级', '八年级', '九年级'];

/** 还在折的章节 */
export function comingSpread(key: string, title: string, emoji: string, text: string): Spread {
    return {
        key,
        title,
        left: {
            prints: [
                { t: 'title', text: `${emoji} ${title}`, sub: '这一章还在折纸中……' },
                { t: 'text', text },
                { t: 'tip', text: '点右边的牌子，或者往右滑，回到书屋。' },
            ],
        },
        right: { bg: '#f6efe0' },
        items: [
            { kind: 'stand', asset: 'nature.cloud', x: 760, y: 260, w: 130, lift: 140 },
            { kind: 'stand', asset: 'decor.star', x: 1060, y: 280, w: 70, lift: 190 },
            { kind: 'stand', asset: 'decor.star', x: 880, y: 300, w: 46, lift: 240 },
            { kind: 'stand', asset: 'nature.tree', x: 1050, y: 470, w: 130 },
            { kind: 'stand', asset: 'nature.bush', x: 740, y: 480, w: 130 },
            { kind: 'sign', x: 900, y: 690, text: '← 回到书屋', go: 'room' },
        ],
        view: { pitch: 40, yaw: 0 },
    };
}

/** 书桌：这个年级的课本立在桌上，点一本打开 */
export function deskSpread(books: CourseBookItem[], grade: number): Spread {
    const nowTerm = new Date().getMonth() >= 7 || new Date().getMonth() === 0 ? 1 : 2;
    const order = (s: string) => (['chinese', 'math', 'english'].indexOf(s) + 1 || 9);
    // 同一科同一学期有几个版本时只留一本：优先人教社的（人教版 / 人教 PEP / 统编版）
    const pref = (e: string) => (/人教|统编/.test(e || '') ? 0 : 1);
    const one = new Map<string, CourseBookItem>();
    for (const bk of books.filter((x) => x.grade === grade)) {
        const key = `${bk.subject}-${bk.term}`;
        const had = one.get(key);
        if (!had || pref(bk.edition) < pref(had.edition)) one.set(key, bk);
    }
    const list = [...one.values()]
        .sort((a, b) => Number(b.term === nowTerm) - Number(a.term === nowTerm) || order(a.subject) - order(b.subject))
        .slice(0, 8);
    const items: PopItem[] = list.map((b, i): PanelItem => ({
        kind: 'panel',
        x: 700 + (i % 4) * 140,
        y: i < 4 ? 440 : 700,
        w: 118,
        h: 168,
        color: SUBJECT_COLOR[b.subject] ?? '#3fb5a8',
        pattern: 'stripes',
        lines: [SUBJECT_NAME[b.subject] ?? b.title, `${GRADE[b.grade] ?? ''}${TERM[b.term] ?? ''}`],
        go: `book:${b.id}`,
    }));
    items.push(
        { kind: 'panel', x: 300, y: 690, w: 150, h: 180, color: '#8e6cc9', pattern: 'stars', emoji: '🎪', lines: ['立体书样课', '观察物体'], go: 'sample:observe' },
        { kind: 'stand', asset: 'room.plant', x: 120, y: 700, w: 70 },
        { kind: 'stand', asset: 'room.clock', x: 480, y: 700, w: 80 },
    );
    return {
        key: 'desk',
        title: '我的课本',
        left: {
            bg: '#fbf3e4',
            prints: [
                { t: 'title', text: '我的书桌', sub: `${GRADE[grade] ?? ''}的课本都在这里` },
                { t: 'text', text: list.length ? '点一本书，打开它。' : '书桌上还没有课本，请爸爸妈妈在课程库里添加。' },
                { t: 'tip', text: '紫色的是立体书样课，先来试试吧！' },
            ],
        },
        right: { bg: '#e8c99a' },
        items,
        view: { pitch: 46, yaw: 0 },
    };
}

/** 一本书的目录：左页单元、右页这个单元的课（两页共用一个状态） */
export function bookSpread(book: CourseBookDetail, onLesson: (unitId: number, l: CourseLesson) => void): Spread {
    const state = reactive({ unitId: book.units[0]?.id ?? 0 });
    const props = { book, state, onLesson };
    return {
        key: `book:${book.id}`,
        title: SUBJECT_NAME[book.subject] ?? book.title,
        left: { bg: '#fbf5e9', component: markRaw(BookIndexPage), props: { ...props, side: 'left' } },
        right: { bg: '#fbf5e9', component: markRaw(BookIndexPage), props: { ...props, side: 'right' } },
        view: { pitch: 16, yaw: 0 },
    };
}

/** 还没有立体书脚本的课 */
export function notReadySpread(title: string): Spread {
    return {
        key: `wait:${title}`,
        title,
        left: {
            prints: [
                { t: 'title', text: title, sub: '这一课的立体书还在折纸中……' },
                { t: 'text', text: '先听听白板课吧：请爸爸妈妈在电脑上打开「我的课本」，点「讲一讲」。' },
                { t: 'tip', text: '往右滑，或者点右边的牌子，回到目录。' },
            ],
        },
        right: { bg: '#f6efe0' },
        items: [
            { kind: 'stand', asset: 'decor.star', x: 800, y: 320, w: 80, lift: 150 },
            { kind: 'stand', asset: 'decor.star', x: 1000, y: 300, w: 50, lift: 220 },
            { kind: 'panel', x: 900, y: 520, w: 260, h: 150, color: '#f5a742', pattern: 'dots', emoji: '✂️', lines: ['正在折'] },
            { kind: 'sign', x: 900, y: 700, text: '← 回到目录', go: 'back' },
        ],
        view: { pitch: 38, yaw: 0 },
    };
}

/** 一节立体书课：每一跨页 + 最后的作业页（homework: false 时不要作业页，比如星辰学院讲完回去做小检查） */
export function lessonSpreads(lesson: PopLesson, onHomeworkDone: (score: number) => void, opts: { homework?: boolean } = {}): Spread[] {
    const pages: Spread[] = lesson.spreads.map((s, i) => ({ ...s, key: `${lesson.key}:${i}`, title: `${lesson.title} · ${s.title}` }));
    if (opts.homework === false || !lesson.homework.length) return pages;
    const state = reactive<{ answers: Record<number, number>; done: boolean; score: number }>({ answers: {}, done: false, score: 0 });
    const props = { lesson, state, onDone: onHomeworkDone };
    pages.push({
        key: `${lesson.key}:hw`,
        title: `${lesson.title} · 作业`,
        left: { bg: '#fbf5e9', component: markRaw(HomeworkPage), props: { ...props, side: 'left' } },
        right: { bg: '#fbf5e9', component: markRaw(HomeworkPage), props: { ...props, side: 'right' } },
        view: { pitch: 14, yaw: 0 },
    });
    return pages;
}
