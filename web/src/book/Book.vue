<template>
    <div ref="stageRef" class="stage" @pointerdown="onDown" @pointerup="onUp" @pointercancel="onUp">
        <!-- 能换角度看的跨页：点按钮换角度（不用手指拖着转书，拖动只用来翻页） -->
        <div v-if="viewDirs.length && !closed" class="views" :class="{ top: picture, hush }" data-hit>
             <button v-for="d in viewDirs" :key="d.label" :class="['vbtn', { on: d.dir && isNow(d.dir), nudge: !!d.dir && d.dir === nudgeDir }]" @click.stop="lookFrom(d.dir)">{{ d.label }}</button>
        </div>
        <div class="world" :style="{ transform: `translate(-50%, -50%) scale(${scale})` }">
            <div class="book" :style="bookStyle">
                <!-- 硬封面板：书页四周露出来的一圈 -->
                <div v-show="!closed || opening" class="board left" :style="{ backgroundColor: coverColor }" />
                <div class="board right" :style="{ backgroundColor: coverColor }" />
                <div class="block right" />
                <div v-show="!closed || opening" class="block left" />

                <div v-show="!closed || opening" class="page left">
                    <PageFace v-if="leftSpec" :spec="leftSpec.spec" side="left" :flat-items="leftSpec.items" :flat="!!flip" />
                    <!-- 图画书：讲的话印在左页底下（和朗读同步），翻页时不显示 -->
                    <div v-if="captions && !flip && !closed" class="cap say">
                        <p><FitText :text="captions.left" /></p>
                        <small v-if="captions.page">{{ captions.page }}</small>
                    </div>
                </div>
                <div class="page right">
                    <PageFace v-if="rightSpec" :spec="rightSpec.spec" side="right" :flat-items="rightSpec.items" :flat="!!flip" />
                    <!-- 要孩子做的事印在右页底下 -->
                    <div v-if="captions?.right && !flip && !closed" class="cap todo">
                        <p><span class="hand">👆</span><FitText :text="captions.right" /></p>
                    </div>
                </div>

                <PopLayer v-if="cur && !flip && !closed" :items="cur.items ?? []" :f="fold" />

                <!-- 翻动的那一张纸 -->
                <!-- 翻动的那一张纸：切成竖条一条挂一条，翻的时候纸会弯（3D 翻书） -->
                <div v-if="flip && leafFaces" ref="leafRef" class="leaf" :class="flip.dir === 1 ? 'fwd' : 'bwd'">
                    <LeafStrip :i="0" :n="LEAF_STRIPS" :dir="flip.dir" :front="leafFaces.front" :back="leafFaces.back" />
                </div>

                <!-- 封面：合着时盖在右页上，点一下翻开 -->
                <div v-if="!coverGone" class="cover" :style="{ transform: `translateZ(3px) rotateY(${coverAngle}deg)` }" data-hit="1" @click="closed && !opening && emit('open')">
                    <div class="cover-face front" :style="{ backgroundColor: coverColor }"><slot name="cover" /></div>
                    <div class="cover-face back" />
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import PageFace from './pages/PageFace.vue';
import LeafStrip from './LeafStrip.vue';
import FitText from './FitText.vue';
import PopLayer from './items/PopLayer.vue';
import { cutAssets, loadAssets, spreadAssets } from './assets';
import { provideBook } from './context';
import { paperFlap, unlockPaper } from './sound';
import { DIR_VIEW, isDirView } from './views';
import { PAGE_W, type Dir, type PageSpec, type PopItem, type Spread, type StandItem, type View } from './types';

/**
 * 立体书：一本放在桌上的书（CSS 3D）。
 *   open(第一跨页)：翻开封面，纸片一个个立起来
 *   go(下一跨页, 1 / -1)：纸片先倒下 → 翻一张纸 → 新的纸片立起来
 *   setView：转书 / 换角度（观察物体）；能不能用手拖着转由跨页的 free 决定
 */
/** captions：图画书的字（left 讲的话、right 要做的事、page 页码）；不给就不印 */
/** picture：图画书（换角度的按钮固定在书的上方，不跟着字幕有没有跳来跳去） */
const props = withDefaults(defineProps<{ coverColor?: string; captions?: { left: string; right: string; page?: string } | null; picture?: boolean; nudgeDir?: string; /** 纸条盖在书上：看法按钮排淡掉、不能点（STYLE 14.1） */ hush?: boolean }>(), {
    coverColor: '#e8604c',
    captions: null,
    picture: false,
});
const emit = defineEmits<{ open: []; tap: [item: PopItem]; swipe: [dir: 1 | -1]; view: [v: View] }>();

const DEFAULT_VIEW: View = { pitch: 30, yaw: 0 };
const closed = ref(true);
const opening = ref(false);
const coverGone = ref(false);
const coverAngle = ref(0);
const cur = shallowRef<Spread | null>(null);
const flip = shallowRef<{ dir: 1 | -1; next: Spread } | null>(null);
const fold = ref(0);
const view = reactive<View>({ ...DEFAULT_VIEW });
const vals = reactive<Record<string, number>>({});
const opened = reactive<Record<string, boolean>>({});
const focus = ref<string[]>([]);
const busy = ref(false);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const half = (s: Spread | null | undefined, side: 'left' | 'right'): PopItem[] => (s?.items ?? []).filter((it) => (side === 'left' ? it.x < PAGE_W : it.x >= PAGE_W));
/** 跨页大插图分给左右两页（页自己有插图的用页自己的） */
const pageSpec = (s: Spread, side: 'left' | 'right'): PageSpec => (s.art && !s[side].art ? { ...s[side], art: s.art, artHalf: side } : s[side]);
const face = (s: Spread | null | undefined, side: 'left' | 'right', withItems: boolean): { spec: PageSpec; items?: PopItem[] } | null =>
    s ? { spec: pageSpec(s, side), items: withItems ? half(s, side) : undefined } : null;

// 下面静止的两页：翻页时一边是旧的、一边是新的（新旧的纸片都平躺着画在纸上）
const leftSpec = computed(() => (flip.value ? (flip.value.dir === 1 ? face(cur.value, 'left', true) : face(flip.value.next, 'left', true)) : face(cur.value, 'left', false)));
const rightSpec = computed(() => (flip.value ? (flip.value.dir === 1 ? face(flip.value.next, 'right', true) : face(cur.value, 'right', true)) : face(cur.value, 'right', false)));
const leafFaces = computed(() => {
    const f = flip.value;
    if (!f) return null;
    return f.dir === 1
        ? { front: face(cur.value, 'right', true)!, back: face(f.next, 'left', true)! }
        : { front: face(cur.value, 'left', true)!, back: face(f.next, 'right', true)! };
});

// ---------------------------------------------------------------- 镜头
const scale = ref(1);
/**
 * 数字签紧凑档（设计总监 数一数第 3 轮）：同排（底边差 < 40）相邻纸片在屏幕上的中心距最小 < 52 时，
 * 整页换小签（字 22、高 30）；按这一页的摆法、屏幕大小定，任务中不来回换
 */
const compact = computed(() => {
    const k = scale.value * (view.zoom ?? 1);
    const pts = (cur.value?.items ?? []).filter((it): it is StandItem => it.kind === 'stand' && !!it.id).sort((a, b) => a.y - b.y);
    let min = Infinity;
    for (let i = 0; i < pts.length; ) {
        let j = i + 1;
        while (j < pts.length && pts[j].y - pts[i].y < 40) j++;
        const xs = pts.slice(i, j).map((p) => p.x).sort((a, b) => a - b);
        for (let n = 1; n < xs.length; n++) min = Math.min(min, (xs[n] - xs[n - 1]) * k);
        i = j;
    }
    return min < 52;
});
const fit = () => {
    scale.value = Math.min(window.innerWidth / 1290, window.innerHeight / 930);
};
const bookStyle = computed(() => {
    const [px, py] = view.pivot ?? [600, 400];
    const z = view.zoom ?? 1;
    // 合着时书往左挪半本，封面在正中间；立起来的纸片往上长，书稍微往下放一点
    const shiftX = closed.value && !opening.value ? -PAGE_W / 2 : 0;
    const dy = view.pitch * 0.9;
    return {
        transformOrigin: `${px}px ${py}px`,
        transform: `translate3d(${600 - px + shiftX}px, ${400 - py + dy}px, 0) scale3d(${z}, ${z}, ${z}) rotateX(${view.pitch}deg) rotateZ(${view.yaw}deg)`,
    };
});

function setView(v: View | Dir) {
    // 转着看的时候对准 lookAt（图画书整本摆正，中心在两页中间；转着看要对准右页的东西）
    const at = cur.value?.lookAt ?? cur.value?.view;
    const t = typeof v === 'string' ? { ...DIR_VIEW[v], pivot: at?.pivot, zoom: at?.zoom } : v;
    // 转书走近路（不要从 170° 绕一大圈转到 -170°）
    let yaw = t.yaw;
    while (yaw - view.yaw > 180) yaw -= 360;
    while (yaw - view.yaw < -180) yaw += 360;
    Object.assign(view, { pitch: t.pitch, yaw, pivot: t.pivot, zoom: t.zoom });
    emit('view', { ...view });
}

// ---------------------------------------------------------------- 翻开、翻页
function resetState(s: Spread) {
    for (const k of Object.keys(vals)) delete vals[k];
    for (const k of Object.keys(opened)) delete opened[k];
    focus.value = [];
    for (const it of s.items ?? []) if ((it.kind === 'wheel' || it.kind === 'pull') && it.id) vals[it.id] = 0;
    resetActors();
}

async function prepare(s: Spread) {
    // 素材最多等 2.5 秒，取不到先用白纸片顶着
    await Promise.race([loadAssets(spreadAssets(s), cutAssets(s)), sleep(2500)]);
}

async function open(first: Spread) {
    if (!closed.value || opening.value) return;
    opening.value = true;
    await prepare(first);
    cur.value = first;
    resetState(first);
    await nextTick();
    coverAngle.value = -180;
    paperFlap(1, true, 'cover');
    setView(first.view ?? DEFAULT_VIEW);
    await sleep(1000);
    closed.value = false;
    opening.value = false;
    coverGone.value = true;
    await sleep(80);
    fold.value = 1;
}

const leafRef = ref<HTMLElement | null>(null);
const LEAF_STRIPS = 12;
/**
 * 翻一页：书脊那条转 a0，后面每条再多转 bend；bend 中间最大、两头为 0，纸就像被手捏着边翻过去一样先拱起来再落平。
 * 中间那条的角度 = 0 → 180（缓入缓出），整张纸的阴影跟着弯曲程度变
 */
function turnLeaf(el: HTMLElement, dir: 1 | -1) {
    const T = 1150;
    const n = LEAF_STRIPS;
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    return new Promise<void>((resolve) => {
        const t0 = performance.now();
        const frame = (now: number) => {
            const t = Math.min(1, (now - t0) / T);
            const mid = 180 * ease(t);
            const bend = Math.sin(Math.PI * t) * 5.5;
            const a0 = Math.max(0, Math.min(180 - (n - 1) * bend, mid - ((n - 1) * bend) / 2));
            const sign = dir === 1 ? -1 : 1;
            el.style.setProperty('--a0', `${sign * a0}deg`);
            el.style.setProperty('--bend', `${sign * bend}deg`);
            el.style.setProperty('--shade', String(Math.sin(Math.PI * t) * 0.45));
            if (t < 1) requestAnimationFrame(frame);
            else resolve();
        };
        requestAnimationFrame(frame);
    });
}
async function go(next: Spread, dir: 1 | -1 = 1) {
    if (busy.value || closed.value) return;
    busy.value = true;
    try {
        const ready = prepare(next);
        if (cur.value?.items?.length) {
            fold.value = 0;
            await sleep(450);
        }
        await ready;
        flip.value = { dir, next };
        setView(next.view ?? DEFAULT_VIEW);
        await nextTick();
        paperFlap(0.95, true, 'leaf');
        if (leafRef.value) await turnLeaf(leafRef.value, dir);
        cur.value = next;
        resetState(next);
        flip.value = null;
        await sleep(60);
        fold.value = 1;
        await sleep(300);
    } finally {
        busy.value = false;
    }
}

/** 换掉当前跨页的内容但不翻页（比如同一页里换个单元） */
function replace(s: Spread) {
    cur.value = s;
}

// 讲座模式替孩子拧转盘：慢慢转过去
function tweenVal(id: string, to: number, ms = 900) {
    const from = vals[id] ?? 0;
    const t0 = performance.now();
    return new Promise<void>((resolve) => {
        const step = (t: number) => {
            const k = Math.min(1, (t - t0) / ms);
            const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
            vals[id] = from + (to - from) * e;
            if (k < 1) requestAnimationFrame(step);
            else resolve();
        };
        requestAnimationFrame(step);
    });
}

// ---------------------------------------------------------------- 讲故事：角色走动、出场退场、跳、说话
const moves = reactive<Record<string, { dx: number; dy: number; ms: number }>>({});
const shown = reactive<Record<string, boolean>>({});
const talk = ref('');
/** 找一找：纸片上方大字显示的名字 */
const words = reactive<Record<string, string>>({});
const actorEl = (id: string) => stageRef.value?.querySelector<HTMLElement>(`.pops:not(.flat) [data-actor="${CSS.escape(id)}"] > .gait`) ?? null;
const baseOf = (id: string) => cur.value?.items?.find((x) => x.id === id);

/** 角色从 from 走到 to（页面坐标；不写 from 就从现在的位置出发） */
async function move(id: string, to?: [number, number], from?: [number, number], ms = 1400, walk = false) {
    const it = baseOf(id);
    if (!it) return;
    if (from) {
        moves[id] = { dx: from[0] - it.x, dy: from[1] - it.y, ms: 0 };
        await nextTick();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    const target = to ?? [it.x, it.y];
    moves[id] = { dx: target[0] - it.x, dy: target[1] - it.y, ms };
    if (walk) {
        const steps = Math.max(1, Math.round(ms / 340));
        actorEl(id)?.animate([{ transform: 'translateZ(0)' }, { transform: 'translateZ(16px)' }, { transform: 'translateZ(0)' }], { duration: ms / steps, iterations: steps, easing: 'ease-in-out' });
    }
    await sleep(ms);
}
async function show(id: string, on: boolean) {
    shown[id] = on;
    await sleep(on ? 650 : 450);
}
async function hop(id: string) {
    const a = actorEl(id)?.animate(
        [{ transform: 'translateZ(0)' }, { transform: 'translateZ(46px)', offset: 0.4 }, { transform: 'translateZ(0)', offset: 0.75 }, { transform: 'translateZ(8px)', offset: 0.88 }, { transform: 'translateZ(0)' }],
        { duration: 650, easing: 'ease-out' },
    );
    await (a?.finished.catch(() => undefined) ?? sleep(650));
}
function setTalk(id: string) {
    talk.value = id;
}
/** 回到这一页刚翻开的样子（重讲、往回跳步时） */
function resetActors() {
    for (const k of Object.keys(moves)) delete moves[k];
    for (const k of Object.keys(shown)) delete shown[k];
    for (const k of Object.keys(words)) delete words[k];
    talk.value = '';
}
/** 一下子摆到位（往回跳步时把前面几步的动作直接摆好） */
function placeNow(id: string, to: [number, number]) {
    const it = baseOf(id);
    if (it) moves[id] = { dx: to[0] - it.x, dy: to[1] - it.y, ms: 0 };
}

provideBook({
    fold,
    vals,
    opened,
    focus,
    moves,
    shown,
    talk,
    words,
    view,
    compact,
    setVal: (id, v) => {
        vals[id] = v;
    },
    toggle: (id) => {
        opened[id] = !opened[id];
        const it = cur.value?.items?.find((x) => x.id === id);
        if (it) emit('tap', it);
    },
    tap: (it) => emit('tap', it),
});

// ---------------------------------------------------------------- 纸声：纸片一起立起来 / 倒下响一声，掀翻盖、出场退场各响一声
watch(fold, (v, o) => {
    if (v !== o && cur.value?.items?.length && !closed.value) paperFlap(0.6, v > o, 'fold');
});
// 换页、重讲时清掉的（键没了）不响
watch(
    () => ({ ...opened }),
    (n, o) => {
        for (const k of Object.keys(n)) if (n[k] !== !!o[k]) return paperFlap(0.4, n[k], `flap:${k}`);
    },
);
watch(
    () => ({ ...shown }),
    (n, o) => {
        for (const k of Object.keys(n)) if (n[k] !== o[k]) return paperFlap(0.35, n[k], `show:${k}`);
    },
);

// ---------------------------------------------------------------- 手势：书不跟着手指转（转动很影响体验），左右滑翻页；
// 要从不同角度看的跨页（观察物体）用按钮换角度
const stageRef = ref<HTMLElement | null>(null);
let start: { x: number; y: number; id: number } | null = null;
/** 能整圈转着看的跨页才给按钮（只是稍微倾斜一点的跨页不需要） */
const viewDirs = computed<{ dir: Dir | null; label: string }[]>(() => {
    const f = cur.value?.free;
    if (!f || (f.yaw?.[1] ?? 30) < 90) return [];
    return [
        { dir: 'front', label: '👀 从前面看' },
        { dir: 'left', label: '👈 从左面看' },
        { dir: 'right', label: '👉 从右面看' },
        { dir: 'top', label: '⬇️ 从上面看' },
        { dir: null, label: '↩️ 放回去' },
    ];
});
const isNow = (d: Dir) => isDirView(view, d);
function lookFrom(d: Dir | null) {
    if (d) setView(d);
    else setView(cur.value?.view ?? DEFAULT_VIEW);
}
function onDown(e: PointerEvent) {
    // iPad 要点过屏幕才能出声：第一次点书时把纸声准备好
    unlockPaper();
    if (closed.value || busy.value || (e.target as HTMLElement).closest('[data-hit]')) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
}
function onUp(e: PointerEvent) {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        // 往左滑 = 往后翻
        emit('swipe', dx < 0 ? 1 : -1);
    }
    start = null;
}

onMounted(() => {
    fit();
    window.addEventListener('resize', fit);
});
onBeforeUnmount(() => window.removeEventListener('resize', fit));

defineExpose({ open, go, replace, setView, tweenVal, move, show, hop, setTalk, resetActors, placeNow, shown, words, view, vals, opened, focus, busy, cur, closed });
void props;
</script>

<style scoped>
/* 孩子 8 秒没动的换角度任务：要按的那个按钮轻轻跳（2026-12-21 S1） */
.vbtn.nudge {
    animation: vnudge 1.6s ease-in-out infinite;
    box-shadow: 0 0 0 3px #f5c542;
}
@keyframes vnudge {
    0%, 100% { transform: translateY(0); }
    30% { transform: translateY(-6px); }
    55% { transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
    .vbtn.nudge { animation: none; }
}
.views.hush {
    opacity: 0;
    pointer-events: none;
}
.views {
    transition: opacity 200ms ease-out;
    position: absolute;
    left: 50%;
    /* left: 50% 时盒子最宽只有一半屏幕，按钮会折行（“从前面 / 看”，测试 12-22）：按内容宽 */
    width: max-content;
    max-width: calc(100vw - 24px);
    bottom: max(110px, calc(env(safe-area-inset-bottom) + 100px));
    transform: translateX(-50%);
    z-index: 25;
    display: flex;
    gap: 8px;
    padding: 6px;
    border-radius: 999px;
    background: rgba(251, 245, 233, 0.92);
    box-shadow: 0 3px 0 rgba(0, 0, 0, 0.15);
}
/* 图画书：书页底下印着字，换角度的按钮挪到上面 */
.views.top {
    top: max(84px, calc(env(safe-area-inset-top) + 74px));
    bottom: auto;
}
.cap {
    position: absolute;
    bottom: 26px;
    transform: translateZ(1px);
    display: flex;
    align-items: center;
    padding: 14px 24px;
    border-radius: 18px;
    background: rgba(255, 250, 240, 0.93);
    box-shadow:
        0 3px 0 rgba(122, 74, 42, 0.16),
        0 8px 18px rgba(70, 45, 20, 0.16);
    pointer-events: none;
}
.cap p {
    margin: 0;
    color: #3a2c1c;
    font-size: 28px;
    font-weight: 800;
    line-height: 1.45;
    letter-spacing: 1px;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.cap.say {
    left: 36px;
    right: 44px;
    min-height: 112px;
    padding-right: 64px;
}
.cap.say small {
    position: absolute;
    right: 14px;
    bottom: 6px;
    color: #9a7a58;
    font-size: 15px;
    font-weight: 800;
}
.cap.todo {
    left: 50px;
    right: 36px;
    min-height: 84px;
    background: rgba(255, 240, 190, 0.95);
}
.cap.todo p {
    font-size: 25px;
}
/* 小手不做动画：书页在 3D 里，字幕里一动整页都要重画，iPad 上会闪 */
.cap .hand {
    display: inline-block;
    margin-right: 8px;
}
.vbtn {
    white-space: nowrap;
    min-height: 44px;
    padding: 0 14px;
    border: 0;
    border-radius: 999px;
    background: #fff;
    color: #3a2c1c;
    font-size: 16px;
    font-weight: 800;
    cursor: pointer;
}
.vbtn.on {
    background: #ffd66b;
}
.stage {
    position: fixed;
    inset: 0;
    overflow: hidden;
    touch-action: none;
    background:
        radial-gradient(ellipse at 50% 45%, rgba(255, 250, 238, 0.65), transparent 65%),
        radial-gradient(ellipse at 50% 120%, rgba(120, 80, 40, 0.25), transparent 60%),
        var(--table) var(--grain);
}
.world {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 1200px;
    height: 800px;
    perspective: 2600px;
    perspective-origin: 50% 35%;
}
.book {
    position: absolute;
    inset: 0;
    transform-style: preserve-3d;
    transition:
        transform 0.9s cubic-bezier(0.45, 0.05, 0.25, 1),
        transform-origin 0.9s cubic-bezier(0.45, 0.05, 0.25, 1);
}
.board {
    position: absolute;
    top: -16px;
    height: 832px;
    width: 616px;
    background-image: var(--grain);
    transform: translateZ(-6px);
    box-shadow: 0 30px 50px rgba(70, 45, 20, 0.35);
}
.board.left {
    left: -16px;
    border-radius: 18px 4px 4px 18px;
}
.board.right {
    left: 600px;
    border-radius: 4px 18px 18px 4px;
}
/* 书页的厚度：一层层纸边 */
.block {
    position: absolute;
    top: 3px;
    height: 800px;
    width: 600px;
    transform: translateZ(-3px);
    background: repeating-linear-gradient(to bottom, #efe3cc 0 2px, #e2d2b4 2px 3px);
}
.block.left {
    left: -4px;
    border-radius: 14px 0 0 14px;
}
.block.right {
    left: 604px;
    border-radius: 0 14px 14px 0;
}
.page {
    position: absolute;
    top: 0;
    width: 600px;
    height: 800px;
}
.page.left {
    left: 0;
}
.page.right {
    left: 600px;
}
.leaf {
    position: absolute;
    top: 0;
    width: 600px;
    height: 800px;
    transform-style: preserve-3d;
    transform: translateZ(2px);
    --a0: 0deg;
    --bend: 0deg;
    --shade: 0;
}
.leaf.fwd {
    left: 600px;
}
.leaf.bwd {
    left: 0;
}
.cover {
    position: absolute;
    left: 600px;
    top: -16px;
    width: 616px;
    height: 832px;
    transform-origin: 0 50%;
    transform-style: preserve-3d;
    transition: transform 1s cubic-bezier(0.45, 0.05, 0.25, 1);
    cursor: pointer;
}
.cover-face {
    position: absolute;
    inset: 0;
    border-radius: 4px 18px 18px 4px;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
    background-image: var(--grain);
    box-shadow: inset 0 0 0 8px rgba(255, 255, 255, 0.12);
    overflow: hidden;
}
.cover-face.back {
    transform: rotateY(180deg);
    border-radius: 18px 4px 4px 18px;
    background-color: #f3e2c4;
    background-image:
        radial-gradient(circle at 20px 20px, rgba(232, 96, 76, 0.18) 4px, transparent 5px),
        var(--grain);
    background-size:
        40px 40px,
        auto;
}
</style>
