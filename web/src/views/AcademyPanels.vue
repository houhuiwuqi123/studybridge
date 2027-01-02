<template>
    <!-- 孩子端新学院里的“老面板”：探索舱、知识库、复习卡、综合任务、组队广场还是 frontadmin 原来的组件（v1 先沿用），
         它们要 Naive UI 的环境和立体书讲课（sb-pop-lesson），都包在这一块里，点进去才下载（架构师 ARCH 8.7） -->
    <n-config-provider :locale="zhCN" :date-locale="dateZhCN" :theme-overrides="theme.overrides" class="kid-acad">
        <n-message-provider>
            <n-dialog-provider>
                <StarExplore
                    v-if="panel === 'explore' && kidCourse && node"
                    :course="kidCourse!"
                    :node="node"
                    :child-id="childId"
                    :me="me"
                    :games="games"
                    :labs="labs"
                    :join="join"
                    :team="team"
                    @close="emit('close')"
                    @changed="emit('changed', $event)"
                    @lit="emit('lit', $event)"
                    @goto="(c: string, id: string) => emit('goto', c, id)"
                />
                <div v-else-if="panel === 'library' && kidCourse && libReady" class="ap-full">
                    <StarLibrary kid :course="kidCourse!" :lit="lit" :read="read" :start="libStart" @close="emit('close')" @read="emit('read', $event)" @star="emit('star', $event)" >
                    <template #icon><Planet :kind="kidCourse!.key as CourseKey" :size="24" class="lib-planet" /></template>
                </StarLibrary>
                </div>
                <ReviewCards v-else-if="panel === 'review'" :child-id="childId" @close="emit('close')">
                    <template #icon="{ course: ck }"><Planet :kind="ck as CourseKey" :size="22" class="lib-planet" /></template>
                </ReviewCards>
                <ProjectPlayer v-else-if="panel === 'project' && kidCourse" :child-id="childId" :course="kidCourse!" @close="emit('close')" />
                <div v-else-if="panel === 'team'" class="ap-mask" @click.self="emit('close')">
                    <div class="ap-team">
                        <button class="ap-x" aria-label="关上" @click="emit('close')">✕</button>
                        <TeamPlaza :child-id="childId" />
                    </div>
                </div>
                <PopLessonPlayer v-if="pop" :lesson="pop.lesson" :emoji="pop.emoji" :sub="pop.sub" cover-color="#2c3e66" :helper="pop.noHelper ? '' : helper.emoji" :buddy="helper.emoji" :buddy-image="helper.image" :lecture="helper.lecture" :voice="helper.voice" :homework="pop.homework" @done="finish(true)" @close="finish(false)" />
            </n-dialog-provider>
        </n-message-provider>
    </n-config-provider>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, h, ref, watch, type Component } from 'vue';
import { dateZhCN, zhCN } from 'naive-ui';
import { usePopHost } from '@/book/popHost';
import { useThemeStore } from '@/store/theme';
import type { GameProgress, LabChallengeItem } from '@/api/lab';
import type { Course, KNode } from '@/utils/academy';
import './adminGlobals.css';
import Planet from '@/academy/Planet.vue';
import type { CourseKey } from '@/utils/academy';

export type PanelKind = 'explore' | 'library' | 'review' | 'project' | 'team';

const props = defineProps<{
    panel: PanelKind;
    childId: number;
    course?: Course | null;
    node?: KNode | null;
    me: { name: string; avatar: string };
    games: GameProgress | null;
    labs: LabChallengeItem[];
    join?: string;
    /** 从第二版探索舱点“组队挑战”进来：直接进闯一闯的组队 */
    team?: boolean;
    lit: string[];
    read: string[];
    /** 知识库从哪一条开始（给了星的 id 就翻到和这颗星有关的第一条） */
    libStar?: string;
}>();
const emit = defineEmits<{ close: []; changed: [GameProgress]; lit: [KNode]; goto: [string, string]; read: [string]; star: [string] }>();

// 立体书播放器后面挂着故事课和 3D 舞台：翻开一课时才取（架构师：静态引会把约 195 KB 拖进这一块）
const PopLessonPlayer = defineAsyncComponent(() => import('@/book/PopLessonPlayer.vue'));
/** 取的时候显示“正在打开……”（架构师 v1 条件 1；探索舱第一次 +178 KB） */
const Loading = { render: () => h('div', { class: 'ap-loading' }, '正在打开……') };
const lazy = (loader: () => Promise<Component | { default: Component }>) => defineAsyncComponent({ loader: loader as () => Promise<Component>, loadingComponent: Loading, delay: 150 });
// 各面板分开取（12-29 量：五个一起静态引 212 KB gz，综合任务 ProjectPlayer 一个就 91 KB）：点哪个取哪个
const StarExplore = lazy(() => import('@/components/lab/StarExplore.vue'));
const StarLibrary = lazy(() => import('@/components/lab/StarLibrary.vue'));
const ReviewCards = lazy(() => import('@/components/lab/ReviewCards.vue'));
const ProjectPlayer = lazy(() => import('@/components/lab/ProjectPlayer.vue'));
const TeamPlaza = lazy(() => import('@/components/lab/TeamPlaza.vue'));
const { pop, helper, finish } = usePopHost();
const theme = useThemeStore();
/** 老面板的强调色换成学院星球色（原来是霓虹蓝紫，STYLE 15.5 禁） */
const PLANET_COLOR: Record<string, string> = { ai: '#8fb3d9', science: '#d9785a', robot: '#8fb47a', ethics: '#e8c26a' };
const kidCourse = computed(() => (props.course ? { ...props.course, color: PLANET_COLOR[props.course.key] ?? props.course.color } : null));
// 知识库从和这颗星有关的第一条开始：条目数据在 academyLibrary（大），打开知识库时才取
const libStart = ref('');
// StarLibrary 只在打开时读一次 start：等算好再放出来
const libReady = ref(false);
watch(
    () => [props.panel, props.libStar, props.course?.key] as const,
    async ([p, star, c]) => {
        libStart.value = '';
        libReady.value = false;
        if (p !== 'library') return;
        if (star && c) {
            const { libEntriesOfStar } = await import('@/utils/academyLibrary');
            libStart.value = libEntriesOfStar(c, star)[0]?.id ?? '';
        }
        libReady.value = true;
    },
    { immediate: true },
);
</script>

<style scoped>
.ap-full {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: #2e3554;
}
.ap-mask {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: rgba(46, 53, 84, 0.55);
    display: grid;
    place-items: center;
}
.ap-team {
    position: relative;
    width: min(560px, 92vw);
    max-height: 80vh;
    overflow: auto;
    border-radius: 18px;
    background: #2e3554;
    padding: 56px 16px 16px;
}
.ap-x {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 50%;
    background: #fffaf0;
    color: #5a4636;
    font-size: 20px;
}
</style>

<style>
/*
 * 老面板（知识库、复习卡）在孩子端学院里换成学院色（设计总监 12-29：近黑底科技风是 15.5 禁的；第二版重写前先做便宜的）：
 * 底 #2e3554、卡片 #3a3f63、字奶油色、强调 #f5c542。只在 .kid-acad 里生效，后台照旧
 */
/* 老面板的字色走变量（后台不设，照旧灰蓝）；孩子端换奶油色几档（测试员 acad2：大部分字还是灰蓝） */
.kid-acad {
    --k-strong: #fffaf0;
    --k-text: #fffaf0;
    --k-soft: rgba(255, 250, 240, 0.86);
    --k-muted: rgba(255, 250, 240, 0.72);
    --k-faint: rgba(255, 250, 240, 0.56);
    /* 知识库半透明面板换奶油色（设计总监第 3 轮：原来冷白 248,250,252） */
    --k-panel-rgb: 255, 250, 240;
}
/*
 * 学院孩子端任何字都 ≥ 15 px（设计总监 12-29 第 3 轮，STYLE 15.5.1：9～12 px 6～8 岁读不了）。老面板和后台共用，只在 .kid-acad 里放大
 */
.kid-acad .lib :is(.tabs button, .search input, .read, .n-home, .n-entry, .back, .n-entry i, .n-ch-head, .n-ch-head em, .n-ch-head small, .crumb, .goals li, .continue small, .ch-card header small, .ch-card p, .chips button, .meta, .sec h3 i, .case small, .case p, .t-head, .front small, .from, .callout b, .callout p, .stars > b, .star-chips button, .star-chips small, .nav-btn, .nav-btn small, .got, .hit small, .hit span, .word-row small, .word-row p) {
    font-size: 15px;
}
/* 设计总监 12-31（STYLE 15.5.1，默认打开那版）：
   背面奶油纸、深棕字，和深色正面一眼分得开；约 3 行以上的解释左对齐；“出自”换成背面最下面的奶油小钮“📖 去看这一课”（高 44、不折行）；
   正面词放大到 23 px，下面一行“↻ 点一下翻面”；卡高按这一组最长的背面：词典 176、阅读页关键词 140 */
.kid-acad .lib .terms .flip {
    height: 140px;
}
.kid-acad .lib .front b {
    font-size: 23px;
}
.kid-acad .lib .front .tap-hint {
    font-size: 15px;
    font-style: normal;
    color: var(--k-faint);
}
.kid-acad .lib .back.long > span:first-child {
    align-self: stretch;
    text-align: left;
}
.kid-acad .lib .back .from {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-top: 8px;
    padding: 0 16px;
    border-radius: 22px;
    border: 1.5px solid #c9a45c;
    background: #f3e3c3;
    color: #7a4a2a;
    font-size: 15px;
    white-space: nowrap;
}
/* 测试员 final-c：背面放不下时下沿直接切断、没有“还能往下滑”的提示。滚动阴影：还有内容的那一头冒一道浅影，滚到头就被奶油色盖住 */
.kid-acad .lib .back {
    background:
        linear-gradient(#fffaf0 30%, rgba(255, 250, 240, 0)) center top / 100% 28px no-repeat local,
        linear-gradient(rgba(255, 250, 240, 0), #fffaf0 70%) center bottom / 100% 28px no-repeat local,
        radial-gradient(farthest-side at 50% 0, rgba(59, 47, 42, 0.22), rgba(59, 47, 42, 0)) center top / 100% 10px no-repeat scroll,
        radial-gradient(farthest-side at 50% 100%, rgba(59, 47, 42, 0.22), rgba(59, 47, 42, 0)) center bottom / 100% 10px no-repeat scroll,
        #fffaf0;
    color: #3b2f2a;
    border-color: #c9a45c;
}
/* 复习卡读题钮：图标画到 21 px、钮 ≥ 44（设计总监 12-31：13.3 px 看不出是喇叭） */
.kid-acad .cq .read {
    min-width: 44px;
    min-height: 44px;
    font-size: 21px;
    line-height: 1;
}
/* 词典卡背面字放到 15 px 后卡片加高（原来 104 px 只放得下 12.5 px 三行半；最长那张“程序里的错误。1947 年……”），万一还长就卡内滚动 */
.kid-acad .lib .flip {
    height: 176px;
}
.kid-acad .lib .back {
    overflow-y: auto;
    /* 原来 grid + place-content:center：字比卡高时上面那截会溢出到滚动区外面、滚不回来（测试员 final-c 提的）。
       改成 flex 列 + 上下 auto margin：放得下照样居中，放不下从顶上开始、往下滚。不用 safe center，旧 iPad Safari 不认 */
    display: flex;
    flex-direction: column;
    align-items: center;
    /* 通用 .face 的 place-content:center 会带上 justify-content:center，放不下时照样往上溢出；这里压回 flex-start，居中全靠 auto margin（测试员 final-c） */
    justify-content: flex-start;
}
.kid-acad .lib .back > :first-child {
    margin-top: auto;
}
/* 滚下去以后顶上被切的那行：16 px 从奶油色淡到透明（设计总监 15.5.1；底下那头原来的滚动阴影留着）。
   粘在滚动区顶上；上边距 -10 抵掉卡的上内边距，下边距 -6 让它不占位（不挤字） */
.kid-acad .lib .back.scrolled::before {
    content: '';
    position: sticky;
    /* 粘的位置按滚动框内容区算（让出了上内边距 10）：−10 贴到卡顶（测试员 c7c：top 0 时离卡顶 10 px，被切那行露在上面） */
    top: -10px;
    z-index: 1;
    flex-shrink: 0;
    align-self: stretch;
    height: 16px;
    margin: -10px -12px -6px;
    background: linear-gradient(#fffaf0, rgba(255, 250, 240, 0));
    pointer-events: none;
}
.kid-acad .lib .back > :last-child {
    margin-bottom: auto;
}
.kid-acad .lib .t-head small {
    font-size: 15px;
    color: var(--k-muted);
}
/* 面包屑和百分比孩子用不上（已经有“已读 0/14”）：藏掉 */
.kid-acad .lib .entry > .crumb,
.kid-acad .lib .ring i {
    display: none;
}
.kid-acad .layer .box :is(.seq button b, .next, .answer, .res, .seq .ph) {
    font-size: 15px;
}
.kid-acad .layer .box .opt i {
    font-size: 17px;
    color: var(--k-soft);
}
.kid-acad .layer .box header .muted,
.kid-acad .layer .box .star small {
    font-size: 15px;
    color: var(--k-muted);
}
/* 复习卡课程名前的星球小样和字垂直居中（设计总监第 3 轮） */
.kid-acad .layer .box .star > span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}
.kid-acad section.lib {
    background: #2e3554;
    backdrop-filter: none;
    color: #fffaf0;
}
.kid-acad .lib .ring i {
    background: #3a3f63;
}
.kid-acad .layer {
    background: rgba(46, 53, 84, 0.6);
}
.kid-acad .lib .ttl-icon {
    display: inline-flex;
    vertical-align: middle;
}
/* 老面板按钮分主次（设计总监 12-29，STYLE 15.5.1）：主按钮 terracotta 底、3 px 黄铜边、奶油字、高 ≥ 56；次按钮奶油底、walnut 字、细边，放在主按钮下面 */
.kid-acad .layer .box .go {
    min-height: 56px;
    padding: 0 28px;
    border: 3px solid #c9a45c;
    border-radius: 12px;
    background: #d9785a;
    color: #fffaf0;
    font-size: 19px;
    font-weight: 700;
}
.kid-acad .layer .box .go.minor {
    min-height: 48px;
    border: 1.5px solid #c9a45c;
    background: #fffaf0;
    color: #7a4a2a;
}
.kid-acad .layer .box {
    --c: #f5c542 !important;
    background: #3a3f63;
    color: #fffaf0;
}
.ap-loading {
    position: fixed;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    padding: 14px 22px;
    border-radius: 14px;
    background: #fffaf0;
    color: #3b2f2a;
    font-size: 19px;
    z-index: 70;
}
</style>
