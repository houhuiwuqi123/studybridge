<template>
    <n-spin :show="loading">
        <div v-if="book" class="progress" :class="{ kid }">
            <div class="summary">
                <n-progress type="line" :percentage="percent(doneAll, pointsAll)" :height="12" :border-radius="6" color="#40c057" rail-color="#f1f3f5" :show-indicator="false" />
                <span class="muted">学完 {{ doneAll }} / {{ pointsAll }} 个知识点<template v-if="plannedAll"> · 已排课 {{ plannedAll }} 个</template></span>
            </div>

            <div v-for="u in book.units" :key="u.id" class="unit" :class="{ open: openIds.has(u.id) }">
                <button type="button" class="unit-head" :aria-expanded="openIds.has(u.id)" @click="toggle(u.id)">
                    <span class="ring" :style="{ background: `conic-gradient(#40c057 ${percent(stat(u).done, u.points.length) * 3.6}deg, #f1f3f5 0)` }">
                        <span>{{ stat(u).done === u.points.length && u.points.length ? '🏅' : `${percent(stat(u).done, u.points.length)}%` }}</span>
                    </span>
                    <span class="unit-title">
                        <b>{{ u.no ? `${u.no} ` : '' }}{{ u.title }}</b>
                        <span class="muted small">{{ stat(u).done }} / {{ u.points.length }}<template v-if="stat(u).planned"> · 📅 {{ stat(u).planned }}</template></span>
                    </span>
                    <span class="chev">{{ openIds.has(u.id) ? '▴' : '▾' }}</span>
                </button>
                <div v-if="openIds.has(u.id)" class="unit-body">
                    <div v-if="!kid && u.goal" class="goal muted small">🎯 {{ u.goal }}</div>
                    <div v-for="g in groups(u)" :key="g.key" class="group">
                        <div v-if="g.title" class="group-title">{{ g.title }}</div>
                        <div v-for="p in g.points" :key="p.id" class="point" :class="`s${prog(p.id).status}`">
                            <span class="p-status" :title="POINT_STATUS[prog(p.id).status].label">{{ POINT_STATUS[prog(p.id).status].emoji }}</span>
                            <span class="p-title">{{ p.title }}</span>
                            <span v-if="prog(p.id).status === 2 && prog(p.id).score !== null" class="p-score">{{ '★'.repeat(starsOf(prog(p.id).score!)) || '☆' }} {{ prog(p.id).score }}</span>
                            <span v-else-if="prog(p.id).status === 1 && prog(p.id).plan_date < today" class="p-date overdue small">⏰ {{ md(prog(p.id).plan_date) }} 没完成</span>
                            <span v-else-if="prog(p.id).status === 1" class="p-date muted small">{{ md(prog(p.id).plan_date) }} {{ weekday(prog(p.id).plan_date) }}</span>
                        </div>
                    </div>
                    <div v-if="!u.points.length" class="muted small">这个单元还没有知识点</div>
                </div>
            </div>
        </div>
    </n-spin>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { bookDetail, courseProgress, type CourseBookDetail, type CourseUnitTree, type PointProgress } from '@/api/course';
import { POINT_STATUS } from '@/utils/course';
import { md, starsOf, weekday, ymd } from '@/utils/study';

const props = withDefaults(defineProps<{ childId: number; bookId: number; kid?: boolean }>(), { kid: false });

const today = ymd();
const loading = ref(false);
const book = ref<CourseBookDetail | null>(null);
const progress = ref<Map<number, PointProgress>>(new Map());
const openIds = ref(new Set<number>());
const doneAll = ref(0);
const plannedAll = ref(0);
const pointsAll = ref(0);

const percent = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const prog = (id: number) => progress.value.get(id) ?? { point_id: id, status: 0 as const, task_id: 0, plan_date: '', score: null };
const stat = (u: CourseUnitTree) => ({
    done: u.points.filter((p) => prog(p.id).status === 2).length,
    planned: u.points.filter((p) => prog(p.id).status === 1).length,
});
/** 按课分组：单元级知识点在前 */
const groups = (u: CourseUnitTree) => {
    const out: { key: string; title: string; points: CourseUnitTree['points'] }[] = [];
    const unitLevel = u.points.filter((p) => !p.lesson_id);
    if (unitLevel.length) out.push({ key: 'u', title: '', points: unitLevel });
    for (const l of u.lessons) {
        const ps = u.points.filter((p) => p.lesson_id === l.id);
        if (ps.length) out.push({ key: `l${l.id}`, title: [l.no, l.title].filter(Boolean).join(' '), points: ps });
    }
    return out;
};
const toggle = (id: number) => {
    const s = new Set(openIds.value);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    openIds.value = s;
};

const load = async () => {
    if (!props.childId || !props.bookId) return;
    loading.value = true;
    try {
        const [b, list] = await Promise.all([bookDetail(props.bookId), courseProgress(props.childId, props.bookId)]);
        book.value = b;
        progress.value = new Map(list.map((x) => [x.point_id, x]));
        pointsAll.value = list.length;
        doneAll.value = list.filter((x) => x.status === 2).length;
        plannedAll.value = list.filter((x) => x.status === 1).length;
        // 默认展开正在学的单元：第一个没学完的
        const current = b.units.find((u) => u.points.some((p) => prog(p.id).status !== 2));
        openIds.value = new Set(current ? [current.id] : []);
    } finally {
        loading.value = false;
    }
};
watch(() => [props.childId, props.bookId], load, { immediate: true });
defineExpose({ reload: load });
</script>

<style scoped>
.progress {
    display: grid;
    gap: 10px;
}
.summary {
    display: grid;
    gap: 4px;
    margin-bottom: 4px;
}
.unit {
    border: 1px solid var(--sb-border);
    border-radius: 14px;
    background: var(--sb-surface);
    overflow: hidden;
}
.unit-head {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    border: none;
    background: none;
    padding: 10px 14px;
    cursor: pointer;
    text-align: left;
    font: inherit;
    color: inherit;
}
.unit-head:focus-visible {
    outline: 3px solid #4dabf7;
    outline-offset: -3px;
}
.ring {
    width: 42px;
    height: 42px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}
.ring span {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--sb-surface);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 600;
    color: #2b8a3e;
}
.unit-title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}
.chev {
    color: var(--sb-text-4);
}
.unit-body {
    padding: 0 14px 12px 68px;
    display: grid;
    gap: 8px;
}
.goal {
    line-height: 1.6;
}
.group {
    display: grid;
    gap: 4px;
}
.group-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--sb-text-2);
}
.point {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    border-radius: 8px;
    background: var(--sb-fill-2);
}
.point.s2 {
    background: #ebfbee;
}
.point.s1 {
    background: #fff9db;
}
.p-title {
    flex: 1;
    min-width: 0;
}
.p-score {
    color: #f08c00;
    font-size: 13px;
    white-space: nowrap;
}
.p-date {
    white-space: nowrap;
}
.overdue {
    color: var(--sb-primary-strong);
}
.small {
    font-size: 12px;
}
.kid .unit {
    border: 2px solid var(--sb-fill);
    border-radius: 18px;
}
.kid .unit-head b {
    font-size: 16px;
}
@media (max-width: 640px) {
    .unit-body {
        padding-left: 14px;
    }
    .point {
        flex-wrap: wrap;
    }
    .p-title {
        flex-basis: calc(100% - 30px);
    }
    .p-score,
    .p-date {
        margin-left: 26px;
    }
}
</style>
