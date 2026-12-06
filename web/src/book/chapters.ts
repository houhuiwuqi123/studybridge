import { markRaw, reactive } from 'vue';
import HomeworkPage from './pages/HomeworkPage.vue';
import type { PopLesson, Spread } from './types';

/** 一节立体书课（星辰学院“听老师讲”、课本里有脚本的课）：每一跨页 + 最后的作业页（homework: false 时不要作业页，比如星辰学院讲完回去做小检查） */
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
