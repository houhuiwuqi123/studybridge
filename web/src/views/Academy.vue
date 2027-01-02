<template>
    <!-- 孩子端的星辰学院 v1（试玩开关后面）：首页 + 星图是新做的样子（产品 helper-play-1226 第六节、设计总监 STYLE 15.5 / 15.5.1、架构师 ARCH 8.7）；
         探索舱、知识库、复习卡、综合任务、组队还是原来的组件，点进去才取（AcademyPanels） -->
    <div class="acad" :class="{ reduced }" @click.capture="skipShow">
        <svg class="sky" viewBox="0 0 1000 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <g v-for="(grp, gi) in SKY" :key="gi" :class="['sky-g', `sky-${gi}`]">
                <circle v-for="(s, si) in grp" :key="si" :cx="s.x" :cy="s.y" :r="s.r" fill="#fff4d6" :opacity="s.a" />
            </g>
        </svg>

        <div v-if="!kid.child" class="need">
            <button class="round home-btn" @click="router.push('/')"><span>🏠</span><small>回书屋</small></button>
            <p>{{ kid.pending ? '正在打开……' : '现在打不开，等一下再试试。' }}</p>
            <button v-if="!kid.pending" class="brass-btn" @click="retry">再试一次</button>
        </div>

        <!-- ================================================================ 首页：四颗星球 -->
        <template v-else-if="!course">
            <button class="round home-btn" @click="router.push('/')"><span>🏠</span><small>回书屋</small></button>
            <h1 class="plaque">星辰学院</h1>
            <div class="corner-r">
                <button v-if="reviewDue > 0" class="envelope" aria-label="复习卡" @click="openPanel('review')">
                    <span class="seal">{{ Math.min(reviewDue, 5) }}</span>
                </button>
                <button class="round" @click="openPanel('team')">
                    <span>👥</span><small>伙伴</small>
                    <i v-if="plaza.rooms.value.length" class="badge">{{ plaza.rooms.value.length }}</i>
                </button>
            </div>
            <div class="planets" :class="portrait ? 'p' : 'l'">
                <button
                    v-for="(c, i) in COURSES"
                    :key="c.key"
                    class="planet-btn"
                    :style="{ left: `${pos(i).x}%`, top: `${pos(i).y}%` }"
                    :class="{ rec: !resume && rec === c.key, tapped: tapped === c.key }"
                    @click.stop="tapPlanet(c)"
                >
                    <Planet :kind="c.key" :size="pSize" class="pl" />
                    <span class="arc" :style="{ width: `${pSize + 44}px`, height: `${pSize + 44}px`, top: `${(pBox - pSize - 44) / 2}px` }">
                        <i v-for="k in 8" :key="k" class="arc-star" :class="{ on: k <= litOf(c.key).length }" :style="arcStar(k)">★</i>
                    </span>
                    <span class="tag">{{ c.name }}</span>
                </button>
            </div>
            <button v-if="resume" class="brass-btn go-on" @click.stop="goResume">
                <Planet :kind="resume.course" :size="36" />
                <span>接着探险：「{{ resume.node.name }}」</span>
            </button>
        </template>

        <!-- ================================================================ 星图 -->
        <template v-else>
            <button class="round back-btn" @click.stop="router.push({ query: {} })"><span>🌌</span><small>回星空</small></button>
            <div class="row-stars" aria-label="点亮了几颗">
                <i v-for="k in nodes.length" :key="k" :class="{ on: k <= lit.length }">★</i>
            </div>
            <div class="corner-r tools">
                <button class="round" @click.stop="openPanel('library')"><span>📖</span><small>知识库</small></button>
                <button class="round" @click.stop="openPanel('review')">
                    <span>🔁</span><small>复习</small>
                    <i v-if="reviewDue > 0" class="badge">{{ Math.min(reviewDue, 5) }}</i>
                </button>
                <button class="round" :class="{ locked: lit.length < PROJECT_UNLOCK }" @click.stop="tapProject">
                    <span>🏗️</span><small>综合任务</small>
                    <i v-if="lit.length < PROJECT_UNLOCK" class="lock">🔒</i>
                </button>
            </div>
            <div ref="mapEl" class="map" :style="{ transform: `translateY(${-lift}px)` }" @click.stop="sel = null">
                <svg class="edges" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
                    <line
                        v-for="e in edges"
                        :key="e.key"
                        :x1="e.x1"
                        :y1="e.y1"
                        :x2="e.x2"
                        :y2="e.y2"
                        vector-effect="non-scaling-stroke"
                        :class="['edge', e.state, { flash: flashEdges.includes(e.key), draw: drawEdges.includes(e.key), hidden: hideEdges.includes(e.key) }]"
                    />
                </svg>
                <button
                    v-for="n in nodes"
                    :key="n.id"
                    class="star"
                    :class="[shownState(n), { sel: sel?.id === n.id, bump: bumped.includes(n.id), pop: popped === n.id, appear: appearing.includes(n.id), hidden: hideNodes.includes(n.id) }]"
                    :style="{ left: `${n.x * 100}%`, top: `${n.y * 100}%`, '--c': color }"
                    @click.stop="pick(n)"
                >
                    <span class="ball" />
                    <i v-if="shownState(n) === 'lit'" class="gold">★</i>
                    <span class="name">{{ n.name }}</span>
                </button>
                <!-- 星图上小助手站在“可以去”的那颗旁边（一屏只一个助手：角落那个收起来） -->
                <div v-if="buddyAt && avatar && buddySpot" class="buddy small" :style="{ left: `${buddySpot.x - 32}px`, top: `${buddySpot.y - 32}px` }">
                    <img :src="avatar" alt="" />
                </div>
                <!-- 气泡跟着星图上的小助手出，尾巴指向头像（设计总监 12-29：原来漂在左下角看不出是谁说的） -->
                <Transition name="bubble">
                    <p v-if="bubble && buddyAt && avatar && buddySpot" class="bubble on-map" :class="`tail-${({ l: 'r', r: 'l', t: 'b', b: 't' } as const)[buddySpot.side]}`" :style="mapBubbleStyle" @click.stop="say(bubble)">{{ bubble }}</p>
                </Transition>
            </div>

            <Transition name="card">
                <div v-if="sel" class="card" :style="{ '--c': color }" @click.stop>
                    <button class="card-x" aria-label="关上" @click="sel = null">✕</button>
                    <button class="card-lib" aria-label="知识库" @click="openPanel('library', sel.id)">📖</button>
                    <h2>{{ sel.name }}</h2>
                    <p class="desc" @click="say(sel.desc)">{{ sel.desc }} <span class="ear">🔊</span></p>
                    <div class="steps">
                        <span v-for="(s, i) in STEPS" :key="s" class="step" :class="stepState(sel, i)">
                            <i>{{ stepState(sel, i) === 'done' ? '✓' : '' }}</i>
                            <small>{{ s }}</small>
                        </span>
                    </div>
                    <button class="brass-btn" @click="openPanel('explore', sel.id)">{{ stateOf(sel) === 'lit' ? '再去看看' : learnedOf(sel) ? '接着闯一闯' : '出发！' }}</button>
                </div>
            </Transition>
        </template>

        <!-- 角落里的小助手：首页、星图左下（星图上站到星旁边时这里收起来）；没有头像图就只出气泡 -->
        <div v-if="kid.child && (!course || !buddyAt || !avatar)" class="buddy corner">
            <img v-if="avatar" :src="avatar" alt="" />
        </div>
        <Transition name="bubble">
            <p v-if="bubble && !(course && buddyAt && avatar && buddySpot)" class="bubble" :class="{ high: !!(course && sel) }" @click.stop="say(bubble)">{{ bubble }}</p>
        </Transition>

        <div v-if="panelLoading" class="loading">正在打开……</div>
        <!-- 第二版探索舱（候选 10，开关 cabin2=1 后面，默认关；ARCH 11.4） -->
        <Cabin
            v-if="cabinNode && course && kid.childId"
            :course="course"
            :node="cabinNode"
            :child-id="kid.childId"
            :me="me"
            :games="games"
            :labs="labs"
            :grade="kid.child?.grade ?? null"
            :helper-kind="helperKind"
            :avatar="avatar"
            @close="closeCabin"
            @changed="games = $event"
            @lit="onLit"
            @team="cabinTeam"
        />
        <AcademyPanels
            v-if="panel && kid.childId"
            :panel="panel"
            :team="panelTeam"
            :child-id="kid.childId"
            :course="course ?? null"
            :node="panelNode"
            :me="me"
            :games="games"
            :labs="labs"
            :join="joinCode"
            :lit="lit"
            :read="libRead"
            :lib-star="libStar"
            @close="closePanel"
            @changed="games = $event"
            @lit="onLit"
            @goto="goto"
            @read="onRead"
            @star="fromLib"
        />
    </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Planet from '@/academy/Planet.vue';
import { useKidStore } from '@/store/kid';
import { labGameProgress, labHall, reviewCards, saveLabGame, type GameProgress, type LabChallengeItem } from '@/api/lab';
import { getTutorConfig } from '@/api/ai';
import { COURSES, GRAPHS, courseOf, nodeState, type Course, type CourseKey, type KNode, type NodeState } from '@/utils/academy';
import { usePlaza } from '@/utils/plaza';
import { speak } from '@/utils/speech';
import { helperClip } from '@/helper/helperVoice';
import { saveAcad, saveLit } from '@/helper/thoughts';
import type { PanelKind } from './AcademyPanels.vue';
import { cabinV2On } from '@/academy/flags';

const AcademyPanels = defineAsyncComponent({
    loader: () => import('./AcademyPanels.vue').finally(() => (panelLoading.value = false)),
});
/** 第二版探索舱开没开（进学院时读一次；架构师 ARCH 11.4 第 7 条） */
const CAB2 = cabinV2On();
const Cabin = defineAsyncComponent({
    loader: () => import('@/academy/cabin/Cabin.vue').finally(() => (panelLoading.value = false)),
});

const route = useRoute();
const router = useRouter();
const kid = useKidStore();
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 一门课点亮几颗解锁综合任务（和后端 academy.ProjectUnlock 一样） */
const PROJECT_UNLOCK = 4;
const STEPS = ['学', '闯', '亮'];

// ---------------------------------------------------------------- 背景小星：一张 SVG 里 40 颗，分 6 组，只有最后一组（4 颗）慢慢闪（架构师：不 40 个元素各自动画）
const SKY = (() => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const groups: { x: number; y: number; r: number; a: number }[][] = [[], [], [], [], [], []];
    for (let i = 0; i < 40; i++) {
        const g = i < 36 ? i % 5 : 5;
        groups[g].push({ x: rnd() * 1000, y: rnd() * 620, r: 1 + rnd() * 1, a: 0.5 + rnd() * 0.4 });
    }
    return groups;
})();

// ---------------------------------------------------------------- 数据
const games = ref<GameProgress | null>(null);
const labs = ref<LabChallengeItem[]>([]);
const reviewDue = ref(0);
async function load() {
    const id = kid.childId;
    if (!id) return;
    const [g, h] = await Promise.all([labGameProgress(id).catch(() => null), labHall(id).catch(() => null)]);
    if (g) games.value = g;
    if (h) labs.value = h.list;
    void loadReview();
}
async function loadReview() {
    const id = kid.childId;
    if (!id) return;
    const r = await reviewCards(id).catch(() => null);
    reviewDue.value = r?.due ?? 0;
}
watch(() => kid.childId, () => void load(), { immediate: true });
function retry() {
    kid.loaded = false;
    void kid.load();
}
const plaza = usePlaza(() => kid.childId, 20);
const me = computed(() => ({ name: kid.child?.nickname || kid.child?.name || '我', avatar: kid.child?.avatar || '🙂' }));
const litOf = (key: string) => games.value?.stars?.[key] ?? [];
const learnedIn = (key: string) => games.value?.learned?.[key] ?? [];

// ---------------------------------------------------------------- 小助手：头像（插画助手的正面图，架构师：先用插画，不离屏渲染）、气泡、声音
const helperKind = ref('owl');
const avatar = ref('');
watch(
    () => kid.childId,
    async (id) => {
        if (!id) return;
        const cfg = await getTutorConfig(id).catch(() => null);
        helperKind.value = cfg?.avatar || 'owl';
        // v1 只有猫头鹰的插画（public/room/helper/owl.*.webp）；别的形象没有头像图，只出气泡
        avatar.value = helperKind.value === 'owl' ? `${import.meta.env.BASE_URL}room/helper/owl.F.webp` : '';
    },
    { immediate: true },
);
const bubble = ref('');
let bubbleT = 0;
function say(text: string, ms = 0, quiet = false) {
    // quiet：只读不出气泡（卡片开着时卡片上已经有这句，测试员 acad1：气泡盖住星、同一句出现两遍）
    bubble.value = quiet ? '' : text;
    clearTimeout(bubbleT);
    if (ms) bubbleT = window.setTimeout(() => bubble.value === text && (bubble.value = ''), ms);
    speak(text, { preset: (t) => helperClip(helperKind.value, t) });
}

// ---------------------------------------------------------------- 首页
const vw = ref(window.innerWidth);
const vh = ref(window.innerHeight);
const onResize = () => {
    vw.value = window.innerWidth;
    vh.value = window.innerHeight;
};
const portrait = computed(() => vh.value > vw.value);
/** 星球（球体本身）直径：150 pt，小屏最小 120（设计总监 12-29：原来按画布算，球体只有约 115） */
const pSize = computed(() => Math.round(Math.max(120, Math.min(150, (portrait.value ? vw.value : vh.value) * 0.2))));
/** 画布连淡晕比球体大（Planet 的 viewBox 120、球半径 46） */
const pBox = computed(() => Math.round((pSize.value * 120) / 92));
const POS_L = [
    { x: 16, y: 50 },
    { x: 39, y: 40 },
    { x: 61, y: 40 },
    { x: 84, y: 50 },
];
const POS_P = [
    { x: 30, y: 33 },
    { x: 70, y: 33 },
    { x: 30, y: 60 },
    { x: 70, y: 60 },
];
const pos = (i: number) => (portrait.value ? POS_P : POS_L)[i];
/** 进度弧：星球下方 220°，8 颗小星 */
function arcStar(k: number) {
    const a = ((90 + 110 - ((k - 1) / 7) * 220) * Math.PI) / 180;
    const r = pSize.value / 2 + 14;
    return { left: `calc(50% + ${Math.cos(a) * r}px)`, top: `calc(50% + ${Math.sin(a) * r}px)` };
}
/** 做到一半的星（学过还没点亮）：首页只推荐这一个去处 */
const resume = computed(() => {
    for (const c of COURSES) {
        const n = GRAPHS[c.key].find((x) => learnedIn(c.key).includes(x.id) && !litOf(c.key).includes(x.id));
        if (n) return { course: c.key, node: n };
    }
    return null;
});
/** 没有做到一半的：推荐一颗星球。第一次来推荐“应用科学与工程”（从“观察”开始，最具体）；以后推荐亮得最少、还有能去的星的那颗 */
const rec = computed<CourseKey>(() => {
    const any = COURSES.some((c) => litOf(c.key).length || learnedIn(c.key).length);
    if (!any) return 'science';
    const open = COURSES.filter((c) => GRAPHS[c.key].some((n) => nodeState(n, litOf(c.key)) === 'open'));
    return (open.length ? open : COURSES).slice().sort((a, b) => litOf(a.key).length - litOf(b.key).length)[0].key;
});
// 书屋助手问“想学哪一个？”用（helper-talk-1231 B）：做到一半的那颗，没有就推荐星球里第一颗能去的；全亮了就不存
watch(
    [resume, rec, games],
    () => {
        if (!games.value) return;
        saveLit(COURSES.flatMap((c) => GRAPHS[c.key].filter((n) => litOf(c.key).includes(n.id)).map((n) => ({ course: c.key, id: n.id, name: n.name, desc: n.desc }))));
        const r = resume.value;
        if (r) return saveAcad({ course: r.course, node: r.node.id, name: r.node.name, resume: true });
        const n = GRAPHS[rec.value].find((x) => nodeState(x, litOf(rec.value)) === 'open');
        saveAcad(n ? { course: rec.value, node: n.id, name: n.name, resume: false } : null);
    },
    { immediate: true },
);
const tapped = ref<string>('');
/** 点一下读名字和一句介绍，再点一下进去 */
function tapPlanet(c: Course) {
    if (tapped.value === c.key) {
        tapped.value = '';
        router.push({ query: { course: c.key } });
        return;
    }
    tapped.value = c.key;
    // 产品 12-29：读完告诉孩子再点一下就进去（原来“名字：tagline”后半句太抽象）
    say(`${c.name}星球，再点一下就出发！`, 5000);
}
function goResume() {
    const r = resume.value;
    if (!r) return;
    pendingSel = r.node.id;
    router.push({ query: { course: r.course } });
}

// ---------------------------------------------------------------- 星图
const course = computed(() => courseOf(String(route.query.course ?? '')));
// 进出星图时收掉上一页的话（测试员 acad2：进图 2 s 还挂着“××星球，再点一下就出发！”）
watch(course, () => {
    clearTimeout(bubbleT);
    bubble.value = '';
});
const PLANET_COLOR: Record<CourseKey, string> = { ai: '#8fb3d9', science: '#d9785a', robot: '#8fb47a', ethics: '#e8c26a' };
const color = computed(() => (course.value ? PLANET_COLOR[course.value.key] : '#8fb3d9'));
const nodes = computed<KNode[]>(() => (course.value ? GRAPHS[course.value.key] : []));
const lit = computed(() => (course.value ? litOf(course.value.key) : []));
const stateOf = (n: KNode): NodeState => nodeState(n, lit.value);
const learnedOf = (n: KNode) => !!course.value && learnedIn(course.value.key).includes(n.id);
const edges = computed(() =>
    nodes.value.flatMap((n) =>
        n.needs.map((id) => {
            const from = nodes.value.find((x) => x.id === id)!;
            const s = lit.value.includes(n.id) && lit.value.includes(id) ? 'lit' : stateOf(n) === 'open' ? 'open' : 'locked';
            return { key: `${id}-${n.id}`, from: id, to: n.id, x1: from.x * 1000, y1: from.y * 1000, x2: n.x * 1000, y2: n.y * 1000, state: s };
        }),
    ),
);
const mapEl = ref<HTMLElement | null>(null);
/** 星图的像素大小（放小助手要躲开星、名字牌、连线） */
const mapSize = ref({ w: 0, h: 0 });
let mapObs: ResizeObserver | null = null;
watch(mapEl, (el) => {
    mapObs?.disconnect();
    if (!el) return;
    mapObs = new ResizeObserver(() => (mapSize.value = { w: el.clientWidth, h: el.clientHeight }));
    mapObs.observe(el);
});
/**
 * 小助手放在那颗星旁边的空位，气泡跟着它（设计总监 12-29；测试员 acad2：离星 3.8 pt、离名字牌 0.1 pt、气泡盖住已亮的星、出屏 −76 px）：
 * 头像（64 圆）离别的星（64 框）、名字牌（星心下 28～58 px，宽按字数）、连线都 ≥ 8 pt；先左上、右上，近的不行再远一点；
 * 气泡（按字数估大小）也放得下、不压星和名字牌、不出星图的那个最好；都不行就选头像能放下的、气泡收进星图里
 */
type Rect = { l: number; t: number; r: number; b: number };
type Side = 'l' | 'r' | 't' | 'b';
const hitR = (a: Rect, b: Rect, pad: number) => a.l < b.r + pad && a.r > b.l - pad && a.t < b.b + pad && a.b > b.t - pad;
function bubbleSize(text: string) {
    const per = Math.floor((300 - 32) / 19);
    const n = [...text].length;
    return { w: Math.min(300, n * 19 + 32), h: Math.ceil(n / per) * 28 + 20 };
}
const buddyPlace = computed(() => {
    const n = buddyAt.value;
    const { w, h } = mapSize.value;
    if (!n || !w) return null;
    const P = (k: KNode) => ({ x: k.x * w, y: k.y * h });
    const c = P(n);
    const blocks: Rect[] = [];
    for (const k of nodes.value) {
        const p = P(k);
        blocks.push({ l: p.x - 32, t: p.y - 32, r: p.x + 32, b: p.y + 32 });
        const nw = [...k.name].length * 17 + 20;
        blocks.push({ l: p.x - nw / 2, t: p.y + 28, r: p.x + nw / 2, b: p.y + 58 });
    }
    const segs = edges.value.map((e) => [(e.x1 / 1000) * w, (e.y1 / 1000) * h, (e.x2 / 1000) * w, (e.y2 / 1000) * h]);
    const segDist = (px: number, py: number, [ax, ay, bx, by]: number[]) => {
        const vx = bx - ax;
        const vy = by - ay;
        const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
        return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
    };
    const avatarFree = (x: number, y: number) => {
        if (x < 40 || y < 40 || x > w - 40 || y > h - 40) return false;
        const a = { l: x - 32, t: y - 32, r: x + 32, b: y + 32 };
        if (blocks.some((b) => hitR(a, b, 8))) return false;
        return segs.every((sg) => segDist(x, y, sg) >= 32 + 8);
    };
    const bs = bubbleSize(bubble.value || '「特征」和「指令」星也能去啦！');
    // 气泡四种放法：头像右边 / 左边 / 下面 / 上面（测试员 r3：只试左右、都不行就取第一个，盖住了已亮的星）
    const bubbleAt = (x: number, y: number, side: Side): Rect => {
        const l = side === 'r' ? x + 40 : side === 'l' ? x - 40 - bs.w : Math.max(8, Math.min(w - 8 - bs.w, x - bs.w / 2));
        const t = side === 'b' ? y + 44 : side === 't' ? y - 44 - bs.h : y - 24;
        return { l, t, r: l + bs.w, b: t + bs.h };
    };
    const overlap = (a: Rect, b: Rect, pad: number) =>
        Math.max(0, Math.min(a.r, b.r + pad) - Math.max(a.l, b.l - pad)) * Math.max(0, Math.min(a.b, b.b + pad) - Math.max(a.t, b.t - pad));
    // 盖住多少：出星图、压星 / 名字牌按面积算（压到就很重），压连线轻一点
    const cost = (r: Rect) => {
        let c = 0;
        if (r.l < 8 || r.t < 8 || r.r > w - 8 || r.b > h - 8) c += 1e6;
        for (const b of blocks) c += overlap(r, b, 4) * 100;
        for (const [ax, ay, bx, by] of segs) {
            for (let k = 0; k <= 8; k++) {
                const px = ax + ((bx - ax) * k) / 8;
                const py = ay + ((by - ay) * k) / 8;
                if (px > r.l && px < r.r && py > r.t && py < r.b) c += 50;
            }
        }
        return c;
    };
    const dirs = [
        [-0.71, -0.71],
        [0.71, -0.71],
        [-1, 0],
        [1, 0],
        [0, -1],
        [-0.71, 0.71],
        [0.71, 0.71],
        [0, 1],
    ];
    let best: { x: number; y: number; side: Side } | null = null;
    let bestC = Infinity;
    for (const D of [84, 108, 132]) {
        for (const [dx, dy] of dirs) {
            const x = c.x + dx * D;
            const y = c.y + dy * D;
            if (!avatarFree(x, y)) continue;
            // 先往远离星的那边开
            const sides: Side[] = dx < 0 ? ['l', 't', 'b', 'r'] : dx > 0 ? ['r', 't', 'b', 'l'] : dy < 0 ? ['t', 'l', 'r', 'b'] : ['b', 'l', 'r', 't'];
            for (const side of sides) {
                const k = cost(bubbleAt(x, y, side));
                if (k === 0) return { x, y, side };
                if (k < bestC) [best, bestC] = [{ x, y, side }, k];
            }
        }
    }
    return best ?? { x: c.x - 60, y: c.y - 60, side: 'l' as Side };
});
const buddySpot = buddyPlace;
const mapBubbleStyle = computed(() => {
    const s = buddySpot.value;
    if (!s) return {};
    const { w, h } = mapSize.value;
    const bs = bubbleSize(bubble.value);
    // 收进星图里，不出屏（和 buddyPlace 的 bubbleAt 同一套算法）
    const l0 = s.side === 'r' ? s.x + 40 : s.side === 'l' ? s.x - 40 - bs.w : s.x - bs.w / 2;
    const t0 = s.side === 'b' ? s.y + 44 : s.side === 't' ? s.y - 44 - bs.h : s.y - 24;
    const l = Math.max(8, Math.min(w - 8 - bs.w, l0));
    const t = Math.max(8, Math.min(h - 8 - bs.h, t0));
    return { left: `${l}px`, top: `${t}px`, width: `${bs.w}px` };
});
/** 小助手站在哪颗旁边：第一颗“可以去”的星 */
const buddyAt = computed(() => (course.value && !sel.value ? (nodes.value.find((n) => stateOf(n) === 'open') ?? null) : null));
const sel = ref<KNode | null>(null);
let pendingSel = '';
const bumped = ref<string[]>([]);
const flashEdges = ref<string[]>([]);
function pick(n: KNode) {
    if (show) return;
    if (stateOf(n) === 'locked') {
        sel.value = null;
        // 点暗星：不弹卡片；前置星跳一下、连线亮一下，助手说先点亮旁边亮着的那颗
        const need = n.needs.filter((id) => !lit.value.includes(id));
        // 说出先点哪颗：前置星自己能去就点名它；它也还暗着，就点名离亮着最近的那颗“能去”的（测试员 acad1：说“旁边亮着的那颗”，可它还没亮）
        const nameOf = (id: string) => nodes.value.find((x) => x.id === id)?.name ?? '';
        const openNeed = need.find((id) => { const x = nodes.value.find((y) => y.id === id); return !!x && stateOf(x) === 'open'; });
        const anyOpen = nodes.value.find((x) => stateOf(x) === 'open');
        const target = openNeed ? nameOf(openNeed) : (anyOpen?.name ?? '');
        // 只让点名的那颗跳一下（产品 12-29 第 2 轮：三颗一起跳，孩子不知道先去哪颗）
        const targetId = openNeed ?? anyOpen?.id;
        bumped.value = targetId ? [targetId] : [];
        flashEdges.value = n.needs.map((id) => `${id}-${n.id}`);
        setTimeout(() => {
            bumped.value = [];
            flashEdges.value = [];
        }, 650);
        // 产品 12-29：不说“慢慢亮起来”（星不会自己亮）；前置星也暗着就说从哪颗开始
        say(openNeed ? `先去点亮「${target}」，这颗星就能去啦！` : target ? `先从「${target}」开始，一颗一颗点亮，就能走到这里！` : '先点亮旁边的星星，它就能亮啦！', 3500);
        return;
    }
    sel.value = n;
    say(n.desc, 0, true);
}
function stepState(n: KNode, i: number) {
    const done = stateOf(n) === 'lit' ? 3 : learnedOf(n) ? 1 : 0;
    return i < done ? 'done' : i === done ? 'now' : 'todo';
}
function tapProject() {
    if (lit.value.length < PROJECT_UNLOCK) {
        say(`再点亮 ${PROJECT_UNLOCK - lit.value.length} 颗就能打开`, 3500);
        return;
    }
    openPanel('project');
}
// 选中的星要露在卡片上沿之上 ≥ 24 pt：星图跟着往上挪
const lift = ref(0);
watch(sel, (n) => {
    if (!n || !mapEl.value) return (lift.value = 0);
    const r = mapEl.value.getBoundingClientRect();
    const y = r.top + lift.value + n.y * r.height;
    const cardTop = window.innerHeight - 16 - 236;
    lift.value = Math.max(0, y + 32 + 24 - cardTop);
});
watch(course, () => {
    sel.value = null;
    lift.value = 0;
    tapped.value = '';
    if (pendingSel) {
        const n = nodes.value.find((x) => x.id === pendingSel);
        pendingSel = '';
        if (n) setTimeout(() => pick(n), 0);
        return;
    }
    // 进星图说一句、点名推荐的那颗并让它跳一下（产品 12-29 第 2 轮）：接着学的“接着去闯「X」吧！”，没有就“从「X」出发吧！”；全亮了不说
    const c = course.value;
    if (!c) return;
    const r = resume.value;
    const go = r && r.course === c.key ? r.node : nodes.value.find((x) => stateOf(x) === 'open');
    if (!go) return;
    setTimeout(() => {
        if (course.value?.key !== c.key || sel.value) return;
        bumped.value = [go.id];
        setTimeout(() => (bumped.value = []), 650);
        say(r && r.course === c.key ? `接着去闯「${go.name}」吧！` : `从「${go.name}」出发吧！`, 4000);
    }, 400);
});

// ---------------------------------------------------------------- 老面板（探索舱、知识库、复习卡、综合任务、组队）
const panel = ref<PanelKind | null>(null);
const panelLoading = ref(false);
const panelNodeId = ref('');
const panelNode = computed(() => nodes.value.find((n) => n.id === panelNodeId.value) ?? null);
const libStar = ref('');
const joinCode = ref('');
let panelsLoaded = false;
/** 第二版探索舱开着的那颗星（开关开着、不是带队伍号进来时，“出发！”开新舱） */
const cabinId = ref('');
const cabinNode = computed(() => nodes.value.find((n) => n.id === cabinId.value) ?? null);
let cabinLoaded = false;
/** 从新舱点“组队挑战”：开原来的探索舱，直接进组队 */
const panelTeam = ref(false);
/** old：组队时跟着队友去别的星（goto），还是开原来的探索舱 */
function openPanel(kind: PanelKind, nodeId = '', old = false) {
    panelTeam.value = false;
    if (CAB2 && !old && kind === 'explore' && !joinCode.value && nodeId) {
        if (!cabinLoaded) {
            cabinLoaded = true;
            panelLoading.value = true;
        }
        cabinId.value = nodeId;
        return;
    }
    if (!panelsLoaded) {
        panelsLoaded = true;
        panelLoading.value = true;
    }
    panelNodeId.value = kind === 'explore' ? nodeId : '';
    libStar.value = kind === 'library' ? nodeId : '';
    panel.value = kind;
}
function closeCabin() {
    cabinId.value = '';
    if (justLit) runLitShow(justLit);
    justLit = '';
}
function cabinTeam() {
    const id = cabinId.value;
    cabinId.value = '';
    if (!panelsLoaded) {
        panelsLoaded = true;
        panelLoading.value = true;
    }
    panelNodeId.value = id;
    panel.value = 'explore';
    panelTeam.value = true;
}
function closePanel() {
    const was = panel.value;
    panel.value = null;
    joinCode.value = '';
    if (was === 'review') void loadReview();
    if (was === 'explore' && justLit) runLitShow(justLit);
    justLit = '';
}
const libRead = computed(() => (course.value ? (games.value?.library?.[course.value.key] ?? []) : []));
function onRead(id: string) {
    const c = course.value;
    if (!c || !games.value || !kid.childId) return;
    const library = { ...(games.value.library ?? {}) };
    library[c.key] = [...new Set([...(library[c.key] ?? []), id])];
    games.value = { ...games.value, library };
    void saveLabGame({ child_id: kid.childId, library }).catch(() => undefined);
}
function fromLib(id: string) {
    const n = nodes.value.find((x) => x.id === id);
    panel.value = null;
    if (n) pick(n);
}
/** 组队时队友在另一颗星：跟过去 */
function goto(c: string, id: string) {
    if (c === course.value?.key) {
        panelNodeId.value = id;
        return;
    }
    panel.value = null;
    router.push({ query: { course: c } }).then(() => openPanel('explore', id, true));
}
// 从书屋助手的“想学哪一个？”点进来：?course=&node=（不带 room）→ 进星图选中这颗（helper-talk-1231 B）
watch(
    () => [route.query.course, route.query.node, route.query.room],
    () => {
        const c = String(route.query.course ?? '');
        const id = String(route.query.node ?? '');
        if (!id || route.query.room) return;
        const n = GRAPHS[c as CourseKey]?.find((x) => x.id === id);
        router.replace({ query: { course: c } }).then(() => n && setTimeout(() => pick(n), 0));
    },
    { immediate: true },
);
// 从组队广场 / 提醒点进来：?course=&node=&room= → 打开那颗星的探索舱并加入队伍
watch(
    () => route.query.room,
    (room) => {
        const c = String(route.query.course ?? '');
        const n = GRAPHS[c as CourseKey]?.find((x) => x.id === String(route.query.node ?? ''));
        if (!room || !n) return;
        router.replace({ query: { course: c } }).then(() => {
            joinCode.value = String(room).toUpperCase();
            openPanel('explore', n.id);
        });
    },
    { immediate: true },
);

// ---------------------------------------------------------------- 点亮回来（STYLE 15.5.1 第 5 条）：亮起来 → 停 0.5 s → 新能去的星一颗一颗来 → 助手说话；≤ 4 s，点一下跳到结束
let justLit = '';
/** 点亮前哪些星已经能去（点亮后多出来的就是新能去的） */
let openBefore: string[] = [];
function onLit(n: KNode) {
    justLit = n.id;
    openBefore = nodes.value.filter((x) => x.id !== n.id && stateOf(x) === 'open').map((x) => x.id);
    // 记一笔给书屋：回书屋时助手说“你今天点亮了「训练」星！”（产品 C）
    try {
        const d = new Date();
        const day = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
        const old = JSON.parse(localStorage.getItem('sb.litToday') || '{}') as { d?: string; names?: string[] };
        const names = old.d === day ? (old.names ?? []) : [];
        localStorage.setItem('sb.litToday', JSON.stringify({ d: day, names: [...names.filter((x) => x !== n.name), n.name], told: false }));
    } catch {
        /* 存不下就不说 */
    }
}
const popped = ref('');
const appearing = ref<string[]>([]);
const drawEdges = ref<string[]>([]);
const hideNodes = ref<string[]>([]);
const hideEdges = ref<string[]>([]);
let show: { timers: number[]; end: () => void } | null = null;
/** 正在演的状态：新能去的星演出来之前先显示成暗星 */
function shownState(n: KNode): NodeState {
    return hideNodes.value.includes(n.id) ? 'locked' : stateOf(n);
}
function runLitShow(id: string) {
    const n = nodes.value.find((x) => x.id === id);
    if (!n) return;
    sel.value = null;
    lift.value = 0;
    const fresh = nodes.value.filter((x) => x.needs.includes(id) && stateOf(x) === 'open' && !openBefore.includes(x.id)).map((x) => x.id);
    const timers: number[] = [];
    const at = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
    hideNodes.value = [...fresh];
    hideEdges.value = fresh.map((f) => `${id}-${f}`);
    const end = () => {
        timers.forEach(clearTimeout);
        show = null;
        popped.value = '';
        appearing.value = [];
        drawEdges.value = [];
        hideNodes.value = [];
        hideEdges.value = [];
        const names = fresh.map((f) => nodes.value.find((x) => x.id === f)?.name).filter(Boolean);
        // 产品 12-29：两颗“「特征」和「指令」星也能去啦！”；三颗以上最多念两个名字
        const line = names.length >= 3 ? `「${names[0]}」「${names[1]}」还有 ${names.length - 2} 颗星也能去啦！` : names.length ? `${names.map((x) => `「${x}」`).join('和')}星也能去啦！` : `你点亮了「${n.name}」星！`;
        say(line, 4000);
    };
    show = { timers, end };
    // 镜头平移 0.4 s（星图整屏放得下，这里是卡片收起、星图回位）→ 亮起来 420 ms
    at(400, () => (popped.value = id));
    const gap = reduced ? 300 : 600;
    const first = 400 + 420 + 500;
    fresh.forEach((f, i) => {
        // 最多 3 颗逐个演，多的和第 3 颗一起出
        const t = first + Math.min(i, 2) * gap;
        at(t, () => {
            hideEdges.value = hideEdges.value.filter((k) => k !== `${id}-${f}`);
            drawEdges.value = [...drawEdges.value, `${id}-${f}`];
            if (!reduced) chime();
        });
        at(t + 300, () => {
            hideNodes.value = hideNodes.value.filter((k) => k !== f);
            appearing.value = [...appearing.value, f];
        });
    });
    at(first + Math.min(fresh.length, 3) * gap + 300, end);
}
/** 孩子点任何地方：直接跳到结束的样子 */
function skipShow(e?: Event) {
    // 捕获阶段接：星图、星星、按钮上的点击都先到这里（测试员：.map 的 @click.stop 会把它拦下）；演着的时候这一下只用来跳到结束
    if (!show) return;
    show.end();
    e?.stopPropagation();
    e?.preventDefault();
}
/** 一声轻响（不放音频文件，Web Audio 合成一下） */
let ac: AudioContext | null = null;
function chime() {
    try {
        ac ??= new AudioContext();
        const o = ac.createOscillator();
        const g = ac.createGain();
        o.type = 'sine';
        o.frequency.value = 1320;
        g.gain.setValueAtTime(0.0001, ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.12, ac.currentTime + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.35);
        o.connect(g).connect(ac.destination);
        o.start();
        o.stop(ac.currentTime + 0.4);
    } catch {
        /* 不响就不响 */
    }
}

// ---------------------------------------------------------------- 进学院：助手说一句
onMounted(() => {
    window.addEventListener('resize', onResize);
    plaza.start();
    if (!course.value) setTimeout(() => !bubble.value && say(resume.value ? `接着去「${resume.value.node.name}」吧！` : '今天想去哪颗星星探险？', 5000), 600);
    // 探索舱那一块第一次要下 +178 KB（架构师 v1 软线）：首页显示 2 s 后空闲时先取，孩子点下去基本不用等；省流量模式不取
    prefetchTimer = window.setTimeout(() => {
        const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
        if (conn?.saveData) return;
        // 第二版探索舱开着：只预取新舱的壳，不再白下老探索舱那一套（约 126 KB，架构师 11.4 第 1 条）
        const go = CAB2
            ? () => void import('@/academy/cabin/Cabin.vue').catch(() => undefined)
            : () => {
                  void import('./AcademyPanels.vue').catch(() => undefined);
                  void import('@/components/lab/StarExplore.vue').catch(() => undefined);
              };
        const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
        if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 3000 });
        else go();
    }, 2000);
});
let prefetchTimer = 0;
onBeforeUnmount(() => {
    window.removeEventListener('resize', onResize);
    mapObs?.disconnect();
    plaza.stop();
    show?.end();
    clearTimeout(bubbleT);
    clearTimeout(prefetchTimer);
    void ac?.close().catch(() => undefined);
});
// ---------------------------------------------------------------- 测试钩子（只在开发服务器上，截图测试用；生产不打进去）
if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__academy = {
        state: () => ({
            course: course.value?.key ?? '',
            sel: sel.value?.id ?? '',
            panel: panel.value,
            bubble: bubble.value,
            rec: rec.value,
            resume: resume.value ? `${resume.value.course}:${resume.value.node.id}` : '',
            lift: lift.value,
            avatar: !!avatar.value,
            reviewDue: reviewDue.value,
            plaza: plaza.rooms.value.length,
            show: !!show,
            nodes: nodes.value.map((n) => ({ id: n.id, state: shownState(n), x: n.x, y: n.y })),
            lit: [...lit.value],
            learned: course.value ? [...learnedIn(course.value.key)] : [],
        }),
        tapPlanet: (key: string) => {
            const c = courseOf(key);
            if (c) tapPlanet(c);
        },
        pick: (id: string) => {
            const n = nodes.value.find((x) => x.id === id);
            if (n) pick(n);
        },
        open: (kind: PanelKind, id = '') => openPanel(kind, id),
        close: () => closePanel(),
        /** 假装点亮了一颗（只改本页的进度，不存）：先 onLit、改进度，再关探索舱演“点亮回来” */
        fakeLit: (id: string) => {
            const c = course.value;
            const n = nodes.value.find((x) => x.id === id);
            if (!c || !n || !games.value) return false;
            onLit(n);
            const stars = { ...(games.value.stars ?? {}) };
            stars[c.key] = [...new Set([...(stars[c.key] ?? []), id])];
            games.value = { ...games.value, stars };
            panel.value = 'explore';
            closePanel();
            return true;
        },
        /** 假装学过一颗（首页出“接着探险”） */
        fakeLearned: (key: string, id: string) => {
            if (!games.value) return false;
            const learned = { ...(games.value.learned ?? {}) };
            learned[key] = [...new Set([...(learned[key] ?? []), id])];
            games.value = { ...games.value, learned };
            return true;
        },
        skip: () => skipShow(),
    };
}
const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !panel.value && sel.value) sel.value = null;
};
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
</script>

<style scoped>
.acad {
    position: fixed;
    inset: 0;
    overflow: hidden;
    background: linear-gradient(#2e3554, #4a4266);
    color: #3b2f2a;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
}
.sky {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
}
/* 只有一组（4 颗，≤ 10%）慢慢闪，≤ 0.5 Hz */
.sky-5 {
    animation: twinkle 3.2s ease-in-out infinite;
}
.reduced .sky-5 {
    animation: none;
}
@keyframes twinkle {
    50% {
        opacity: 0.35;
    }
}

/* ---------------------------------------------------------------- 奶油圆钮（和书屋一样） */
.round {
    position: relative;
    width: 56px;
    height: 56px;
    border: 0;
    border-radius: 50%;
    background: #fffaf0 var(--grain);
    box-shadow: 0 3px 0 var(--paper-edge), 0 6px 14px rgba(20, 16, 40, 0.25);
    display: grid;
    place-items: center;
    font-size: 26px;
    cursor: pointer;
}
.round small {
    position: absolute;
    top: 62px;
    left: 50%;
    transform: translateX(-50%);
    white-space: nowrap;
    color: #fffaf0;
    font-size: 15px;
    font-weight: 700;
    text-shadow: 0 1px 2px rgba(20, 16, 40, 0.6);
}
.round.locked > span {
    filter: saturate(0.4);
    opacity: 0.6;
}
.lock {
    position: absolute;
    right: -4px;
    bottom: -4px;
    font-size: 20px;
    font-style: normal;
}
.badge {
    position: absolute;
    top: -6px;
    right: -6px;
    min-width: 22px;
    height: 22px;
    padding: 0 5px;
    border-radius: 11px;
    background: #d9785a;
    color: #fffaf0;
    font: 800 13px/22px sans-serif;
    font-style: normal;
}
.home-btn,
.back-btn {
    position: absolute;
    left: 20px;
    top: 16px;
    z-index: 3;
}
.back-btn {
    width: auto;
    height: 56px;
    padding: 0 20px 0 14px;
    border-radius: 28px;
    display: flex;
    gap: 8px;
    font-size: 24px;
}
.back-btn small {
    position: static;
    transform: none;
    color: #5a4636;
    font-size: 19px;
    text-shadow: none;
}
.corner-r {
    position: absolute;
    right: 20px;
    top: 16px;
    z-index: 3;
    display: flex;
    gap: 16px;
    align-items: flex-start;
}
.envelope {
    position: relative;
    width: 56px;
    height: 56px;
    border: 0;
    border-radius: 8px;
    background: #fffaf0 var(--grain);
    box-shadow: 0 3px 0 var(--paper-edge);
    clip-path: none;
}
.envelope::before {
    content: '';
    position: absolute;
    inset: 6px 4px auto;
    height: 24px;
    border-left: 24px solid transparent;
    border-right: 24px solid transparent;
    border-top: 18px solid #efe1c6;
}
.seal {
    position: absolute;
    left: 50%;
    top: 20px;
    transform: translateX(-50%);
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: #d9785a;
    color: #fffaf0;
    font: 800 13px/22px sans-serif;
}

/* ---------------------------------------------------------------- 首页 */
.plaque {
    position: absolute;
    top: 16px;
    left: 50%;
    transform: translateX(-50%);
    margin: 0;
    height: 52px;
    padding: 0 24px;
    border: 3px solid #c9a45c;
    border-radius: 12px;
    background: #c98a55;
    box-shadow: inset 0 -3px 0 #7a4a2a, 0 4px 10px rgba(20, 16, 40, 0.3);
    color: #fffaf0;
    font-size: 28px;
    font-weight: 800;
    line-height: 46px;
    letter-spacing: 0.08em;
    z-index: 2;
}
.planets {
    position: absolute;
    inset: 0;
}
.planet-btn {
    position: absolute;
    transform: translate(-50%, -50%);
    border: 0;
    background: none;
    padding: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    cursor: pointer;
}
.planet-btn .pl {
    position: relative;
    z-index: 1;
}
/* 推荐的那颗：butter yellow 呼吸晕 ≤ 1 Hz ±4% */
.planet-btn.rec .pl {
    animation: breathe 1.2s ease-in-out infinite;
    filter: drop-shadow(0 0 14px rgba(245, 197, 66, 0.55));
}
.reduced .planet-btn.rec .pl {
    animation: none;
}
@keyframes breathe {
    50% {
        transform: scale(1.04);
    }
}
.planet-btn.tapped .pl {
    filter: drop-shadow(0 0 10px rgba(255, 244, 214, 0.6));
}
.arc {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    pointer-events: none;
}
.arc-star {
    position: absolute;
    transform: translate(-50%, -50%);
    font-size: 18px;
    font-style: normal;
    line-height: 1;
    color: transparent;
    -webkit-text-stroke: 1.5px rgba(255, 244, 214, 0.45);
}
.arc-star.on {
    color: #f5c542;
    -webkit-text-stroke: 0;
}
.tag {
    margin-top: 2px;
    padding: 4px 14px;
    border-radius: 10px;
    background: #fffaf0 var(--grain);
    box-shadow: 0 2px 0 var(--paper-edge);
    color: #3b2f2a;
    font-size: 20px;
    font-weight: 800;
    white-space: nowrap;
}
.brass-btn {
    border: 3px solid #c9a45c;
    border-radius: 18px;
    background: #d9785a;
    color: #fffaf0;
    font-size: 24px;
    font-weight: 800;
    padding: 0 26px;
    height: 64px;
    box-shadow: inset 0 -3px 0 #b05a40, 0 4px 10px rgba(20, 16, 40, 0.25);
    cursor: pointer;
}
.go-on {
    position: absolute;
    left: 50%;
    bottom: 56px;
    transform: translateX(-50%);
    height: 72px;
    min-width: 280px;
    display: flex;
    align-items: center;
    gap: 12px;
    z-index: 2;
}
/* ---------------------------------------------------------------- 星图 */
.row-stars {
    position: absolute;
    top: 30px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 6px;
    z-index: 2;
}
.row-stars i {
    font-size: 18px;
    font-style: normal;
    color: transparent;
    -webkit-text-stroke: 1.5px rgba(255, 244, 214, 0.45);
}
.row-stars i.on {
    color: #f5c542;
    -webkit-text-stroke: 0;
}
.map {
    position: absolute;
    left: 8%;
    right: 8%;
    top: 130px;
    bottom: 70px;
    transition: transform 0.3s ease;
}
.edges {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
}
.edge {
    stroke: #fff4d6;
    stroke-width: 2;
    stroke-dasharray: 6 6;
    opacity: 0.3;
}
.edge.open {
    opacity: 0.6;
}
.edge.lit {
    stroke: #f5c542;
    stroke-dasharray: none;
    opacity: 0.8;
}
.edge.flash {
    animation: flash 0.6s ease;
}
.edge.hidden {
    opacity: 0;
}
.edge.draw {
    animation: draw 0.3s ease-out;
}
@keyframes flash {
    50% {
        opacity: 0.9;
    }
}
@keyframes draw {
    from {
        opacity: 0;
    }
}
.star {
    position: absolute;
    width: 64px;
    height: 64px;
    transform: translate(-50%, -50%);
    border: 0;
    background: none;
    padding: 0;
    cursor: pointer;
}
.ball {
    position: absolute;
    left: 12px;
    top: 12px;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: radial-gradient(circle at 32% 30%, rgba(255, 250, 240, 0.45), transparent 55%), radial-gradient(circle at 75% 78%, rgba(122, 74, 42, 0.28), transparent 60%), var(--c);
}
.star.lit .ball {
    box-shadow: 0 0 0 3px #f5c542, 0 0 18px 6px rgba(245, 197, 66, 0.25);
}
.star.open .ball::after {
    content: '';
    position: absolute;
    inset: -5px;
    border-radius: 50%;
    border: 2px solid #fff4d6;
    animation: breathe 1.2s ease-in-out infinite;
}
.reduced .star.open .ball::after {
    animation: none;
    border: 3px solid #f5c542;
}
.star.locked .ball {
    filter: saturate(0.5);
    opacity: 0.55;
}
.gold {
    position: absolute;
    right: 6px;
    top: 4px;
    font-size: 14px;
    font-style: normal;
    color: #f5c542;
    text-shadow: 0 1px 0 rgba(122, 74, 42, 0.5);
}
.star .name {
    position: absolute;
    top: 60px;
    left: 50%;
    transform: translateX(-50%);
    padding: 2px 10px;
    border-radius: 8px;
    background: #fffaf0;
    box-shadow: 0 2px 0 var(--paper-edge);
    color: #3b2f2a;
    font-size: 17px;
    font-weight: 700;
    white-space: nowrap;
}
.star.locked .name {
    opacity: 0.7;
}
.star.sel .ball {
    outline: 3px solid #fffaf0;
    outline-offset: 6px;
}
.star.bump {
    animation: bump 0.3s ease;
}
@keyframes bump {
    50% {
        transform: translate(-50%, -50%) scale(1.15);
    }
}
.star.pop .ball {
    animation: pop 0.42s ease;
}
.star.pop .ball::before {
    content: '';
    position: absolute;
    inset: -3px;
    border-radius: 50%;
    border: 3px solid #f5c542;
    animation: ring 0.5s ease-out forwards;
}
@keyframes pop {
    0% {
        transform: scale(0.6);
    }
    60% {
        transform: scale(1.15);
    }
}
@keyframes ring {
    to {
        transform: scale(1.6);
        opacity: 0;
    }
}
.star.appear {
    animation: appear 0.3s ease;
}
@keyframes appear {
    0% {
        transform: translate(-50%, -50%) scale(0.8);
        opacity: 0;
    }
    60% {
        transform: translate(-50%, -50%) scale(1.1);
    }
}
.reduced .star.pop .ball,
.reduced .star.bump,
.reduced .star.pop .ball::before {
    animation: none;
}
.reduced .star.appear {
    animation: fade 0.2s ease;
}
@keyframes fade {
    from {
        opacity: 0;
    }
}

/* ---------------------------------------------------------------- 底部升起的小卡片 */
.card {
    position: absolute;
    left: 50%;
    bottom: 16px;
    transform: translateX(-50%);
    width: min(560px, 92vw);
    box-sizing: border-box;
    padding: 18px 22px 20px;
    border-radius: 18px;
    border-top: 4px solid var(--c);
    background: #fffaf0 var(--grain);
    box-shadow: 0 -2px 0 var(--paper-edge), 0 10px 30px rgba(20, 16, 40, 0.35);
    z-index: 4;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
}
.card h2 {
    margin: 0;
    font-size: 30px;
    font-weight: 900;
}
.desc {
    margin: 0;
    font-size: 20px;
    line-height: 1.45;
    text-align: center;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.ear {
    font-size: 16px;
}
.steps {
    display: flex;
    gap: 28px;
}
.step {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
}
.step i {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 2px solid var(--paper-edge);
    box-sizing: border-box;
    display: grid;
    place-items: center;
    color: #fffaf0;
    font: 900 16px/1 sans-serif;
}
.step.done i {
    background: var(--c);
    border-color: var(--c);
}
.step.now i {
    border-color: var(--c);
}
.step small {
    font-size: 17px;
    font-weight: 700;
}
.card-x,
.card-lib {
    position: absolute;
    top: 8px;
    border: 0;
    background: none;
    cursor: pointer;
}
.card-x {
    left: 8px;
    width: 44px;
    height: 44px;
    font-size: 20px;
    color: #8a6a54;
}
.card-lib {
    right: 8px;
    width: 48px;
    height: 48px;
    font-size: 28px;
}
.card-enter-active {
    transition: transform 0.28s var(--paper-up), opacity 0.28s;
}
.card-enter-from {
    transform: translate(-50%, 110%);
}
.reduced .card-enter-from {
    transform: translateX(-50%);
    opacity: 0;
}

/* ---------------------------------------------------------------- 小助手 + 气泡 */
.buddy {
    border-radius: 50%;
    background: #f3e8d3;
    box-shadow: inset 0 0 0 3px #fffaf0, 0 3px 0 var(--paper-edge);
    overflow: hidden;
    pointer-events: none;
}
.buddy img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 50% 12%;
    transform: scale(1.6);
    transform-origin: 50% 20%;
}
.buddy.corner {
    position: absolute;
    left: 20px;
    bottom: 44px;
    width: 96px;
    height: 96px;
    z-index: 3;
}
.buddy.small {
    position: absolute;
    width: 64px;
    height: 64px;
    z-index: 2;
    /* 换站位缓动过去，不一帧跳（设计总监第 3 轮） */
    transition:
        left 0.3s ease,
        top 0.3s ease;
}
@media (prefers-reduced-motion: reduce) {
    .buddy.small {
        transition: none;
    }
}
.bubble {
    position: absolute;
    left: 128px;
    bottom: 76px;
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
    z-index: 5;
}
.bubble.high {
    bottom: 270px;
}
.bubble.on-map {
    left: auto;
    bottom: auto;
    max-width: 300px;
}
.bubble.on-map::before {
    content: '';
    position: absolute;
    top: 16px;
    border: 8px solid transparent;
}
.bubble.on-map.tail-l::before {
    left: -14px;
    border-right: 8px solid #fff4d6;
}
.bubble.on-map.tail-r::before {
    right: -14px;
    border-left: 8px solid #fff4d6;
}
/* 气泡在头像下面 / 上面：尾巴在气泡顶上 / 底下，居中 */
.bubble.on-map.tail-t::before {
    top: -14px;
    left: calc(50% - 8px);
    border-bottom: 8px solid #fff4d6;
}
.bubble.on-map.tail-b::before {
    top: auto;
    bottom: -14px;
    left: calc(50% - 8px);
    border-top: 8px solid #fff4d6;
}
.bubble-enter-active,
.bubble-leave-active {
    transition: opacity 0.2s;
}
.bubble-enter-from,
.bubble-leave-to {
    opacity: 0;
}
.need {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    gap: 16px;
    color: #fffaf0;
    font-size: 20px;
    text-align: center;
}
.loading {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    padding: 14px 22px;
    border-radius: 14px;
    background: #fffaf0;
    font-size: 19px;
    z-index: 70;
}
</style>
