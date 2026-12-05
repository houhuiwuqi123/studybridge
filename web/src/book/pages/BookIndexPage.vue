<template>
    <div class="idx" data-hit="1">
        <template v-if="side === 'left'">
            <h2>{{ book.title }}</h2>
            <p class="sub">{{ book.edition }}</p>
            <ul class="list">
                <li v-for="u in book.units" :key="u.id" :class="{ on: u.id === state.unitId }" @click="!flat && (state.unitId = u.id)">
                    <b>{{ u.no }}</b> {{ u.title }}
                </li>
            </ul>
        </template>
        <template v-else>
            <h3>{{ unit?.no }} {{ unit?.title }}</h3>
            <ul class="list">
                <li v-for="l in rows" :key="l.id" @click="!flat && unit && onLesson(unit.id, l)">
                    <b>{{ l.no }}</b> {{ l.title }}
                    <span v-if="findPopLesson(book.subject, l.title)" class="pop">🎪 立体书</span>
                </li>
            </ul>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { CourseBookDetail, CourseLesson } from '@/api/course';
import { findPopLesson } from '../lessons/observe';

/** 一本书的目录页：左页单元，右页选中单元的课 */
const props = defineProps<{ book: CourseBookDetail; state: { unitId: number }; side: 'left' | 'right'; flat?: boolean; onLesson: (unitId: number, l: CourseLesson) => void }>();
const unit = computed(() => props.book.units.find((u) => u.id === props.state.unitId) ?? null);
// 数学这类按单元学的书，单元下面没有分课：整个单元就是一课（lesson_id 0）
const rows = computed<CourseLesson[]>(() => {
    const u = unit.value;
    if (!u) return [];
    if (u.lessons.length) return u.lessons;
    return [{ id: 0, unit_id: u.id, kind: 'part', no: '', title: u.title, optional: false, author: '', content: '', page: null, sort: 0 }];
});
</script>

<style scoped>
.idx { height: 100%; display: flex; flex-direction: column; gap: 10px; }
h2 { margin: 0; font-size: 32px; font-weight: 900; }
h3 { margin: 0; font-size: 24px; font-weight: 800; }
.sub { margin: 0; color: var(--ink-2); }
.list { list-style: none; margin: 0; padding: 0; overflow-y: auto; touch-action: pan-y; flex: 1; }
.list li { padding: 12px 14px; margin-bottom: 8px; border-radius: 10px; background: #fffdf6; font-size: 19px; cursor: pointer; box-shadow: 0 2px 0 var(--paper-edge); }
.list li.on { background: #fff1c2; }
.list b { color: var(--red); margin-right: 6px; }
.pop { float: right; font-size: 14px; color: var(--purple); font-weight: 700; }
</style>
