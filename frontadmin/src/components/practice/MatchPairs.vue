<template>
    <div class="match">
        <div class="muted center">先点左边，再点右边和它配对的那个{{ mistakes ? ` · 连错 ${mistakes} 次` : '' }}</div>
        <div class="cols">
            <div class="col">
                <button
                    v-for="(p, i) in pairs"
                    :key="'l' + i"
                    type="button"
                    class="card"
                    :class="{ on: pickLeft === i, done: matched.has(i), shake: shakeLeft === i, en: isEnText(p.left) }"
                    :disabled="matched.has(i) || disabled"
                    @click="clickLeft(i)"
                >
                    {{ p.left }}
                </button>
            </div>
            <div class="col">
                <button
                    v-for="j in rightOrder"
                    :key="'r' + j"
                    type="button"
                    class="card right"
                    :class="{ done: matched.has(j), shake: shakeRight === j, big: isEmoji(pairs[j].right) }"
                    :disabled="matched.has(j) || disabled"
                    @click="clickRight(j)"
                >
                    {{ pairs[j].right }}
                </button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Question } from '@/api/practice';
import { parsePairs } from '@/utils/practice';
import { speak } from '@/utils/speech';

const props = defineProps<{ question: Question; disabled?: boolean }>();
/** 全部配对完成：连错次数 */
const emit = defineEmits<{ done: [mistakes: number] }>();

const pairs = computed(() => parsePairs(props.question));
/** 右侧打乱，保证不和左侧顺序完全一样 */
const shuffle = (n: number) => {
    const a = Array.from({ length: n }, (_, i) => i);
    for (let k = 0; k < 6; k++) {
        for (let i = n - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        if (n < 2 || a.some((x, i) => x !== i)) break;
    }
    return a;
};
const rightOrder = ref(shuffle(pairs.value.length));
const matched = ref(new Set<number>());
const pickLeft = ref<number | null>(null);
const shakeLeft = ref<number | null>(null);
const shakeRight = ref<number | null>(null);
const mistakes = ref(0);

const isEmoji = (s: string) => /^\p{Extended_Pictographic}/u.test(s) && [...s].length <= 3;
const isEnText = (s: string) => /^[A-Za-z' ]+$/.test(s);

const clickLeft = (i: number) => {
    pickLeft.value = i;
    const t = pairs.value[i].left;
    if (isEnText(t)) speak(t, { lang: 'en-US', rate: 0.85 });
};
const clickRight = (j: number) => {
    const i = pickLeft.value;
    if (i === null) {
        shakeRight.value = j;
        setTimeout(() => (shakeRight.value = null), 350);
        return;
    }
    if (i === j) {
        matched.value = new Set(matched.value).add(i);
        pickLeft.value = null;
        if (matched.value.size === pairs.value.length) setTimeout(() => emit('done', mistakes.value), 300);
    } else {
        mistakes.value++;
        shakeLeft.value = i;
        shakeRight.value = j;
        setTimeout(() => {
            shakeLeft.value = null;
            shakeRight.value = null;
        }, 350);
    }
};
</script>

<style scoped>
.match {
    display: flex;
    flex-direction: column;
    gap: 12px;
}
.center {
    text-align: center;
}
.cols {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 28px;
}
.col {
    display: flex;
    flex-direction: column;
    gap: 10px;
}
.card {
    min-height: 58px;
    border-radius: 14px;
    border: 3px solid var(--sb-border);
    background: var(--sb-surface);
    font-size: 19px;
    font-weight: 600;
    color: var(--sb-text);
    cursor: pointer;
    transition: transform 0.12s, border-color 0.12s, opacity 0.2s;
    padding: 6px 10px;
}
.card.big {
    font-size: 32px;
}
.card:hover:not(:disabled) {
    transform: translateY(-2px);
    border-color: var(--sb-primary-border);
}
.card.on {
    border-color: var(--sb-primary-light);
    background: var(--sb-primary-soft);
}
.card.done {
    border-color: #b2f2bb;
    background: #ebfbee;
    opacity: 0.55;
    cursor: default;
}
.card.shake {
    border-color: #ff8787;
    animation: shake 0.35s;
}
@keyframes shake {
    0%,
    100% {
        transform: translateX(0);
    }
    25% {
        transform: translateX(-6px);
    }
    75% {
        transform: translateX(6px);
    }
}
@media (max-width: 640px) {
    .cols {
        gap: 12px;
    }
    .card {
        font-size: 16px;
    }
}
@media (prefers-reduced-motion: reduce) {
    .card.shake {
        animation: none;
    }
}
</style>
