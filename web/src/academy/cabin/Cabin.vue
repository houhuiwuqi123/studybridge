<template>
    <!-- 星辰学院第二版探索舱（候选 10；产品 academy-v2-scope、设计总监 STYLE 15.5.2、架构师 ARCH 11.2 / 11.4）：
         书 → 小检查 → 想一想 → 闯一闯 → 点亮，一条直线；每屏一个大按钮；左下助手每步开头说一句。不用 naive-ui -->
    <div class="cab" :style="{ '--c': color }" role="dialog" aria-modal="true" :aria-label="`探索舱：${node.name}`">
        <template v-if="!pop">
            <header class="cab-top">
                <button type="button" class="cab-round" aria-label="回星图" @click="emit('close')"><span aria-hidden="true">←</span><small>回星图</small></button>
                <ol class="cab-dots" aria-label="探索步骤">
                    <li v-for="(s, i) in STEPS" :key="s.key" :class="{ ok: i < reached || (i === 4 && lit), on: i === step, star: i === 4 }">
                        <i v-if="i" class="cab-line" :class="{ ok: i <= reached }" aria-hidden="true" />
                        <button type="button" :disabled="i > reached" :aria-current="i === step ? 'step' : undefined" @click="goBack(i)">
                            <span class="cab-dot" aria-hidden="true">
                                <svg v-if="i === 4" viewBox="0 0 28 28"><path d="M14 2.8l3.3 6.9 7.5.9-5.5 5.2 1.4 7.5L14 19.6l-6.7 3.7 1.4-7.5-5.5-5.2 7.5-.9z" stroke-linejoin="round" /></svg>
                                <b v-else-if="i < reached">✓</b>
                            </span>
                            <small>{{ s.label }}</small>
                        </button>
                    </li>
                </ol>
                <span class="cab-top-r" />
            </header>

            <main class="cab-card">
                <!-- ① 书：自动翻开立体书；讲完回来“下一步”亮起 -->
                <section v-if="step === 0" class="cab-book">
                    <Planet :kind="course.key as CourseKey" :size="96" class="cab-planet" :class="{ breathe: !lesson && !reduced }" />
                    <p class="cab-title">「{{ node.name }}」</p>
                    <p class="cab-text">{{ !lesson ? (lessonFailed ? '这颗星的书还没准备好。' : '正在打开……') : heard ? '书讲完啦！去做个小检查吧。' : '翻开立体书，听我讲「' + node.name + '」的故事。' }}</p>
                </section>

                <!-- ② 小检查 -->
                <CheckStep v-else-if="step === 1" :checks="checks" :points="checkPoints" @done="onChecked" />

                <!-- ③ 想一想：3 个“我觉得……”一样重、没有对错；也可以自己写、可以跳过 -->
                <section v-else-if="step === 2" class="cab-think">
                    <p class="cab-q">{{ node.question }}<button type="button" class="cab-say" aria-label="读一读" @click="speakIt(node.question)">🔊</button></p>
                    <button v-for="o in thinks" :key="o" type="button" class="cab-idea" :class="{ on: thought === o && !writing }" @click="pickIdea(o)">
                        <span class="cab-say" role="img" aria-label="读一读" @click.stop="speakIt(o)">🔊</span>
                        <span class="cab-idea-t">{{ o }}</span>
                        <b v-if="thought === o && !writing" class="cab-tick" aria-hidden="true">✓</b>
                    </button>
                    <div class="cab-own" :class="{ alone: !thinks.length }">
                        <button v-if="!writing" type="button" class="cab-sub" @click="startWrite">✏️ 我想自己写</button>
                        <textarea v-else ref="ownBox" v-model="own" class="cab-write" maxlength="200" placeholder="写下你的想法" aria-label="我的想法" />
                        <button type="button" class="cab-skip" @click="skip">跳过</button>
                    </div>
                </section>

                <!-- ④ 闯一闯 -->
                <PlayStep
                    v-else-if="step === 3"
                    ref="playRef"
                    :course="course"
                    :node="node"
                    :child-id="childId"
                    :me="me"
                    :labs="labs"
                    :grade="grade"
                    :busy="busy"
                    @complete="onComplete"
                    @team="emit('team')"
                    @say="say"
                    @changed="emit('changed', $event)"
                />

                <!-- ⑤ 点亮：只有星球小样亮起来 + 金圈（不放撒花、奖杯） -->
                <section v-else class="cab-light">
                    <div class="cab-lit" :class="{ go: !reduced }">
                        <Planet :kind="course.key as CourseKey" :size="120" />
                        <i class="cab-ring" aria-hidden="true" />
                    </div>
                    <p class="cab-title">「{{ node.name }}」点亮啦！</p>
                    <p v-if="shownThought" class="cab-text small">你的想法：{{ shownThought }}</p>
                </section>
            </main>

            <footer class="cab-foot">
                <div class="cab-buddy" aria-hidden="true">
                    <img v-if="avatar" :src="avatar" alt="" />
                    <span v-else>{{ helper.emoji }}</span>
                </div>
                <Transition name="cab-bub">
                    <p v-if="bubble" class="cab-bubble" @click="say(bubble)">{{ bubble }}</p>
                </Transition>
                <button type="button" class="cab-go" :class="{ wait: !primary.ready }" :aria-disabled="!primary.ready" @click="onPrimary">{{ primary.label }}</button>
            </footer>
        </template>

        <PopLessonPlayer
            v-if="pop"
            :lesson="pop.lesson"
            :emoji="pop.emoji"
            :sub="pop.sub"
            cover-color="#2c3e66"
            :helper="pop.noHelper ? '' : helper.emoji"
            :buddy="helper.emoji"
            :buddy-image="helper.image"
            :lecture="helper.lecture"
            :voice="helper.voice"
            :homework="pop.homework"
            @done="finish(true)"
            @close="finish(false)"
        />
    </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Planet from '@/academy/Planet.vue';
import { learnStar, lightStar, starLesson, starTalk, type GameProgress, type LabChallengeItem } from '@/api/lab';
import type { TalkCheck } from '@/api/course';
import type { Course, CourseKey, KNode } from '@/utils/academy';
import type { Lesson } from '@/utils/academyLessons';
import { usePopHost } from '@/book/popHost';
import { speak } from '@/utils/speech';
import { helperClip } from '@/helper/helperVoice';
import { starLesson as bookLesson } from '@/book/academy';
import { courseOf } from '@/utils/academy';

// 每一步一块，到了（或快到了）才取（架构师 ARCH 11.2 分块表）
const PopLessonPlayer = defineAsyncComponent(() => import('@/book/PopLessonPlayer.vue'));
const CheckStep = defineAsyncComponent(() => import('./CheckStep.vue'));
const PlayStep = defineAsyncComponent(() => import('./PlayStep.vue'));

const props = defineProps<{
    course: Course;
    node: KNode;
    childId: number;
    me: { name: string; avatar: string };
    games: GameProgress | null;
    labs: LabChallengeItem[];
    grade: number | null;
    helperKind: string;
    avatar: string;
}>();
const emit = defineEmits<{ close: []; changed: [GameProgress]; lit: [KNode]; team: [] }>();
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 星球色（STYLE 15.5.1 表；和老面板换色的一样） */
const PLANET_COLOR: Record<string, string> = { ai: '#8fb3d9', science: '#d9785a', robot: '#8fb47a', ethics: '#e8c26a' };
const color = computed(() => PLANET_COLOR[props.course.key] ?? props.course.color);
const STEPS = [
    { key: 'book', label: '书', line: '先听我讲个故事～' },
    { key: 'check', label: '小检查', line: '我们来小检查一下！' },
    { key: 'think', label: '想一想', line: '你是怎么想的呢？' },
    { key: 'play', label: '闯一闯', line: '挑一张卡，闯一闯！' },
    { key: 'light', label: '点亮', line: '要点亮啦！' },
] as const;

const ck = computed(() => props.course.key);
const learned = computed(() => !!props.games?.learned?.[ck.value]?.includes(props.node.id));
const lit = computed(() => !!props.games?.stars?.[ck.value]?.includes(props.node.id));
const savedThought = computed(() => props.games?.thoughts?.[`${ck.value}:${props.node.id}`] ?? '');
/** 点亮页上给孩子看的那句：只要想一想那句，不出“【想一想】”“【卡名】”这些记号 */
const shownThought = computed(() => {
    const sv = savedThought.value;
    if (sv.startsWith('【想一想】')) return sv.slice(5).split('\n')[0];
    return sv.startsWith('【') ? '' : sv;
});

// ---------------------------------------------------------------- 退出再进接着走（架构师 ARCH 11.4 第 3 条）：服务器推得出的为底，本机补“书讲完了”“想一想跳过了”
const LOCAL = 'sb-cabin-step';
const localKey = computed(() => `${props.childId}:${ck.value}:${props.node.id}`);
function readLocal(): number {
    try {
        const m = JSON.parse(localStorage.getItem(LOCAL) || '{}') as Record<string, number>;
        return Number(m[localKey.value]) || 0;
    } catch {
        return 0;
    }
}
function saveLocal(i: number) {
    try {
        const m = JSON.parse(localStorage.getItem(LOCAL) || '{}') as Record<string, number>;
        delete m[localKey.value];
        m[localKey.value] = i;
        // 只留最近 20 条
        const keys = Object.keys(m);
        for (const k of keys.slice(0, Math.max(0, keys.length - 20))) delete m[k];
        localStorage.setItem(LOCAL, JSON.stringify(m));
    } catch {
        /* 存不下就按服务器的走 */
    }
}
function startStep(): number {
    if (lit.value) return 4;
    if (!learned.value) return Math.min(readLocal(), 1);
    const server = savedThought.value ? 3 : 2;
    return Math.max(server, Math.min(readLocal(), 3));
}
const step = ref(startStep());
/** 走到过第几步（做完的圆点能点回去看） */
const reached = ref(step.value);
function goTo(i: number) {
    step.value = i;
    if (i > reached.value) reached.value = i;
    if (i <= 3) saveLocal(Math.max(readLocal(), i));
}
function goBack(i: number) {
    if (i <= reached.value) step.value = i;
}

// ---------------------------------------------------------------- 助手：每步开头说一句（固定句交运营；合成了才出声，没合成只出字）
const bubble = ref('');
let bubbleT = 0;
function say(text: string) {
    bubble.value = text;
    window.clearTimeout(bubbleT);
    bubbleT = window.setTimeout(() => bubble.value === text && (bubble.value = ''), 5000);
    const clip = helperClip(props.helperKind, text);
    if (clip) speak(text, { preset: () => clip });
}
const speakIt = (t: string) => speak(t, { preset: (x) => helperClip(props.helperKind, x) });
watch(step, (i) => say(STEPS[i].line), { immediate: true });

// ---------------------------------------------------------------- ① 书
const { pop, helper, finish } = usePopHost();
// usePopHost 把 openPop 只放进 provide（给老面板 inject）；这里照它的写法直接翻开，讲完 true、合上 false
function openPopFn(lesson: Lesson): Promise<boolean> {
    const c = courseOf(ck.value);
    if (!c) return Promise.resolve(false);
    return new Promise((resolve) => {
        pop.value = { lesson: bookLesson(ck.value as CourseKey, props.node, lesson), noHelper: true, emoji: c.icon, sub: `${c.name} · 一颗知识星`, resolve };
    });
}
const lesson = ref<Lesson | null>(null);
const lessonFailed = ref(false);
const heard = ref(reached.value > 0);
let autoOpened = false;
async function openBook() {
    if (!lesson.value || pop.value) return;
    if (await openPopFn(lesson.value)) {
        heard.value = true;
        saveLocal(Math.max(readLocal(), 1));
    }
}
watch(
    () => [step.value, lesson.value] as const,
    ([st, l]) => {
        if (st !== 0 || !l || heard.value || autoOpened) return;
        autoOpened = true;
        void openBook();
    },
    { immediate: true },
);

// ---------------------------------------------------------------- ② 小检查（题：老师备好的讲稿里有 ≥ 3 道就用，没有用微课里的题）
const talkChecks = ref<TalkCheck[]>([]);
const talkPoints = ref<string[]>([]);
const checks = computed<TalkCheck[]>(() => {
    if (talkChecks.value.length >= 3) return talkChecks.value;
    const l = lesson.value;
    if (!l) return [];
    return [l.quiz, ...(l.quizzes ?? [])].map((q, i) => ({ type: 'choice', point: i, stem: q.q, options: q.options, answer: [q.options[q.answer]], explain: q.why }));
});
const checkPoints = computed(() => (talkChecks.value.length >= 3 ? talkPoints.value : []));
const checked = ref(false);
const busy = ref(false);
async function onChecked(m: number) {
    busy.value = true;
    try {
        const g = await learnStar({ child_id: props.childId, course: ck.value, node: props.node.id, mastery: m });
        emit('changed', g);
        checked.value = true;
        say('全都弄懂啦！');
    } catch {
        say('没存上，等一下再点“下一步”试试～');
    } finally {
        busy.value = false;
    }
}

// ---------------------------------------------------------------- ③ 想一想
const thinks = ref<string[]>([]);
const thought = ref('');
const writing = ref(false);
const own = ref('');
const skipped = ref(false);
const ownBox = ref<HTMLTextAreaElement | null>(null);
function pickIdea(o: string) {
    writing.value = false;
    thought.value = o;
    skipped.value = false;
    say('好想法！');
}
async function startWrite() {
    writing.value = true;
    thought.value = '';
    await nextTick();
    ownBox.value?.focus();
}
function skip() {
    writing.value = false;
    thought.value = '';
    own.value = '';
    skipped.value = true;
    void next();
}
const myThought = computed(() => (writing.value ? own.value.trim() : thought.value));
async function saveThought() {
    const t = myThought.value;
    if (!t) return true;
    busy.value = true;
    try {
        // 当场存上（只带 thought，不带 mastery）：走一半退出这句也在（架构师 11.4 第 2 条）
        const g = await learnStar({ child_id: props.childId, course: ck.value, node: props.node.id, thought: t });
        emit('changed', g);
        return true;
    } catch {
        say('没存上，再点一下试试～');
        return false;
    } finally {
        busy.value = false;
    }
}

// ---------------------------------------------------------------- ④ 闯一闯 → 点亮
const playRef = ref<{ roll: () => void } | null>(null);
const cardDone = ref(false);
const grade = computed(() => props.grade);
async function onComplete(title: string, text?: string) {
    if (busy.value) return;
    busy.value = true;
    // 已存的可能是上次点亮时拼好的“【想一想】…\n【卡】…”（learn 和 light 写同一列）：只取想一想那句
    const mine = skipped.value ? '' : myThought.value || shownThought.value;
    // 点亮那条带着孩子的想法，卡上写了字接在后面、不盖掉（架构师 11.4 第 2 条）；
    // 格式产品定：“【想一想】我觉得……\n【卡名】卡上写的”，跳过了就不放想一想那段，两样都没有就不传
    const parts = [mine ? `【想一想】${mine}` : '', text?.trim() ? `【${title}】${text.trim()}` : ''].filter(Boolean);
    const body = parts.length ? parts.join('\n') : undefined;
    try {
        const was = lit.value;
        const g = await lightStar({ child_id: props.childId, course: ck.value, node: props.node.id, challenge: title, thought: body });
        emit('changed', g);
        if (!was) emit('lit', props.node);
        cardDone.value = true;
        say('做到啦！去点亮吧！');
    } catch {
        say('没存上，等一下再试试～');
    } finally {
        busy.value = false;
    }
}

// ---------------------------------------------------------------- 大按钮：每屏一个；没做完是“等着”（0.5、点了助手说还差什么）
const primary = computed(() => {
    switch (step.value) {
        case 0:
            return heard.value ? { label: '下一步', ready: true } : { label: '翻开书', ready: !!lesson.value };
        case 1:
            return { label: '下一步', ready: (checked.value || learned.value) && !busy.value };
        case 2:
            return { label: '下一步', ready: (!!myThought.value || skipped.value || (!thinks.value.length && skipped.value) || (!!savedThought.value && !writing.value && !thought.value)) && !busy.value };
        case 3:
            return cardDone.value || lit.value ? { label: '下一步：点亮', ready: true } : { label: '抽一张卡！', ready: !busy.value };
        default:
            return { label: '回星图', ready: true };
    }
});
async function next() {
    if (step.value === 2) {
        if (!(await saveThought())) return;
        if (skipped.value) saveLocal(Math.max(readLocal(), 3));
    }
    goTo(step.value + 1);
}
function onPrimary() {
    const s = step.value;
    if (!primary.value.ready) {
        if (s === 0) say(lessonFailed.value ? '这颗星的书还没准备好～' : '书马上就好～');
        else if (s === 1) say('答完小检查，就能去下一步～');
        else if (s === 2) say(writing.value ? '写一句你的想法，或者点“跳过”～' : '点一个你觉得对的想法～');
        return;
    }
    if (s === 0) return heard.value ? goTo(1) : void openBook();
    if (s === 1 || s === 2) return void next();
    if (s === 3) return cardDone.value || lit.value ? goTo(4) : playRef.value?.roll();
    emit('close');
}

// ---------------------------------------------------------------- 取数据；到了上一步空闲时预取下一步那块（ARCH 11.2）
const idle = (fn: () => void) => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 3000 });
    else window.setTimeout(fn, 200);
};
let prefetchT = 0;
onMounted(() => {
    const node = props.node.id;
    starLesson({ child_id: props.childId, course: ck.value, node })
        .then((l) => {
            if (props.node.id === node) lesson.value = l;
        })
        .catch(async () => {
            const { lessonOf } = await import('@/utils/academyLessons');
            if (props.node.id !== node) return;
            lesson.value = lessonOf(ck.value, node) ?? null;
            lessonFailed.value = !lesson.value;
        });
    starTalk({ child_id: props.childId, course: ck.value, node })
        .then((st) => {
            if (props.node.id !== node || !st?.talk) return;
            talkChecks.value = st.talk.checks ?? [];
            talkPoints.value = st.talk.points.map((p) => p.title);
        })
        .catch(() => undefined);
    void import('./thinks').then((m) => {
        const list = m.THINKS[`${ck.value}:${node}`];
        // 三张一样重，顺序每次换
        thinks.value = list ? [...list].sort(() => Math.random() - 0.5) : [];
    });
    prefetchT = window.setTimeout(() => idle(() => void import('@/book/PopLessonPlayer.vue').catch(() => undefined)), 2000);
});
watch(
    step,
    (i) => {
        if (i <= 1) idle(() => void import('./CheckStep.vue').catch(() => undefined));
        if (i === 2) idle(() => void import('./PlayStep.vue').catch(() => undefined));
    },
    { immediate: true },
);
onBeforeUnmount(() => {
    window.clearTimeout(bubbleT);
    window.clearTimeout(prefetchT);
});
</script>

<style scoped>
.cab {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0 16px 24px;
    background: linear-gradient(#2e3554, #4a4266);
    color: #3b2f2a;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
}
/* 顶上一行 72：左“回星图”56 pt 奶油圆钮、中间 5 个圆点、右边空 */
.cab-top {
    width: 100%;
    height: 72px;
    flex: none;
    display: grid;
    grid-template-columns: 72px 1fr 72px;
    align-items: center;
}
.cab-round {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    border: none;
    background: #fffaf0;
    box-shadow: 0 3px 0 var(--paper-edge);
    color: #5a4636;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
}
.cab-round small {
    font-size: 15px;
    margin-top: 2px;
    white-space: nowrap;
    transform: scale(0.86);
}
.cab-dots {
    list-style: none;
    margin: 0 auto;
    padding: 0;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    max-width: 360px;
    width: 100%;
}
.cab-dots li {
    position: relative;
    flex: 1;
    display: flex;
    justify-content: center;
}
.cab-dots button {
    position: relative;
    z-index: 1;
    min-width: 44px;
    min-height: 44px;
    border: none;
    background: none;
    padding: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    color: #fffaf0;
    cursor: pointer;
}
.cab-dots button:disabled {
    cursor: default;
}
.cab-dots small {
    font-size: 15px;
    opacity: 0.72;
    white-space: nowrap;
}
.cab-dots li.on small {
    opacity: 1;
    font-weight: 700;
}
/* 点：还没到奶油空心 1.5 px 0.45；做完星球色实心 + 奶油勾；正在做奶油底 + 3 px 金圈呼吸 */
.cab-dot {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    box-sizing: border-box;
    border: 1.5px solid rgba(255, 250, 240, 0.45);
    display: grid;
    place-items: center;
}
.cab-dot b {
    color: #fffaf0;
    font-size: 16px;
    font-weight: 800;
}
li.ok .cab-dot {
    background: var(--c);
    border-color: var(--c);
}
li.on .cab-dot {
    background: #fffaf0;
    border: 3px solid #f5c542;
    animation: cab-breathe 1.2s ease-in-out infinite;
}
li.star .cab-dot {
    border: none;
    background: none;
    border-radius: 0;
}
li.star .cab-dot svg {
    width: 28px;
    height: 28px;
    fill: none;
    stroke: rgba(255, 250, 240, 0.45);
    stroke-width: 1.5;
}
li.star.on .cab-dot svg {
    fill: #fffaf0;
    stroke: #f5c542;
    stroke-width: 2.5;
}
li.star.ok .cab-dot svg {
    fill: #f5c542;
    stroke: #f5c542;
}
/* 点之间 2 px 线：到过的星球色实线，没到的奶油虚线 0.3 */
.cab-line {
    position: absolute;
    top: 21px;
    right: calc(50% + 14px);
    width: calc(100% - 28px);
    border-top: 2px dashed rgba(255, 250, 240, 0.3);
}
.cab-line.ok {
    border-top: 2px solid var(--c);
}
@keyframes cab-breathe {
    0%,
    100% {
        transform: scale(1);
    }
    50% {
        transform: scale(1.04);
    }
}
/* 中间奶油纸卡：宽 min(720, 92vw)，上离圆点 ≥ 16、下离大按钮那一行 ≥ 16；内容多了在卡里滚 */
.cab-card {
    position: relative;
    flex: 1;
    min-height: 0;
    width: min(720px, 92vw);
    margin-top: 16px;
    overflow-y: auto;
    box-sizing: border-box;
    padding: 22px 26px;
    border-radius: 18px;
    border-top: 4px solid var(--c);
    background: #fffaf0 var(--grain);
    color: #3b2f2a;
    font-size: 20px;
    line-height: 1.7;
    user-select: text;
    -webkit-mask-image: linear-gradient(#000 calc(100% - 16px), transparent);
    mask-image: linear-gradient(#000 calc(100% - 16px), transparent);
}
.cab-book,
.cab-light {
    min-height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 8px;
}
.cab-planet.breathe {
    animation: cab-breathe 1.2s ease-in-out infinite;
}
.cab-title {
    margin: 8px 0 0;
    font-size: 24px;
    font-weight: 800;
}
.cab-text {
    margin: 0;
    font-size: 20px;
    max-width: 28em;
}
.cab-text.small {
    font-size: 18px;
    opacity: 0.86;
}
.cab-q {
    margin: 0 0 14px;
    font-size: 20px;
    font-weight: 700;
}
.cab-say {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    border: none;
    background: none;
    font-size: 22px;
    cursor: pointer;
}
/* 三个想法：竖着三张大卡，高 ≥ 72，奶油底 + 2 px #e0d2bb 边，圆角 16，字 20 px；选中星球色 3 px 边 + 勾，别的不变灰 */
.cab-idea {
    width: 100%;
    min-height: 72px;
    margin: 0 0 12px;
    padding: 8px 14px 8px 6px;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 6px;
    border-radius: 16px;
    background: #fffaf0;
    border: 2px solid #e0d2bb;
    color: #3b2f2a;
    font: inherit;
    font-size: 20px;
    text-align: left;
    cursor: pointer;
}
.cab-idea.on {
    border: 3px solid var(--c);
    padding: 7px 13px 7px 5px;
}
.cab-idea-t {
    flex: 1;
}
.cab-tick {
    flex: none;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--c);
    color: #fffaf0;
    display: grid;
    place-items: center;
    font-size: 16px;
}
.cab-own {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    margin-top: 4px;
}
.cab-own.alone {
    min-height: 200px;
    justify-content: center;
}
.cab-sub {
    height: 52px;
    padding: 0 20px;
    border-radius: 14px;
    background: #fffaf0;
    border: 1.5px solid #e0d2bb;
    color: #5a4636;
    font-size: 18px;
    font-weight: 700;
    cursor: pointer;
}
.cab-write {
    flex: 1 1 100%;
    min-height: 96px;
    box-sizing: border-box;
    padding: 12px 14px;
    border-radius: 14px;
    border: 2px solid #e0d2bb;
    background: #fffaf0;
    color: #3b2f2a;
    font: inherit;
    font-size: 20px;
    resize: vertical;
}
/* 跳过：文字钮，高 44、最小宽 88、walnut 0.75、不填底 */
.cab-skip {
    height: 44px;
    min-width: 88px;
    border: none;
    background: none;
    color: rgba(90, 70, 54, 0.75);
    font-size: 17px;
    cursor: pointer;
}
/* 点亮：星球小样 120 亮起来 0.6 → 1.15 → 1（420 ms），金圈 1 → 1.6 淡出 */
.cab-lit {
    position: relative;
    width: 120px;
    height: 120px;
}
.cab-lit.go {
    animation: cab-pop 420ms ease-out both;
}
.cab-ring {
    position: absolute;
    inset: -6px;
    border-radius: 50%;
    border: 3px solid #f5c542;
    opacity: 0;
}
.cab-lit.go .cab-ring {
    animation: cab-ring 700ms ease-out 200ms both;
}
@keyframes cab-pop {
    0% {
        transform: scale(0.6);
    }
    60% {
        transform: scale(1.15);
    }
    100% {
        transform: scale(1);
    }
}
@keyframes cab-ring {
    0% {
        opacity: 1;
        transform: scale(1);
    }
    100% {
        opacity: 0;
        transform: scale(1.6);
    }
}
/* 底下一行：助手头像在大按钮左边（横屏 96、竖屏 84，离左、底 16），大按钮居中 */
.cab-foot {
    position: relative;
    width: 100%;
    height: 96px;
    flex: none;
    margin-top: 16px;
    display: flex;
    align-items: flex-end;
    justify-content: center;
}
.cab-buddy {
    position: absolute;
    left: 0;
    bottom: -8px;
    width: 96px;
    height: 96px;
    border-radius: 50%;
    background: #f3e8d3;
    box-shadow: inset 0 0 0 3px #fffaf0, 0 3px 0 var(--paper-edge);
    overflow: hidden;
    display: grid;
    place-items: center;
    font-size: 52px;
}
.cab-buddy img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 50% 12%;
    transform: scale(1.6);
    transform-origin: 50% 20%;
}
.cab-bubble {
    position: absolute;
    left: 110px;
    bottom: 84px;
    max-width: min(440px, 60vw);
    margin: 0;
    padding: 10px 16px;
    border-radius: 14px;
    background: #fff4d6;
    box-shadow: 0 2px 0 var(--paper-edge);
    color: #5a4636;
    font-size: 19px;
    font-weight: 600;
    line-height: 1.45;
    z-index: 2;
}
.cab-bubble::after {
    content: '';
    position: absolute;
    left: -8px;
    bottom: 10px;
    border: 8px solid transparent;
    border-right-color: #fff4d6;
    border-left: 0;
}
/* 唯一的大按钮：高 72、最小宽 280、terracotta 底、3 px 黄铜边、奶油字 24 px 800；没做完 0.5、不藏 */
.cab-go {
    height: 72px;
    min-width: 280px;
    padding: 0 28px;
    border: 3px solid #c9a45c;
    border-radius: 18px;
    background: #d9785a;
    color: #fffaf0;
    font-size: 24px;
    font-weight: 800;
    box-shadow: inset 0 -3px 0 #b05a40, 0 4px 10px rgba(20, 16, 40, 0.25);
    cursor: pointer;
    transition: opacity 200ms;
}
.cab-go.wait {
    opacity: 0.5;
}
.cab-bub-enter-active,
.cab-bub-leave-active {
    transition: opacity 0.2s;
}
.cab-bub-enter-from,
.cab-bub-leave-to {
    opacity: 0;
}
@media (orientation: portrait) {
    .cab-buddy {
        width: 84px;
        height: 84px;
        font-size: 46px;
    }
    .cab-bubble {
        left: 96px;
        bottom: 76px;
    }
}
/* 大按钮离头像 ≥ 8：窄屏时按钮往右让开 */
@media (max-width: 640px) {
    .cab-foot {
        justify-content: flex-end;
    }
}
@media (prefers-reduced-motion: reduce) {
    li.on .cab-dot,
    .cab-planet.breathe {
        animation: none;
    }
    .cab-go {
        transition: none;
    }
}
</style>
