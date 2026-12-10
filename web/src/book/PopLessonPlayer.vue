<template>
    <div class="pop-player">
        <StageView v-if="stage" ref="bookRef" :scene="stage" :title="lesson.title" :sub="sub" @ready="openBook" @tap="onTap" @swipe="onSwipe" />
        <Book v-else ref="bookRef" :cover-color="coverColor" :captions="captions" :picture="picture" @open="openBook" @tap="onTap" @swipe="onSwipe">
            <template #cover>
                <div class="cover">
                    <div class="cover-stars">✦ ✧ ✦</div>
                    <div class="cover-avatar">{{ emoji }}</div>
                    <h1>{{ lesson.title }}</h1>
                    <p>{{ sub }}</p>
                    <div class="cover-open">点一下，翻开书 ▶</div>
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
        <transition name="got">
            <div v-if="runner.st.justGot" class="got">
                <small>放进书包</small><b>{{ runner.st.justGot.emoji }} {{ runner.st.justGot.name }}</b>
            </div>
        </transition>
        <LessonBar v-if="runner.st.lesson" :runner="runner" :avatar="picture ? '' : helper" :compact="picture" :float-say="picture && onLesson && !atHome" />
    </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import Book from './Book.vue';
import LessonBar from './lessons/LessonBar.vue';
import { lessonSpreads } from './chapters';
import { useRunner, type BookApi } from './lessons/runner';
import { stopSpeak } from '@/utils/speech';
import type { PopLesson, Spread } from './types';

/** 3D 纸艺舞台：用到时才加载（里面有单独一份 three.js 和纸艺工具包） */
const StageView = defineAsyncComponent(() => import('./stage/StageView.vue'));

/**
 * 一节立体书课，盖在当前页面上面（星辰学院“听老师讲”等教学环节用）：书合着出现、自己翻开，一步步讲；
 * 讲完最后一页 → done（接着回到原来的页面做小检查）；中途合上 → close
 */
/** homework：带上书里自带的作业页，做完作业才算讲完（课本）；不带就讲完最后一页结束（星辰学院回去做小检查） */
const props = withDefaults(defineProps<{ lesson: PopLesson; coverColor?: string; emoji?: string; sub?: string; helper?: string; voice?: string; homework?: boolean }>(), {
    coverColor: '#2c3e66',
    emoji: '📖',
    sub: '',
    helper: '🦉',
    voice: '',
    homework: false,
});
const emit = defineEmits<{ done: []; close: [] }>();

const bookRef = ref<BookApi | null>(null);
const pages = shallowRef<Spread[]>(lessonSpreads(props.lesson, onHomework, { homework: props.homework }));
/** 作业做完了：停一会儿让孩子看到结果，再合上书 */
function onHomework() {
    finished = true;
    clearTimeout(doneTimer);
    doneTimer = window.setTimeout(() => emit('done'), 2500);
}
const cur = ref(0);
/** 3D 舞台的场景名：有就不翻书，在场景里演（PopLesson.stage） */
const stage = computed(() => props.lesson.stage || '');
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
    if (!picture.value || !onLesson.value || !atHome.value) return null;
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

const runner = useRunner(() => bookRef.value, {
    voice: () => props.voice,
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
            doneTimer = window.setTimeout(() => emit('done'), 3000);
            return;
        }
        cur.value = i;
        await bookRef.value.go(pages.value[i], dir);
    },
});

let opening = false;
async function openBook() {
    const b = bookRef.value;
    if (!b || opening || !b.closed) return;
    opening = true;
    await b.open(pages.value[0]);
    opening = false;
    runner.start(props.lesson);
}
function onTap(item: { id?: string }) {
    runner.onTap(item.id);
}
function onSwipe(dir: 1 | -1) {
    const st = runner.st;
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
    if (!stage.value) openTimer = window.setTimeout(() => void openBook(), 700);
});
onBeforeUnmount(() => {
    clearTimeout(openTimer);
    clearTimeout(doneTimer);
    clearTimeout(hintTimer);
    window.removeEventListener('keydown', onKey);
    runner.stop();
    stopSpeak();
});
</script>

<style scoped>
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
.got {
    position: absolute;
    left: 0;
    right: 0;
    top: 16%;
    width: fit-content;
    margin: 0 auto;
    z-index: 40;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 14px 30px 16px;
    border-radius: 20px;
    background: #fff4c9;
    box-shadow:
        0 4px 0 #eedc9a,
        0 14px 30px rgba(70, 45, 20, 0.3);
    color: #3a2c1c;
    pointer-events: none;
}
.got small {
    font-size: 16px;
    font-weight: 800;
    color: #9a7a58;
}
.got b {
    font-size: 30px;
}
.got-enter-active {
    transition:
        opacity 0.25s,
        transform 0.45s cubic-bezier(0.3, 1.5, 0.5, 1);
}
.got-leave-active {
    transition:
        opacity 0.4s,
        transform 0.6s ease-in;
}
.got-enter-from {
    opacity: 0;
    transform: scale(0.6);
}
/* 飞进左上角的书包 */
.got-leave-to {
    opacity: 0;
    transform: translate(-38vw, -12vh) scale(0.3);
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
