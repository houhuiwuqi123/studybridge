<template>
    <div ref="hostRef" class="stage" @pointerdown="onDown" @pointerup="onUp" @pointercancel="start = null">
        <!-- 画面上跟着纸片走的东西：名字牌、说话的气泡、找一找的字、提醒的小手、翻盖里的字（每帧摆位置） -->
        <div class="marks">
            <div v-for="m in marks" :key="m.key" :data-at="m.id" :data-k="m.k" :data-cls="m.cls" class="mark" :class="[m.cls, { num: m.num, hi: m.hi }]">
                <template v-if="m.cls === 'word'">{{ m.text }}</template>
                <template v-else-if="m.cls === 'tag'">{{ m.text }}</template>
                <template v-else-if="m.cls === 'talk'"><i /><i /><i /></template>
            </div>
        </div>
        <!-- 量尺：这一页会出的字牌 / 数字签换页时一次量好大小，名字牌提前给它们留位置（架构师 01-01）。不带 .mark，不进 markEls -->
        <div v-if="probeWords.length" ref="probeRef" class="probe" aria-hidden="true">
            <span v-for="w in probeWords" :key="w.key" class="word" :class="{ num: w.num }" :data-key="w.key">{{ w.text }}</span>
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
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { StageDirector } from './director';
import { dataScene, type StageArt, type StageSceneData } from './scenes/data';
import { paperFlap, unlockPaper } from '../sound';
import type { PopAct, PopStep, Spread, View } from '../types';
import { WORD_HI } from '../context';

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
            director.engine.hopRoom = hopRoom;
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
    /** 数一数的数字签、数完强调的那个 */
    num?: boolean;
    hi?: boolean;
}
const marks = computed<Mark[]>(() => {
    const out: Mark[] = [];
    const sp = cur.value;
    if (!sp || closed.value || isHomework(sp)) return out;
    for (const it of sp.items ?? []) {
        if (!it.id) continue;
        if (it.label && !words[it.id]) out.push({ key: 'tag:' + it.id, id: it.id, cls: 'tag', text: it.label, k: 0 });
    }
    for (const [id, w] of Object.entries(words)) if (!id.startsWith('#')) out.push({ key: 'word:' + id, id, cls: 'word', text: w, k: 1, num: /^\d+$/.test(w), hi: words[WORD_HI] === id });
    for (const id of focus.value) out.push({ key: 'point:' + id, id, cls: 'point', k: 1 });
    if (talk.value) out.push({ key: 'talk', id: talk.value, cls: 'talk', k: 1.08 });
    return out;
});
/** 每画一帧：把标记摆到纸片在画面上的位置（直接改样式，不走 Vue） */
// 标记元素列表：标记变了才重新找（数一数一页最多 20 多个，每帧 querySelectorAll 白找，架构师 12-23）
let markEls: HTMLElement[] | null = null;
watch(marks, () => (markEls = null), { flush: 'post' });
/**
 * 这一页会出的字牌 / 数字签（找一找的字、数一数的数字）：名字牌摆定时提前给它们留位置（架构师 01-01 arch-tags-0101：
 * en3b 第 5 页 cake、seventeen 字牌压住后排小红的名字牌）。数一数每张都按最大的数（最宽）、放大 1.15 算
 */
interface PageWord {
    id: string;
    text: string;
    num: boolean;
}
const pageWords = computed<PageWord[]>(() => {
    const out: PageWord[] = [];
    // 播放器传进来的是课的那一页展开，带着 steps；类型 Spread 上没写（同 director.targetsOf）
    for (const st of (cur.value as (Spread & { steps?: PopStep[] }) | null)?.steps ?? []) {
        const t = st.task;
        if (t?.type === 'find') for (const x of t.things) out.push({ id: x.id, text: x.word, num: false });
        if (t?.type === 'count') for (const x of t.things) out.push({ id: x, text: String(t.things.length), num: true });
    }
    return out;
});
/**
 * 这一页某一刻看得见的纸片：一开始就在的、哪一步（连选错时演的后果）show 出来的、任务目标。名字牌按它们立好的样子一次选好，
 * 纸片一张张出来 / 藏起来都不换（测试员 48c9034：第 1 页四张卡一张张出来，名字牌任务刚开始时从脚下换到头顶）
 */
const pageEver = computed(() => {
    const out = new Set<string>();
    const sp = cur.value as (Spread & { steps?: PopStep[] }) | null;
    if (!sp) return out;
    for (const it of sp.items ?? []) if (it.id && !it.hidden) out.add(it.id);
    const add = (acts?: PopAct[]) => {
        for (const a of acts ?? []) if (a.op === 'show') out.add(a.id);
    };
    for (const st of sp.steps ?? []) {
        add(st.acts);
        for (const w of st.ask?.wrong ?? []) add(w?.acts);
        const t = st.task;
        if (!t) continue;
        if ('id' in t && t.id) out.add(t.id);
        if (t.type === 'find') for (const x of t.things) out.add(x.id);
        if (t.type === 'count') for (const x of t.things) out.add(x);
    }
    return out;
});
const wordKey = (w: { text: string; num: boolean }) => (w.num ? '#' : '') + w.text;
/** 字牌的排版大小（offsetWidth，不算放大动画）：换页时量尺一次量完，组件在就一直留着 */
const wordBox = new Map<string, { w: number; h: number }>();
const probeWords = ref<{ key: string; text: string; num: boolean }[]>([]);
const probeRef = ref<HTMLElement | null>(null);
watch(
    pageWords,
    (ws) => {
        const need = new Map<string, { key: string; text: string; num: boolean }>();
        for (const w of ws) {
            const k = wordKey(w);
            if (!wordBox.has(k)) need.set(k, { key: k, text: w.text, num: w.num });
        }
        if (!need.size) return;
        probeWords.value = [...need.values()];
        void nextTick(() => {
            // 一次读完（只排一次版）；量不到（舞台藏着）就不存，用的时候退回 wordRect 的估算（估大了，偏保守）
            for (const el of probeRef.value?.querySelectorAll<HTMLElement>('.word') ?? []) if (el.offsetWidth) wordBox.set(el.dataset.key || '', { w: el.offsetWidth, h: el.offsetHeight });
            probeWords.value = [];
        });
    },
    { immediate: true },
);
type Rect = { l: number; t: number; r: number; b: number };
const meet = (a: Rect, b: Rect) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const area = (a: Rect, b: Rect) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
type Box = { x: number; top: number; foot: number; hw: number; l: number; r: number };
const boxRect = (b: Box): Rect => ({ l: b.x - b.hw, r: b.x + b.hw, t: b.top, b: b.foot });
/** 字幕条、任务框、提问卡、顶上一排按钮（相对舞台）：0.5 秒读一次，不每帧读布局 */
let ui: Rect[] = [];
let uiAt = 0;
/** 签和小手的上沿不高过这条线（相对舞台）：max(8, 安全区 + 8)——iPad 加到主屏幕全屏时顶上约 24 是状态栏（设计总监 数一数第 3 轮） */
let topMin = 8;
let probe: HTMLElement | null = null;
function safeTop() {
    if (!probe) {
        probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none';
        document.body.appendChild(probe);
    }
    return probe.offsetHeight;
}
function readUi(host: HTMLElement) {
    const now = performance.now();
    if (now - uiAt < 500) return;
    uiAt = now;
    const h = host.getBoundingClientRect();
    topMin = Math.max(8, safeTop() + 8 - h.top);
    ui = [...document.querySelectorAll<HTMLElement>('.lesson-ui .bar, .lesson-ui .task, .lesson-ui .ask, .pop-player .hud > *')]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 1 && r.height > 1)
        .map((r) => ({ l: r.left - h.left, t: r.top - h.top, r: r.right - h.left, b: r.bottom - h.top }));
}
/** 数字签 / 找一找的字占的框（底边在 y） */
/** 签真的宽高（字变了才量一次；强调的放大 1.15 算进去）——测试 12-24：非数字签估 44 实际 52，夹边差 8 */
const wordSize = new WeakMap<HTMLElement, { t: string; w: number; h: number }>();
function sizeOf(el: HTMLElement): { w: number; h: number } {
    const t = el.textContent?.trim() ?? '';
    let s = wordSize.get(el);
    if (!s || s.t !== t) {
        const num = el.classList.contains('num');
        const est = wordRect(0, 0, t, num);
        const w = el.offsetWidth || est.r - est.l;
        const h = el.offsetHeight || est.b - est.t;
        s = { t, w, h };
        if (el.offsetWidth) wordSize.set(el, s);
    }
    const k = el.classList.contains('hi') ? 1.15 : 1;
    return { w: s.w * k, h: s.h * k };
}
function wordRect(x: number, y: number, text: string, num: boolean): Rect {
    const w = num ? (text.length > 1 ? 45 : 34) : text.length * 30 + 32;
    const h = num ? 34 : 44;
    return { l: x - w / 2, r: x + w / 2, t: y - h, b: y };
}
/** 框往外扩 m（离 hud / 控制条 ≥ 12） */
const grow = (r: Rect, m: number): Rect => ({ l: r.l - m, t: r.t - m, r: r.r + m, b: r.b + m });
/**
 * 数字签 / 找一找的字摆在哪（底边中点）：离看得见的头顶 8。夹边（设计总监 数一数第 3 轮）：
 * 上沿 ≥ topMin、左右离屏幕边 ≥ 8、离 hud / 控制条 ≥ 12，按跳到最高那一刻算，夹在线上就不动；
 * 往下推最多压住自己 16，再多放右边（左沿离纸片 6），右边放不下放左边
 */
function fitWord(
    id: string,
    b: Box,
    size: { w: number; h: number },
    W: number,
    // 名字牌预留时传没跳时的框、按规则算的最高跳（planTags）；每帧摆放用运行中的
    rest: Box = director?.box(id, false) ?? b,
    peak: number = director?.hopPx(id) ?? 0,
): { x: number; y: number; side: boolean } {
    const { w, h } = size;
    const peakTop = rest.top - peak - 8 - h;
    const x = Math.min(Math.max(b.x, 8 + w / 2), W - 8 - w / 2);
    const across = (u: Rect) => u.l - 12 < x + w / 2 && x - w / 2 < u.r + 12;
    // 上面的 hud / 控制条（让位到顶上时）：签的上沿压到它下边 + 12 以下
    let line = topMin;
    for (const u of ui) if (across(u) && (u.t + u.b) / 2 < peakTop + h / 2 && u.b + 12 > peakTop) line = Math.max(line, u.b + 12);
    if (line - peakTop <= 16) {
        let y = Math.max(b.top - 8, line + h);
        // 下面的控制条 / 提问卡：签的底边在它上边 − 12 以上
        for (const u of ui) if (across(u) && (u.t + u.b) / 2 > y - h / 2 && u.t - 12 < y && u.b > y - h) y = Math.min(y, u.t - 12);
        return { x, y, side: false };
    }
    // 放侧面：上沿和纸片头顶齐、不高过线；不跟着跳
    const y = Math.max(line, rest.top) + h;
    let sx = b.r + 6 + w / 2;
    if (sx + w / 2 > W - 8) sx = b.l - 6 - w / 2;
    return { x: Math.min(Math.max(sx, 8 + w / 2), W - 8 - w / 2), y, side: true };
}
const HAND = { up: '👇', down: '👆', left: '👉', right: '👈' } as const;
type Dir = keyof typeof HAND;
/**
 * 小手放哪（设计总监 数一数第 1 轮）：默认头上（指尖离头顶 5），碰到别的纸片、数字签、字幕、屏幕边就放脚下，
 * 再不行放左边、右边；都碰就回头上。小手不盖别的纸片和数字签
 */
/** 一次提醒里小手朝哪边：选定了就不换，除非那边被挡住（测试 12-24：纸片跳起来时一帧头上一帧脚下） */
const handDir = new Map<string, Dir>();
watch(focus, (ids) => {
    for (const k of [...handDir.keys()]) if (!ids.includes(k)) handDir.delete(k);
});
function handAt(id: string, b: Box, others: Rect[], W: number, H: number, lift = 0, below = 0): { dir: Dir; x: number; y: number } {
    const mid = (b.top + b.foot) / 2;
    const S = 44;
    const tries: { dir: Dir; x: number; y: number; r: Rect }[] = [
        // 小手字形上下各有约 5 px 空白：框贴着纸片摆，看得见的指尖正好离 4～6（测试 12-24：脚下量到 10.8）
        { dir: 'up', x: b.x, y: b.top, r: { l: b.x - S / 2, r: b.x + S / 2, t: b.top - S - 8, b: b.top } },
        { dir: 'down', x: b.x, y: b.foot + below, r: { l: b.x - S / 2, r: b.x + S / 2, t: b.foot + below, b: b.foot + below + S + 8 } },
        { dir: 'left', x: b.x - b.hw - 5, y: mid, r: { l: b.x - b.hw - 5 - S - 8, r: b.x - b.hw - 5, t: mid - S / 2, b: mid + S / 2 } },
        { dir: 'right', x: b.x + b.hw + 5, y: mid, r: { l: b.x + b.hw + 5, r: b.x + b.hw + 5 + S + 8, t: mid - S / 2, b: mid + S / 2 } },
    ];
    // 头上那个按跳到最高算上沿（设计总监 数一数第 3 轮：上沿 ≥ topMin）
    const ok = (c: (typeof tries)[number]) =>
        !(c.r.l < 8 || c.r.t - (c.dir === 'up' ? lift : 0) < topMin || c.r.r > W - 8 || c.r.b > H - 8) && !others.some((o) => meet(o, c.r));
    const keep = tries.find((c) => c.dir === handDir.get(id));
    const pick = keep && ok(keep) ? keep : (tries.find(ok) ?? tries[0]);
    handDir.set(id, pick.dir);
    return pick;
}
/**
 * 名字牌摆哪（设计总监 STYLE 13.10，12-25）：默认脚底下；脚底下那块压到站在它前面（离镜头近、脚更低）的纸片上，放到自己头顶上
 * （测试 12-25《我是中国人》第 1 页：后排“汉族小朋友”的名字牌压在前排要点的藏族小朋友嘴上）。
 * - 同一排（没跳时脚底差 < 12）一起换：一排里有一个要换，这一排都放头顶；
 * - 摆定时选一次（换页、有纸片出来 / 走位停下 0.3 秒后才重选），换的时候 150 ms 淡出、到新位置淡入；
 * - 头顶放不下（进 hud / 任务框、压到别人的脸或名字牌、高过 topMin）就留在脚下，开发服务器打 T:tag-stuck 报出来改脚本。
 * 按没跳时的框判断，位置跟着纸片一起跳
 */
type TagPlan = { up: boolean; from?: boolean; at: number };
/** 名字牌大小（planTags 记）、说话三个点的高（placeMarks 记）：hopRoom 用 */
const tagSize = new Map<string, { w: number; h: number }>();
let talkH = 0;
/**
 * 头顶有名字牌的纸片：名字牌连同上面说话的三个点当一摞，静止时上沿离左右对得上的上方 hud 下沿（没有就离 topMin）多少 px；
 * engine.hopCap 按它限跳高（设计总监 01-01 第 2 轮、01-02 第 5 轮 STYLE 13.10）。名字牌在脚下不限
 */
function hopRoom(id: string, b: { x: number; top: number }) {
    const s = tagSize.get(id);
    if (!s || !tagPlan.get(id)?.up) return undefined;
    let top = b.top - 6 - s.h;
    // 三个点还没量到（刚开始说）按 24 算
    if (talk.value === id) top -= 6 + (talkH || 24);
    const x = b.x + (headDx.get(id) ?? 0);
    // g：静止时这一摞上沿到上方左右对得上的 hud 下沿；没有就到 topMin = max(8, 安全区 + 8)（跳高公式在 engine.hopCap）
    let line = topMin;
    for (const u of ui) if (u.l - 12 < x + s.w / 2 && x - s.w / 2 < u.r + 12 && u.b <= top + 1) line = Math.max(line, u.b);
    return top - line;
}
const tagPlan = new Map<string, TagPlan>();
let tagSig = '';
let tagPend = '';
let tagSigAt = 0;
let tagCheckAt = 0;
/** 从什么时候起有纸片还没立好（名字牌等它立好再选） */
let standSince = 0;
/** 头顶那档左右挪了多少 px（找空位） */
const headDx = new Map<string, number>();
watch(cur, () => {
    standSince = 0;
    headDx.clear();
    tagPlan.clear();
    tagSize.clear();
    tagSig = tagPend = '';
});
const TAG_M = 4; // .tag 的 margin-top
const GAP_WT = 8; // 名字牌离字牌 / 数字签的最小缝（架构师 01-01 默认 8，等设计总监定）
const TAG_FADE = 150;
/** 这一帧所有名字牌：重选（要的话），els 是名字牌元素 */
function planTags(tags: HTMLElement[]) {
    const d = director;
    if (!d || !tags.length) return;
    const t = performance.now();
    if (t - tagCheckAt < 100) return;
    tagCheckAt = t;
    const rest = new Map<string, Box>();
    // 翻盖：按翻到最开的整个框（连翻起来的盖子）当障碍，合着的也算——进页就选好，翻开前后名字牌不换位置
    const lids = new Map<string, Rect>();
    const ever = pageEver.value;
    for (const it of cur.value?.items ?? []) {
        if (!it.id) continue;
        // 这一页会出来的：按立好的样子算（还藏着、还在立也算），一页选一次
        const b = ever.has(it.id) ? d.boxStood(it.id) : d.box(it.id, false);
        if (b) rest.set(it.id, b);
        if (it.kind === 'flap') {
            const o = d.openRect(it.id);
            if (o) lids.set(it.id, o);
        }
    }
    // 纸片还在立起来（进页、新出来的）：等立好再选（测试 12-25 9a02c34：进页时平躺着就选了，后排名字牌留在脚下压住翻盖上沿）；
    // 最多等 1.5 秒（有纸片故意不立直也不卡住）。没选好之前名字牌不露出来（tagAt 透明），选好直接出在该在的地方
    // 这一页还没摆好（纸片在立、镜头在移、还没回正，director.layoutReady；director 保证 10 秒内摆好）：名字牌都收起来、计划清掉，
    // 摆好了从头选（测试 12-25 912c887：等到超时就选了，第 4 页小星先出在脚下压着 f11；第 1 页重进同一页时旧计划还在、没等摆好就露出来）
    if (!d.layoutReady) {
        if (tagPlan.size) tagPlan.clear();
        tagSig = tagPend = '';
        standSince = 0;
        return;
    }
    // 纸片还在立起来（摆好以后新出来的）：等立好再选，最多 1.5 秒
    if ([...rest.keys()].some((id) => !ever.has(id) && d.standing(id) < 0.97)) {
        if (!standSince) standSince = t;
        if (t - standSince < 1500) return;
    } else standSince = 0;
    // 看得见的纸片和它们没跳时的脚底（8 px 一档）、翻开了哪几张：变了、稳住 0.3 秒再重选
    const sig = [...rest].map(([id, b]) => `${id}:${Math.round(b.x / 8)},${Math.round(b.foot / 8)}${lids.has(id) ? 'o' : ''}`).join('|');
    if (sig === tagSig) return;
    if (tagPlan.size) {
        if (sig !== tagPend) {
            tagPend = sig;
            tagSigAt = t;
            return;
        }
        if (t - tagSigAt < 300) return;
    }
    tagSig = sig;
    const H = hostRef.value?.clientHeight ?? 0;
    const W = hostRef.value?.clientWidth ?? 0;
    const info = tags
        .map((el) => ({ id: el.dataset.at || '', size: sizeOf(el) }))
        .filter((x) => rest.has(x.id));
    for (const x of info) tagSize.set(x.id, x.size);
    const footRect = (id: string, w: number, h: number): Rect => {
        const b = rest.get(id)!;
        return { l: b.x - w / 2, r: b.x + w / 2, t: b.foot + TAG_M, b: b.foot + TAG_M + h };
    };
    const headRect = (id: string, w: number, h: number): Rect => {
        const b = rest.get(id)!;
        return { l: b.x - w / 2, r: b.x + w / 2, t: b.top - 6 - h, b: b.top - 6 };
    };
    // 预留区：这一页会出的字牌 / 数字签（按放大后的大小、跳到最高）摆在哪——当障碍，一次选好；字牌出现、消失、跳都不进 sig，
    // 名字牌不跟着换（架构师 01-01：字牌一出来再换会在孩子看着的时候动，和 13.10“任务中不换”冲突）。
    // 目标自己的名字牌在它出字牌时本来就收起来（marks 里 !words[id]），所以不用算“字牌放在自己名字牌上面”那一遍
    // r：没跳时字牌的框（缝 ≥ GAP_WT）；hop：跳上去多出来的那一截（只要不交叠，留 2 是取整误差；设计总监 01-01 tagword-ui 第 3 点）
    const zones: { id: string; r: Rect; hop?: Rect }[] = [];
    const tz = performance.now();
    for (const w of pageWords.value) {
        const b = rest.get(w.id);
        if (!b) continue; // 藏着的纸片不算；它出来时 sig 会变，到时候再选
        let s = wordBox.get(wordKey(w));
        if (!s) {
            const e = wordRect(0, 0, w.text, w.num);
            s = { w: e.r - e.l, h: e.b - e.t };
        }
        if (w.num) s = { w: s.w * 1.15, h: s.h * 1.15 };
        const peak = d.hopPeakPx(w.id, rest);
        const p = fitWord(w.id, b, s, W, b, peak);
        // 贴头顶那档跟着跳，往上多留 peak；放旁边那档不跳
        const r: Rect = { l: p.x - s.w / 2, r: p.x + s.w / 2, t: p.y - s.h, b: p.y };
        zones.push({ id: w.id, r, hop: !p.side && peak > 0 ? { ...r, t: r.t - peak, b: r.t } : undefined });
    }
    const msZones = performance.now() - tz;
    const wordHits = (id: string, r: Rect) =>
        zones.filter((z) => z.id !== id && (meet(grow(r, GAP_WT), z.r) || (!!z.hop && meet(grow(r, 2), z.hop)))).map((z) => z.id);
    // ① 脚底下那块压到前面的纸片，或者压到这一页会出的字牌
    const want = new Set<string>();
    const byWord = new Set<string>();
    for (const { id, size } of info) {
        const me = rest.get(id)!;
        const r = footRect(id, size.w, size.h);
        // 离别的纸片 ≥ 8（设计总监 12-25：名字牌离自己那件要比离别的近）
        for (const [o, ob] of rest) if (o !== id && ob.foot > me.foot + 4 && meet(grow(r, 8), lids.get(o) ?? boxRect(ob))) want.add(id);
        if (!want.has(id) && wordHits(id, r).length) {
            want.add(id);
            byWord.add(id);
        }
    }
    // ② 同一排一起换
    for (const { id } of info) {
        if (want.has(id)) continue;
        const f = rest.get(id)!.foot;
        if (info.some((x) => want.has(x.id) && Math.abs(rest.get(x.id)!.foot - f) < 12)) want.add(id);
    }
    // ③ 头顶放得下吗：不进 hud / 任务框（留 12）、不高过 topMin、不出左右、不压别人的脸（框上 35%）和别的名字牌
    const placed: Rect[] = info.filter((x) => !want.has(x.id)).map((x) => footRect(x.id, x.size.w, x.size.h));
    for (const { id, size } of info) {
        if (!want.has(id)) continue;
        let r = headRect(id, size.w, size.h);
        const face = (o: string) => {
            const b = rest.get(o)!;
            return { l: b.l, r: b.r, t: b.top, b: b.top + (b.foot - b.top) * 0.35 };
        };
        // 离屏幕左右边 ≥ 12 就行（设计总监 12-25 第 5 轮：48 / 40 那条构图线是给纸片的，不是名字牌）
        const hardOf = (q: Rect) => q.t < topMin || q.l < 12 || q.r > W - 12 || (H > 0 && q.b > H) || ui.some((u) => meet(grow(u, 12), q));
        // 压别人多少（px²）：脸最要紧，其次翻盖、别的名字牌；离别的 ≥ 8 不够只算轻的
        const cost = (q: Rect, me: string) => {
            let c = 0;
            for (const o of rest.keys()) if (o !== me) c += 10 * area(face(o), q) + 0.2 * area(face(o), grow(q, 8));
            for (const [o, lr] of lids) if (o !== me) c += 3 * area(lr, q) + 0.1 * area(lr, grow(q, 8));
            for (const pr of placed) c += 3 * area(pr, q) + 0.1 * area(pr, grow(q, 4));
            for (const z of zones) {
                if (z.id === me) continue;
                c += 3 * area(z.r, q) + 0.1 * area(z.r, grow(q, GAP_WT));
                if (z.hop) c += 3 * area(z.hop, q) + 0.1 * area(z.hop, grow(q, 2));
            }
            return c;
        };
        // 头顶那档左右挪着找空位（最多半个名字牌宽），挑压得最少的（设计总监 12-25 第 5 轮退路）
        let ch = Infinity;
        // 开发服务器：每个位置被哪条判死（测试员要，T:tag-stuck 带上）
        const why: string[] = [];
        for (const k of [0, -0.25, 0.25, -0.5, 0.5]) {
            const q = { ...r, l: r.l + k * size.w, r: r.r + k * size.w };
            const c = hardOf(q) ? Infinity : cost(q, id);
            if (import.meta.env.DEV && c === Infinity)
                why.push(
                    `${k}:` +
                        [q.t < topMin && `top ${Math.round(q.t)}<${Math.round(topMin)}`, q.l < 12 && 'left', q.r > W - 12 && 'right', H > 0 && q.b > H && 'bottom', ui.some((u) => meet(grow(u, 12), q)) && 'ui']
                            .filter(Boolean)
                            .join('+'),
                );
            if (c < ch - 1) [ch, r] = [c, q];
            if (ch === 0) break;
        }
        headDx.set(id, r.l - headRect(id, size.w, size.h).l);
        if (ch > 0) {
            // 头顶不干净：和脚下比，压得少的那边（9a02c34 1024：头顶那档差几 px 选不了，退回脚下正好压在前排藏族小朋友的脸上）
            const f = footRect(id, size.w, size.h);
            const cf = cost(f, id);
            if (cf <= ch) {
                want.delete(id);
                placed.push(f);
                if (import.meta.env.DEV) console.warn('T:tag-stuck', JSON.stringify({ id, head: Number.isFinite(ch) ? Math.round(ch) : null, foot: Math.round(cf), why, word: wordHits(id, f), ready: d.layoutReady, waited: Math.round(t - standSince) }));
                continue;
            }
        }
        placed.push(r);
    }
    for (const { id } of info) {
        const up = want.has(id);
        const was = tagPlan.get(id);
        if (!was) tagPlan.set(id, { up, at: 0 });
        else if (was.up !== up) {
            tagPlan.set(id, { up, from: was.up, at: t });
            if (import.meta.env.DEV) console.warn('T:tag-flip', JSON.stringify({ id, up }));
        }
    }
    if (import.meta.env.DEV)
        console.warn(
            'T:tag-plan',
            JSON.stringify({ ms: +(performance.now() - t).toFixed(2), msZones: +msZones.toFixed(2), zones: zones.length, tags: info.length, up: [...want], byWord: [...byWord].filter((x) => want.has(x)) }),
        );
}
/** 一张名字牌这一帧的位置和透明度（换位置时 150 ms 淡出、150 ms 淡入） */
function tagAt(id: string, el: HTMLElement): { x: number; y: number; o?: number } | null {
    const d = director;
    if (!d) return null;
    const now = d.box(id);
    const plan = tagPlan.get(id);
    if (!plan) {
        // 还没选好位置（纸片在立起来）：先不露出来
        const p = d.project(id, 0);
        return p && { ...p, o: 0 };
    }
    if (!now) return d.project(id, 0);
    const { h } = sizeOf(el);
    const pos = (up: boolean) => (up ? { x: now.x + (headDx.get(id) ?? 0), y: now.top - 6 - h - TAG_M } : d.project(id, 0));
    const dt = performance.now() - plan.at;
    if (plan.from !== undefined && dt < TAG_FADE) {
        const p = pos(plan.from);
        return p && { ...p, o: 1 - dt / TAG_FADE };
    }
    const p = pos(plan.up);
    return p && (plan.from !== undefined && dt < 2 * TAG_FADE ? { ...p, o: (dt - TAG_FADE) / TAG_FADE } : p);
}
function placeMarks() {
    const host = hostRef.value;
    const d = director;
    if (!host || !d) return;
    const els = (markEls ??= [...host.querySelectorAll<HTMLElement>('.mark')]);
    if (!els.length) return;
    readUi(host);
    const W = host.clientWidth;
    const boxes = new Map<string, Box | null>();
    const boxOf = (id: string) => {
        if (!boxes.has(id)) boxes.set(id, d.box(id));
        return boxes.get(id) ?? null;
    };
    planTags(els.filter((el) => el.dataset.cls === 'tag'));
    // 先全部算完再统一写样式（读写不交替）
    const at: ({ x: number; y: number; dir?: Dir; o?: number } | null)[] = els.map((el) => {
        const id = el.dataset.at || '';
        const cls = el.dataset.cls;
        if (cls === 'point') return null;
        // 字的底边离看得见的头顶 8（设计总监 数一数第 1 轮：原来 34 太高）
        if (cls === 'word') {
            const b = boxOf(id);
            return b && fitWord(id, b, sizeOf(el), W);
        }
        if (cls === 'tag') return tagAt(id, el);
        // 说话的三个点：这件名字牌在头顶时放在名字牌上面缝 6，高过 topMin 就放名字牌右边缝 6（设计总监 01-01 STYLE 13.10；测试员 68ea755：原来放 1.08 倍高，压头顶名字牌十几 px）
        if (cls === 'talk' && tagPlan.get(id)?.up) {
            const tagEl = els.find((e) => e.dataset.cls === 'tag' && e.dataset.at === id);
            const now = tagEl && boxOf(id);
            if (tagEl && now) {
                const t = sizeOf(tagEl);
                const s = sizeOf(el);
                talkH = s.h;
                const x = now.x + (headDx.get(id) ?? 0);
                const tagTop = now.top - 6 - t.h;
                if (tagTop - 6 - s.h >= topMin) return { x, y: tagTop - 6 };
                return { x: x + t.w / 2 + 6 + s.w / 2, y: tagTop + t.h };
            }
        }
        return d.project(id, Number(el.dataset.k) || 1);
    });
    if (els.some((el) => el.dataset.cls === 'point')) {
        // 小手离 hud / 控制条也 ≥ 12
        const others: Rect[] = ui.map((u) => grow(u, 12));
        // 名字牌在脚下的纸片：小手“脚下”那一档放到牌下面
        const footTag = new Map<string, number>();
        els.forEach((el, i) => {
            const p = at[i];
            if (el.dataset.cls === 'word' && p) {
                const s = sizeOf(el);
                others.push({ l: p.x - s.w / 2, r: p.x + s.w / 2, t: p.y - s.h, b: p.y });
            }
            // 小手不盖任何名字牌的字（设计总监 13.9，12-25：小手盖住了目标自己的名字牌）
            if (el.dataset.cls === 'tag' && p) {
                const s = sizeOf(el);
                if (!tagPlan.get(el.dataset.at || '')?.up) footTag.set(el.dataset.at || '', TAG_M + s.h + 2);
                others.push({ l: p.x - s.w / 2, r: p.x + s.w / 2, t: p.y + TAG_M, b: p.y + TAG_M + s.h });
            }
        });
        const ids = (cur.value?.items ?? []).map((it) => it.id).filter((x): x is string => !!x);
        // 没跳时的框同一帧按 id 只算一次（架构师 候选 3 可以等 a：原来每只小手都把全页纸片重投一遍）
        const rest = new Map<string, Box | null>();
        const restOf = (id: string) => {
            if (!rest.has(id)) rest.set(id, d.box(id, false));
            return rest.get(id) ?? null;
        };
        els.forEach((el, i) => {
            if (el.dataset.cls !== 'point') return;
            const id = el.dataset.at || '';
            // 小手按纸片没跳时的位置摆（跳起来时不跟着换边、不压到花上）
            const b = restOf(id);
            if (!b) return;
            const near: Rect[] = [];
            for (const x of ids) {
                if (x === id) continue;
                const o = restOf(x);
                if (o) near.push(boxRect(o));
            }
            const h = handAt(id, b, [...others, ...near], W, host.clientHeight, d.hopPx(id), footTag.get(id) ?? 0);
            // 边按没跳时选，位置跟着纸片一起跳
            const now = boxOf(id);
            at[i] = now ? { ...h, y: h.y + (h.dir === 'down' ? now.foot - b.foot : now.top - b.top) } : h;
        });
    }
    els.forEach((el, i) => {
        const p = at[i];
        if (!p) {
            el.style.visibility = 'hidden';
            return;
        }
        el.style.visibility = 'visible';
        if (el.dataset.cls === 'tag') {
            el.style.opacity = p.o === undefined ? '' : p.o.toFixed(2);
            // 测试员直接读名字牌在头顶还是脚下
            if (import.meta.env.DEV) el.dataset.up = tagPlan.get(el.dataset.at || '')?.up ? '1' : '0';
        }
        // 位置写在 translate 属性上：CSS 的 scale 在 transform 之后、translate 之前算，写在 transform 里会把位置也放大（测试 12-24：强调的“5”跑到右下）
        el.style.translate = `${p.x.toFixed(1)}px ${p.y.toFixed(1)}px`;
        // 测试员用：这一帧摆在哪（和同一帧的纸片框比，镜头在动时别拿下一刻的 box 去比）
        if (import.meta.env.DEV) el.dataset.anchor = `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        // 小手用 CSS 画（::before 取 data-hand），不动 Vue 管的文字
        if (p.dir && el.dataset.dir !== p.dir) {
            el.dataset.dir = p.dir;
            el.dataset.hand = HAND[p.dir];
        }
    });
}
/** 这几张纸片有没有落进 zone（相对舞台的 CSS px）：字幕要不要往上让（设计总监 数一数第 1 轮） */
function covers(ids: string[], zone: Rect) {
    const d = director;
    if (!d) return false;
    return ids.some((id) => {
        const b = d.box(id);
        return !!b && meet(boxRect(b), zone);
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
    probe?.remove();
    probe = null;
});

/** 挡住要点 / 要数的纸片的布景淡到 0.3（空数组淡回来；减少动态时直接换） */
function fadeCover(ids: string[]) {
    director?.fadeCover(ids, window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}
defineExpose({ open, go, replace, setView, tweenVal, move, show, hop, setTalk, resetActors, placeNow, covers, fadeCover, shown, words, view, vals, opened, focus, busy, cur, closed });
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
.probe {
    position: absolute;
    left: 0;
    top: 0;
    visibility: hidden;
    pointer-events: none;
}
.probe .word {
    position: absolute;
    animation: none;
}
.marks {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 2;
}
/* 位置在 translate 属性上（placeMarks 写），自己的对齐在 transform 上；以锚点（transform-origin 0 0 = 摆的那个点）为中心放大 */
.mark {
    position: absolute;
    left: 0;
    top: 0;
    visibility: hidden;
    transform-origin: 0 0;
    will-change: translate;
}
/* 名字牌：脚底下一张小纸条 */
.tag {
    margin: 4px 0 0;
}
.tag,
.word {
    white-space: nowrap;
    transform: translate(-50%, 0);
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
    transform: translate(-50%, -100%);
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
    transform: translate(-50%, -100%);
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
/* 数一数的数字签：和图画书同一种纸签，字 26、高 34、左右 7、最窄 34、等宽数字（设计总监 数一数第 1 轮 STYLE 13.9） */
.word.num {
    height: 34px;
    min-width: 34px;
    padding: 0 7px;
    border-radius: 9px 12px 10px 13px;
    background: #fffaf0 var(--grain);
    box-shadow: var(--cut), var(--cut-shadow);
    font-size: 26px;
    line-height: 34px;
    text-align: center;
    font-variant-numeric: tabular-nums;
}
/* 数完：最后数到的那个强调 */
.word.num.hi {
    background: #fff1c2 var(--grain);
    box-shadow:
        0 0 0 3px rgba(245, 197, 66, 0.55),
        var(--cut),
        var(--cut-shadow);
    scale: 1.15;
    transition: scale 0.25s;
}
/* 小手：头上 👇 / 脚下 👆 / 左边 👉 / 右边 👈，朝着纸片跳 8 px。动 transform 不动 margin（不重排，架构师 12-23）；位置在 translate 属性上（placeMarks 摆） */
.point::before {
    content: attr(data-hand);
}
.point {
    transform: translate(-50%, -100%);
    font-size: 40px;
    line-height: 44px;
    animation: point-up 0.8s infinite ease-in-out;
}
.point[data-dir='down'] {
    transform: translate(-50%, 0);
    animation-name: point-down;
}
.point[data-dir='left'] {
    transform: translate(-100%, -50%);
    animation-name: point-left;
}
.point[data-dir='right'] {
    transform: translate(0, -50%);
    animation-name: point-right;
}
@keyframes point-up {
    50% {
        transform: translate(-50%, calc(-100% - 8px));
    }
}
@keyframes point-down {
    50% {
        transform: translate(-50%, 8px);
    }
}
@keyframes point-left {
    50% {
        transform: translate(calc(-100% - 8px), -50%);
    }
}
@keyframes point-right {
    50% {
        transform: translate(8px, -50%);
    }
}
@media (prefers-reduced-motion: reduce) {
    .point {
        animation: none;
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
