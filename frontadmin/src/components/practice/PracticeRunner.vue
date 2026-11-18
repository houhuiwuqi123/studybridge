<template>
    <div class="runner">
        <header class="top">
            <div class="title">
                <b>{{ title }}</b>
                <span class="muted">{{ finished ? '练习完成' : `第 ${index + 1} / ${questions.length} 题 · ${QUESTION_TYPES[q?.type ?? 'choice'].label}` }}</span>
            </div>
            <div class="dots" aria-hidden="true">
                <i v-for="(r, i) in records" :key="i" :class="dotClass(r, i)" />
            </div>
            <n-button quaternary circle title="退出" @click="emit('close')">
                <template #icon>
                    <n-icon><close-outline /></n-icon>
                </template>
            </n-button>
        </header>

        <!-- 答题 -->
        <section v-if="!finished && q" :key="q.id" class="body">
            <div v-if="['choice', 'judge', 'fill'].includes(q.type)" class="stem">
                {{ q.stem }}
                <button v-if="canSpeak" type="button" class="speak" title="读题" @click="speak(q.stem, { lang: q.lang })">🔊</button>
            </div>
            <div v-else-if="q.type === 'make'" class="stem">
                ✍️ 用“<b class="make-word">{{ q.stem }}</b>”造一个句子
                <button v-if="canSpeak" type="button" class="speak" title="读一读这个词" @click="speak(q.stem, { lang: q.lang })">🔊</button>
            </div>
            <div v-else-if="q.type === 'read'" class="stem small">{{ q.lang === 'en-US' ? '🎙️ 跟我读：' : '🎙️ 大声朗读：' }}</div>
            <div v-else-if="q.type === 'dictation'" class="stem small">🎧 听写：仔细听，把听到的{{ q.lang === 'en-US' ? '单词' : '字词' }}写下来</div>
            <div v-else-if="q.type === 'recite'" class="stem small">📜 背诵检查：不看书，背给{{ tutor.config.name }}听</div>
            <div v-else-if="q.type === 'listen'" class="listen-head">
                <button type="button" class="listen-play" :disabled="!canSpeak" aria-label="播放" @click="playListen">🔊</button>
                <span class="stem small">👂 听一听，选出对应的图</span>
            </div>
            <div v-else-if="q.type === 'match'" class="stem small">🔗 连连看：把意思相同的配成一对</div>
            <div v-else-if="q.type === 'order'" class="stem small">🧩 拼句子：把词块排成正确的句子</div>
            <div v-else-if="q.type === 'dialog'" class="stem small">💬 情景对话：和 {{ q.emoji || '🧑' }} 用英语聊一聊</div>

            <!-- 选择 / 判断 / 听音选图 -->
            <div v-if="q.type === 'choice' || q.type === 'judge' || q.type === 'listen'" class="options" :class="{ judge: q.type === 'judge', pics: q.type === 'listen' }">
                <button
                    v-for="o in optionList"
                    :key="o.value"
                    type="button"
                    class="option"
                    :class="optionClass(o.value)"
                    :disabled="phase !== 'answering'"
                    @click="answerWith(o.value)"
                >
                    <span v-if="q.type === 'choice'" class="label">{{ OPTION_LABELS[Number(o.value)] }}</span>
                    <span>{{ o.text }}</span>
                </button>
            </div>

            <!-- 填空 -->
            <div v-else-if="q.type === 'fill' || q.type === 'make'" class="fill">
                <n-input
                    ref="fillRef"
                    v-model:value="fillValue"
                    size="large"
                    round
                    :disabled="phase !== 'answering'"
                    :placeholder="q.type === 'make' ? `写一句用上“${q.stem}”的完整的话` : '在这里写答案'"
                    :status="phase === 'wrong' || phase === 'revealed' ? 'error' : phase === 'correct' ? 'success' : undefined"
                    class="fill-input"
                    @keydown.enter.prevent="fillValue.trim() && answerWith(fillValue)"
                />
                <n-button type="primary" size="large" round :disabled="phase !== 'answering' || !fillValue.trim()" @click="answerWith(fillValue)">提交</n-button>
            </div>

            <!-- 单词卡 -->
            <template v-else-if="q.type === 'word'">
                <WordCard :question="q" />
                <div v-if="phase === 'answering'" class="self">
                    <button type="button" class="known" @click="selfRate(true)">😊 认识</button>
                    <button type="button" class="unknown" @click="selfRate(false)">🤔 还不认识</button>
                </div>
            </template>

            <!-- 听写 -->
            <Dictation v-else-if="q.type === 'dictation'" :question="q" :phase="phase" :last="rec.answer" @submit="answerWith" />

            <!-- 跟读 / 背诵 -->
            <ReadAloud v-else-if="isVoice" :question="q" :disabled="phase === 'correct' || phase === 'revealed'" @result="onRead" />

            <!-- 连连看 / 拼句子 / 情景对话 -->
            <MatchPairs v-else-if="q.type === 'match'" :question="q" :disabled="phase !== 'answering'" @done="onMatched" />
            <SentenceOrder v-else-if="q.type === 'order'" :question="q" :phase="phase" @submit="answerWith" />
            <RoleDialog v-else-if="q.type === 'dialog'" :question="q" @done="onDialog" />

            <!-- 反馈 -->
            <div v-if="phase === 'correct'" class="feedback good">
                <div class="fb-title">{{ praise }}</div>
                <div v-if="q.explain" class="explain">💡 {{ q.explain }}</div>
            </div>
            <div v-else-if="phase === 'wrong'" class="feedback bad">
                <div class="fb-title">{{ q.type === 'read' ? '再读一次，会更好的！' : q.type === 'recite' ? '再背一次，看看红色的地方～' : q.type === 'dictation' ? '有个地方写得不对，再听一遍试试～' : '差一点点，再想想～' }}</div>
                <div v-if="hint" class="hint-bubble">
                    <TutorAvatar :avatar="tutor.config.avatar" :url="tutor.config.avatar_url" :size="36" />
                    <span>{{ hint }}</span>
                </div>
                <n-space justify="center">
                    <n-button v-if="hintable && !hint && !isVoice" round :loading="hinting" @click="askHint">🦉 请{{ tutor.config.name }}提示</n-button>
                    <n-button v-if="!isVoice" type="primary" round @click="retry">再试一次</n-button>
                    <n-button v-else round @click="next">先到这里，下一题</n-button>
                </n-space>
            </div>
            <div v-else-if="phase === 'revealed'" class="feedback reveal">
                <div class="fb-title">{{ q.type === 'word' ? '没关系，记住它！它已经放进错题本啦' : q.type === 'recite' ? '没关系，多读几遍就能背下来，明天再来！' : '没关系，我们看看正确答案' }}</div>
                <div v-if="q.type !== 'recite' && q.type !== 'read'" class="answer">正确答案：<b>{{ answerText(q) }}</b></div>
                <div v-if="q.explain" class="explain">💡 {{ q.explain }}</div>
            </div>

            <div v-if="phase === 'correct' || phase === 'revealed'" class="next-row">
                <n-button type="primary" size="large" round @click="next">{{ index + 1 < questions.length ? '下一题 →' : '看看成绩 🎉' }}</n-button>
            </div>
            <div v-else-if="isVoice && phase === 'answering'" class="next-row">
                <n-button round quaternary size="small" @click="skip">{{ q.type === 'recite' ? '还背不出来，跳过这题' : '读不了，跳过这题' }}</n-button>
            </div>
        </section>

        <!-- 成绩 -->
        <section v-else-if="finished" class="body result">
            <div class="big-stars">
                <span v-for="n in 3" :key="n" :class="{ lit: n <= stars }">★</span>
            </div>
            <div class="result-score">{{ score }} <small>分</small></div>
            <div class="muted">答对 {{ correctCount }} / {{ questions.length }} 题 · 用时 {{ minutes }} 分钟</div>
            <div class="cheer">{{ cheer }}</div>

            <div v-if="wrongList.length" class="wrong-list">
                <div class="wrong-head">📒 这些题会放进错题本，明天再复习一次：</div>
                <div v-for="w in wrongList" :key="w.q.id" class="wrong-item">
                    <span class="wrong-stem">{{ w.q.type === 'recite' ? `📜 背诵 ${w.q.meaning}` : w.q.type === 'word' ? w.q.stem : w.q.stem.slice(0, 40) }}</span>
                    <span v-if="w.q.type !== 'recite' && w.q.type !== 'read'" class="muted">正确答案：{{ answerText(w.q) }}</span>
                </div>
            </div>

            <template v-if="askMood">
                <div class="mood-q">练习完，心情怎么样？</div>
                <div class="moods">
                    <button v-for="m in 5" :key="m" type="button" class="mood" :class="{ on: mood === m }" @click="mood = m">
                        <span>{{ MOODS[m] }}</span>
                        <small>{{ MOOD_LABELS[m] }}</small>
                    </button>
                </div>
                <n-input v-model:value="note" type="textarea" :autosize="{ minRows: 2, maxRows: 3 }" :maxlength="200" placeholder="想对爸爸妈妈说点什么？（可以不写）" />
            </template>
            <n-button type="primary" size="large" round block :loading="submitting" style="margin-top: 16px" @click="submit">{{ submitText || (askMood ? '完成打卡 🎉' : '完成复习 🎉') }}</n-button>
        </section>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { CloseOutline } from '@vicons/ionicons5';
import TutorAvatar from '@/components/tutor/TutorAvatar.vue';
import WordCard from './WordCard.vue';
import ReadAloud from './ReadAloud.vue';
import Dictation from './Dictation.vue';
import MatchPairs from './MatchPairs.vue';
import SentenceOrder from './SentenceOrder.vue';
import RoleDialog from './RoleDialog.vue';
import { practiceHint, type AnswerRecord, type Question } from '@/api/practice';
import { useTutorStore } from '@/store/tutor';
import { canSpeak, speak, stopSpeak } from '@/utils/speech';
import { celebrate } from '@/utils/celebrate';
import { OPTION_LABELS, PAPER_RIGHT, answerText, isPaper, judge } from '@/utils/practice';
import { MOOD_LABELS, MOODS, QUESTION_TYPES, starsOf } from '@/utils/study';

const props = withDefaults(
    defineProps<{
        title: string;
        questions: Question[];
        /** 任务练习需要选心情打卡；错题复习不需要 */
        askMood?: boolean;
        submitting?: boolean;
        /** 已有提示接口的题目才能请学习助手提示（错题复习也可以） */
        hintable?: boolean;
        /** 成绩页按钮文字 */
        submitText?: string;
    }>(),
    { askMood: true, submitting: false, hintable: true },
);
const emit = defineEmits<{
    close: [];
    submit: [data: { answers: AnswerRecord[]; minutes: number; mood: number; note: string }];
}>();

const tutor = useTutorStore();
const PRAISES = ['答对啦！你真棒 🌟', '完全正确！👏', '太厉害了！继续保持 💪', '没错！你的小脑袋转得真快 🚀'];
/** 跟读 / 背诵达到这个分数算通过（背诵更难，要求低一些） */
const passOf = (q: Question) => (q.type === 'recite' ? 60 : 70);

const index = ref(0);
const records = ref<AnswerRecord[]>(props.questions.map((q) => ({ question_id: q.id, answer: '', correct: false, score: 0, attempts: 0, hinted: false })));
/** answering 作答中 / correct 答对 / wrong 答错可再试 / revealed 展示答案 */
const phase = ref<'answering' | 'correct' | 'wrong' | 'revealed'>('answering');
const selected = ref('');
const fillValue = ref('');
const fillRef = ref<{ focus: () => void } | null>(null);
const hint = ref('');
const hinting = ref(false);
const praise = ref(PRAISES[0]);
const finished = ref(false);
const startAt = Date.now();

const q = computed(() => props.questions[index.value]);
const rec = computed(() => records.value[index.value]);
/** 跟读与背诵：语音作答，不能“再试一次 / 请提示”，而是重新读 */
const isVoice = computed(() => q.value?.type === 'read' || q.value?.type === 'recite');
const optionList = computed(() =>
    q.value?.type === 'judge'
        ? [
              { value: '1', text: '✔ 对' },
              { value: '0', text: '✘ 错' },
          ]
        : (q.value?.options ?? []).map((text, i) => ({ value: String(i), text })),
);

const dotClass = (r: AnswerRecord, i: number) => {
    if (i === index.value && !finished.value) return 'current';
    if (!r.attempts) return '';
    return r.correct ? 'ok' : 'no';
};
const optionClass = (v: string) => {
    if (selected.value !== v && !(phase.value === 'revealed' && q.value.answer[0] === v)) return '';
    if (phase.value === 'revealed' && q.value.answer[0] === v) return 'right';
    if (phase.value === 'correct') return 'right';
    if (phase.value === 'wrong' || phase.value === 'revealed') return 'wrongpick';
    return 'picked';
};

const onCorrect = () => {
    phase.value = 'correct';
    praise.value = PRAISES[Math.floor(Math.random() * PRAISES.length)];
    celebrate('star');
};

/**
 * 选择 / 判断 / 填空 / 听写：第一次答错可以提示后再试，第二次答错展示答案
 * 听写写在本子上自评时已经看过答案，自评写错直接展示正确写法
 */
const answerWith = (answer: string) => {
    if (phase.value !== 'answering') return;
    selected.value = answer;
    const r = rec.value;
    r.attempts++;
    r.answer = answer;
    r.correct = isPaper(answer) ? answer === PAPER_RIGHT : judge(q.value, answer);
    r.score = r.correct ? (r.attempts === 1 ? 100 : 60) : 0;
    if (r.correct) onCorrect();
    else phase.value = r.attempts >= 2 || isPaper(answer) ? 'revealed' : 'wrong';
};

const retry = () => {
    phase.value = 'answering';
    selected.value = '';
    if (q.value.type === 'fill' || q.value.type === 'make') {
        fillValue.value = '';
        nextTick(() => fillRef.value?.focus());
    }
};

const askHint = async () => {
    hinting.value = true;
    try {
        const r = await practiceHint(q.value.id, rec.value.answer);
        hint.value = r.hint;
        rec.value.hinted = true;
        if (!tutor.muted && tutor.config.tts_enabled) speak(r.hint, { voice: tutor.config.tts_voice, rate: tutor.config.tts_rate, pitch: tutor.config.tts_pitch });
    } finally {
        hinting.value = false;
    }
};

const selfRate = (known: boolean) => {
    const r = rec.value;
    r.attempts = 1;
    r.answer = known ? 'known' : 'unknown';
    r.correct = known;
    r.score = known ? 100 : 0;
    if (known) onCorrect();
    else phase.value = 'revealed';
};

/** 跟读 / 背诵：取最好的一次；未通过可再读，最多 3 次 */
const onRead = (score: number, spoken: string) => {
    const r = rec.value;
    r.attempts++;
    if (score >= r.score) {
        r.score = score;
        r.answer = spoken;
    }
    r.correct = r.score >= passOf(q.value);
    if (r.correct) onCorrect();
    else phase.value = r.attempts >= 3 ? 'revealed' : 'wrong';
};

/** 听音选图：进入题目自动读一遍 */
const playListen = () => q.value && speak(q.value.stem, { lang: q.value.lang, rate: q.value.lang === 'en-US' ? 0.85 : 0.9 });
watch(
    () => [q.value?.id, finished.value],
    () => q.value?.type === 'listen' && !finished.value && setTimeout(playListen, 400),
    { immediate: true },
);

/** 连连看 / 情景对话这类一次性完成的互动题：60 分以上算通过 */
const finishInteractive = (score: number, answer: string) => {
    const r = rec.value;
    r.attempts = 1;
    r.answer = answer;
    r.score = score;
    r.correct = score >= 60;
    if (r.correct) onCorrect();
    else phase.value = 'revealed';
};
/** 连连看：一次没错 100，每连错一次扣 15，最低 40 */
const onMatched = (mistakes: number) => finishInteractive(Math.max(40, 100 - mistakes * 15), `mistakes:${mistakes}`);
const onDialog = (score: number, transcript: string) => finishInteractive(score, transcript);

const skip = () => {
    rec.value.attempts = Math.max(1, rec.value.attempts);
    next();
};

const next = () => {
    stopSpeak();
    if (phase.value === 'wrong' && isVoice.value) rec.value.correct = rec.value.score >= passOf(q.value);
    hint.value = '';
    selected.value = '';
    fillValue.value = '';
    if (index.value + 1 >= props.questions.length) {
        finished.value = true;
        if (stars.value === 3) celebrate('confetti');
        return;
    }
    index.value++;
    phase.value = 'answering';
    if (q.value.type === 'fill' || q.value.type === 'make') nextTick(() => fillRef.value?.focus());
};

// ---------------------------------------------------------------- 成绩
const correctCount = computed(() => records.value.filter((r) => r.correct).length);
const score = computed(() => (records.value.length ? Math.round(records.value.reduce((s, r) => s + r.score, 0) / records.value.length) : 0));
// 坚持做完就至少有 1 颗星
const stars = computed(() => Math.max(1, starsOf(score.value)));
const cheer = computed(() => {
    const wrong = records.value.filter((r) => !r.correct).length;
    if (!wrong) return score.value >= 90 ? '全部答对，太厉害了！🎉' : '全部做对啦！下次争取一次就答对，拿满分 💪';
    if (score.value >= 60) return '做得不错，错题明天再练一次就会了！';
    return '坚持做完就很棒！错题本会帮你一点点攻克它们 💪';
});
const minutes = computed(() => (finished.value ? Math.max(1, Math.round((Date.now() - startAt) / 60000)) : 0));
const wrongList = computed(() => records.value.map((r, i) => ({ r, q: props.questions[i] })).filter((x) => !x.r.correct));
const mood = ref(4);
const note = ref('');

const submit = () => emit('submit', { answers: records.value, minutes: minutes.value, mood: mood.value, note: note.value.trim() });

onMounted(() => {
    if (q.value?.type === 'fill' || q.value?.type === 'make') nextTick(() => fillRef.value?.focus());
});
</script>

<style scoped>
.runner {
    display: flex;
    flex-direction: column;
    min-height: min(640px, calc(100vh - 64px));
    background: var(--sb-paper);
}
.top {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px 18px;
    border-bottom: 2px dashed var(--sb-primary-soft);
}
.title {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
}
.title b {
    font-size: 18px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.dots {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
    max-width: 50%;
}
.dots i {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--sb-border);
}
.dots i.current {
    background: var(--sb-primary-light);
    box-shadow: 0 0 0 3px var(--sb-primary-soft);
}
.dots i.ok {
    background: #51cf66;
}
.dots i.no {
    background: #ff8787;
}
.body {
    flex: 1;
    padding: 24px 28px 28px;
    display: flex;
    flex-direction: column;
    gap: 18px;
}
.stem {
    font-size: 24px;
    line-height: 1.6;
    font-weight: 600;
    color: var(--sb-text);
    white-space: pre-wrap;
}
.stem.small {
    font-size: 16px;
    color: var(--sb-text-3);
    font-weight: 400;
}
.speak {
    border: none;
    background: none;
    cursor: pointer;
    font-size: 20px;
    vertical-align: middle;
}
.options {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
}
.option {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 16px 18px;
    border-radius: 16px;
    border: 3px solid var(--sb-border);
    background: var(--sb-surface);
    font-size: 19px;
    text-align: left;
    cursor: pointer;
    transition: transform 0.12s, border-color 0.12s;
    color: var(--sb-text);
}
.option:hover:not(:disabled) {
    transform: translateY(-2px);
    border-color: var(--sb-primary-border);
}
.option:disabled {
    cursor: default;
}
.option .label {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: var(--sb-fill);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 700;
    flex-shrink: 0;
}
.option.picked {
    border-color: var(--sb-primary-light);
}
.option.right {
    border-color: #51cf66;
    background: #ebfbee;
}
.option.wrongpick {
    border-color: #ff8787;
    background: #fff5f5;
    animation: shake 0.35s;
}
.listen-head {
    display: flex;
    align-items: center;
    gap: 14px;
}
.listen-play {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    border: none;
    font-size: 28px;
    background: radial-gradient(circle at 35% 30%, #74c0fc, #1c7ed6);
    box-shadow: 0 6px 18px rgba(28, 126, 214, 0.35);
    cursor: pointer;
}
.options.pics .option {
    justify-content: center;
    font-size: 54px;
    padding: 14px;
    min-height: 110px;
}
.options.pics .option .label {
    display: none;
}
.options.judge .option {
    justify-content: center;
    font-size: 24px;
    padding: 22px;
}
.fill {
    display: flex;
    gap: 10px;
    align-items: center;
}
.fill-input {
    font-size: 20px;
}
.self {
    display: flex;
    justify-content: center;
    gap: 16px;
}
.self button {
    border: none;
    border-radius: 24px;
    padding: 12px 24px;
    font-size: 18px;
    cursor: pointer;
}
.known {
    background: #d3f9d8;
    color: #2b8a3e;
}
.unknown {
    background: #fff3bf;
    color: #e67700;
}
.feedback {
    border-radius: 16px;
    padding: 14px 18px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    animation: pop 0.25s ease-out;
}
.feedback.good {
    background: #ebfbee;
    border: 2px solid #b2f2bb;
}
.feedback.bad {
    background: #fff9db;
    border: 2px solid #ffe066;
}
.feedback.reveal {
    background: var(--sb-fill);
    border: 2px solid var(--sb-border-strong);
}
.fb-title {
    font-size: 18px;
    font-weight: 700;
    text-align: center;
}
.explain {
    color: var(--sb-text-2);
    line-height: 1.7;
}
.answer {
    text-align: center;
    font-size: 16px;
}
.hint-bubble {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    background: var(--sb-surface);
    border-radius: 14px;
    padding: 10px 12px;
    line-height: 1.6;
}
.next-row {
    display: flex;
    justify-content: center;
}
.result {
    align-items: center;
    text-align: center;
}
.big-stars span {
    font-size: 56px;
    color: var(--sb-border-strong);
    margin: 0 4px;
}
.big-stars .lit {
    color: #fab005;
    text-shadow: 0 2px 8px rgba(250, 176, 5, 0.4);
}
.result-score {
    font-size: 48px;
    font-weight: 800;
    color: var(--sb-primary-strong);
    line-height: 1;
}
.cheer {
    font-size: 16px;
    color: var(--sb-primary-strong);
    font-weight: 600;
}
.make-word {
    color: var(--sb-primary-strong);
    font-size: 1.15em;
}
.result-score small {
    font-size: 18px;
}
.wrong-list {
    width: 100%;
    text-align: left;
    background: #fff9db;
    border-radius: 14px;
    padding: 12px 16px;
}
.wrong-head {
    font-weight: 600;
    margin-bottom: 6px;
}
.wrong-item {
    display: flex;
    flex-direction: column;
    padding: 6px 0;
    border-top: 1px dashed #ffe066;
    font-size: 14px;
}
.mood-q {
    margin-top: 8px;
    align-self: flex-start;
}
.moods {
    display: flex;
    gap: 6px;
    width: 100%;
}
.mood {
    flex: 1;
    border: 2px solid var(--sb-fill);
    background: var(--sb-surface);
    border-radius: 12px;
    padding: 8px 0;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
}
.mood span {
    font-size: 28px;
}
.mood small {
    font-size: 12px;
    color: var(--sb-text-3);
}
.mood.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
}
.result :deep(.n-input) {
    text-align: left;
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
@keyframes pop {
    from {
        transform: scale(0.95);
        opacity: 0;
    }
}
@media (max-width: 640px) {
    .body {
        padding: 16px;
    }
    .options {
        grid-template-columns: 1fr;
    }
    .stem {
        font-size: 20px;
    }
    .dots {
        display: none;
    }
}
@media (prefers-reduced-motion: reduce) {
    .option.wrongpick,
    .feedback {
        animation: none;
    }
}
</style>
