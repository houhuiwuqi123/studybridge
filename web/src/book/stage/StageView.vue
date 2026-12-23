<template>
    <div ref="hostRef" class="stage" @pointerdown="onDown" @pointerup="onUp" @pointercancel="start = null">
        <!-- 画面上跟着纸片走的东西：名字牌、说话的气泡、找一找的字、提醒的小手、翻盖里的字（每帧摆位置） -->
        <div class="marks">
            <div v-for="m in marks" :key="m.key" :data-at="m.id" :data-k="m.k" class="mark" :class="m.cls">
                <template v-if="m.cls === 'word'">{{ m.text }}</template>
                <template v-else-if="m.cls === 'tag'">{{ m.text }}</template>
                <template v-else-if="m.cls === 'talk'"><i /><i /><i /></template>
                <template v-else-if="m.cls === 'point'">👇</template>
            </div>
        </div>
        <transition name="fade">
            <div v-if="phase !== 'ready'" class="veil">
                <div class="veil-card">
                    <h1>{{ title }}</h1>
                    <p v-if="sub">{{ sub }}</p>
                    <p class="veil-state">{{ phase === 'fail' ? failText : '正在把纸片立起来…' }}</p>
                    <p v-if="phase === 'fail' && failWhy" class="veil-why">{{ failWhy }}</p>
                </div>
            </div>
        </transition>
        <!-- 作业页：纸上的两栏 -->
        <transition name="fade">
            <div v-if="homework" class="hw-sheet" data-hit="1">
                <component :is="homework.left.component" v-bind="homework.left.props" />
                <component :is="homework.right.component" v-bind="homework.right.props" />
            </div>
        </transition>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { StageDirector } from './director';
import { dataScene, type StageArt, type StageSceneData } from './scenes/data';
import { paperFlap, unlockPaper } from '../sound';
import type { Spread, View } from '../types';

/**
 * 3D 纸艺舞台（2026-12-09）：故事课不翻书，在一个 3D 场景里演（PopLesson.stage）。
 * 对讲课控制器（lessons/runner.ts）它就是一本书：实现同一套 BookApi（open / go / move / show / hop / setTalk ……），
 * 所以讲课流程、字幕、提问、作业都不用改。点纸片 → tap，左右滑 → swipe（和书一样）。
 */
/** scene：做好的场景名，或数据场景（脚本里带的，scenes/data.ts）；art：这一课带的纸艺素材 */
const props = withDefaults(defineProps<{ scene: string | StageSceneData; art?: Record<string, StageArt>; title?: string; sub?: string }>(), { title: '', sub: '', art: undefined });
const emit = defineEmits<{ ready: []; tap: [item: { id?: string }]; swipe: [dir: 1 | -1]; fail: [msg: string] }>();

const hostRef = ref<HTMLElement | null>(null);
let director: StageDirector | null = null;
let loading: Promise<StageDirector | null> | null = null;
const phase = ref<'load' | 'wait' | 'ready' | 'fail'>('load');
const failText = ref('');
/** 没加载出来的原因（哪张图取不到、哪个场景没有），小字给大人看，方便查 */
const failWhy = ref('');

// ---------------------------------------------------------------- BookApi 的状态
const closed = ref(true);
const cur = shallowRef<Spread | null>(null);
const busy = ref(false);
const view = reactive<View>({ pitch: 34, yaw: 0 });
const vals = reactive<Record<string, number>>({});
const opened = reactive<Record<string, boolean>>({});
const focus = ref<string[]>([]);
const shown = reactive<Record<string, boolean>>({});
const words = reactive<Record<string, string>>({});
const talk = ref('');
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function ensure() {
    loading ??= (async () => {
        const host = hostRef.value;
        if (!host) return null;
        try {
            director = await StageDirector.create(host, typeof props.scene === 'string' ? props.scene : dataScene(props.scene, props.art ?? {}), { base: `${import.meta.env.BASE_URL}stage/`, art: props.art, onFlap: (s, up) => paperFlap(s, up, 'stage') });
            director.engine.onFrame(placeMarks);
            phase.value = 'wait';
            return director;
        } catch (e) {
            console.error(e);
            const why = String((e as Error)?.message ?? e);
            failText.value = /webgl|context/i.test(why) ? '这台设备打不开 3D 画面' : '场景没加载出来，请退出再进一次';
            failWhy.value = why.slice(0, 160);
            phase.value = 'fail';
            emit('fail', failText.value);
            return null;
        }
    })();
    return loading;
}

const isHomework = (s: Spread | null) => !!s?.left.component;
const homework = computed(() => (isHomework(cur.value) ? cur.value : null));

/** 回到这一页刚摆好的样子：讲到第几步的状态都清掉 */
function clearState() {
    for (const k of Object.keys(shown)) delete shown[k];
    for (const k of Object.keys(words)) delete words[k];
    for (const k of Object.keys(opened)) delete opened[k];
    for (const k of Object.keys(openNow)) {
        if (openNow[k]) director?.setOpen(k, false, true);
        delete openNow[k];
    }
    focus.value = [];
    talk.value = '';
}

async function open(s: Spread) {
    const d = await ensure();
    if (!d) return;
    busy.value = true;
    try {
        phase.value = 'ready';
        closed.value = false;
        clearState();
        cur.value = s;
        await d.enter(isHomework(s) ? { ...s, items: [] } : s);
    } finally {
        busy.value = false;
    }
}
async function go(s: Spread) {
    const d = director;
    if (!d || busy.value || closed.value) return;
    busy.value = true;
    try {
        clearState();
        paperFlap(0.8, true, 'leaf');
        if (isHomework(s)) {
            cur.value = s;
            await d.enter({ ...s, items: [] });
        } else {
            cur.value = s;
            await d.enter(s);
        }
    } finally {
        busy.value = false;
    }
}
function replace(s: Spread) {
    cur.value = s;
    for (const k of Object.keys(openNow)) delete openNow[k];
    void director?.enter(s, { instant: true }).then(() => syncOpen(true));
}
async function move(id: string, to?: [number, number], from?: [number, number], ms = 1400, walk = false) {
    await director?.move(id, to, from, ms, walk);
}
async function show(id: string, on: boolean) {
    shown[id] = on;
    await sleep(on ? 650 : 450);
}
async function hop(id: string) {
    await director?.hop(id);
}
function setTalk(id: string) {
    talk.value = id;
    director?.setTalk(id);
}
function resetActors() {
    clearState();
    director?.resetItems();
}
function placeNow(id: string, to: [number, number]) {
    director?.placeNow(id, to);
}
/** 书才有的：换角度、拧转盘（故事课不用） */
function setView() {}
async function tweenVal(id: string, to: number) {
    vals[id] = to;
}

// 控制器直接改 shown[id] / focus（替孩子做、找一找让东西出场、往回跳步）：同步到舞台
const wantShown = (id: string) => shown[id] ?? !director?.item(id)?.hidden;
watch(
    () => ({ ...shown }),
    () => {
        const d = director;
        if (!d) return;
        for (const id of Object.keys(shown)) if (d.shownNow(id) !== wantShown(id)) void d.show(id, wantShown(id));
    },
);
watch(focus, (ids) => director?.focus(ids));
// 翻盖：opened 是讲课控制器 / 孩子点出来的样子，openNow 是舞台上现在的样子
const openNow: Record<string, boolean> = {};
function syncOpen(instant: boolean) {
    let sound = false;
    for (const k of new Set([...Object.keys(opened), ...Object.keys(openNow)])) {
        const want = !!opened[k];
        if (want === !!openNow[k]) continue;
        openNow[k] = want;
        director?.setOpen(k, want, instant);
        if (!instant && !sound) {
            sound = true;
            paperFlap(0.45, want, `flap:${k}`);
        }
    }
}
watch(
    () => ({ ...opened }),
    () => syncOpen(false),
);

// ---------------------------------------------------------------- 跟着纸片走的标记
interface Mark {
    key: string;
    id: string;
    cls: 'word' | 'tag' | 'talk' | 'point';
    text?: string;
    /** 放在纸片多高（身高的倍数） */
    k: number;
}
const marks = computed<Mark[]>(() => {
    const out: Mark[] = [];
    const sp = cur.value;
    if (!sp || closed.value || isHomework(sp)) return out;
    for (const it of sp.items ?? []) {
        if (!it.id) continue;
        if (it.label && !words[it.id]) out.push({ key: 'tag:' + it.id, id: it.id, cls: 'tag', text: it.label, k: -0.04 });
    }
    for (const [id, w] of Object.entries(words)) out.push({ key: 'word:' + id, id, cls: 'word', text: w, k: 1.12 });
    for (const id of focus.value) out.push({ key: 'point:' + id, id, cls: 'point', k: 1.18 });
    if (talk.value) out.push({ key: 'talk', id: talk.value, cls: 'talk', k: 1.08 });
    return out;
});
/** 每画一帧：把标记摆到纸片在画面上的位置（直接改样式，不走 Vue） */
// 标记元素列表：标记变了才重新找（数一数一页最多 20 多个，每帧 querySelectorAll 白找，架构师 12-23）
let markEls: HTMLElement[] | null = null;
watch(marks, () => (markEls = null), { flush: 'post' });
function placeMarks() {
    const host = hostRef.value;
    const d = director;
    if (!host || !d) return;
    const els = (markEls ??= [...host.querySelectorAll<HTMLElement>('.mark')]);
    // 先全部算完再统一写样式（读写不交替）
    const at = els.map((el) => d.project(el.dataset.at || '', Number(el.dataset.k) || 1));
    els.forEach((el, i) => {
        const p = at[i];
        if (!p) {
            el.style.visibility = 'hidden';
            return;
        }
        el.style.visibility = 'visible';
        el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    });
}

// ---------------------------------------------------------------- 手势：点纸片、左右滑翻页
let start: { x: number; y: number } | null = null;
function onDown(e: PointerEvent) {
    unlockPaper(); // iPad 要点过屏幕才能出声
    if ((e.target as HTMLElement).closest('[data-hit]')) return;
    start = { x: e.clientX, y: e.clientY };
}
function onUp(e: PointerEvent) {
    const s = start;
    start = null;
    if (!s || closed.value) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        emit('swipe', dx < 0 ? 1 : -1); // 往左滑 = 往后翻
        return;
    }
    if (Math.hypot(dx, dy) > 12 || busy.value || !director) return;
    const id = director.pick(e.clientX, e.clientY);
    if (!id) return;
    const it = director.item(id);
    if (it?.kind === 'flap') opened[id] = !opened[id];
    emit('tap', it ?? { id });
}

onMounted(async () => {
    const d = await ensure();
    if (d) emit('ready');
});
onBeforeUnmount(() => {
    director?.dispose();
    director = null;
});

defineExpose({ open, go, replace, setView, tweenVal, move, show, hop, setTalk, resetActors, placeNow, shown, words, view, vals, opened, focus, busy, cur, closed });
</script>

<style scoped>
.stage {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: #d9dcb0;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
}
.marks {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 2;
}
.mark {
    position: absolute;
    left: 0;
    top: 0;
    visibility: hidden;
    will-change: transform;
}
/* 名字牌：脚底下一张小纸条 */
.tag {
    margin: 4px 0 0;
}
.tag,
.word {
    white-space: nowrap;
    translate: -50% 0;
    padding: 2px 10px;
    border-radius: 8px;
    background: rgba(255, 250, 240, 0.92);
    color: #3a2c1c;
    font-size: 15px;
    font-weight: 800;
    box-shadow: 0 2px 0 rgba(80, 55, 30, 0.25);
}
/* 找一找：头顶上大字 */
.word {
    translate: -50% -100%;
    padding: 4px 16px;
    font-size: 30px;
    font-weight: 900;
    background: #fff4c9;
    animation: word-in 0.35s cubic-bezier(0.3, 1.6, 0.5, 1);
}
@keyframes word-in {
    from {
        scale: 0.4;
    }
}
/* 说话：头顶三个点 */
.talk {
    translate: -50% -100%;
    display: flex;
    gap: 5px;
    padding: 8px 12px;
    border-radius: 16px;
    background: #fffaf0;
    box-shadow: 0 2px 0 rgba(80, 55, 30, 0.25);
}
.talk i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #8a6a44;
    animation: dot 0.9s infinite ease-in-out;
}
.talk i:nth-child(2) {
    animation-delay: 0.15s;
}
.talk i:nth-child(3) {
    animation-delay: 0.3s;
}
@keyframes dot {
    50% {
        opacity: 0.25;
    }
}
.point {
    translate: -50% -100%;
    font-size: 40px;
    animation: point 0.8s infinite ease-in-out;
}
/* 动 translate 不动 margin-top（不重排，架构师 12-23）；transform 由 placeMarks 摆位置 */
@keyframes point {
    50% {
        translate: -50% calc(-100% - 12px);
    }
}
.veil {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: grid;
    place-items: center;
    background: radial-gradient(ellipse at 50% 40%, rgba(251, 245, 233, 0.94), rgba(217, 220, 176, 0.97));
}
.veil-card {
    text-align: center;
    color: #3a2c1c;
}
.veil-card h1 {
    margin: 0 0 8px;
    font-size: 46px;
    font-weight: 900;
    letter-spacing: 4px;
}
.veil-card p {
    margin: 0;
    font-size: 22px;
    font-weight: 700;
    color: #7a5f40;
}
.veil-card .veil-why {
    margin-top: 6px;
    font-size: 12px;
    opacity: 0.55;
    word-break: break-all;
}
.veil-card .veil-state {
    margin-top: 26px;
    font-size: 18px;
}
.hw-sheet {
    position: absolute;
    z-index: 4;
    left: 50%;
    top: 50%;
    translate: -50% -52%;
    width: min(1000px, 92vw);
    max-height: 72vh;
    overflow: auto;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 24px;
    padding: 26px 30px;
    border-radius: 18px;
    background: var(--paper, #fbf5e9) var(--grain, none);
    box-shadow:
        0 4px 0 var(--paper-edge, #e7d6b8),
        0 18px 40px rgba(70, 45, 20, 0.3);
}
.fade-enter-active,
.fade-leave-active {
    transition: opacity 0.5s;
}
.fade-enter-from,
.fade-leave-to {
    opacity: 0;
}
</style>
