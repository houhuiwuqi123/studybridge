<template>
    <div class="check">
        <div class="head">
            <span class="lk">小检查 · 第 {{ si + 1 }} / {{ slots.length }} 题</span>
            <span class="dots" aria-hidden="true">
                <i v-for="(s, i) in slots" :key="i" :class="{ on: i === si, ok: s.solved, first: s.solved && s.first }" />
            </span>
        </div>

        <template v-if="q">
            <p v-if="pointName" class="point">考的是：{{ pointName }}</p>
            <CheckQuestion :key="attempt" :check="q" :right-text="cur!.first ? '✔ 答对了！' : '✔ 这次对了！'" @answered="onAnswered" />
            <div v-if="result" class="row-btns">
                <button v-if="result === 'wrong'" type="button" class="go" @click="another">再来一道同类的 →</button>
                <button v-else-if="si < slots.length - 1" type="button" class="go" @click="next">下一题 →</button>
                <button v-else type="button" class="go" @click="finish">完成小检查 ✓</button>
            </div>
        </template>
        <p v-else class="muted">这颗星还没有小检查题。</p>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { TalkCheck } from '@/api/course';
import CheckQuestion from './CheckQuestion.vue';

/**
 * 小检查：从题库里出 3 道（尽量考不同的要点、不同的题型）
 *   答对：下一题；答错：看讲解和正确答案，再换一道同一个要点的题（题库用完了就把原题选项打乱再来），直到答对
 *   掌握度 = 第一次就答对的题数 / 题数，学完时一起交给后端
 */
const props = withDefaults(defineProps<{ checks: TalkCheck[]; points?: string[]; count?: number }>(), { points: () => [], count: 3 });
const emit = defineEmits<{ done: [mastery: number] }>();

interface Slot {
    /** 题库里第几道 */
    q: number;
    /** 第一次就答对 */
    first: boolean;
    solved: boolean;
}

const shuffle = <T,>(a: T[]): T[] => {
    const b = [...a];
    for (let i = b.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [b[i], b[j]] = [b[j], b[i]];
    }
    return b;
};

/** 出题：按要点轮流挑，同一个要点里先挑没出过的题型 */
const pickSlots = (): Slot[] => {
    const byPoint = new Map<number, number[]>();
    props.checks.forEach((c, i) => byPoint.set(c.point, [...(byPoint.get(c.point) ?? []), i]));
    const groups = shuffle([...byPoint.values()].map((g) => shuffle(g)));
    const out: Slot[] = [];
    const types = new Set<string>();
    const want = Math.min(props.count, props.checks.length);
    while (out.length < want) {
        let added = false;
        for (const g of groups) {
            if (out.length >= want) break;
            const left = g.filter((i) => !out.some((s) => s.q === i));
            if (!left.length) continue;
            const pick = left.find((i) => !types.has(props.checks[i].type)) ?? left[0];
            types.add(props.checks[pick].type);
            out.push({ q: pick, first: true, solved: false });
            added = true;
        }
        if (!added) break;
    }
    return out;
};

const slots = ref<Slot[]>([]);
const si = ref(0);
const used = ref<number[]>([]);
/** 每换一道题加一：CheckQuestion 重新挂载（原题再来时也会重置） */
const attempt = ref(0);
const result = ref<'' | 'right' | 'wrong'>('');
const cur = computed(() => slots.value[si.value]);
const q = computed<TalkCheck | undefined>(() => (cur.value ? props.checks[cur.value.q] : undefined));
const pointName = computed(() => (q.value ? (props.points[q.value.point] ?? '') : ''));

const reset = () => {
    slots.value = pickSlots();
    used.value = slots.value.map((s) => s.q);
    si.value = 0;
    result.value = '';
    attempt.value++;
};
watch(() => props.checks, reset, { immediate: true });

const onAnswered = (ok: boolean) => {
    result.value = ok ? 'right' : 'wrong';
    if (ok) cur.value!.solved = true;
    else cur.value!.first = false;
};

/** 答错了：换一道同一个要点、还没出过的题；没有就换别的要点没出过的；都出过了就原题再来（选项重新打乱） */
const another = () => {
    const c = q.value;
    if (!c || !cur.value) return;
    const fresh = props.checks.map((_, i) => i).filter((i) => !used.value.includes(i));
    const same = fresh.filter((i) => props.checks[i].point === c.point);
    const nextQ = same[0] ?? fresh[0] ?? cur.value.q;
    if (!used.value.includes(nextQ)) used.value.push(nextQ);
    cur.value.q = nextQ;
    result.value = '';
    attempt.value++;
};

const next = () => {
    si.value++;
    result.value = '';
    attempt.value++;
};

const finish = () => {
    const n = slots.value.length;
    emit('done', n ? Math.round((slots.value.filter((s) => s.first).length / n) * 100) : 100);
};
</script>

<style scoped>
.check {
    display: flex;
    flex-direction: column;
    gap: 12px;
}
.head {
    display: flex;
    align-items: center;
    gap: 12px;
}
.lk {
    font: 600 12px ui-monospace, Consolas, monospace;
    letter-spacing: 0.08em;
    color: var(--c);
}
.dots {
    display: flex;
    gap: 6px;
}
.dots i {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 1px solid rgba(248, 250, 252, 0.3);
}
.dots i.on {
    border-color: var(--c);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--c) 25%, transparent);
}
.dots i.ok {
    background: #fcd34d;
    border-color: #fcd34d;
}
.dots i.ok.first {
    background: #34d399;
    border-color: #34d399;
}
.point {
    margin: 0;
    font-size: 12px;
    color: #94a3b8;
}
.row-btns {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
}
.go {
    padding: 8px 16px;
    border-radius: 10px;
    border: none;
    background: var(--c);
    color: #0b1036;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
}
.muted {
    color: #94a3b8;
}
</style>
