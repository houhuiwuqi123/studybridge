<template>
    <div class="academy">
        <div v-if="!family.currentId" class="card empty">请先在顶部选择一个孩子</div>

        <section v-else class="stage" :class="{ inside: !!course }" :style="course ? { '--c': course.color } : undefined">
            <TeamPlaza :child-id="family.currentId" :class="{ aside: !!(course && sel) }" />
            <!-- ================================================================ 首页：星辰轨道 -->
            <template v-if="!course">
                <OrbitScene ref="scene" mode="home" :stars="COURSES" :focus="focus" @pick="enter" @hover="focus = $event" />
                <div class="hero-copy">
                    <span class="eyebrow"><i class="live" aria-hidden="true" />PER ASPERA AD ASTRA</span>
                    <h1>AD ASTRA</h1>
                    <p class="motto">循此苦旅，直抵星辰</p>
                    <p class="vision">“循此苦旅，直抵星辰。” 致力于以第一性原理、系统博弈与硬核工程精神，重塑下一代探索者的思维边界。</p>
                    <p class="hint"><span aria-hidden="true">✦</span> 点一颗闪耀的星辰，开始探索</p>
                    <button v-if="reviewDue > 0" type="button" class="lib-btn review-chip" @click="reviewOpen = true">🔁 今天有 {{ Math.min(reviewDue, 5) }} 张复习卡，几分钟就好</button>
                </div>
                <nav class="index" aria-label="四颗星辰">
                    <button
                        v-for="c in COURSES"
                        :key="c.key"
                        type="button"
                        :class="{ on: focus === c.key }"
                        :style="{ '--c': c.color }"
                        @mouseenter="focus = c.key"
                        @mouseleave="focus = null"
                        @focus="focus = c.key"
                        @blur="focus = null"
                        @click="enter(c.key)"
                    >
                        <i aria-hidden="true" />
                        <span>{{ c.name }}</span>
                        <small>{{ litOf(c.key).length }}/{{ GRAPHS[c.key].length }}</small>
                    </button>
                </nav>
            </template>

            <!-- ================================================================ 星辰内部：知识星图 -->
            <template v-else>
                <OrbitScene mode="ambient" :color="course.color" />
                <header class="star-head">
                    <div class="head-row">
                        <button type="button" class="back" @click="leave">← 返回星轨</button>
                        <button type="button" class="lib-btn" @click="openLib()">
                            <span aria-hidden="true">📚</span> 知识库
                            <small>{{ libRead.length }}/{{ libTotal }} 已读</small>
                        </button>
                        <button type="button" class="lib-btn" :class="{ hot: reviewDue > 0 }" @click="reviewOpen = true">
                            <span aria-hidden="true">🔁</span> 复习
                            <small>{{ reviewDue > 0 ? `${Math.min(reviewDue, 5)} 张待复习` : '今天没有' }}</small>
                        </button>
                        <button type="button" class="lib-btn" :class="{ dim: lit.length < PROJECT_UNLOCK }" @click="projectOpen = true">
                            <span aria-hidden="true">🏗️</span> 综合任务
                            <small>{{ lit.length >= PROJECT_UNLOCK ? '已解锁' : `点亮 ${lit.length}/${PROJECT_UNLOCK} 解锁` }}</small>
                        </button>
                    </div>
                    <span class="code">{{ course.code }} · {{ course.en }}</span>
                    <h1><span aria-hidden="true">{{ course.icon }}</span> {{ course.name }}</h1>
                    <p>{{ course.tagline }}</p>
                    <div class="lit-bar">
                        <div class="bar"><i :style="{ width: `${(lit.length / nodes.length) * 100}%` }" /></div>
                        <span>已点亮 {{ lit.length }} / {{ nodes.length }} 颗知识星</span>
                    </div>
                </header>

                <div class="graph-box" :class="{ narrow: !!sel }">
                    <svg class="graph" viewBox="0 0 1000 600" preserveAspectRatio="xMidYMid meet" role="group" :aria-label="`${course.name}知识星图`">
                        <g class="edges">
                            <line v-for="e in edges" :key="e.key" :x1="e.x1" :y1="e.y1" :x2="e.x2" :y2="e.y2" :class="e.state" />
                        </g>
                        <g
                            v-for="n in nodes"
                            :key="n.id"
                            class="node"
                            :class="[stateOf(n), { sel: sel?.id === n.id, burst: justLit === n.id }]"
                            :transform="`translate(${n.x * 1000} ${n.y * 600})`"
                            role="button"
                            :tabindex="0"
                            :aria-label="`${n.name}（${STATE_TEXT[stateOf(n)]}）`"
                            @click="pick(n)"
                            @keydown.enter.prevent="pick(n)"
                            @keydown.space.prevent="pick(n)"
                        >
                            <circle class="halo" r="44" />
                            <circle v-if="stateOf(n) === 'open'" class="ping" r="16" />
                            <circle class="ring" r="20" />
                            <circle class="core" r="9" />
                            <text class="nm" y="52">{{ n.name }}</text>
                            <text class="en" y="70">{{ n.en }}</text>
                        </g>
                    </svg>
                    <p class="legend"><b class="l-lit">●</b> 已点亮 <b class="l-open">◎</b> 可以探索 <b class="l-lock">·</b> 暗着的星：先点亮和它相连的星</p>
                </div>

                <!-- 知识星的详情：讲一句、启发问题、情境挑战 -->
                <Transition name="slide">
                    <aside v-if="sel" class="panel" :aria-label="sel.name">
                        <button type="button" class="x" aria-label="收起" @click="sel = null">✕</button>
                        <span class="tag" :class="stateOf(sel)">{{ STATE_TEXT[stateOf(sel)] }}</span>
                        <small class="p-en">{{ sel.en }}</small>
                        <h2>{{ sel.name }}</h2>
                        <p class="desc">{{ sel.desc }}</p>

                        <div class="block">
                            <b class="b-title">探索进度</b>
                            <ol class="prog">
                                <li :class="{ ok: learnedOf(sel) }">
                                    <i>{{ learnedOf(sel) ? '✓' : '1' }}</i>
                                    <span>学一学<small>情境 · 核心 · 动手 · 小检查 · 想一想</small></span>
                                </li>
                                <li :class="{ ok: stateOf(sel) === 'lit' }">
                                    <i>{{ stateOf(sel) === 'lit' ? '✓' : '2' }}</i>
                                    <span>闯一闯<small>{{ clearedOf(sel) ? `完成了：${clearedOf(sel)}` : `${deckOf(sel).length} 张情境卡，随机抽或自己挑，可独自也可组队` }}</small></span>
                                </li>
                                <li :class="{ ok: stateOf(sel) === 'lit' }">
                                    <i>✦</i>
                                    <span>点亮<small>和它相连的星会跟着亮起来</small></span>
                                </li>
                            </ol>
                            <p class="q">💭 {{ sel.question }}</p>
                            <p v-if="thoughtOf(sel)" class="mine">你的想法：{{ thoughtOf(sel) }}</p>
                        </div>
                        <div v-if="libOfSel.length" class="block">
                            <b class="b-title">📖 知识库里的相关内容</b>
                            <button v-for="e in libOfSel" :key="e.id" type="button" class="lib-link" :class="{ done: libRead.includes(e.id) }" @click="openLib(e.id)">
                                <i aria-hidden="true">{{ libRead.includes(e.id) ? '✓' : '›' }}</i>
                                <span>{{ e.title }}<small>{{ e.lead }}</small></span>
                            </button>
                        </div>
                        <n-button type="primary" size="large" block @click="explore = sel">
                            {{ stateOf(sel) === 'lit' ? '再进探索舱' : learnedOf(sel) ? '继续：去闯一闯 →' : '进入探索舱 →' }}
                        </n-button>
                    </aside>
                </Transition>

                <!-- 知识库：按章节系统地学，随时可以翻 -->
                <StarLibrary v-if="libOpen" :course="course" :lit="lit" :read="libRead" :start="libStart" @close="libOpen = false" @read="onRead" @star="fromLib" />
            </template>
        </section>

        <ReviewCards v-if="reviewOpen && family.currentId" :child-id="family.currentId" @close="closeReview" />
        <ProjectPlayer v-if="projectOpen && course && family.currentId" :child-id="family.currentId" :course="course" @close="projectOpen = false" />

        <StarExplore
            v-if="explore && course"
            :course="course"
            :node="explore"
            :child-id="family.currentId!"
            :me="me"
            :games="games"
            :labs="labs"
            :join="joinCode"
            @close="
                explore = null;
                joinCode = '';
            "
            @changed="games = $event"
            @lit="onLit"
            @goto="goto"
        />
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useMessage } from 'naive-ui';
import OrbitScene from '@/components/lab/OrbitScene.vue';
import StarExplore from '@/components/lab/StarExplore.vue';
import TeamPlaza from '@/components/lab/TeamPlaza.vue';
import StarLibrary from '@/components/lab/StarLibrary.vue';
import ReviewCards from '@/components/lab/ReviewCards.vue';
import ProjectPlayer from '@/components/lab/ProjectPlayer.vue';
import { labGameProgress, labHall, reviewCards, saveLabGame, type GameProgress, type LabChallengeItem } from '@/api/lab';
import { libEntries, libEntriesOfStar } from '@/utils/academyLibrary';
import { useCurrentChild } from '@/utils/child';
import { COURSES, GRAPHS, courseOf, deckOf, nodeState, type CourseKey, type KNode, type NodeState } from '@/utils/academy';

/**
 * 星辰学院（AD ASTRA）
 *   首页：星辰轨道运转的动态背景 + 标题和愿景；四颗闪耀的星辰就是四门课，点了“跃迁”进去
 *   星辰内部：知识星图。点开一颗星 → 探索舱（学一学 → 闯一闯 → 点亮），点亮了和它相连的星才亮起来
 * 地址 ?course=ai 可以直接打开某颗星辰，浏览器后退回到星轨
 */
const route = useRoute();
const router = useRouter();
const message = useMessage();

const STATE_TEXT: Record<NodeState, string> = { lit: '已点亮', open: '可以探索', locked: '还暗着' };

const labs = ref<LabChallengeItem[]>([]);
const games = ref<GameProgress | null>(null);
const load = async (id: number) => {
    const [r, g] = await Promise.all([labHall(id), labGameProgress(id)]);
    labs.value = r.list;
    games.value = g;
    void loadReview(id);
};

// ---------------------------------------------------------------- 学习闭环：复习卡、综合任务
/** 一门课点亮几颗星解锁综合任务（和后端 academy.ProjectUnlock 一样） */
const PROJECT_UNLOCK = 4;
const reviewDue = ref(0);
const reviewOpen = ref(false);
const projectOpen = ref(false);
const loadReview = async (id: number) => {
    const r = await reviewCards(id).catch(() => null);
    reviewDue.value = r?.due ?? 0;
};
const closeReview = () => {
    reviewOpen.value = false;
    if (family.currentId) void loadReview(family.currentId);
};
const { family } = useCurrentChild(load);
const me = computed(() => ({ name: family.current?.nickname || family.current?.name || '我', avatar: family.current?.avatar || '🙂' }));
const litOf = (key: string) => games.value?.stars?.[key] ?? [];

// ---------------------------------------------------------------- 首页 → 跃迁进入
const scene = ref<InstanceType<typeof OrbitScene> | null>(null);
const focus = ref<string | null>(null);
const enter = (key: string) => {
    const go = () => router.push({ query: { course: key } });
    if (scene.value) scene.value.warpTo(key, go);
    else go();
};
const leave = () => router.push({ query: {} });

// ---------------------------------------------------------------- 知识星图
const course = computed(() => courseOf(String(route.query.course ?? '')));
const nodes = computed<KNode[]>(() => (course.value ? GRAPHS[course.value.key] : []));
const lit = computed(() => (course.value ? litOf(course.value.key) : []));
const stateOf = (n: KNode) => nodeState(n, lit.value);
const edges = computed(() =>
    nodes.value.flatMap((n) =>
        n.needs.map((id) => {
            const from = nodes.value.find((x) => x.id === id)!;
            const a = lit.value.includes(from.id);
            const b = lit.value.includes(n.id);
            return { key: `${id}-${n.id}`, x1: from.x * 1000, y1: from.y * 600, x2: n.x * 1000, y2: n.y * 600, state: a && b ? 'lit' : a ? 'open' : 'locked' };
        }),
    ),
);
const sel = ref<KNode | null>(null);
const justLit = ref('');
const pick = (n: KNode) => {
    if (stateOf(n) === 'locked') {
        const need = n.needs.filter((id) => !lit.value.includes(id)).map((id) => nodes.value.find((x) => x.id === id)?.name);
        message.info(`这颗星还暗着：先点亮「${need.join('、')}」`);
        return;
    }
    sel.value = n;
};
const key = (n: KNode) => `${course.value?.key}:${n.id}`;
const thoughtOf = (n: KNode) => games.value?.thoughts?.[key(n)] ?? '';
const clearedOf = (n: KNode) => games.value?.cleared?.[key(n)] ?? '';
const learnedOf = (n: KNode) => !!(course.value && games.value?.learned?.[course.value.key]?.includes(n.id));

// ---------------------------------------------------------------- 探索舱
const explore = ref<KNode | null>(null);
/** 点亮了：星图上炸一下光，告诉孩子哪些新的星亮了 */
const onLit = (n: KNode) => {
    justLit.value = n.id;
    setTimeout(() => justLit.value === n.id && (justLit.value = ''), 1600);
    const opened = nodes.value.filter((x) => x.needs.includes(n.id) && stateOf(x) === 'open').map((x) => x.name);
    message.success(opened.length ? `✦ 点亮了「${n.name}」，新的星亮起来了：${opened.join('、')}` : lit.value.length === nodes.value.length ? '🎉 整片星图都点亮了！' : `✦ 点亮了「${n.name}」`);
};
/** 组队时队友在另一颗星：跟过去（探索舱不关，队伍不断） */
let follow: KNode | null = null;
const goto = (c: string, id: string) => {
    const n = GRAPHS[c as CourseKey]?.find((x) => x.id === id);
    if (!n) return;
    if (c === course.value?.key) {
        explore.value = n;
        sel.value = n;
        return;
    }
    follow = n;
    router.push({ query: { course: c } });
};

// ---------------------------------------------------------------- 知识库
const libOpen = ref(false);
const libStart = ref('');
const libTotal = computed(() => (course.value ? libEntries(course.value.key).length : 0));
const libRead = computed(() => (course.value ? (games.value?.library?.[course.value.key] ?? []) : []));
const libOfSel = computed(() => (course.value && sel.value ? libEntriesOfStar(course.value.key, sel.value.id) : []));
const openLib = (id = '') => {
    libStart.value = id;
    libOpen.value = true;
};
/** 读懂了一条：记进进度（和点亮星星分开，只是读书记录） */
const onRead = (id: string) => {
    const c = course.value;
    if (!c || !games.value || !family.currentId) return;
    const library = { ...(games.value.library ?? {}) };
    library[c.key] = [...new Set([...(library[c.key] ?? []), id])];
    games.value = { ...games.value, library };
    void saveLabGame({ child_id: family.currentId, library }).catch(() => message.warning('读书记录没存上，稍后再试'));
};
/** 从知识库回到星图：打开那颗星（暗着的也告诉孩子先点亮哪颗） */
const fromLib = (id: string) => {
    const n = nodes.value.find((x) => x.id === id);
    if (!n) return;
    libOpen.value = false;
    pick(n);
};

const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !explore.value && !libOpen.value && sel.value) sel.value = null;
};
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
watch(
    () => route.query.course,
    () => {
        sel.value = follow;
        explore.value = follow;
        libOpen.value = false;
        follow = null;
        focus.value = null;
    },
);
// 从组队广场 / “xx 发起了组队”提醒点进来：?course=&node=&room= → 打开那颗星的探索舱并加入队伍
const joinCode = ref('');
watch(
    () => route.query.room,
    (room) => {
        const c = String(route.query.course ?? '');
        const n = GRAPHS[c as CourseKey]?.find((x) => x.id === String(route.query.node ?? ''));
        if (!room || !n) return;
        joinCode.value = String(room).toUpperCase();
        sel.value = n;
        explore.value = n;
        router.replace({ query: { course: c } });
    },
    { immediate: true },
);
</script>

<style scoped>
.academy {
    display: grid;
}
.card {
    background: var(--sb-surface);
    border-radius: 16px;
    padding: 18px 20px;
}
.empty {
    color: var(--sb-text-3);
}
.muted {
    color: #94a3b8;
    font-size: 12px;
}

/* ---------------------------------------------------------------- 舞台：一整块星空 */
.stage {
    position: relative;
    height: calc(100vh - 128px);
    min-height: 560px;
    border-radius: 20px;
    overflow: hidden;
    background: #070b24;
    color: #f8fafc;
    box-shadow: 0 10px 40px rgba(15, 23, 42, 0.18);
    isolation: isolate;
}

/* 首页文字：左边，标题有流光 */
.hero-copy {
    position: absolute;
    z-index: 1;
    left: clamp(20px, 5vw, 64px);
    top: 50%;
    transform: translateY(-55%);
    max-width: min(440px, 46%);
    pointer-events: none;
}
.eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 5px 14px;
    border-radius: 999px;
    border: 1px solid rgba(56, 189, 248, 0.4);
    background: rgba(56, 189, 248, 0.1);
    color: #7dd3fc;
    font: 600 11px/1.4 ui-monospace, Consolas, monospace;
    letter-spacing: 0.22em;
    backdrop-filter: blur(4px);
}
.live {
    position: relative;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #38bdf8;
}
.live::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: #38bdf8;
    animation: ping 1.8s cubic-bezier(0, 0, 0.2, 1) infinite;
}
.hero-copy h1 {
    margin: 18px 0 4px;
    font-size: clamp(44px, 7vw, 92px);
    font-weight: 900;
    line-height: 1;
    letter-spacing: 0.08em;
    background: linear-gradient(100deg, #fff 0%, #bae6fd 30%, #fff 45%, #c4b5fd 70%, #fff 100%);
    background-size: 220% 100%;
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    animation: sheen 7s linear infinite;
    filter: drop-shadow(0 0 24px rgba(125, 211, 252, 0.35));
}
.motto {
    margin: 10px 0 0;
    font-size: clamp(18px, 2.2vw, 26px);
    font-weight: 600;
    letter-spacing: 0.32em;
    color: #e0f2fe;
}
.vision {
    margin: 20px 0 0;
    font-size: 15px;
    line-height: 1.9;
    color: #cbd5e1;
}
.hint {
    margin: 22px 0 0;
    font-size: 13px;
    color: #fbbf24;
    letter-spacing: 0.08em;
    animation: breathe 2.6s ease-in-out infinite;
}

/* 星辰索引：底部一排，手机上也能点 */
.index {
    position: absolute;
    z-index: 1;
    left: 50%;
    bottom: 18px;
    transform: translateX(-50%);
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
    width: max-content;
    max-width: calc(100% - 24px);
}
.index button {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 7px 14px;
    border-radius: 999px;
    border: 1px solid rgba(248, 250, 252, 0.16);
    background: rgba(8, 12, 38, 0.55);
    color: #e2e8f0;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
    backdrop-filter: blur(6px);
    transition:
        border-color 0.2s,
        background 0.2s,
        transform 0.2s;
}
.index button.on,
.index button:hover {
    border-color: var(--c);
    background: color-mix(in srgb, var(--c) 18%, rgba(8, 12, 38, 0.6));
    transform: translateY(-2px);
}
.index i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--c);
    box-shadow: 0 0 10px var(--c);
}
.index small {
    font: 11px ui-monospace, Consolas, monospace;
    color: #94a3b8;
}

/* ---------------------------------------------------------------- 星辰内部 */
.star-head {
    position: absolute;
    z-index: 1;
    left: clamp(18px, 3vw, 36px);
    top: 20px;
    max-width: 520px;
    display: grid;
    gap: 6px;
    animation: rise 0.6s ease-out both;
}
.back {
    justify-self: start;
    border: 1px solid rgba(248, 250, 252, 0.25);
    background: rgba(8, 12, 38, 0.5);
    color: #f8fafc;
    border-radius: 999px;
    padding: 5px 14px;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
    backdrop-filter: blur(6px);
}
.back:hover {
    border-color: var(--c);
}
.code {
    margin-top: 6px;
    font: 600 11px ui-monospace, Consolas, monospace;
    letter-spacing: 0.18em;
    color: var(--c);
}
.star-head h1 {
    margin: 0;
    font-size: clamp(24px, 3vw, 34px);
    letter-spacing: 0.04em;
    text-shadow: 0 0 24px color-mix(in srgb, var(--c) 60%, transparent);
}
.star-head p {
    margin: 0;
    color: #cbd5e1;
    font-size: 14px;
}
.lit-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: 340px;
    font-size: 12px;
    color: #cbd5e1;
    font-variant-numeric: tabular-nums;
}
.bar {
    flex: 1;
    height: 4px;
    border-radius: 2px;
    background: rgba(248, 250, 252, 0.15);
    overflow: hidden;
}
.bar i {
    display: block;
    height: 100%;
    background: var(--c);
    box-shadow: 0 0 8px var(--c);
    transition: width 0.6s;
}

.head-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.lib-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 14px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--c) 55%, transparent);
    background: color-mix(in srgb, var(--c) 14%, rgba(8, 12, 38, 0.5));
    color: #f8fafc;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
    backdrop-filter: blur(6px);
    transition: box-shadow 0.2s;
}
.lib-btn:hover,
.lib-btn:focus-visible {
    box-shadow: 0 0 18px color-mix(in srgb, var(--c) 40%, transparent);
    outline: none;
}
.lib-btn small {
    font-size: 11px;
    color: #cbd5e1;
    font-variant-numeric: tabular-nums;
}
.lib-btn.hot {
    border-color: #fbbf24;
    box-shadow: 0 0 14px rgba(251, 191, 36, 0.35);
}
.lib-btn.dim {
    opacity: 0.7;
}
.review-chip {
    --c: #fbbf24;
    margin-top: 14px;
}
.lib-link {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    width: 100%;
    text-align: left;
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid rgba(248, 250, 252, 0.08);
    background: rgba(248, 250, 252, 0.03);
    color: #e2e8f0;
    font: inherit;
    font-size: 14px;
    cursor: pointer;
}
.lib-link:hover {
    border-color: var(--c);
}
.lib-link i {
    flex: none;
    width: 18px;
    font-style: normal;
    color: var(--c);
}
.lib-link span {
    display: grid;
    gap: 2px;
}
.lib-link small {
    font-size: 12px;
    color: #94a3b8;
    line-height: 1.5;
}
.lib-link.done {
    opacity: 0.75;
}
.graph-box {
    position: absolute;
    z-index: 1;
    left: 12px;
    right: 12px;
    top: 150px;
    bottom: 8px;
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    transition: right 0.35s;
    animation: rise 0.8s 0.15s ease-out both;
}
.graph-box.narrow {
    right: min(392px, 42%);
}
.graph {
    width: 100%;
    height: 100%;
    overflow: visible;
}
.legend {
    margin: 0 0 6px;
    text-align: center;
    font-size: 12px;
    color: #94a3b8;
}
.legend b {
    margin: 0 2px 0 10px;
}
.l-lit {
    color: var(--c);
}
.l-open {
    color: #e2e8f0;
}
.l-lock {
    color: #475569;
}

/* 连线：点亮的有光在流动 */
.edges line {
    stroke-linecap: round;
}
.edges .locked {
    stroke: rgba(148, 163, 184, 0.16);
    stroke-width: 1;
    stroke-dasharray: 2 6;
}
.edges .open {
    stroke: rgba(226, 232, 240, 0.45);
    stroke-width: 1.4;
    stroke-dasharray: 6 8;
    animation: flow 1.6s linear infinite;
}
.edges .lit {
    stroke: var(--c);
    stroke-width: 2.2;
    stroke-dasharray: 14 10;
    filter: drop-shadow(0 0 4px var(--c));
    animation: flow 1.2s linear infinite;
}

/* 知识星 */
.node {
    cursor: pointer;
    outline: none;
}
.node .halo {
    fill: var(--c);
    opacity: 0;
    transition: opacity 0.3s;
}
.node .ring {
    fill: rgba(8, 12, 38, 0.6);
    stroke: rgba(148, 163, 184, 0.35);
    stroke-width: 1.2;
    transition:
        stroke 0.3s,
        r 0.3s;
}
.node .core {
    fill: #475569;
    transition: fill 0.3s;
}
.node text {
    text-anchor: middle;
    pointer-events: none;
}
.node .nm {
    font-size: 21px;
    font-weight: 600;
    fill: #94a3b8;
}
.node .en {
    font: 12px ui-monospace, Consolas, monospace;
    letter-spacing: 0.12em;
    fill: #64748b;
}
.node.locked {
    cursor: not-allowed;
}
.node.open .ring {
    stroke: #e2e8f0;
    stroke-width: 1.6;
}
.node.open .core {
    fill: #e2e8f0;
}
.node.open .nm {
    fill: #f8fafc;
}
.node .ping {
    fill: none;
    stroke: #e2e8f0;
    stroke-width: 1.4;
    transform-box: fill-box;
    transform-origin: center;
    animation: nodePing 2s cubic-bezier(0, 0, 0.2, 1) infinite;
}
.node.lit .halo {
    opacity: 0.22;
    animation: twinkle 3s ease-in-out infinite;
}
.node.lit .ring {
    stroke: var(--c);
    stroke-width: 2;
    fill: color-mix(in srgb, var(--c) 30%, rgba(8, 12, 38, 0.6));
}
.node.lit .core {
    fill: #fff;
    filter: drop-shadow(0 0 6px var(--c));
}
.node.lit .nm {
    fill: #fff;
}
.node.lit .en {
    fill: var(--c);
}
.node:hover .ring,
.node:focus-visible .ring,
.node.sel .ring {
    r: 25;
}
.node:focus-visible .ring {
    stroke: #fbbf24;
}
.node.sel .halo {
    opacity: 0.35;
}
.node.burst .halo {
    transform-box: fill-box;
    transform-origin: center;
    animation: burst 1.2s ease-out;
}

/* 详情面板：从右边滑进来 */
.panel {
    position: absolute;
    z-index: 2;
    top: 14px;
    right: 14px;
    bottom: 14px;
    width: min(370px, calc(42% - 20px));
    overflow-y: auto;
    padding: 20px 20px 24px;
    border-radius: 18px;
    background: rgba(10, 14, 40, 0.72);
    border: 1px solid color-mix(in srgb, var(--c) 35%, rgba(248, 250, 252, 0.1));
    backdrop-filter: blur(14px);
    box-shadow: 0 0 40px color-mix(in srgb, var(--c) 18%, transparent);
    display: grid;
    align-content: start;
    gap: 10px;
    scrollbar-width: thin;
    scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
}
.panel .x {
    position: absolute;
    top: 12px;
    right: 12px;
    width: 28px;
    height: 28px;
    border: none;
    border-radius: 8px;
    background: rgba(248, 250, 252, 0.1);
    color: #e2e8f0;
    cursor: pointer;
}
.tag {
    justify-self: start;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 11px;
    background: rgba(248, 250, 252, 0.12);
}
.tag.lit {
    background: var(--c);
    color: #0b1036;
    font-weight: 600;
}
.p-en {
    font: 10px ui-monospace, Consolas, monospace;
    letter-spacing: 0.18em;
    color: var(--c);
}
.panel h2 {
    margin: -4px 0 0;
    font-size: 24px;
}
.desc {
    margin: 0;
    font-size: 14px;
    line-height: 1.8;
    color: #cbd5e1;
}
.block {
    display: grid;
    gap: 8px;
    padding-top: 12px;
    border-top: 1px solid rgba(248, 250, 252, 0.1);
}
.b-title {
    font-size: 13px;
    color: #e2e8f0;
}
.prog {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 10px;
}
.prog li {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    font-size: 14px;
}
.prog i {
    flex: none;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: rgba(248, 250, 252, 0.12);
    font-style: normal;
    font-size: 11px;
}
.prog li.ok i {
    background: var(--c);
    color: #0b1036;
}
.prog span {
    display: grid;
    gap: 2px;
}
.prog small {
    font-size: 12px;
    color: #94a3b8;
    line-height: 1.5;
}
.q {
    margin: 0;
    padding: 10px 12px;
    border-left: 3px solid var(--c);
    border-radius: 0 10px 10px 0;
    background: rgba(248, 250, 252, 0.06);
    font-size: 15px;
    line-height: 1.7;
}
.mine {
    margin: 0;
    font-size: 13px;
    color: #a7f3d0;
    line-height: 1.7;
}
/* 过渡 */
.slide-enter-active,
.slide-leave-active {
    transition:
        transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1),
        opacity 0.35s;
}
.slide-enter-from,
.slide-leave-to {
    transform: translateX(40px);
    opacity: 0;
}

@keyframes ping {
    75%,
    100% {
        transform: scale(2.4);
        opacity: 0;
    }
}
@keyframes nodePing {
    0% {
        transform: scale(1);
        opacity: 0.9;
    }
    100% {
        transform: scale(2.6);
        opacity: 0;
    }
}
@keyframes sheen {
    to {
        background-position: -220% 0;
    }
}
@keyframes breathe {
    50% {
        opacity: 0.45;
    }
}
@keyframes twinkle {
    50% {
        opacity: 0.38;
    }
}
@keyframes flow {
    to {
        stroke-dashoffset: -48;
    }
}
@keyframes burst {
    0% {
        transform: scale(0.4);
        opacity: 0.9;
    }
    100% {
        transform: scale(3);
        opacity: 0;
    }
}
@keyframes rise {
    from {
        opacity: 0;
        transform: translateY(14px);
    }
}

/* 右边的详情面板开着时，组队广场挪到它左边 */
@media (min-width: 901px) {
    .aside {
        right: calc(min(370px, 42% - 20px) + 28px);
    }
}
@media (max-width: 900px) {
    .stage {
        height: calc(100vh - 110px);
    }
    .hero-copy {
        top: 24px;
        transform: none;
        max-width: calc(100% - 40px);
    }
    .hero-copy h1 {
        margin-top: 12px;
    }
    .vision {
        display: none;
    }
    .graph-box {
        top: 170px;
    }
    .graph-box.narrow {
        right: 12px;
    }
    .panel {
        top: auto;
        left: 10px;
        right: 10px;
        width: auto;
        max-height: 62%;
    }
}
@media (prefers-reduced-motion: reduce) {
    .hero-copy h1,
    .hint,
    .node .ping,
    .node.lit .halo {
        animation: none !important;
    }
    /* 系统关了动画也让星轨慢慢流动 */
    .live::after,
    .edges line {
        animation-duration: 6s !important;
    }
}
</style>
