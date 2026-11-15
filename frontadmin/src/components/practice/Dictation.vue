<template>
    <div class="dict">
        <div class="play">
            <button type="button" class="big" :class="{ on: playing }" :disabled="!canSpeak" aria-label="播放听写内容" @click="play(1)">
                <span class="icon">{{ playing ? '🔊' : '🎧' }}</span>
                <span>{{ played ? '再听一遍' : '听一听' }}</span>
            </button>
            <button type="button" class="slow" :disabled="!canSpeak" @click="play(0.6)">🐢 慢一点</button>
        </div>
        <div class="tips">
            <span v-if="question.meaning" class="meaning">提示：{{ question.meaning }}</span>
            <span class="muted">{{ isEn ? `共 ${letters} 个字母` : `共 ${letters} 个字` }} · 已听 {{ played }} 遍</span>
        </div>
        <div v-if="!canSpeak" class="muted center">当前浏览器不能朗读，请爸爸妈妈帮忙读：{{ question.stem }}</div>

        <!-- 本子上写：对照答案自评 -->
        <template v-if="paper">
            <div class="check">
                <div class="muted">对一对，你写的和这个一样吗？</div>
                <div class="word" :class="{ en: isEn }">{{ answers[0] }}</div>
                <div v-if="question.phonetic" class="muted">{{ question.phonetic }}</div>
                <div v-if="phase === 'answering'" class="self">
                    <button type="button" class="right-btn" @click="emit('submit', PAPER_RIGHT)">✔ 写对了</button>
                    <button type="button" class="wrong-btn" @click="emit('submit', PAPER_WRONG)">✘ 写错了</button>
                </div>
            </div>
        </template>

        <!-- 输入作答 -->
        <template v-else>
            <div class="input-row">
                <n-input
                    ref="inputRef"
                    v-model:value="value"
                    size="large"
                    round
                    :disabled="phase !== 'answering'"
                    :placeholder="isEn ? '把听到的单词写下来' : '把听到的字词写下来'"
                    :input-props="{ autocomplete: 'off', autocapitalize: 'off', spellcheck: false }"
                    :status="phase === 'wrong' || phase === 'revealed' ? 'error' : phase === 'correct' ? 'success' : undefined"
                    @keydown.enter.prevent="submitTyped"
                />
                <n-button type="primary" size="large" round :disabled="phase !== 'answering' || !value.trim()" @click="submitTyped">提交</n-button>
            </div>
            <div v-if="phase === 'revealed' && last && !isPaper(last)" class="diff" aria-label="正确写法，红色是写错或漏写的地方">
                <span v-for="(c, i) in marks" :key="i" :class="{ miss: !c.ok }">{{ c.text }}</span>
                <span class="muted mine">你写的：{{ last }}</span>
            </div>
            <div v-if="phase === 'answering' && !lastTyped" class="paper-row">
                <n-button quaternary size="small" round @click="paper = true">📒 我写在本子上了，对答案</n-button>
            </div>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Question } from '@/api/practice';
import { canSpeak, speak, stopSpeak } from '@/utils/speech';
import { PAPER_RIGHT, PAPER_WRONG, dictationAnswers, isPaper, markChars } from '@/utils/practice';

const props = defineProps<{
    question: Question;
    phase: 'answering' | 'correct' | 'wrong' | 'revealed';
    /** 最近一次提交的答案 */
    last: string;
}>();
/** 提交输入的答案，或本子自评结果 PAPER_RIGHT / PAPER_WRONG */
const emit = defineEmits<{ submit: [answer: string] }>();

const isEn = computed(() => props.question.lang === 'en-US');
const answers = computed(() => dictationAnswers(props.question));
const letters = computed(() => [...answers.value[0].replace(/\s+/g, '')].length);
const marks = computed(() => markChars(answers.value[0], props.last));
const value = ref('');
const paper = ref(false);
const played = ref(0);
const playing = ref(false);
/** 已经输入作答过一次，就不再切换到本子模式（避免看答案后再自评） */
const lastTyped = computed(() => !!props.last && !isPaper(props.last));
const inputRef = ref<{ focus: () => void } | null>(null);

/** 中文词语后面读一遍提示（如“荷花的荷”），帮助区分同音字 */
const play = (rate: number) => {
    played.value++;
    playing.value = true;
    const q = props.question;
    const text = !isEn.value && q.example ? `${q.stem}，${q.example}` : q.stem;
    speak(text, { lang: q.lang, rate: isEn.value ? rate * 0.85 : rate * 0.9, onEnd: () => (playing.value = false) });
};

const submitTyped = () => {
    if (props.phase !== 'answering' || !value.value.trim()) return;
    emit('submit', value.value.trim());
};

// 再试一次时清空输入
watch(
    () => props.phase,
    (p) => {
        if (p === 'answering' && !paper.value) {
            value.value = '';
            nextTick(() => inputRef.value?.focus());
        }
    },
);

onMounted(() => {
    // 自动读一遍，稍等弹窗动画结束
    setTimeout(() => canSpeak && play(1), 400);
    nextTick(() => inputRef.value?.focus());
});
onBeforeUnmount(stopSpeak);
</script>

<style scoped>
.dict {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
}
.play {
    display: flex;
    align-items: center;
    gap: 14px;
}
.big {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    width: 120px;
    height: 120px;
    border-radius: 50%;
    border: none;
    color: #fff;
    font-size: 16px;
    background: radial-gradient(circle at 35% 30%, #74c0fc, #1c7ed6);
    box-shadow: 0 6px 18px rgba(28, 126, 214, 0.35);
    cursor: pointer;
    justify-content: center;
}
.big .icon {
    font-size: 40px;
}
.big.on {
    animation: pulse 1.2s infinite;
}
.big:disabled,
.slow:disabled {
    opacity: 0.5;
    cursor: not-allowed;
}
.slow {
    border: 2px solid #a5d8ff;
    background: #e7f5ff;
    color: #1864ab;
    border-radius: 22px;
    padding: 8px 16px;
    font-size: 15px;
    cursor: pointer;
}
.tips {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
}
.meaning {
    font-size: 17px;
    color: var(--sb-text-2);
}
.input-row {
    display: flex;
    gap: 10px;
    width: 100%;
    max-width: 460px;
}
.input-row :deep(.n-input) {
    font-size: 22px;
}
.paper-row {
    display: flex;
    justify-content: center;
}
.check {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    background: var(--sb-surface);
    border: 2px dashed var(--sb-primary-border);
    border-radius: 16px;
    padding: 14px 28px;
}
.word,
.diff {
    font-size: 34px;
    font-weight: 700;
    letter-spacing: 4px;
    color: var(--sb-text);
}
.word.en {
    letter-spacing: 1px;
}
.diff {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: center;
    gap: 2px;
}
.diff .miss {
    color: #e03131;
    text-decoration: underline wavy #ffa8a8;
    text-underline-offset: 6px;
}
.diff .mine {
    width: 100%;
    text-align: center;
    font-size: 14px;
    font-weight: 400;
    letter-spacing: 0;
}
.self {
    display: flex;
    gap: 14px;
    margin-top: 6px;
}
.self button {
    border: none;
    border-radius: 24px;
    padding: 10px 22px;
    font-size: 17px;
    cursor: pointer;
}
.right-btn {
    background: #d3f9d8;
    color: #2b8a3e;
}
.wrong-btn {
    background: #ffe3e3;
    color: #c92a2a;
}
.center {
    text-align: center;
}
@keyframes pulse {
    0% {
        box-shadow: 0 0 0 0 rgba(28, 126, 214, 0.45);
    }
    100% {
        box-shadow: 0 0 0 20px rgba(28, 126, 214, 0);
    }
}
@media (prefers-reduced-motion: reduce) {
    .big.on {
        animation: none;
    }
}
</style>
