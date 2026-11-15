<template>
    <div class="reader" :style="{ '--accent': meta.color }">
        <header class="top">
            <span class="cover">{{ story.cover }}</span>
            <div class="title">
                <b>{{ story.title }}</b>
                <span class="muted">{{ meta.label }}<template v-if="when"> · {{ when }}</template><template v-if="story.source"> · {{ story.source }}</template><template v-if="preview"> · 预览</template></span>
            </div>
            <div class="dots" aria-hidden="true">
                <i v-for="(_, i) in story.segments" :key="i" :class="{ on: i === index && !finished, past: i < index || finished }" />
            </div>
            <n-button quaternary circle :title="narrate ? '关闭自动朗读' : '打开自动朗读'" @click="toggleNarrate">
                <span class="icon-btn">{{ narrate ? '🔊' : '🔇' }}</span>
            </n-button>
            <n-button quaternary circle title="退出" @click="emit('close')">
                <template #icon>
                    <n-icon><close-outline /></n-icon>
                </template>
            </n-button>
        </header>

        <!-- 读故事 -->
        <section v-if="!finished && seg" :key="index" class="body">
            <div v-if="reveal" class="reveal" :class="{ hit: reveal.hit }">
                🔮 你猜的是「{{ reveal.guess }}」，{{ reveal.hit ? '猜对啦！🎉' : `原来是「${reveal.actual}」` }}
                <span v-if="reveal.explain" class="muted">{{ reveal.explain }}</span>
            </div>

            <div class="scene" :style="{ background: meta.bg }">
                <span class="scene-emoji">{{ seg.emoji }}</span>
            </div>
            <p class="text">{{ seg.text }}</p>
            <div class="read-row">
                <n-button size="small" round secondary :disabled="!canSpeak" @click="readSeg">{{ speaking ? '⏸ 停一下' : '🔊 读给我听' }}</n-button>
            </div>

            <!-- 思考题 -->
            <div v-if="qn" class="question">
                <div class="q-head">
                    <span class="kind">{{ STORY_QUESTION_KINDS[qn.kind].emoji }} {{ STORY_QUESTION_KINDS[qn.kind].label }}</span>
                    <span class="muted">{{ STORY_QUESTION_KINDS[qn.kind].tip }}</span>
                </div>
                <div class="prompt">{{ qn.prompt }}</div>

                <!-- 选择 -->
                <div v-if="qn.kind !== 'open'" class="options">
                    <button v-for="(o, i) in qn.options" :key="i" type="button" class="option" :class="optionClass(i)" :disabled="state.done" @click="choose(i)">
                        {{ o }}
                    </button>
                </div>
                <template v-if="qn.kind !== 'open' && state.picked !== null">
                    <div v-if="qn.kind === 'predict'" class="fb muted">记下啦，翻到下一页看看你猜对没有～</div>
                    <div v-else-if="state.done && state.correct" class="fb good">答对啦！🌟 <span v-if="qn.explain">{{ qn.explain }}</span></div>
                    <div v-else-if="state.done" class="fb reveal-ans">没关系，正确答案是「{{ qn.options[qn.answer] }}」。<span v-if="qn.explain">{{ qn.explain }}</span></div>
                    <div v-else class="fb bad">再想想～还有一次机会</div>
                </template>

                <!-- 开放讨论 -->
                <template v-else-if="qn.kind === 'open'">
                    <template v-if="!state.done">
                        <div class="open-input">
                            <n-input v-model:value="thought" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" :maxlength="200" placeholder="把你的想法写下来，或者点麦克风说出来" />
                            <button v-if="canRecognize" type="button" class="mic" :class="{ on: listening }" :aria-label="listening ? '说完了' : '说出想法'" @click="toggleMic">
                                <n-icon :size="24"><mic-outline v-if="!listening" /><stop v-else /></n-icon>
                            </button>
                        </div>
                        <n-space justify="center">
                            <n-button type="primary" round :disabled="!thought.trim()" :loading="discussing" @click="discuss">告诉{{ tutor.config.name }} 💬</n-button>
                            <n-button round quaternary @click="skipOpen">先不说了</n-button>
                        </n-space>
                    </template>
                    <template v-else-if="state.answer">
                        <div class="mine">🙋 {{ state.answer }}</div>
                        <div class="tutor-reply">
                            <TutorAvatar :avatar="tutor.config.avatar" :url="tutor.config.avatar_url" :size="40" />
                            <span>{{ state.reply }}</span>
                        </div>
                    </template>
                </template>
            </div>

            <footer class="nav">
                <n-button round :disabled="index === 0" @click="go(index - 1)">← 上一页</n-button>
                <n-button type="primary" round size="large" :disabled="!canNext" @click="next">{{ index + 1 < story.segments.length ? '下一页 →' : '读完啦 🎉' }}</n-button>
            </footer>
        </section>

        <!-- 读完 -->
        <section v-else-if="finished" class="body end">
            <div class="end-emoji">🎉</div>
            <h2>读完了《{{ story.title }}》</h2>
            <div class="end-stats">
                <span v-if="stats.total">🧠 动脑题 {{ stats.correct }} / {{ stats.total }}</span>
                <span v-if="stats.predictTotal">🔮 猜中 {{ stats.predicted }} / {{ stats.predictTotal }}</span>
                <span v-if="thoughts.length">💬 说了 {{ thoughts.length }} 个想法</span>
            </div>
            <n-spin :show="saving" size="small">
                <div v-if="result" class="reward">
                    <template v-if="result.first_time">+{{ result.points }} ⭐ 积分</template>
                    <template v-else>这个故事读过啦，这次不加积分，但你又想了一遍 👍</template>
                </div>
                <div v-else-if="preview" class="muted">预览模式不记录阅读</div>
            </n-spin>

            <div v-if="result?.creature" class="creature">
                <div class="c-label">✨ 解锁异兽图鉴</div>
                <div class="c-card">
                    <span class="c-emoji">{{ result.creature.emoji }}</span>
                    <b>{{ result.creature.name }}</b>
                    <span class="c-trait">{{ result.creature.trait }}</span>
                    <p>{{ result.creature.desc }}</p>
                </div>
            </div>
            <div v-if="era" class="era-tip">
                <div class="era-label">🕰️ 时间小知识</div>
                <p>这个故事在时间长河的「{{ era.mine.name }}」（{{ era.range }}）。</p>
                <p><b>{{ era.other.emoji }} 同一时期的{{ era.other.label }}：</b>{{ era.other.name }}。{{ era.other.fact }}</p>
            </div>
            <div v-for="b in result?.new_badges ?? []" :key="b.name" class="badge-got">{{ b.icon }} 获得新勋章「{{ b.name }}」</div>

            <n-space justify="center" style="margin-top: 12px">
                <n-button round @click="restart">再读一遍</n-button>
                <n-button type="primary" round @click="emit('close')">回到故事馆</n-button>
            </n-space>
        </section>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { CloseOutline, MicOutline, Stop } from '@vicons/ionicons5';
import TutorAvatar from '@/components/tutor/TutorAvatar.vue';
import { storyDiscuss, storyFinish, type Story, type StoryFinishResult } from '@/api/story';
import { useTutorStore } from '@/store/tutor';
import { canRecognize, canSpeak, createRecognizer, speak, stopSpeak, type Recognizer } from '@/utils/speech';
import { celebrate } from '@/utils/celebrate';
import { ERA_MAP, STORY_CATEGORIES, STORY_QUESTION_KINDS, STORY_REGIONS, eraName } from '@/utils/story';

const props = withDefaults(defineProps<{ story: Story; childId?: number | null; preview?: boolean }>(), { childId: null, preview: false });
const emit = defineEmits<{ close: []; finished: [result: StoryFinishResult] }>();

const message = useMessage();
const tutor = useTutorStore();
const meta = computed(() => STORY_CATEGORIES[props.story.category]);
const when = computed(() => props.story.year_label || (props.story.era ? eraName(props.story.era, props.story.region) : ''));
// 读完后对照：同一时期，世界另一边在发生什么
const era = computed(() => {
    const e = ERA_MAP[props.story.era];
    if (!e) return null;
    const otherKey = props.story.region === 'cn' ? 'world' : 'cn';
    return { range: e.range, mine: e[props.story.region], other: { ...e[otherKey], ...STORY_REGIONS[otherKey] } };
});

const index = ref(0);
const finished = ref(false);
const seg = computed(() => props.story.segments[index.value]);
const qn = computed(() => seg.value?.question ?? null);
const startAt = Date.now();

/** 每一段的作答状态 */
interface SegState {
    picked: number | null;
    tries: number;
    done: boolean;
    correct: boolean;
    answer: string;
    reply: string;
}
const states = reactive<SegState[]>(props.story.segments.map(() => ({ picked: null, tries: 0, done: false, correct: false, answer: '', reply: '' })));
const state = computed(() => states[index.value]);
const canNext = computed(() => !qn.value || state.value.done);

const optionClass = (i: number) => {
    const s = state.value;
    const q = qn.value!;
    if (q.kind === 'predict') return s.picked === i ? 'picked' : '';
    if (s.done && i === q.answer) return 'right';
    if (s.picked === i) return s.done && s.correct ? 'right' : 'wrong';
    return '';
};

const choose = (i: number) => {
    const s = state.value;
    const q = qn.value!;
    s.picked = i;
    s.tries++;
    if (q.kind === 'predict') {
        s.done = true;
        return;
    }
    s.correct = i === q.answer;
    if (s.correct) {
        s.done = true;
        celebrate('star');
    } else if (s.tries >= 2) s.done = true;
};

/** 上一段是预测题：在这一段开头揭晓 */
const reveal = computed(() => {
    const prev = props.story.segments[index.value - 1]?.question;
    const ps = states[index.value - 1];
    if (!prev || prev.kind !== 'predict' || ps?.picked === null || ps?.picked === undefined) return null;
    return { guess: prev.options[ps.picked], actual: prev.options[prev.answer], hit: ps.picked === prev.answer, explain: prev.explain };
});

// ---------------------------------------------------------------- 开放讨论
const thought = ref('');
const discussing = ref(false);
const discuss = async () => {
    const s = state.value;
    const answer = thought.value.trim();
    if (!answer) return;
    discussing.value = true;
    try {
        s.reply = props.preview || !props.childId ? '（预览：孩子提交后，AI 导师会先肯定想法，再按“回应要点”补充并追问）' : (await storyDiscuss({ story_id: props.story.id, child_id: props.childId, prompt: qn.value!.prompt, answer })).reply;
        s.answer = answer;
        s.done = true;
        thought.value = '';
        if (narrate.value) speakText(s.reply);
    } finally {
        discussing.value = false;
    }
};
const skipOpen = () => {
    state.value.done = true;
};
const thoughts = computed(() =>
    props.story.segments.map((sg, i) => ({ q: sg.question, s: states[i] })).filter((x) => x.q?.kind === 'open' && x.s.answer).map((x) => ({ prompt: x.q!.prompt, answer: x.s.answer, reply: x.s.reply })),
);

// 语音说出想法
const listening = ref(false);
let rec: Recognizer | null = null;
const toggleMic = () => {
    if (listening.value) {
        rec?.stop();
        return;
    }
    stopSpeak();
    const before = thought.value;
    rec = createRecognizer(
        {
            onText: (t) => (thought.value = before ? `${before}${t}` : t),
            onEnd: () => (listening.value = false),
            onError: (msg) => message.warning(msg),
        },
        'zh-CN',
    );
    if (!rec) return;
    listening.value = true;
    rec.start();
};

// ---------------------------------------------------------------- 朗读
const NARRATE_KEY = 'studybridges_story_narrate';
const readPref = () => {
    try {
        const v = localStorage.getItem(NARRATE_KEY);
        return v === null ? tutor.config.tts_enabled && !tutor.muted : v === '1';
    } catch {
        return false;
    }
};
const narrate = ref(canSpeak && readPref());
const speaking = ref(false);
const speakText = (text: string) => {
    speaking.value = true;
    speak(text, { lang: 'zh-CN', voice: tutor.config.tts_voice, rate: tutor.config.tts_rate * 0.95, pitch: tutor.config.tts_pitch, onEnd: () => (speaking.value = false) });
};
/** 朗读本段：正文 + 思考题题干 */
const readSeg = () => {
    if (speaking.value) {
        stopSpeak();
        speaking.value = false;
        return;
    }
    speakText(qn.value ? `${seg.value.text}。${qn.value.prompt}` : seg.value.text);
};
const toggleNarrate = () => {
    narrate.value = !narrate.value;
    try {
        localStorage.setItem(NARRATE_KEY, narrate.value ? '1' : '0');
    } catch {
        /* 无痕模式下忽略 */
    }
    if (!narrate.value) {
        stopSpeak();
        speaking.value = false;
    }
};

// ---------------------------------------------------------------- 翻页与完成
const go = (i: number) => {
    stopSpeak();
    speaking.value = false;
    rec?.abort();
    listening.value = false;
    thought.value = '';
    index.value = i;
    if (narrate.value) setTimeout(readSeg, 300);
};

const stats = computed(() => {
    let correct = 0;
    let total = 0;
    let predicted = 0;
    let predictTotal = 0;
    props.story.segments.forEach((sg, i) => {
        const q = sg.question;
        if (!q || q.kind === 'open' || states[i].picked === null) return;
        if (q.kind === 'predict') {
            predictTotal++;
            predicted += states[i].picked === q.answer ? 1 : 0;
        } else {
            total++;
            correct += states[i].correct ? 1 : 0;
        }
    });
    return { correct, total, predicted, predictTotal };
});

const result = ref<StoryFinishResult | null>(null);
const saving = ref(false);
const finish = async () => {
    stopSpeak();
    finished.value = true;
    celebrate('confetti');
    if (props.preview || !props.childId) return;
    saving.value = true;
    try {
        result.value = await storyFinish({
            story_id: props.story.id,
            child_id: props.childId,
            minutes: Math.max(1, Math.round((Date.now() - startAt) / 60000)),
            answers: props.story.segments.map((sg, i) => ({ segment: i, choice: states[i].picked ?? -1, correct: states[i].correct })).filter((a, i) => props.story.segments[i].question && a.choice >= 0),
            thoughts: thoughts.value,
        });
        if (result.value.creature || result.value.new_badges.length) setTimeout(() => celebrate('badge', result.value?.creature?.emoji ?? result.value?.new_badges[0]?.icon), 600);
        emit('finished', result.value);
    } finally {
        saving.value = false;
    }
};
const next = () => (index.value + 1 < props.story.segments.length ? go(index.value + 1) : finish());

const restart = () => {
    states.forEach((s) => Object.assign(s, { picked: null, tries: 0, done: false, correct: false, answer: '', reply: '' }));
    result.value = null;
    finished.value = false;
    go(0);
};

onMounted(() => {
    if (narrate.value) setTimeout(readSeg, 500);
});
onBeforeUnmount(() => {
    rec?.abort();
    stopSpeak();
});
</script>

<style scoped>
.era-tip {
    margin: 14px auto 0;
    max-width: 520px;
    text-align: left;
    background: #f1f8ff;
    border: 2px dashed #a5d8ff;
    border-radius: 14px;
    padding: 10px 14px;
    font-size: 13px;
    line-height: 1.7;
    color: var(--sb-text-2);
}
.era-tip p {
    margin: 2px 0;
}
.era-label {
    font-weight: 700;
    color: #1971c2;
}
.reader {
    display: flex;
    flex-direction: column;
    min-height: min(680px, calc(100vh - 64px));
    background: var(--sb-paper);
}
.top {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 16px;
    border-bottom: 2px dashed var(--sb-primary-soft);
}
.cover {
    font-size: 30px;
}
.title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}
.title b {
    font-size: 18px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.title .muted {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.icon-btn {
    font-size: 18px;
}
.dots {
    display: flex;
    gap: 5px;
}
.dots i {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--sb-border);
}
.dots i.past {
    background: var(--accent);
    opacity: 0.5;
}
.dots i.on {
    background: var(--accent);
    box-shadow: 0 0 0 3px #fff3bf;
}
.body {
    flex: 1;
    padding: 18px 28px 22px;
    display: flex;
    flex-direction: column;
    gap: 14px;
}
.reveal {
    background: #fff9db;
    border-radius: 12px;
    padding: 8px 14px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-weight: 600;
}
.reveal.hit {
    background: #ebfbee;
}
.reveal .muted {
    font-weight: 400;
}
.scene {
    height: 150px;
    border-radius: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
}
.scene-emoji {
    font-size: 88px;
    animation: float 3s ease-in-out infinite;
}
.text {
    margin: 0;
    font-size: 21px;
    line-height: 1.9;
    color: var(--sb-text);
    letter-spacing: 0.5px;
}
.read-row {
    display: flex;
    justify-content: flex-end;
}
.question {
    border: 2px solid var(--sb-primary-soft);
    background: var(--sb-surface);
    border-radius: 18px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
}
.q-head {
    display: flex;
    align-items: center;
    gap: 10px;
}
.kind {
    background: var(--accent);
    color: #fff;
    border-radius: 12px;
    padding: 2px 10px;
    font-size: 14px;
    font-weight: 600;
}
.prompt {
    font-size: 19px;
    font-weight: 600;
    line-height: 1.6;
}
.options {
    display: grid;
    gap: 8px;
}
.option {
    text-align: left;
    padding: 12px 16px;
    border-radius: 14px;
    border: 3px solid var(--sb-border);
    background: var(--sb-surface);
    font-size: 17px;
    cursor: pointer;
    color: var(--sb-text);
    transition: border-color 0.12s, transform 0.12s;
}
.option:hover:not(:disabled) {
    border-color: var(--sb-primary-border);
    transform: translateX(3px);
}
.option:disabled {
    cursor: default;
}
.option.picked {
    border-color: #b197fc;
    background: #f3f0ff;
}
.option.right {
    border-color: #51cf66;
    background: #ebfbee;
}
.option.wrong {
    border-color: #ff8787;
    background: #fff5f5;
}
.fb {
    line-height: 1.7;
}
.fb.good {
    color: #2b8a3e;
}
.fb.bad {
    color: #e67700;
}
.fb.reveal-ans {
    color: var(--sb-text-2);
}
.open-input {
    display: flex;
    gap: 10px;
    align-items: flex-start;
}
.mic {
    width: 48px;
    height: 48px;
    flex-shrink: 0;
    border-radius: 50%;
    border: none;
    color: #fff;
    background: radial-gradient(circle at 35% 30%, var(--sb-primary-light), var(--sb-primary));
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
}
.mic.on {
    background: radial-gradient(circle at 35% 30%, #ff8787, #e03131);
}
.mine {
    align-self: flex-end;
    background: #e7f5ff;
    border-radius: 14px 14px 4px 14px;
    padding: 8px 12px;
    max-width: 85%;
}
.tutor-reply {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    background: var(--sb-primary-soft);
    border-radius: 14px;
    padding: 10px 12px;
    line-height: 1.7;
}
.nav {
    margin-top: auto;
    display: flex;
    justify-content: space-between;
    align-items: center;
}
.end {
    align-items: center;
    text-align: center;
}
.end-emoji {
    font-size: 64px;
}
.end h2 {
    margin: 0;
}
.end-stats {
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
    justify-content: center;
    color: var(--sb-text-2);
}
.reward {
    font-size: 20px;
    font-weight: 700;
    color: var(--sb-primary-strong);
}
.creature {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
}
.c-label {
    font-weight: 700;
    color: #5f3dc4;
}
.c-card {
    width: 260px;
    border-radius: 20px;
    padding: 16px;
    background: linear-gradient(160deg, #fff9db, #e5dbff);
    border: 3px solid #d0bfff;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    animation: flip 0.7s ease-out;
}
.c-emoji {
    font-size: 64px;
}
.c-card b {
    font-size: 22px;
}
.c-trait {
    font-size: 13px;
    color: #7048e8;
}
.c-card p {
    margin: 6px 0 0;
    font-size: 14px;
    line-height: 1.7;
    color: var(--sb-text-2);
}
.badge-got {
    font-weight: 600;
    color: #e67700;
}
@keyframes float {
    0%,
    100% {
        transform: translateY(0);
    }
    50% {
        transform: translateY(-8px);
    }
}
@keyframes flip {
    from {
        transform: rotateY(90deg) scale(0.8);
        opacity: 0;
    }
}
@media (max-width: 640px) {
    .body {
        padding: 14px 16px 18px;
    }
    .text {
        font-size: 18px;
    }
    .scene {
        height: 110px;
    }
    .scene-emoji {
        font-size: 64px;
    }
    .dots {
        display: none;
    }
}
@media (prefers-reduced-motion: reduce) {
    .scene-emoji,
    .c-card {
        animation: none;
    }
}
</style>
