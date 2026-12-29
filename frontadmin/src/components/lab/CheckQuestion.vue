<template>
    <div class="cq">
        <div class="q-row">
            <p class="stem">{{ check.stem }}</p>
            <button type="button" class="read" title="读题" aria-label="读题" @click="readOut">🔊</button>
        </div>

        <!-- 选一选 -->
        <div v-if="check.type === 'choice'" class="opts">
            <button
                v-for="(o, i) in shown"
                :key="o"
                type="button"
                class="opt"
                :class="{ right: result && o === check.answer?.[0], wrong: picked === o && result === 'wrong' }"
                :disabled="!!result"
                @click="submit(o)"
            >
                <i>{{ 'ABCD'[i] }}</i>{{ o }}
            </button>
        </div>

        <!-- 判一判 -->
        <div v-else-if="check.type === 'judge'" class="opts row">
            <button v-for="v in [true, false]" :key="String(v)" type="button" class="opt" :class="{ right: result && v === !!check.right, wrong: picked === v && result === 'wrong' }" :disabled="!!result" @click="submit(v)">
                {{ v ? '✔ 对' : '✘ 不对' }}
            </button>
        </div>

        <!-- 排一排：按顺序点 -->
        <div v-else-if="check.type === 'order'" class="order">
            <ol class="seq" aria-label="你排的顺序">
                <li v-for="(it, i) in seq" :key="it" :class="{ ok: result && check.items?.[i] === it, bad: result === 'wrong' && check.items?.[i] !== it }">
                    <button type="button" :disabled="!!result" :title="result ? undefined : '点一下拿回去'" @click="seq = seq.filter((x) => x !== it)">
                        <b>{{ i + 1 }}</b>{{ it }}
                    </button>
                </li>
                <li v-if="!seq.length" class="ph">按先后顺序点下面的卡片</li>
            </ol>
            <div class="pool">
                <button v-for="it in shown.filter((x) => !seq.includes(x))" :key="it" type="button" class="chip" :disabled="!!result" @click="seq.push(it)">{{ it }}</button>
            </div>
            <div v-if="!result" class="row-btns">
                <button type="button" class="ghost" :disabled="!seq.length" @click="seq = []">↺ 重排</button>
                <button type="button" class="go" :disabled="seq.length !== (check.items?.length ?? 0)" @click="submit(seq)">排好了</button>
            </div>
            <p v-if="result === 'wrong'" class="answer">正确的顺序：{{ check.items?.join(' → ') }}</p>
        </div>

        <!-- 填一填 -->
        <div v-else class="fill">
            <input v-model="typed" :disabled="!!result" placeholder="写下你的答案" aria-label="你的答案" @keydown.enter="typed.trim() && submit(typed)" />
            <button v-if="!result" type="button" class="go" :disabled="!typed.trim()" @click="submit(typed)">确定</button>
            <p v-if="result === 'wrong'" class="answer">答案：{{ check.answer?.[0] }}</p>
        </div>

        <div v-if="result" class="res" :class="result">
            <b>{{ result === 'right' ? rightText : '还差一点' }}</b>
            <span v-if="check.explain">{{ check.explain }}</span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import type { TalkCheck } from '@/api/course';
import { speak, stopSpeak } from '@/utils/speech';

/**
 * 一道小检查题：选择 / 判断 / 排序 / 填空。答完显示对错、讲解（答错时给正确答案），然后 emit answered。
 * 下一步做什么（下一题、换一道同类的、复习下一张）由外面决定。换题时给新的 key 或换 check 就会重置。
 */
const props = withDefaults(defineProps<{ check: TalkCheck; rightText?: string }>(), { rightText: '✔ 答对了！' });
const emit = defineEmits<{ answered: [ok: boolean] }>();

const shuffle = <T,>(a: T[]): T[] => {
    const b = [...a];
    for (let i = b.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [b[i], b[j]] = [b[j], b[i]];
    }
    return b;
};

/** 显示用：选项、排序卡片打乱（排序题不能正好是正确顺序） */
const shown = ref<string[]>([]);
const result = ref<'' | 'right' | 'wrong'>('');
const picked = ref<string | boolean | null>(null);
const seq = ref<string[]>([]);
const typed = ref('');

const prepare = () => {
    stopSpeak();
    result.value = '';
    picked.value = null;
    seq.value = [];
    typed.value = '';
    const c = props.check;
    if (c.type === 'choice') shown.value = shuffle(c.options ?? []);
    else if (c.type === 'order') {
        const items = c.items ?? [];
        let s = shuffle(items);
        for (let i = 0; i < 5 && s.join('|') === items.join('|'); i++) s = shuffle(items);
        shown.value = s;
    } else shown.value = [];
};
watch(() => props.check, prepare, { immediate: true });

/** 填空：去掉空格和标点、不分大小写比较 */
const norm = (s: string) => s.toLowerCase().replace(/[\s，。,.!！?？、；;：:“”"'‘’（）()]/g, '');

const submit = (v: string | boolean | string[]) => {
    const c = props.check;
    if (result.value) return;
    let ok = false;
    if (c.type === 'choice') {
        picked.value = v as string;
        ok = v === c.answer?.[0];
    } else if (c.type === 'judge') {
        picked.value = v as boolean;
        ok = v === !!c.right;
    } else if (c.type === 'order') ok = (v as string[]).join('|') === (c.items ?? []).join('|');
    else ok = (c.answer ?? []).some((a) => norm(a) === norm(v as string));
    result.value = ok ? 'right' : 'wrong';
    emit('answered', ok);
};

const readOut = () => {
    const c = props.check;
    const opts = c.type === 'choice' ? shown.value.map((o, i) => `${'ABCD'[i]}，${o}`).join('；') : c.type === 'judge' ? '对，还是不对？' : c.type === 'order' ? shown.value.join('；') : '';
    speak([c.stem.replace(/（\s*）/g, '空格'), opts].filter(Boolean).join('。'));
};
onBeforeUnmount(stopSpeak);
</script>

<style scoped>
.cq {
    display: flex;
    flex-direction: column;
    gap: 12px;
}
.q-row {
    display: flex;
    gap: 10px;
    align-items: flex-start;
}
.stem {
    flex: 1;
    margin: 0;
    font-size: 18px;
    line-height: 1.6;
    color: var(--k-strong, #f8fafc);
}
.read {
    flex: none;
    border: 1px solid rgba(248, 250, 252, 0.16);
    background: transparent;
    color: var(--k-strong, #f8fafc);
    border-radius: 8px;
    padding: 4px 8px;
    cursor: pointer;
}
.opts {
    display: flex;
    flex-direction: column;
    gap: 8px;
}
.opts.row {
    flex-direction: row;
}
.opts.row .opt {
    flex: 1;
    justify-content: center;
}
.opt {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid rgba(248, 250, 252, 0.14);
    background: rgba(248, 250, 252, 0.03);
    color: var(--k-strong, #f8fafc);
    font: inherit;
    font-size: 15px;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.2s;
}
.opt:hover:not(:disabled) {
    border-color: var(--c);
}
.opt:disabled {
    cursor: default;
}
.opt i {
    font-style: normal;
    font: 600 12px ui-monospace, Consolas, monospace;
    color: var(--k-muted, #94a3b8);
}
.opt.right {
    border-color: #34d399;
    background: rgba(52, 211, 153, 0.14);
}
.opt.wrong {
    border-color: rgba(248, 113, 113, 0.7);
    background: rgba(248, 113, 113, 0.1);
    animation: shake 0.35s;
}
.order {
    display: flex;
    flex-direction: column;
    gap: 10px;
}
.seq {
    list-style: none;
    margin: 0;
    padding: 10px;
    min-height: 52px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    border: 1px dashed color-mix(in srgb, var(--c) 50%, transparent);
    border-radius: 12px;
}
.seq .ph {
    color: var(--k-faint, #64748b);
    font-size: 14px;
    padding: 6px;
}
.seq button {
    width: 100%;
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 8px 12px;
    border-radius: 10px;
    border: 1px solid rgba(248, 250, 252, 0.16);
    background: color-mix(in srgb, var(--c) 14%, transparent);
    color: var(--k-strong, #f8fafc);
    font: inherit;
    text-align: left;
    cursor: pointer;
}
.seq button b {
    font: 600 12px ui-monospace, Consolas, monospace;
    color: var(--c);
}
.seq li.ok button {
    border-color: #34d399;
}
.seq li.bad button {
    border-color: rgba(248, 113, 113, 0.7);
}
.pool {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.chip {
    padding: 8px 12px;
    border-radius: 999px;
    border: 1px solid rgba(248, 250, 252, 0.2);
    background: rgba(248, 250, 252, 0.05);
    color: var(--k-strong, #f8fafc);
    font: inherit;
    cursor: pointer;
}
.chip:hover:not(:disabled) {
    border-color: var(--c);
}
.fill {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
}
.fill input {
    flex: 1;
    min-width: 160px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid rgba(248, 250, 252, 0.2);
    background: rgba(248, 250, 252, 0.05);
    color: var(--k-strong, #f8fafc);
    font: inherit;
    font-size: 16px;
}
.answer {
    width: 100%;
    margin: 0;
    font-size: 14px;
    color: #6ee7b7;
}
.res {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 12px;
    border-radius: 10px;
    font-size: 14px;
    line-height: 1.6;
}
.res.right {
    background: rgba(52, 211, 153, 0.1);
    color: #a7f3d0;
}
.res.wrong {
    background: rgba(252, 211, 77, 0.1);
    color: #fde68a;
}
.row-btns {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
}
.go,
.ghost {
    padding: 8px 16px;
    border-radius: 10px;
    font: inherit;
    cursor: pointer;
}
.go {
    border: none;
    background: var(--c);
    color: #0b1036;
    font-weight: 600;
}
.go:disabled,
.ghost:disabled {
    opacity: 0.45;
    cursor: default;
}
.ghost {
    border: 1px solid rgba(248, 250, 252, 0.2);
    background: transparent;
    color: var(--k-strong, #f8fafc);
}
@keyframes shake {
    25% {
        transform: translateX(-4px);
    }
    75% {
        transform: translateX(4px);
    }
}
@media (prefers-reduced-motion: reduce) {
    .opt.wrong {
        animation: none;
    }
}
</style>
