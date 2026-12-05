<template>
    <Book ref="bookRef" :cover-color="shelf.color" @open="openBook" @tap="onTap" @swipe="onSwipe">
        <template #cover>
            <div class="cover">
                <div class="cover-stars">✦ ✧ ✦</div>
                <div class="cover-avatar">{{ shelf.emoji }}</div>
                <h1>{{ shelf.title }}</h1>
                <p>{{ shelf.sub }}</p>
                <div class="cover-open">点一下，翻开书 ▶</div>
            </div>
        </template>
    </Book>

    <!-- 顶上的书签 -->
    <div class="hud">
        <div class="tabs">
            <button class="tab home" @click="close">🏠 回书屋</button>
            <button v-if="history.length > 1" class="tab" @click="back">← 上一页</button>
            <span v-if="top" class="tab title">{{ top.spread.title }}</span>
        </div>
    </div>

    <transition name="bubble">
        <div v-if="bubble" class="bubble">{{ bubble }}</div>
    </transition>

    <LessonBar v-if="runner.st.lesson" :runner="runner" :avatar="helperEmoji" />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Book from '@/book/Book.vue';
import LessonBar from '@/book/lessons/LessonBar.vue';
import { bookDetail, childBooks, type CourseBookItem, type CourseLesson } from '@/api/course';
import { getTutorConfig } from '@/api/ai';
import { labGameProgress, learnStar, lightStar, starLesson as fetchStarLesson } from '@/api/lab';
import { lessonOf } from '@/utils/academyLessons';
import { atlasSpread, courseSpread, isCourse, nodeOf, starLesson, type AcademyProgress } from '@/book/academy';
import { speak, stopSpeak } from '@/utils/speech';
import { message } from '@/utils/discrete';
import { useKidStore } from '@/store/kid';
import { bookSpread, comingSpread, deskSpread, lessonSpreads, notReadySpread } from '@/book/chapters';
import { findPopLesson, observeLesson } from '@/book/lessons/observe';
import { useRunner, type BookApi } from '@/book/lessons/runner';
import type { PopItem, PopLesson, Spread } from '@/book/types';

/**
 * 纸艺立体书：讲课本、讲故事、星辰学院。从书屋点书桌 / 书架 / 望远镜打开（/read/textbook、/read/story、/read/sample、/read/academy）。
 * 书合着出现，自己翻开；第一页是书桌（这个年级的课本）或故事目录；最前面再往回翻就回书屋
 */

const kid = useKidStore();
const route = useRoute();
const router = useRouter();
const child = computed(() => kid.child);
const GRADES = ['', '一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '七年级', '八年级', '九年级'];

const SHELVES: Record<string, { title: string; emoji: string; color: string; sub: string }> = {
    textbook: { title: '我的课本', emoji: '📚', color: '#e8604c', sub: '' },
    sample: { title: '立体书样课', emoji: '🎪', color: '#8e6cc9', sub: '数学 · 观察物体' },
    story: { title: '故事馆', emoji: '📖', color: '#3fb5a8', sub: '会动的故事书' },
    academy: { title: '星辰学院', emoji: '🔭', color: '#2c3e66', sub: 'AD ASTRA · 四颗星辰，四门课' },
};
const shelfKey = computed(() => String(route.params.shelf || 'textbook'));
const shelf = computed(() => {
    const s = SHELVES[shelfKey.value] ?? SHELVES.textbook;
    return shelfKey.value === 'textbook' ? { ...s, sub: `${child.value?.nickname || child.value?.name || ''} · ${GRADES[child.value?.grade ?? 0] ?? ''}` } : s;
});

const bookRef = ref<BookApi | null>(null);
let opening = false;

// ---------------------------------------------------------------- 学习助手（形象、声音）
const tutorAvatar = ref('owl');
const tutorVoice = ref('');
const EMOJI: Record<string, string> = { owl: '🦉', robot: '🤖', panda: '🐼', fox: '🦊', cat: '🐱', rabbit: '🐰', dino: '🦖' };
const helperEmoji = computed(() => EMOJI[tutorAvatar.value] ?? '🦉');
const bubble = ref('');
let bubbleTimer = 0;
function helperSay(text: string) {
    bubble.value = `${helperEmoji.value} ${text}`;
    clearTimeout(bubbleTimer);
    bubbleTimer = window.setTimeout(() => (bubble.value = ''), 4000 + text.length * 150);
    stopSpeak();
    speak(text, { voice: tutorVoice.value || undefined });
}

// ---------------------------------------------------------------- 导航：一摞翻过的跨页
interface Entry {
    key: string;
    spread: Spread;
    lesson?: PopLesson;
    pages?: Spread[];
}
const history = shallowRef<Entry[]>([]);
const top = computed(() => history.value[history.value.length - 1] ?? null);

const runner = useRunner(() => bookRef.value, {
    voice: () => tutorVoice.value,
    goSpread: async (i, dir) => {
        const e = top.value;
        if (!e?.pages || !bookRef.value) return;
        const s = e.pages[Math.min(i, e.pages.length - 1)];
        history.value = [...history.value.slice(0, -1), { ...e, spread: s }];
        await bookRef.value.go(s, dir);
    },
});

let booksCache: CourseBookItem[] | null = null;

// ---------------------------------------------------------------- 星辰学院：进度（点亮 / 学过的星）
let academy: AcademyProgress = { stars: {}, learned: {} };
async function loadAcademy() {
    if (!kid.bound || !child.value) return;
    try {
        const g = await labGameProgress(child.value.id);
        academy = { stars: g.stars ?? {}, learned: g.learned ?? {} };
    } catch {
        /* 提示已经弹过；没进度就全按没学过 */
    }
}
/** 进度变了：把翻过的星辰页 / 星图页换成新的（翻回去就看到新盖的章） */
function refreshAcademyPages() {
    history.value = history.value.map((e) => (e.key === 'academy' ? { ...e, spread: atlasSpread(academy) } : e.key.startsWith('course:') && isCourse(e.key.slice(7)) ? { ...e, spread: courseSpread(e.key.slice(7) as never, academy) } : e));
}
async function openStar(course: string, id: string) {
    const node = nodeOf(course, id);
    if (!node || !isCourse(course)) return;
    // 有孩子的话按孩子取（以后由大模型按年龄生成），取不到就用内置的
    let l = lessonOf(course, id);
    if (kid.bound && child.value) {
        try {
            l = (await fetchStarLesson({ child_id: child.value.id, course, node: id })) || l;
        } catch {
            /* 用内置的 */
        }
    }
    if (!l) return helperSay('这颗星的课还在准备。');
    const lesson = starLesson(course, node, l, child.value?.nickname || child.value?.name || '你');
    await startLesson(lesson, async (score) => {
        const total = lesson.homework.length;
        if (score < total) {
            const text = `答对了 ${score} / ${total} 道。看看错的为什么错，再回星图点一次这颗星，全部答对就能点亮！`;
            message.info(text);
            return void speak(text, { voice: tutorVoice.value || undefined });
        }
        if (!kid.bound || !child.value) {
            const text = '全部答对！请爸爸妈妈设置好这台设备，以后答对就能点亮星星。';
            message.success(text);
            return void speak(text, { voice: tutorVoice.value || undefined });
        }
        try {
            await learnStar({ child_id: child.value.id, course, node: id, mastery: 100 });
            await lightStar({ child_id: child.value.id, course, node: id, challenge: '立体书课 · 小检查全对' });
            await loadAcademy();
            refreshAcademyPages();
            const text = `全部答对！「${node.name}」这颗星点亮了，翻回星图看看你的金色印章。`;
            message.success(text);
            speak(text, { voice: tutorVoice.value || undefined });
        } catch {
            /* 提示已经弹过 */
        }
    });
}

/** 第一页 */
async function firstSpread(): Promise<Entry | null> {
    if (shelfKey.value === 'academy') {
        await loadAcademy();
        return { key: 'academy', spread: atlasSpread(academy) };
    }
    if (shelfKey.value === 'story') return { key: 'story', spread: comingSpread('story', '故事馆', '📚', '中外历史故事会变成一页页能拉、能转、能掀开的立体书，故事里的人物会自己动起来。') };
    if (shelfKey.value === 'sample') {
        const pages = lessonSpreads(observeLesson, homeworkDone(observeLesson));
        return { key: 'lesson', spread: pages[0], lesson: observeLesson, pages };
    }
    if (!child.value) return null;
    try {
        booksCache ??= await childBooks(child.value.id);
    } catch {
        return null;
    }
    return { key: 'desk', spread: deskSpread(booksCache, child.value.grade) };
}

async function openBook() {
    const b = bookRef.value;
    if (!b || opening || history.value.length) return;
    opening = true;
    const first = await firstSpread();
    if (!first) {
        opening = false;
        return close();
    }
    history.value = [first];
    await b.open(first.spread);
    opening = false;
    if (first.lesson) runner.start(first.lesson);
}

async function push(key: string, spread: Spread, extra: Partial<Entry> = {}) {
    const b = bookRef.value;
    if (!b || b.busy) return;
    history.value = [...history.value, { key, spread, ...extra }];
    bubble.value = '';
    await b.go(spread, 1);
}

async function backTo(i: number) {
    const b = bookRef.value;
    if (!b || b.busy || i >= history.value.length - 1) return;
    if (top.value?.lesson) runner.stop();
    stopSpeak();
    const list = history.value.slice(0, i + 1);
    history.value = list;
    await b.go(list[list.length - 1].spread, -1);
}
const back = () => (history.value.length > 1 ? backTo(history.value.length - 2) : close());

function close() {
    runner.stop();
    stopSpeak();
    router.replace('/');
}

async function navigate(go: string) {
    const b = bookRef.value;
    if (!b || b.busy) return;
    if (go === 'back') return back();
    if (go === 'room') return close();
    if (go.startsWith('book:')) {
        try {
            const detail = await bookDetail(Number(go.slice(5)));
            return push(go, bookSpread(detail, (_unitId, l) => openLesson(detail.subject, l)));
        } catch {
            return;
        }
    }
    if (go === 'sample:observe') return startLesson(observeLesson);
    if (go.startsWith('course:') && isCourse(go.slice(7))) return push(go, courseSpread(go.slice(7) as never, academy));
    if (go.startsWith('star:')) {
        const [, course, id] = go.split(':');
        return openStar(course, id);
    }
}

function openLesson(subject: string, l: CourseLesson) {
    const pop = findPopLesson(subject, l.title);
    if (pop) void startLesson(pop);
    else void push(`wait:${l.id}`, notReadySpread(l.title));
}

const homeworkDone = (lesson: PopLesson) => (score: number) => {
    const total = lesson.homework.length;
    const text = score === total ? `全部答对，太棒了！` : `答对了 ${score} 道，看看错的那几道为什么错。`;
    message.success(text);
    speak(text, { voice: tutorVoice.value || undefined });
};

async function startLesson(lesson: PopLesson, onDone?: (score: number) => void) {
    const pages = lessonSpreads(lesson, onDone ?? homeworkDone(lesson));
    await push('lesson', pages[0], { lesson, pages });
    runner.start(lesson);
}

function onTap(item: PopItem) {
    runner.onTap(item.id);
    if (item.say) helperSay(item.say);
    if (item.go) void navigate(item.go);
}

function onSwipe(dir: 1 | -1) {
    if (top.value?.lesson) {
        const st = runner.st;
        if (dir === 1 && st.si < (top.value.pages?.length ?? 1) - 1) void runner.nextSpread();
        else if (dir === -1 && st.si > 0) void runner.prevSpread();
        else if (dir === -1) void back();
        return;
    }
    if (dir === -1) void back();
}

function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'Escape' || e.key === 'Backspace') void back();
    else if (e.key === 'ArrowRight') onSwipe(1);
    else if (e.key === 'ArrowLeft') onSwipe(-1);
    else if (e.key === ' ' && runner.st.lesson) {
        e.preventDefault();
        if (runner.st.playing) runner.pause();
        else runner.resume();
    }
}

onMounted(async () => {
    window.addEventListener('keydown', onKey);
    // 书合着出现一下，再自己翻开
    window.setTimeout(() => void openBook(), 700);
    if (!child.value) return;
    try {
        const cfg = await getTutorConfig(child.value.id);
        tutorAvatar.value = cfg.avatar === 'custom' ? 'owl' : cfg.avatar || 'owl';
        tutorVoice.value = cfg.tts_voice || '';
    } catch {
        /* 用默认的猫头鹰 */
    }
});
onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKey);
    clearTimeout(bubbleTimer);
    runner.stop();
    stopSpeak();
});
</script>

<style scoped>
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
    width: 190px;
    height: 190px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: #fbf5e9;
    font-size: 110px;
    box-shadow:
        0 6px 0 rgba(0, 0, 0, 0.15),
        inset 0 -8px 0 rgba(0, 0, 0, 0.06);
}
.cover h1 {
    margin: 8px 0 0;
    font-size: 54px;
    font-weight: 900;
    letter-spacing: 4px;
    text-shadow: 0 3px 0 rgba(0, 0, 0, 0.15);
}
.cover p {
    margin: 0;
    font-size: 26px;
    opacity: 0.9;
}
.cover-open {
    margin-top: 30px;
    padding: 12px 28px;
    border-radius: 999px;
    background: #fbf5e9;
    color: var(--red);
    font-size: 26px;
    font-weight: 900;
    animation: breathe 1.6s ease-in-out infinite;
}
@keyframes breathe {
    50% {
        transform: scale(1.06);
    }
}
.hud {
    position: fixed;
    left: 0;
    right: 0;
    top: max(10px, env(safe-area-inset-top));
    padding: 0 14px;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    pointer-events: none;
    z-index: 30;
}
.tabs {
    display: flex;
    gap: 8px;
    pointer-events: auto;
}
.tab {
    height: 42px;
    padding: 0 16px;
    border: 0;
    border-radius: 0 0 12px 12px;
    background: var(--paper) var(--grain);
    font-size: 17px;
    font-weight: 800;
    box-shadow:
        0 3px 0 var(--paper-edge),
        0 6px 14px rgba(70, 45, 20, 0.18);
    cursor: pointer;
}
.tab.home {
    background-color: #ffe7a6;
}
.tab.title {
    display: inline-flex;
    align-items: center;
    background-color: var(--red);
    color: #fff;
    cursor: default;
    box-shadow: 0 3px 0 #b8402f;
}
/* 点到纸片时助手说的话：书的下沿正中 */
.bubble {
    position: fixed;
    left: 50%;
    bottom: max(24px, env(safe-area-inset-bottom));
    translate: -50% 0;
    z-index: 25;
    width: max-content;
    max-width: 280px;
    padding: 12px 16px;
    border-radius: 16px 16px 16px 4px;
    background: #fffaf0 var(--grain);
    font-size: 17px;
    font-weight: 700;
    line-height: 1.5;
    box-shadow:
        0 3px 0 var(--paper-edge),
        0 8px 20px rgba(70, 45, 20, 0.2);
}
.bubble-enter-active,
.bubble-leave-active {
    transition:
        opacity 0.25s,
        transform 0.3s cubic-bezier(0.3, 1.5, 0.5, 1);
}
.bubble-enter-from,
.bubble-leave-to {
    opacity: 0;
    transform: translateY(10px) scale(0.9);
}
</style>
