<template>
    <div class="hw" data-hit="1">
        <h2 v-if="side === 'left'">{{ lesson.subject === 'academy' ? '⭐ 小检查' : '✏️ 作业' }}</h2>
        <div v-for="q in mine" :key="q.i" class="q">
            <p><b>{{ q.i + 1 }}.</b> {{ q.stem }}</p>
            <div class="opts">
                <button v-for="(o, k) in opts(q)" :key="k" class="paper-btn" :class="cls(q.i, k, q.answer)" :disabled="state.done || flat" @click="state.answers[q.i] = k">
                    <ViewsGrid v-if="q.views?.[k]" :cubes="q.views[k].cubes" :dir="q.views[k].dir" :cell="18" />
                    {{ o }}
                </button>
            </div>
            <p v-if="state.done && q.explain" class="explain">{{ q.explain }}</p>
        </div>
        <button v-if="side === 'right' && !state.done" class="paper-btn primary" :disabled="flat" @click="submit">交作业</button>
        <p v-if="side === 'right' && state.done" class="score">答对 {{ state.score }} / {{ lesson.homework.length }} 题</p>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import ViewsGrid from './ViewsGrid.vue';
import type { PopHomework, PopLesson } from '../types';

/** 作业页：前一半题在左页、后一半在右页；交了在本页判分（样课还没接后端作业记录） */
const props = defineProps<{ lesson: PopLesson; state: { answers: Record<number, number>; done: boolean; score: number }; side: 'left' | 'right'; flat?: boolean; onDone: (score: number) => void }>();
const all = computed(() => props.lesson.homework.map((q, i) => ({ ...q, i })));
const halfN = computed(() => Math.ceil(all.value.length / 2));
const mine = computed(() => (props.side === 'left' ? all.value.slice(0, halfN.value) : all.value.slice(halfN.value)));
const opts = (q: PopHomework) => (q.type === 'judge' ? ['错', '对'] : (q.options ?? []));
const cls = (i: number, k: number, ans: number) => ({
    picked: props.state.answers[i] === k,
    right: props.state.done && k === ans,
    wrong: props.state.done && props.state.answers[i] === k && k !== ans,
});
function submit() {
    props.state.score = props.lesson.homework.filter((q, i) => props.state.answers[i] === q.answer).length;
    props.state.done = true;
    props.onDone(props.state.score);
}
</script>

<style scoped>
.hw { height: 100%; overflow-y: auto; touch-action: pan-y; display: flex; flex-direction: column; gap: 14px; }
h2 { margin: 0; font-size: 30px; }
.q p { margin: 0 0 8px; font-size: 19px; line-height: 1.6; }
.opts { display: flex; flex-wrap: wrap; gap: 8px; }
.opts .paper-btn { font-size: 16px; min-height: 40px; }
.picked { outline: 3px solid var(--blue); }
.right { background-color: #d9f2dc !important; }
.wrong { background-color: #fbd9d3 !important; }
.explain { color: var(--ink-2); font-size: 16px !important; }
.score { font-size: 24px; font-weight: 900; color: var(--green); }
</style>
