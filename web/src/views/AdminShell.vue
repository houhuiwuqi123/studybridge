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
                        <!-- 提示层盖住了顶上那条：一般页面在这里补一个左上角浮着的“回书屋”（星辰学院自己那个浮在上面）。测试 12-22 第 6 轮 -->
                        <button v-if="!meta.full" class="pill home float" @click="router.push('/')">🏠 回书屋</button>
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
                            </template>
                            <template v-else>
                                <!-- 没有凭证、体验账号也没领到（连不上，或者这个网络今天领得太多）。回书屋只用左上角那个（产品 12-22：不放第二个） -->
                                <p>现在打不开，等一下再试试；也可以请爸爸妈妈登录。</p>
                                <button class="pill primary" @click="retry">再试一次</button>
                                <button class="pill plain" @click="router.push({ path: '/setup', query: { back: route.fullPath } })">登录</button>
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
import { computed, defineAsyncComponent, onMounted, provide, ref, shallowRef, type Component } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { dateZhCN, zhCN } from 'naive-ui';
import PopLessonPlayer from '@/book/PopLessonPlayer.vue';
import { usePopHost } from '@/book/popHost';
import './adminGlobals.css';
import { findPopLesson } from '@/book/lessons/observe';
import { storyLesson } from '@/book/lessons/story';
import { storyGet, storyList, type CourseStory } from '@/api/course';
import { useThemeStore } from '@/store/theme';
import { useKidStore } from '@/store/kid';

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

const { pop, helper, finish } = usePopHost();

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
