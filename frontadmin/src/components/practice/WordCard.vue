<template>
    <div class="word">
        <button type="button" class="card" :class="{ flipped }" :aria-label="flipped ? '翻回正面' : '翻到背面看意思'" @click="flipped = !flipped">
            <div class="face front">
                <span class="emoji">{{ question.emoji || '🔤' }}</span>
                <b class="text">{{ question.stem }}</b>
                <span v-if="question.phonetic" class="phonetic">{{ question.phonetic }}</span>
                <span class="hint">点卡片看意思</span>
            </div>
            <div class="face back">
                <b class="text">{{ question.meaning }}</b>
                <span v-if="question.example" class="example">{{ question.example }}</span>
                <span class="hint">点卡片翻回去</span>
            </div>
        </button>
        <div class="sounds">
            <button type="button" @click="say(question.stem)">🔊 读单词</button>
            <button v-if="question.example" type="button" @click="say(question.example)">🔊 读例句</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import type { Question } from '@/api/practice';
import { speak } from '@/utils/speech';

const props = defineProps<{ question: Question }>();
const flipped = ref(false);

const say = (text: string) => speak(text, { lang: props.question.lang || 'en-US', rate: 0.8, pitch: 1 });

// 出现新单词时自动读一遍
watch(
    () => props.question.id,
    () => {
        flipped.value = false;
        say(props.question.stem);
    },
);
onMounted(() => say(props.question.stem));
</script>

<style scoped>
.word {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
}
.card {
    width: min(340px, 100%);
    height: 230px;
    border: none;
    background: none;
    padding: 0;
    perspective: 1000px;
    cursor: pointer;
    position: relative;
}
.face {
    position: absolute;
    inset: 0;
    border-radius: 20px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    backface-visibility: hidden;
    transition: transform 0.5s;
    padding: 16px;
}
.front {
    background: linear-gradient(160deg, #e7f5ff, #d0ebff);
    border: 3px solid #a5d8ff;
}
.back {
    background: linear-gradient(160deg, #fff9db, #fff3bf);
    border: 3px solid #ffe066;
    transform: rotateY(180deg);
}
.flipped .front {
    transform: rotateY(-180deg);
}
.flipped .back {
    transform: rotateY(0);
}
.emoji {
    font-size: 54px;
}
.text {
    font-size: 34px;
    color: var(--sb-text);
}
.back .text {
    font-size: 28px;
}
.phonetic {
    color: #1971c2;
    font-size: 17px;
}
.example {
    color: var(--sb-text-2);
    font-size: 15px;
    text-align: center;
}
.hint {
    position: absolute;
    bottom: 10px;
    font-size: 12px;
    color: var(--sb-text-3);
}
.sounds {
    display: flex;
    gap: 10px;
}
.sounds button {
    border: 2px solid #a5d8ff;
    background: var(--sb-surface);
    color: #1864ab;
    border-radius: 20px;
    padding: 6px 14px;
    font-size: 15px;
    cursor: pointer;
}
@media (prefers-reduced-motion: reduce) {
    .face {
        transition: none;
    }
}
</style>
