<template>
    <n-config-provider :locale="zhCN" :date-locale="dateZhCN" :theme-overrides="theme.overrides" class="kid-academy">
        <n-message-provider>
            <n-notification-provider placement="top-right">
                <n-dialog-provider>
                    <!-- 铺满屏幕的页面（星辰学院）：只有一个浮着的“回书屋” -->
                    <template v-if="meta.full">
                        <component :is="meta.page" v-if="kid.child" />
                        <button v-if="!route.query.course || !kid.child" class="pill home float" @click="router.push('/')">🏠 回书屋</button>
                    </template>
                    <!-- 一般页面：顶上一条（回书屋 + 名字），下面是原来的页面 -->
                    <div v-else class="paged">
                        <header class="bar">
                            <button class="pill home" @click="router.push('/')">🏠 回书屋</button>
                            <b>{{ meta.icon }} {{ meta.title }}</b>
                        </header>
                        <main v-if="kid.child && !needGrade" class="body"><component :is="meta.page" /></main>
                    </div>
                    <div v-if="!kid.child || needGrade" class="need">
                        <div class="need-card">
                            <div class="need-icon">{{ meta.icon }}</div>
                            <h2>{{ meta.title }}</h2>
                            <!-- 体验账号第一次打开课本这些：先选上几年级（课本按年级取） -->
                            <template v-if="needGrade">
                                <p>你上几年级啦？</p>
                                <div class="grades">
                                    <button v-for="(g, i) in GRADES" :key="g" class="pill" :disabled="savingGrade" @click="pickGrade(i + 1)">{{ g }}</button>
                                </div>
                            </template>
                            <!-- 正在确认 / 有凭证但连不上服务器：已经登录了，不让孩子再去登录 -->
                            <template v-else-if="kid.pending">
                                <p>正在打开……</p>
                            </template>
                            <template v-else-if="kid.token">
                                <p>连不上服务器，等一下再试试。</p>
                                <button class="pill primary" @click="retry">再试一次</button>
                                <button class="pill ghost" @click="router.push('/')">回书屋</button>
                            </template>
                            <template v-else>
                                <!-- 没有凭证、体验账号也没领到（连不上，或者这个网络今天领得太多） -->
                                <p>现在打不开，等一下再试试；也可以请爸爸妈妈登录。</p>
                                <button class="pill primary" @click="retry">再试一次</button>
                                <button class="pill plain" @click="router.push({ path: '/setup', query: { back: route.fullPath } })">登录</button>
                                <button class="pill ghost" @click="router.push('/')">回书屋</button>
                            </template>
                        </div>
                    </div>
                    <PopLessonPlayer v-if="pop" :lesson="pop.lesson" :emoji="pop.emoji" :sub="pop.sub" cover-color="#2c3e66" :helper="pop.noHelper ? '' : helper.emoji" :buddy="helper.emoji" :buddy-image="helper.image" :lecture="helper.lecture" :voice="helper.voice" :homework="pop.homework" @done="finish(true)" @close="finish(false)" />
                </n-dialog-provider>
            </n-notification-provider>
        </n-message-provider>
    </n-config-provider>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, provide, reactive, ref, shallowRef, watch, type Component } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { dateZhCN, zhCN } from 'naive-ui';
import PopLessonPlayer from '@/book/PopLessonPlayer.vue';
import { getTutorConfig } from '@/api/ai';
import { findPopLesson } from '@/book/lessons/observe';
import { storyLesson } from '@/book/lessons/story';
import { storyGet, storyList, type CourseStory } from '@/api/course';
import { starLesson } from '@/book/academy';
import { useThemeStore } from '@/store/theme';
import { useKidStore } from '@/store/kid';
import { courseOf, type CourseKey, type KNode } from '@/utils/academy';
import type { Lesson } from '@/utils/academyLessons';
import type { PopLesson } from '@/book/types';

/**
 * 孩子端里的“原来的页面”：星辰学院、视频库、单词、课本、英语精读、故事馆、今天的任务——直接用 frontadmin 的页面和组件（同一份代码），
 * 外面包上 Naive UI 的环境和“回书屋”。地址和后台一样（/lab/hall、/video/hall……），页面之间互相跳转照样能用。
 * 只有教学的那一步翻开纸艺立体书（教学环节才用立体效果）：
 *   星辰学院“听老师讲”→ inject('sb-pop-lesson')；课本里有立体书脚本的课 → inject('sb-pop-course')；讲完回到原页面接着做
 */
/** grade：页面内容按年级取（体验账号第一次打开要先选年级） */
type PageMeta = { page: Component; title: string; icon: string; full?: boolean; grade?: boolean };
const PAGES: Record<string, Omit<PageMeta, 'page'> & { load: () => Promise<unknown> }> = {
    '/lab/hall': { title: '星辰学院', icon: '🔭', full: true, load: () => import('@/views/lab/hall/index.vue') },
    '/video/hall': { title: '视频库', icon: '📺', load: () => import('@/views/video/hall/index.vue') },
    '/english/words': { title: '单词宝箱', icon: '🧰', grade: true, load: () => import('@/views/english/words/index.vue') },
    '/english/read': { title: '英语精读', icon: '📗', grade: true, load: () => import('@/views/english/read/index.vue') },
    '/course/book': { title: '我的课本', icon: '📚', grade: true, load: () => import('@/views/course/book/index.vue') },
    '/story/hall': { title: '故事馆', icon: '📖', load: () => import('@/views/story/hall/index.vue') },
    '/study/space': { title: '今天的任务', icon: '📋', load: () => import('@/views/study/space/index.vue') },
};
const cache = new Map<string, Component>();
const kid = useKidStore();
const theme = useThemeStore();
const route = useRoute();
const router = useRouter();

const meta = computed<PageMeta>(() => {
    const m = PAGES[route.path] ?? PAGES['/lab/hall'];
    if (!cache.has(route.path)) cache.set(route.path, defineAsyncComponent(m.load as () => Promise<Component>));
    return { ...m, page: cache.get(route.path)! };
});

const pop = shallowRef<{ lesson: PopLesson; emoji: string; sub: string; homework?: boolean; noHelper?: boolean; resolve: (done: boolean) => void } | null>(null);

/** 立体书里讲课的是孩子自己的学习助手：名字、样子（自定义形象用图片）、声音 */
const HELPER_EMOJI: Record<string, string> = { owl: '🦉', robot: '🤖', panda: '🐼', fox: '🦊', cat: '🐱', rabbit: '🐰', dino: '🦖' };
const helper = reactive({ name: '学习助手', emoji: '🦉', image: '', voice: '', lecture: false });
let helperFor = 0;
async function loadHelper() {
    const id = kid.childId;
    if (!id || helperFor === id) return;
    helperFor = id;
    try {
        const cfg = await getTutorConfig(id);
        helper.name = cfg.name || '学习助手';
        helper.emoji = HELPER_EMOJI[cfg.avatar] ?? '🦉';
        helper.image = cfg.avatar === 'custom' ? cfg.avatar_url || '' : '';
        helper.voice = cfg.tts_voice || '';
        // 讲座模式家长在学习助手设置里开（2026-12-21 S7）
        helper.lecture = !!cfg.lecture_mode;
    } catch {
        helperFor = 0; // 下次再试，先用猫头鹰
    }
}
watch(() => kid.childId, () => void loadHelper(), { immediate: true });

/** 翻开一颗星的立体书课；讲完返回 true，中途合上返回 false */
function openPop(course: string, node: KNode, lesson: Lesson): Promise<boolean> {
    const c = courseOf(course);
    if (!c) return Promise.resolve(false);
    return new Promise((resolve) => {
        pop.value = {
            lesson: starLesson(course as CourseKey, node, lesson),
            // 星辰学院的书里不出现学习助手（字幕条上也不放它的头像）
            noHelper: true,
            emoji: c.icon,
            sub: `${c.name} · 一颗知识星`,
            resolve,
        };
    });
}
function finish(done: boolean) {
    const p = pop.value;
    pop.value = null;
    p?.resolve(done);
}
provide('sb-pop-lesson', openPop);

/**
 * 课本：这一课有图画书故事课（后台生成、确认过的，course_story）就翻开图画书讲，有手写样课（观察物体）的用样课，都没有用原来的白板课。
 * 课本页换一本书时 load 一次，知道这本书哪些课有故事课；has 按 单元名 + 课名 对（单元页课名是空的）
 */
const stories = shallowRef<{ book: number; list: CourseStory[] }>({ book: 0, list: [] });
const storyOf = (title: string, unitTitle = '') => stories.value.list.find((s) => s.lesson_title === title && (!unitTitle || s.unit_title === unitTitle)) ?? null;
provide('sb-pop-course', {
    // 每次选书都重新取（很小的列表）：孩子端开着的时候后台新确认的故事，换一下书就能看到
    load: async (bookId: number) => {
        if (stories.value.book !== bookId) stories.value = { book: bookId, list: [] };
        if (!bookId) return;
        const res = await storyList(bookId).catch(() => null);
        if (res && stories.value.book === bookId) stories.value = { book: bookId, list: res.list.filter((s) => s.status === 'done' && s.confirmed) };
    },
    has: (subject: string, title: string, unitTitle?: string, book?: { grade: number; term: number }) => !!storyOf(title, unitTitle) || !!findPopLesson(subject, title, book),
    open: (subject: string, title: string, unitTitle?: string, book?: { grade: number; term: number }) =>
        new Promise<boolean>((resolve, reject) => {
            const row = storyOf(title, unitTitle);
            // 故事取不到、演不了：有样课用样课，都没有就抛错（课本页改看白板课）
            const fallback = () => {
                const lesson = findPopLesson(subject, title, book);
                if (!lesson) return reject(new Error('这一课的故事打不开'));
                // 课本的立体书课用书里自带的作业，做完才算讲完
                pop.value = { lesson, emoji: '📚', sub: lesson.goal ? '一节立体书课' : '', homework: true, resolve };
            };
            if (!row) return fallback();
            storyGet(row.id)
                .then((r) => {
                    const lesson = storyLesson(r.script, `story:${r.id}`, subject, r.voice);
                    if (!lesson) return fallback();
                    pop.value = { lesson, emoji: '📖', sub: '一个图画书故事', homework: lesson.homework.length > 0, resolve };
                })
                .catch(fallback);
        }),
});

onMounted(() => void kid.load());
// 课本库和学院内容是小学的，体验账号只给一～六年级
const GRADES = ['一年级', '二年级', '三年级', '四年级', '五年级', '六年级'];
const needGrade = computed(() => !!(kid.guest && !kid.child?.grade && PAGES[route.path]?.grade));
const savingGrade = ref(false);
async function pickGrade(g: number) {
    savingGrade.value = true;
    try {
        await kid.setGuestGrade(g);
    } catch {
        /* 提示已经弹过 */
    } finally {
        savingGrade.value = false;
    }
}

/** 连不上服务器时再取一次孩子信息（体验账号没领到就再领一次） */
function retry() {
    kid.loaded = false;
    void kid.load();
}
</script>

<style>
/*
 * 原来页面要用的全局样式：照抄 frontadmin/src/style.css 里的主题变量（跟着 data-sb-theme，家长选的装扮两边一致）和通用小样式（.muted 等）；
 * 不整个引入那个文件，免得它的 html / body 样式影响书屋。那边改了这里要跟着改
 */
/*
 * 学习装扮：主题变量（store/theme.ts 在 <html> 上设置 data-sb-theme）
 *   页面样式只用这些变量，不写死品牌色；学科色、成功绿 / 信息蓝等状态色不随主题变化
 */
:root,
html[data-sb-theme='vivid'] {
    --sb-primary: #f76707;
    --sb-primary-strong: #d9480f;
    --sb-primary-light: #ff922b;
    --sb-primary-soft: #fff4e6;
    --sb-primary-border: #ffd8a8;
    --sb-paper: #fffdf8;
    --sb-surface: #ffffff;
    --sb-bg: #f5f7f9;
    --sb-fill: #f1f3f5;
    --sb-fill-2: #f8f9fa;
    --sb-border: #efeff5;
    --sb-border-strong: #dee2e6;
    --sb-text: #212529;
    --sb-text-2: #495057;
    --sb-text-3: #868e96;
    --sb-text-4: #adb5bd;
    /* 辅助色：已掌握、重点词高亮 */
    --sb-accent: #2f9e44;
    --sb-accent-soft: #ebfbee;
    --sb-highlight: #fff3bf;
    --sb-highlight-strong: #f08c00;
    --sb-font-en: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    --sb-radius-lg: 16px;
}

/* 清新紫：参考“词间”的柔和配色，英文用衬线体 */
html[data-sb-theme='calm'] {
    --sb-primary: #5b5bd6;
    --sb-primary-strong: #4446a8;
    --sb-primary-light: #8587e8;
    --sb-primary-soft: #efeffc;
    --sb-primary-border: #d6d7f5;
    --sb-paper: #fcfbf7;
    --sb-surface: #ffffff;
    --sb-bg: #f6f6fa;
    --sb-fill: #f1f1f6;
    --sb-fill-2: #f7f7fa;
    --sb-border: #ebebf2;
    --sb-border-strong: #dcdce6;
    --sb-text: #2b2d42;
    --sb-text-2: #545670;
    --sb-text-3: #8b8da0;
    --sb-text-4: #b4b6c6;
    --sb-accent: #6f8f5e;
    --sb-accent-soft: #edf2e8;
    --sb-highlight: #f6efd4;
    --sb-highlight-strong: #a6802b;
    --sb-font-en: Georgia, 'Iowan Old Style', 'Times New Roman', serif;
    --sb-radius-lg: 20px;
}

/* 只给读屏软件看的内容：不占位置、不撑开滚动区域（里面放表格也要用 div 包一层） */
.sr-only {
    position: absolute !important;
    width: 1px !important;
    height: 1px !important;
    padding: 0 !important;
    margin: -1px !important;
    overflow: hidden !important;
    clip: rect(0 0 0 0) !important;
    clip-path: inset(50%) !important;
    white-space: nowrap !important;
    border: 0 !important;
}

/* 列表页通用：顶部筛选 + 工具栏 + 表格 */
.page-card {
    margin-bottom: 16px;
}

.search-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
}

.search-bar .n-input,
.search-bar .n-select,
.search-bar .n-tree-select {
    width: 200px;
}

.toolbar {
    display: flex;
    gap: 8px;
    margin-bottom: 12px;
}

.muted {
    color: var(--sb-text-3);
    font-size: 12px;
}

@media (max-width: 768px) {
    .search-bar .n-input,
    .search-bar .n-select,
    .search-bar .n-tree-select {
        width: 100%;
    }
}

.batch-bar {
    flex-wrap: wrap;
    align-items: center;
}
</style>

<style scoped>
.kid-academy {
    position: fixed;
    inset: 0;
    background: #070b24;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
    color: #212529;
}
/* 星辰学院原来放在后台框架里（减掉顶栏高度、圆角卡片）：孩子端铺满整个屏幕 */
.kid-academy :deep(.academy) {
    height: 100%;
}
.kid-academy :deep(.academy > .stage) {
    height: 100vh;
    height: 100dvh;
    min-height: 0;
    border-radius: 0;
    box-shadow: none;
}
.pill {
    min-height: 44px;
    padding: 0 18px;
    border: 0;
    border-radius: 999px;
    font-size: 16px;
    font-weight: 800;
    cursor: pointer;
}
.home.float {
    position: fixed;
    top: max(14px, env(safe-area-inset-top));
    left: max(14px, env(safe-area-inset-left));
    z-index: 20;
    background: rgba(248, 250, 252, 0.14);
    color: #f8fafc;
    backdrop-filter: blur(6px);
    box-shadow: inset 0 0 0 1px rgba(248, 250, 252, 0.25);
}
.paged {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--sb-bg);
}
.bar {
    flex: none;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: max(10px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) 10px max(16px, env(safe-area-inset-left));
    background: #fbf5e9;
    box-shadow: 0 2px 0 rgba(0, 0, 0, 0.06);
}
.bar b {
    font-size: 20px;
    letter-spacing: 1px;
    color: #3a2c1c;
}
.bar .home {
    background: #fff;
    color: #3a2c1c;
    box-shadow: 0 2px 0 rgba(0, 0, 0, 0.12);
}
.body {
    flex: 1;
    overflow: auto;
    -webkit-overflow-scrolling: touch;
    padding: 16px max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
}
/* 夜空底上的第二个按钮：奶油底深字（原来没写样式，白底浅字看不见，测试 12-22） */
.plain {
    margin-left: 10px;
    background: #fffaf0;
    color: #3a2c1c;
}
.ghost {
    margin-left: 10px;
    background: transparent;
    color: #c9d2ec;
    box-shadow: inset 0 0 0 1px rgba(201, 210, 236, 0.5);
}
.need {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: radial-gradient(ellipse at 50% 30%, #1d2a5c, #070b24 70%);
}
.need-card {
    text-align: center;
    color: #f8fafc;
}
.need-icon {
    font-size: 72px;
}
.need-card h2 {
    margin: 8px 0;
    font-size: 34px;
    letter-spacing: 4px;
}
.need-card p {
    margin: 0 0 20px;
    color: #c9d2ec;
    font-size: 18px;
}
.grades {
    display: grid;
    grid-template-columns: repeat(3, 120px);
    gap: 12px;
    justify-content: center;
}
.grades .pill {
    font-size: 20px;
    padding: 14px 0;
}
.primary {
    background: #f5c542;
    color: #3a2c1c;
}
</style>
