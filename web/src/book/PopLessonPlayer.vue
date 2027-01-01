<template>
    <div class="pop-player" @pointerdown.capture="onPointer" @pointerup.capture="unlockFx">
        <StageView v-if="stage" ref="bookRef" :scene="stage" :art="lesson.stageArt" :title="lesson.title" :sub="sub" @ready="openBook" @tap="onTap" @swipe="onSwipe" />
        <Book v-else ref="bookRef" :cover-color="coverColor" :captions="captions" :picture="picture" :nudge-dir="runner.st.nudgeView" :hush="!!runner.st.finish" @open="openBook(-1)" @tap="onTap" @swipe="onSwipe">
            <template #cover>
                <div class="cover">
                    <div class="cover-stars">✦ ✧ ✦</div>
                    <div class="cover-avatar">{{ emoji }}</div>
                    <h1>{{ lesson.title }}</h1>
                    <p>{{ sub }}</p>
                    <!-- 章上的星星用程序画（黄色 ⭐ 压在黄章上看不见，设计总监 12-22），和字一样高 -->
                    <div v-if="learned" class="cover-done">学过啦<svg class="done-star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.2l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" /></svg></div>
                    <!-- 上次没讲完：接着讲还是从头讲（2026-12-22 打磨清单第 8 条）；点了按钮书再翻开 -->
                    <div v-if="resumeAt" class="cover-choose">
                        <button class="paper-btn primary" @click.stop="openFrom(resumeAt)">▶ 接着讲（第 {{ resumeAt + 1 }} 页）</button>
                        <button class="paper-btn" @click.stop="openFrom(0)">↺ 从头讲</button>
                    </div>
                    <!-- 学过的课停在封面（产品 12-22：章是孩子的成就，不能一闪而过）：一个“再讲一遍”，点封面也能翻开 -->
                    <div v-else-if="learned" class="cover-choose">
                        <button class="paper-btn primary" :class="{ nudge: coverNudge }" @click.stop="openFrom(0)">↺ 再讲一遍</button>
                    </div>
                    <div v-else class="cover-open">点一下，翻开书 ▶</div>
                </div>
            </template>
        </Book>
        <div class="hud">
            <button class="tab" @click="close">✕ 合上书</button>
            <span v-if="title" class="tab title">{{ title }}</span>
            <span v-if="hint" class="tab hint">{{ hint }}</span>
            <!-- 书包：故事里一路得到的东西 -->
            <span v-if="(picture || stage) && runner.st.bag.length" class="tab bag" :title="runner.st.bag.map((x) => x.name).join('、')">
                🎒<i v-for="x in runner.st.bag" :key="x.name">{{ x.emoji }}</i>
            </span>
        </div>
        <!-- 孩子自己的学习助手：在书的右下角陪着，讲话时轻轻晃，孩子卡住时冒出提醒（2026-12-21 S9） -->
        <div v-if="buddy && runner.st.lesson && !runner.st.finish" class="buddy" :class="{ talk: runner.st.phase === 'say', call: !!runner.st.remind }" aria-hidden="true">
            <transition name="pop">
                <span v-if="runner.st.remind" class="buddy-tip">{{ runner.st.remind }}</span>
            </transition>
            <img v-if="buddyImage" class="buddy-face" :src="buddyImage" alt="" />
            <span v-else class="buddy-face">{{ buddy }}</span>
        </div>
        <!-- 故事讲完的纸条“今天我学会了”（打磨第 9 条）：纸条显示时书角助手藏起来，一屏只留一个助手 -->
        <LearnedSlip :runner="runner" :buddy="buddy" :buddy-image="buddyImage" :picture="picture" :homework="hasHomework" />
        <GotCard :item="runner.st.justGot" @close="runner.closeGot()" />
        <FxLayer ref="fxRef" />
        <!-- 3D 舞台没有书页印字幕（StageView 不接 captions）：镜头在原角度也要浮条，不然回到原角度屏幕上一句字幕都没有（测试员 en3b 01-01：数满以后没字幕） -->
        <LessonBar v-if="runner.st.lesson" :runner="runner" :avatar="picture ? '' : helper" :compact="picture" :float-say="picture && onLesson && (!!stage || !atHome)" :up="capUp" />
    </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import Book from './Book.vue';
import LessonBar from './lessons/LessonBar.vue';
import FxLayer from './FxLayer.vue';
import GotCard from './GotCard.vue';
import LearnedSlip from './LearnedSlip.vue';
import { saveStoryBadge } from './badges';
import { useKidStore } from '@/store/kid';
import { sfxRight, sfxWrong, unlockFx } from './fx-sound';
import { lessonSpreads } from './chapters';
import { useRunner, type BookApi, type Fx } from './lessons/runner';
import { speak, stopSpeak } from '@/utils/speech';
import { LEARNED_INVITE } from './lessons/runner';
import { getProgress, saveProgress, saveRecall } from './progress';
import type { PopLesson, Spread } from './types';

/** 3D 纸艺舞台：用到时才加载（里面有单独一份 three.js 和纸艺工具包） */
const StageView = defineAsyncComponent(() => import('./stage/StageView.vue'));

/**
 * 一节立体书课，盖在当前页面上面（星辰学院“听老师讲”等教学环节用）：书合着出现、自己翻开，一步步讲；
 * 讲完最后一页 → done（接着回到原来的页面做小检查）；中途合上 → close
 */
/** homework：带上书里自带的作业页，做完作业才算讲完（课本）；不带就讲完最后一页结束（星辰学院回去做小检查） */
/** buddy / buddyImage：书角上孩子自己的学习助手（表情 / 自定义形象图片）；lecture：家长开了讲座模式 */
const props = withDefaults(defineProps<{ lesson: PopLesson; coverColor?: string; emoji?: string; sub?: string; helper?: string; voice?: string; homework?: boolean; buddy?: string; buddyImage?: string; lecture?: boolean }>(), {
    coverColor: '#2c3e66',
    emoji: '📖',
    sub: '',
    helper: '🦉',
    voice: '',
    homework: false,
    buddy: '',
    buddyImage: '',
    lecture: false,
});
const emit = defineEmits<{ done: []; close: [] }>();

const bookRef = ref<BookApi | null>(null);
const pages = shallowRef<Spread[]>(lessonSpreads(props.lesson, onHomework, { homework: props.homework }));
/** 作业做完了：停一会儿让孩子看到结果，再合上书 */
function onHomework() {
    finished = true;
    saveProgress(props.lesson.key, { si: 0, done: true });
    saveRecall(props.lesson.key, props.lesson.title, props.lesson.learned);
    clearTimeout(doneTimer);
    doneTimer = window.setTimeout(() => emit('done'), 2500);
}
const cur = ref(0);
/** 3D 舞台的场景名：有就不翻书，在场景里演（PopLesson.stage） */
const stage = computed(() => props.lesson.stageScene ?? (props.lesson.stage || ''));
const title = computed(() => (bookRef.value?.closed ? '' : pages.value[cur.value]?.title ?? ''));

// ---------------------------------------------------------------- 图画书：字印在书页底下
const picture = computed(() => props.lesson.layout === 'picture');
/** 正在讲某一跨页（不是作业页、书翻开着） */
const onLesson = computed(() => !!bookRef.value && !bookRef.value.closed && runner.st.si < props.lesson.spreads.length);
/** 书摆在这一页原来的角度（转着看的时候页上的字看不清，改成屏幕下面浮一条） */
const atHome = computed(() => {
    const b = bookRef.value;
    const h = b?.cur?.view;
    if (!b || !h) return true;
    const v = b.view;
    const yaw = Math.abs(((((v.yaw - h.yaw) % 360) + 540) % 360) - 180);
    const [px, py] = h.pivot ?? [600, 400];
    const [vx, vy] = v.pivot ?? [600, 400];
    return Math.abs(v.pitch - h.pitch) < 3 && yaw < 3 && Math.abs((v.zoom ?? 1) - (h.zoom ?? 1)) < 0.02 && Math.abs(px - vx) < 2 && Math.abs(py - vy) < 2;
});
const captions = computed(() => {
    // 纸条显示时书上的字幕卡藏掉（设计总监 第 1 轮：被纸条切成半截；纸条本身就当字幕）
    if (!picture.value || !onLesson.value || !atHome.value || runner.st.finish) return null;
    const st = runner.st;
    return {
        left: (st.praise && st.phase !== 'say' ? st.praise : st.say) || props.lesson.spreads[st.si]?.title || '',
        right: st.task && st.mode === 'interactive' ? st.taskHint || st.task.hint : '',
        page: `${st.si + 1} / ${props.lesson.spreads.length}`,
    };
});
let finished = false;
let doneTimer = 0;
const hint = ref('');
let hintTimer = 0;
function showHint(text: string) {
    hint.value = text;
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => (hint.value = ''), 2500);
}

// ---------------------------------------------------------------- 互动反馈：在孩子刚点的地方闪光 / 出红叉，配音效
const fxRef = ref<InstanceType<typeof FxLayer> | null>(null);
let lastPt = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
function onPointer(e: PointerEvent) {
    lastPt = { x: e.clientX, y: e.clientY };
    unlockFx(); // iPad 要点过屏幕才能出声
    runner.poke(); // 孩子动了：不用提醒
}
function playFx(kind: Fx) {
    fxRef.value?.burst(kind, lastPt.x, lastPt.y);
    if (kind === 'bad') sfxWrong();
    else sfxRight(kind === 'good');
}

const kid = useKidStore();
const hasHomework = computed(() => props.homework && props.lesson.homework.length > 0);
const runner = useRunner(() => bookRef.value, {
    voice: () => props.voice,
    fx: playFx,
    // 故事徽章演到就存（课本的故事课；星辰学院不存），按孩子分开、同一课只存一枚
    // 真的有作业页：纸条按钮“去做作业 / 完成”、翻过去说不说“最后做一做作业”都看它（产品 12-23）
    hasHomework: () => hasHomework.value,
    // 纸条上出了徽章就一定存（星辰学院以外的课都存，产品 12-23：没作业的课说“回到书屋就能看到”却没存）
    onBadge: (a) => {
        if (props.lesson.subject !== 'academy') saveStoryBadge({ key: props.lesson.key, emoji: a.emoji, name: a.name, title: props.lesson.title, child: kid.childId });
    },
    goSpread: async (i, dir) => {
        if (!bookRef.value) return;
        if (i >= pages.value.length) {
            // 带作业的课：作业没做完不能翻过去合上书（“✕ 合上书”还能中途退出）
            if (props.homework && !finished) {
                showHint('先把作业做完，再合上书哦');
                return;
            }
            // 讲完了：回到原来的页面
            finished = true;
            saveProgress(props.lesson.key, { si: 0, done: true });
            saveRecall(props.lesson.key, props.lesson.title, props.lesson.learned);
            doneTimer = window.setTimeout(() => emit('done'), 3000);
            return;
        }
        cur.value = i;
        await bookRef.value.go(pages.value[i], dir);
    },
});

// ---------------------------------------------------------------- 讲到哪儿了（记在这台设备上）
const prog = getProgress(props.lesson.key);
/** 上次讲到第几页没讲完（0：没有，从头讲）；3D 舞台的课没有封面，照旧从头讲 */
const resumeAt = !stage.value && prog && !prog.done && prog.si > 0 && prog.si < props.lesson.spreads.length ? prog.si : 0;
/** 整课讲完过：封面盖“学过啦 ⭐” */
const learned = !!prog?.done;
const coverNudge = ref(false);
let inviteTimer = 0;
watch(
    () => runner.st.si,
    (si) => {
        if (runner.st.lesson && si < props.lesson.spreads.length) saveProgress(props.lesson.key, { si });
    },
);

// 测试截图用（web/test/plan.json）：开发服务器上能从页面里跳到某一页、某一步
if (import.meta.env.DEV) (window as unknown as { __lesson: typeof runner }).__lesson = runner;

let opening = false;
async function openBook(from = 0) {
    const b = bookRef.value;
    if (!b || opening || !b.closed) return;
    // 有“接着讲 / 从头讲”时，点封面别处不翻开，等孩子选
    if (resumeAt && from === -1) return;
    const si = Math.max(0, from);
    clearTimeout(inviteTimer);
    coverNudge.value = false;
    opening = true;
    cur.value = si;
    await b.open(pages.value[si]);
    opening = false;
    if (props.lecture) runner.setMode('lecture');
    runner.start(props.lesson, si);
}
const openFrom = (si: number) => void openBook(si);
function onTap(item: { id?: string }) {
    runner.onTap(item.id);
}
function onSwipe(dir: 1 | -1) {
    const st = runner.st;
    // 这一页还没讲完（以前也没讲完过）：往后滑不翻，提醒先做完（2026-12-21 S4）；往回翻照常
    if (dir === 1 && st.si < props.lesson.spreads.length && !runner.canTurn()) {
        showHint('先做完这一步哦');
        const b = bookRef.value;
        const t = st.task;
        if (b && t && 'id' in t) void b.hop(t.id).catch(() => undefined);
        // 数一数：跳下一个没数过的
        else if (b && t?.type === 'count') {
            const id = runner.countNext();
            if (id) void b.hop(id).catch(() => undefined);
        }
        return;
    }
    if (dir === 1 && st.si < pages.value.length - 1) void runner.nextSpread();
    else if (dir === 1 && st.phase === 'end') void runner.nextSpread();
    else if (dir === -1 && st.si > 0) void runner.prevSpread();
}
function close() {
    clearTimeout(doneTimer);
    runner.stop();
    stopSpeak();
    if (finished) emit('done');
    else emit('close');
}
function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') onSwipe(1);
    else if (e.key === 'ArrowLeft') onSwipe(-1);
    else if (e.key === ' ') {
        e.preventDefault();
        if (runner.st.playing) runner.pause();
        else runner.resume();
    }
}
let openTimer = 0;
onMounted(() => {
    window.addEventListener('keydown', onKey);
    // 3D 舞台搭好了自己说（ready），书合着出现 0.7 秒后自己翻开
    // 上次没讲完的、学过的不自己翻开，等孩子选
    if (!stage.value && !resumeAt && !learned) openTimer = window.setTimeout(() => void openBook(), 700);
    // 学过的课 8 秒没动：助手说一句邀请，按钮跳一下（产品 12-22）；不自动翻开
    if (!stage.value && learned && !resumeAt)
        inviteTimer = window.setTimeout(() => {
            if (!bookRef.value?.closed) return;
            coverNudge.value = true;
            showHint(LEARNED_INVITE);
            const pre = props.lesson.voice;
            speak(LEARNED_INVITE, { preset: pre ? (t: string) => pre[t] : undefined });
        }, 8000);
});
// ---------------------------------------------------------------- 3D 舞台：要点 / 要数的纸片落在下面字幕条那一块时，字幕挪到顶上（设计总监 数一数第 1 轮）
// 任务开始、换页、改窗口大小时各算一次（镜头还在动，隔 0.4 s、1.5 s 各看一次），任务中不来回跳
const capUp = ref(false);
function taskTargets(all = false): string[] {
    const t = runner.st.task;
    if (!t || (!all && runner.st.phase !== 'task')) return [];
    if (t.type === 'count') return all ? t.things : t.things.filter((x) => !runner.st.counted.includes(x));
    if (t.type === 'tap' || t.type === 'open' || t.type === 'set') return [t.id];
    if (t.type === 'find') return t.things.map((x) => x.id);
    return [];
}
function checkCap() {
    const sv = bookRef.value as unknown as { covers?: (ids: string[], zone: { l: number; t: number; r: number; b: number }) => boolean; fadeCover?: (ids: string[]) => void } | null;
    if (!stage.value || !sv?.covers) return (capUp.value = false);
    // 挡住要点 / 要数的纸片的前景布景淡掉，任务和“一共几”那句完了淡回来（设计总监 数一数第 2 轮）
    sv.fadeCover?.(taskTargets(true));
    const ids = taskTargets();
    if (!ids.length) return (capUp.value = false);
    const W = window.innerWidth;
    const H = window.innerHeight;
    const bw = Math.min(920, W * 0.94);
    capUp.value = sv.covers(ids, { l: (W - bw) / 2, r: (W + bw) / 2, t: H - 124, b: H });
}
const capTimers: number[] = [];
function capSoon() {
    capTimers.splice(0).forEach((t) => clearTimeout(t));
    capTimers.push(window.setTimeout(checkCap, 400), window.setTimeout(checkCap, 1500));
}
watch(() => [runner.st.phase === 'task', runner.st.si, runner.st.task], capSoon);
window.addEventListener('resize', capSoon);
onBeforeUnmount(() => {
    capTimers.forEach((t) => clearTimeout(t));
    window.removeEventListener('resize', capSoon);
    clearTimeout(openTimer);
    clearTimeout(inviteTimer);
    clearTimeout(doneTimer);
    clearTimeout(hintTimer);
    window.removeEventListener('keydown', onKey);
    runner.stop();
    stopSpeak();
});
</script>

<style scoped>
.buddy {
    position: fixed;
    right: max(18px, env(safe-area-inset-right));
    bottom: max(96px, calc(env(safe-area-inset-bottom) + 84px));
    z-index: 21;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    pointer-events: none;
}
.buddy-face {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 40px;
    object-fit: cover;
    background: #fbf5e9;
    box-shadow:
        0 3px 0 #e2d2b4,
        0 8px 18px rgba(40, 25, 10, 0.3);
}
.buddy.talk .buddy-face {
    animation: buddy-talk 0.9s ease-in-out infinite;
}
.buddy.call .buddy-face {
    animation: buddy-call 1.6s ease-in-out infinite;
}
.buddy-tip {
    max-width: min(280px, 60vw);
    padding: 10px 14px;
    border-radius: 16px 16px 4px 16px;
    background: #fff;
    color: #4a3524;
    font-size: 18px;
    font-weight: 700;
    line-height: 1.5;
    box-shadow: 0 6px 16px rgba(40, 25, 10, 0.25);
}
@keyframes buddy-talk {
    0%, 100% { transform: rotate(0); }
    25% { transform: rotate(-6deg); }
    75% { transform: rotate(6deg); }
}
@keyframes buddy-call {
    0%, 100% { transform: translateY(0); }
    30% { transform: translateY(-10px); }
    55% { transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
    .buddy .buddy-face { animation: none !important; }
}
.pop-player {
    position: fixed;
    inset: 0;
    z-index: 3000;
    background: radial-gradient(ellipse at 50% 35%, #3b4a78, #141a33 75%);
}
.hud {
    position: absolute;
    top: max(12px, env(safe-area-inset-top));
    left: max(14px, env(safe-area-inset-left));
    display: flex;
    gap: 8px;
    z-index: 30;
}
.tab {
    min-height: 44px;
    padding: 0 18px;
    border: 0;
    border-radius: 999px;
    background: #fbf5e9;
    color: #3a2c1c;
    font-size: 17px;
    font-weight: 800;
    box-shadow: 0 3px 0 rgba(0, 0, 0, 0.18);
    display: inline-flex;
    align-items: center;
}
button.tab {
    cursor: pointer;
}
.tab.hint {
    background: #ffe08a;
}
.tab.title {
    background: rgba(251, 245, 233, 0.85);
}
.tab.bag {
    gap: 4px;
    font-size: 22px;
}
.tab.bag i {
    font-style: normal;
    animation: bag-in 0.5s cubic-bezier(0.3, 1.6, 0.5, 1);
}
@keyframes bag-in {
    from {
        transform: scale(0.2);
    }
}
.cover {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    color: #fff;
    text-align: center;
}
.cover::before {
    content: '';
    position: absolute;
    inset: 30px;
    border: 4px dashed rgba(255, 255, 255, 0.45);
    border-radius: 14px;
}
.cover-stars {
    font-size: 34px;
    letter-spacing: 18px;
    color: #ffe08a;
}
.cover-avatar {
    width: 170px;
    height: 170px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: #fbf5e9;
    font-size: 96px;
    box-shadow: 0 6px 0 rgba(0, 0, 0, 0.15);
}
.cover h1 {
    margin: 8px 0 0;
    font-size: 52px;
    font-weight: 900;
    letter-spacing: 4px;
}
.cover p {
    margin: 0;
    font-size: 24px;
    opacity: 0.9;
}
.cover-done {
    padding: 6px 18px;
    border-radius: 999px;
    background: #f5c542;
    color: #5a3a10;
    font-size: 22px;
    font-weight: 900;
    transform: rotate(-6deg);
}
.cover-done {
    display: inline-flex;
    align-items: center;
}
.done-star {
    width: 1.3em;
    height: 1.3em;
    margin-left: 0.2em;
    fill: #d9785a;
}
.cover-choose .nudge {
    animation: cnudge 1.6s ease-in-out infinite;
    box-shadow: 0 0 0 3px #f5c542;
}
@keyframes cnudge {
    0%, 100% { transform: translateY(0); }
    30% { transform: translateY(-6px); }
    55% { transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
    .cover-choose .nudge { animation: none; }
}
.cover-choose {
    margin-top: 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
}
.cover-choose .paper-btn {
    min-height: 60px;
    padding: 0 30px;
    font-size: 24px;
}
.cover-open {
    margin-top: 26px;
    padding: 12px 28px;
    border-radius: 999px;
    background: #fbf5e9;
    color: #2c3e66;
    font-size: 24px;
    font-weight: 900;
}
</style>
