<template>
    <div class="order">
        <div v-if="question.meaning" class="meaning">意思是：{{ question.meaning }}</div>
        <div class="slot" :class="{ ok: phase === 'correct', bad: phase === 'wrong' || phase === 'revealed' }" aria-live="polite">
            <button v-for="(c, i) in picked" :key="'p' + i" type="button" class="chip on" :disabled="phase !== 'answering'" @click="unpick(i)">{{ chunks[c] }}</button>
            <span v-if="!picked.length" class="muted">点下面的词块，按顺序拼成一句话</span>
        </div>
        <div class="pool">
            <button v-for="i in pool" :key="'c' + i" type="button" class="chip" :disabled="phase !== 'answering'" @click="pick(i)">{{ chunks[i] }}</button>
        </div>
        <div class="actions">
            <n-button round :disabled="phase !== 'answering' || !picked.length" @click="picked = []">重来</n-button>
            <n-button v-if="isEn && canSpeak" round :disabled="!picked.length" @click="speak(sentence, { lang: question.lang, rate: 0.85 })">🔊 读一读</n-button>
            <n-button type="primary" round :disabled="phase !== 'answering' || pool.length > 0" @click="emit('submit', sentence)">提交</n-button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Question } from '@/api/practice';
import { joinChunks, orderChunks } from '@/utils/practice';
import { canSpeak, speak } from '@/utils/speech';

const props = defineProps<{ question: Question; phase: 'answering' | 'correct' | 'wrong' | 'revealed' }>();
const emit = defineEmits<{ submit: [sentence: string] }>();

const isEn = computed(() => props.question.lang === 'en-US');
const chunks = computed(() => orderChunks(props.question));
/** 打乱后的词块下标，避免和正确顺序一样 */
const shuffled = (() => {
    const n = chunks.value.length;
    const a = Array.from({ length: n }, (_, i) => i);
    for (let k = 0; k < 6; k++) {
        for (let i = n - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        if (n < 2 || a.some((x, i) => x !== i)) break;
    }
    return a;
})();
const picked = ref<number[]>([]);
const pool = computed(() => shuffled.filter((i) => !picked.value.includes(i)));
const sentence = computed(() => joinChunks(picked.value.map((i) => chunks.value[i]), props.question.lang));

const pick = (i: number) => {
    picked.value.push(i);
    if (isEn.value) speak(chunks.value[i], { lang: 'en-US', rate: 0.9 });
};
const unpick = (k: number) => picked.value.splice(k, 1);

// 再试一次时清空
watch(
    () => props.phase,
    (p) => p === 'answering' && (picked.value = []),
);
</script>

<style scoped>
.order {
    display: flex;
    flex-direction: column;
    gap: 16px;
}
.meaning {
    font-size: 17px;
    color: var(--sb-text-2);
    text-align: center;
}
.slot {
    min-height: 74px;
    border: 3px dashed var(--sb-primary-border);
    border-radius: 16px;
    padding: 12px;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    background: var(--sb-surface);
}
.slot.ok {
    border-color: #8ce99a;
    border-style: solid;
    background: #ebfbee;
}
.slot.bad {
    border-color: #ffa8a8;
    border-style: solid;
}
.pool {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    justify-content: center;
    min-height: 50px;
}
.chip {
    border: 2px solid #a5d8ff;
    background: #e7f5ff;
    color: #1864ab;
    border-radius: 12px;
    padding: 8px 16px;
    font-size: 20px;
    font-weight: 600;
    cursor: pointer;
    transition: transform 0.12s;
}
.chip:hover:not(:disabled) {
    transform: translateY(-2px);
}
.chip.on {
    border-color: var(--sb-primary-border);
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
}
.chip:disabled {
    cursor: default;
}
.actions {
    display: flex;
    justify-content: center;
    gap: 10px;
}
</style>
