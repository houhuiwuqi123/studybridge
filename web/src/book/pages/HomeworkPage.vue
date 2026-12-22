<template>
    <div class="hw" data-hit="1">
        <!-- 左页：第几题、题目，答完了在下面讲为什么 -->
        <template v-if="side === 'left'">
            <h2>{{ lesson.subject === 'academy' ? '⭐ 小检查' : '✏️ 作业' }}</h2>
            <div class="dots">
                <span v-for="(r, i) in lesson.homework" :key="i" class="dot" :class="dotCls(i)">{{ i + 1 }}</span>
            </div>
            <template v-if="q && !state.done">
                <p class="stem"><b>第 {{ state.cur + 1 }} 题</b>{{ q.stem }}</p>
                <!-- 读题：题目和选项都读出来（2026-12-22 打磨清单第 7 条；一二年级翻到这一题自动读） -->
                <button class="paper-btn ghost hear" :class="{ on: reading }" :disabled="flat" @click="readQ">🔊 听一听</button>
                <p v-if="state.picked >= 0 && answered && q.explain" class="explain">{{ q.explain }}</p>
            </template>
            <p v-else-if="state.done" class="stem">都做完啦！</p>
        </template>

        <!-- 右页：选项；选错第一次再想想，第二次公布答案；答完点“下一题” -->
        <template v-else>
            <template v-if="q && !state.done">
                <div class="opts">
                    <button
                        v-for="(o, k) in opts(q)"
                        :key="k"
                        class="paper-btn opt"
                        :class="optCls(k)"
                        :disabled="flat || answered || state.tried.includes(k)"
                        @click="pick(k)"
                    >
                        <ViewsGrid v-if="q.views?.[k]" :cubes="q.views[k].cubes" :dir="q.views[k].dir" :cell="18" />
                        {{ o }}
                    </button>
                </div>
                <p v-if="note" class="note" :class="{ good: answered && rightNow }">{{ note }}</p>
                <button v-if="answered" class="paper-btn primary" :disabled="flat" @click="next">{{ last ? '看看答对几题 ▶' : '下一题 ▶' }}</button>
            </template>
            <template v-else-if="state.done">
                <p class="score">答对 {{ state.score }} / {{ lesson.homework.length }} 题</p>
                <p class="note good">{{ state.score === lesson.homework.length ? '全对！真了不起！' : '做错的题，下次一定能做对！' }}</p>
            </template>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import ViewsGrid from './ViewsGrid.vue';
import { sfxRight, sfxWrong } from '../fx-sound';
import { OPT_NO, JUDGE_ASK, RIGHT_AGAIN, answerIs } from '../lessons/runner';
import { isSpeaking, speak, stopSpeak } from '@/utils/speech';
import { useKidStore } from '@/store/kid';
import type { HomeworkState, PopHomework, PopLesson } from '../types';

/**
 * 作业页（2026-12-21 验收 S5）：一题一题来，题目在左页、选项在右页。
 * 选错：第一次说“再想一想”、这个选项划掉，再选一次；第二次还错就公布答案。答完都在左页讲为什么，点“下一题”往下。
 * 全部做完出“答对几题”（第一次就选对的才算），再告诉播放器（停一会儿合上书）。
 */
const props = defineProps<{ lesson: PopLesson; state: HomeworkState; side: 'left' | 'right'; flat?: boolean; onDone: (score: number) => void }>();
const q = computed<PopHomework | undefined>(() => props.lesson.homework[props.state.cur]);
const last = computed(() => props.state.cur >= props.lesson.homework.length - 1);
const opts = (x: PopHomework) => (x.type === 'judge' ? ['错', '对'] : (x.options ?? []));
/** 这一题答完了（选对了，或错了两次） */
const answered = computed(() => props.state.results[props.state.cur] !== undefined);
const rightNow = computed(() => !!props.state.results[props.state.cur]);
const note = computed(() => {
    const s = props.state;
    if (answered.value) return rightNow.value ? (s.tried.length ? RIGHT_AGAIN : '答对啦！') : answerIs(opts(q.value!)[q.value!.answer]);
    if (s.tried.length) return '不对哦，再想一想，再选一次。';
    return '';
});
/** 读出来（用故事课提前合成好的声音；没合成的句子不出声，字照常在） */
const reading = ref(false);
function say(parts: string[]) {
    const pre = props.lesson.voice;
    reading.value = true;
    speak(parts.join(''), { parts, preset: pre ? (t: string) => pre[t] : undefined, onEnd: () => (reading.value = false) });
}
/** 题目 + 选项：“……第 1 个，xx 第 2 个，xx”；判断题读完题目问“对，还是错？” */
function readQ() {
    const x = q.value;
    if (!x || props.side !== 'left') return;
    const parts = [x.stem];
    if (x.type === 'judge') parts.push(JUDGE_ASK);
    else (x.options ?? []).forEach((o, i) => parts.push(OPT_NO[i], o));
    say(parts);
}
// 一二年级（不知道几年级也算）：翻到作业页、换下一题时自动读一遍。左右两页各有一个这个组件，只让左页读
const kid = useKidStore();
const autoRead = computed(() => props.side === 'left' && (kid.child?.grade ?? 1) <= 2);
let readTimer = 0;
watch(
    () => [props.state.cur, props.flat, props.state.done] as const,
    ([, flat, done]) => {
        clearTimeout(readTimer);
        if (!autoRead.value || flat || done) return;
        // 翻到作业页时书还在说“讲完啦！最后做一做作业……”：等它说完再读题（最多等 10 秒）
        const t0 = Date.now();
        const tryRead = () => {
            if (isSpeaking() && Date.now() - t0 < 10000) readTimer = window.setTimeout(tryRead, 300);
            else readQ();
        };
        readTimer = window.setTimeout(tryRead, 700);
    },
    { immediate: true },
);
// 答完：左页读“答对啦 / 答案是……”和为什么
watch(answered, (v) => {
    const x = q.value;
    if (!v || !x || props.side !== 'left') return;
    say([note.value, x.explain ?? ''].filter(Boolean));
});
onBeforeUnmount(() => {
    clearTimeout(readTimer);
    if (reading.value) stopSpeak();
});
function pick(k: number) {
    const s = props.state;
    const x = q.value;
    if (!x || answered.value) return;
    s.picked = k;
    if (k === x.answer) {
        sfxRight(true);
        s.results[s.cur] = s.tried.length ? 2 : 1;
        return;
    }
    sfxWrong();
    s.tried.push(k);
    // 选项只有两个（判断题）或错了两次：公布答案
    if (s.tried.length >= 2 || opts(x).length <= 2) s.results[s.cur] = 0;
}
function next() {
    const s = props.state;
    if (last.value) {
        s.score = s.results.filter((r) => r === 1).length;
        s.done = true;
        props.onDone(s.score);
        return;
    }
    s.cur++;
    s.picked = -1;
    s.tried = [];
}
const dotCls = (i: number) => {
    const r = props.state.results[i];
    return { now: i === props.state.cur && !props.state.done, ok: r === 1 || r === 2, bad: r === 0 };
};
const optCls = (k: number) => {
    const s = props.state;
    const x = q.value!;
    return {
        right: answered.value && k === x.answer,
        wrong: s.tried.includes(k),
    };
};
</script>

<style scoped>
.hw { height: 100%; overflow-y: auto; touch-action: pan-y; display: flex; flex-direction: column; gap: 16px; }
h2 { margin: 0; font-size: 30px; }
.dots { display: flex; flex-wrap: wrap; gap: 8px; }
.dot { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font-weight: 800; font-size: 16px; background: #efe4cf; color: var(--ink-2); }
.dot.now { background: var(--blue); color: #fff; }
.dot.ok { background: #bfe5c4; color: #2d6b38; }
.dot.bad { background: #f6cfc7; color: #9a3b2c; }
.stem { margin: 0; font-size: 24px; line-height: 1.6; }
.stem b { display: block; font-size: 18px; color: var(--ink-2); margin-bottom: 4px; }
.opts { display: flex; flex-direction: column; gap: 12px; }
.opt { font-size: 22px; min-height: 60px; justify-content: center; }
.right { background-color: #d9f2dc !important; }
.wrong { background-color: #fbd9d3 !important; text-decoration: line-through; opacity: 0.75; }
.note { margin: 0; font-size: 20px; font-weight: 700; color: #b0563f; }
.note.good { color: var(--green); }
.explain { margin: 0; padding: 12px 14px; border-radius: 12px; background: #fff7e3; color: var(--ink-2); font-size: 20px; line-height: 1.6; }
.hear { align-self: flex-start; min-height: 48px; font-size: 20px; }
.hear.on { box-shadow: 0 0 0 3px rgba(245, 197, 66, 0.55); }
.score { margin: 0; font-size: 34px; font-weight: 900; color: var(--green); }
</style>
