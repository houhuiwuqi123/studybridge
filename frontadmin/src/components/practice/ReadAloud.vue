<template>
    <div class="read">
        <div v-if="recite && question.meaning" class="title">📜 {{ question.meaning }}</div>
        <div class="target" :class="{ en: isEn, long: question.stem.length > 30, masked: recite && !showResult && !peeking }">
            <template v-if="showResult && result">
                <span v-for="(t, i) in result.tokens" :key="i" :class="{ ok: !t.skip && t.ok, miss: !t.skip && !t.ok }">{{ t.text }}</span>
            </template>
            <template v-else-if="recite && !peeking">{{ masked }}</template>
            <template v-else>{{ question.stem }}</template>
        </div>
        <div v-if="!recite && question.meaning" class="meaning">{{ question.meaning }}</div>
        <div v-if="recite && !showResult" class="muted">{{ peeking ? '记住了吗？马上就要盖住啦…' : '闭上眼睛想一想，准备好就点麦克风，一口气背下来' }}</div>

        <div v-if="recite" class="hints">
            <button type="button" class="hint-btn" :disabled="firstHint || listening || disabled" @click="firstHint = true">💡 首字提示 <small>-{{ RECITE_PENALTY.first }}分</small></button>
            <button type="button" class="hint-btn" :disabled="peeking || listening || disabled" @click="peek">👀 看一眼原文 <small>-{{ RECITE_PENALTY.peek }}分</small></button>
        </div>

        <div class="actions">
            <button v-if="!recite" type="button" class="listen" :disabled="listening" @click="demo">🔊 听示范</button>
            <button type="button" class="mic" :class="{ on: listening }" :disabled="!canRecognize || disabled" :aria-label="listening ? '读完了' : '开始跟读'" @click="toggle">
                <n-icon :size="34"><mic-outline v-if="!listening" /><stop v-else /></n-icon>
            </button>
            <span class="tip">{{ listening ? `${verb}完点一下` : result ? `再${verb}一次` : `点麦克风开始${verb}` }}</span>
        </div>

        <VoiceWave v-if="listening" :levels="levels" />
        <div v-if="listening && interim" class="interim">{{ interim }}</div>

        <div v-if="showResult" class="score">
            <span class="stars">
                <span v-for="n in 3" :key="n" :class="{ lit: n <= stars }">★</span>
            </span>
            <b>{{ finalScore }} 分</b>
            <span class="muted">{{ comment }}<template v-if="penalty">（用了提示，扣 {{ penalty }} 分）</template></span>
        </div>
        <div v-if="!canRecognize" class="muted center">当前浏览器不支持语音识别（请用 Chrome / Edge），{{ recite ? '可以背给爸爸妈妈听' : '可以先听示范' }}，再点「跳过」</div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { MicOutline, Stop } from '@vicons/ionicons5';
import VoiceWave from '@/components/tutor/VoiceWave.vue';
import type { Question } from '@/api/practice';
import { canRecognize, createRecognizer, listenLevels, speak, stopSpeak, type Recognizer } from '@/utils/speech';
import { RECITE_PENALTY, compareRead, reciteMask, type ReadToken } from '@/utils/practice';
import { starsOf } from '@/utils/study';

const props = defineProps<{ question: Question; disabled?: boolean }>();
/** 每读完一次回调（得分、识别文字），由外层决定是否允许再读 */
const emit = defineEmits<{ result: [score: number, spoken: string] }>();

const message = useMessage();
const isEn = computed(() => props.question.lang === 'en-US');
const listening = ref(false);
const interim = ref('');
const levels = ref<number[] | null>(null);
const result = ref<{ tokens: ReadToken[]; score: number } | null>(null);
const showResult = computed(() => !!result.value && !listening.value);

// ---------------------------------------------------------------- 背诵：原文盖住，可以用提示（扣分）
const recite = computed(() => props.question.type === 'recite');
const verb = computed(() => (recite.value ? '背' : '读'));
const firstHint = ref(false);
const peeked = ref(false);
const peeking = ref(false);
let peekTimer = 0;
const peek = () => {
    peeked.value = true;
    peeking.value = true;
    clearTimeout(peekTimer);
    peekTimer = window.setTimeout(() => (peeking.value = false), Math.min(8000, 2500 + props.question.stem.length * 120));
};
/** 中文古诗、课文一句一行，更容易看出结构 */
const masked = computed(() => {
    const m = reciteMask(props.question.stem, firstHint.value, props.question.lang);
    return isEn.value ? m : m.replace(/([。！？；])(?!\n|$)/g, '$1\n');
});
const penalty = computed(() => (recite.value ? (firstHint.value ? RECITE_PENALTY.first : 0) + (peeked.value ? RECITE_PENALTY.peek : 0) : 0));
const finalScore = computed(() => Math.max(0, (result.value?.score ?? 0) - penalty.value));

const stars = computed(() => starsOf(finalScore.value));
const comment = computed(() => {
    const s = finalScore.value;
    if (recite.value) {
        if (s >= 90) return '背得滚瓜烂熟！';
        if (s >= 60) return '背下来啦，红色的地方再记一记';
        if (s >= 30) return '记住一部分了，看看红色的地方再背一次';
        return '还不太熟，先读几遍再来背吧';
    }
    if (s >= 90) return '读得太棒了！';
    if (s >= 70) return '很不错，红色的地方再练练';
    if (s >= 40) return '有进步空间，先听一遍示范吧';
    return '没听清楚，靠近麦克风大声读一次';
});

const demo = () => speak(props.question.stem, { lang: props.question.lang, rate: isEn.value ? 0.85 : 0.9 });

let rec: Recognizer | null = null;
let closeLevels: (() => void) | null = null;
let finalText = '';
const stopLevels = () => {
    closeLevels?.();
    closeLevels = null;
    levels.value = null;
};

const toggle = async () => {
    if (listening.value) {
        rec?.stop();
        return;
    }
    stopSpeak();
    peeking.value = false;
    finalText = '';
    interim.value = '';
    rec = createRecognizer(
        {
            onText: (t, final) => {
                interim.value = t;
                if (final) finalText = t;
            },
            onEnd: () => {
                listening.value = false;
                stopLevels();
                // 背诵是连续识别，最新的中间结果就是全部内容
                const spoken = (recite.value ? interim.value || finalText : finalText || interim.value).trim();
                if (!spoken) return;
                result.value = compareRead(props.question.stem, spoken, props.question.lang);
                emit('result', finalScore.value, spoken);
            },
            onError: (msg) => message.warning(msg),
        },
        props.question.lang,
        recite.value,
    );
    if (!rec) return;
    listening.value = true;
    rec.start();
    closeLevels = await listenLevels(24, (l) => (levels.value = l));
    if (!listening.value) stopLevels();
};

onBeforeUnmount(() => {
    clearTimeout(peekTimer);
    rec?.abort();
    stopLevels();
    stopSpeak();
});
</script>

<style scoped>
.read {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
}
.target {
    font-size: 30px;
    line-height: 1.7;
    text-align: center;
    font-weight: 600;
    color: #2b2b2b;
    white-space: pre-wrap;
    letter-spacing: 2px;
}
.target.masked {
    color: var(--sb-text-4);
    letter-spacing: 4px;
}
.title {
    font-size: 18px;
    font-weight: 600;
    color: var(--sb-text-2);
}
.hints {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    justify-content: center;
}
.hint-btn {
    border: 2px solid #ffe066;
    background: #fff9db;
    color: #e67700;
    border-radius: 20px;
    padding: 6px 14px;
    font-size: 14px;
    cursor: pointer;
}
.hint-btn:disabled {
    opacity: 0.5;
    cursor: default;
}
.hint-btn small {
    color: var(--sb-text-4);
}
.target.en {
    letter-spacing: 0;
}
.target.long {
    font-size: 22px;
    text-align: left;
}
.target .ok {
    color: #2f9e44;
}
.target .miss {
    color: #e03131;
    text-decoration: underline wavy #ffa8a8;
    text-underline-offset: 6px;
}
.meaning {
    color: var(--sb-text-3);
    font-size: 15px;
}
.actions {
    display: flex;
    align-items: center;
    gap: 18px;
}
.listen {
    border: 2px solid #a5d8ff;
    background: #e7f5ff;
    color: #1864ab;
    border-radius: 22px;
    padding: 8px 16px;
    font-size: 15px;
    cursor: pointer;
}
.mic {
    width: 76px;
    height: 76px;
    border-radius: 50%;
    border: none;
    color: #fff;
    background: radial-gradient(circle at 35% 30%, var(--sb-primary-light), var(--sb-primary));
    box-shadow: 0 6px 18px rgba(247, 103, 7, 0.35);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
}
.mic:disabled {
    background: var(--sb-border-strong);
    box-shadow: none;
    cursor: not-allowed;
}
.mic.on {
    background: radial-gradient(circle at 35% 30%, #ff8787, #e03131);
    animation: pulse 1.2s infinite;
}
.tip {
    color: var(--sb-text-3);
    font-size: 14px;
    min-width: 90px;
    white-space: nowrap;
}
.interim {
    color: var(--sb-text-3);
}
.score {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 18px;
}
.stars span {
    font-size: 30px;
    color: var(--sb-border-strong);
}
.stars .lit {
    color: #fab005;
}
.center {
    text-align: center;
}
@keyframes pulse {
    0% {
        box-shadow: 0 0 0 0 rgba(224, 49, 49, 0.45);
    }
    100% {
        box-shadow: 0 0 0 20px rgba(224, 49, 49, 0);
    }
}
@media (max-width: 640px) {
    .target {
        font-size: 24px;
    }
    .target.long {
        font-size: 18px;
    }
}
</style>
