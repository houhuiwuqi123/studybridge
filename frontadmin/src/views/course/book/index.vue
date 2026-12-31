<template>
    <div class="page">
        <div v-if="!family.currentId && !staff" class="card empty">请先在顶部选择一个孩子</div>
        <div v-else-if="!loading && !gradeBooks.length && !staff" class="card empty">课程库里还没有{{ family.current ? gradeLabel(family.current.grade) : '' }}的课本，请爸爸妈妈先在「课程库」里添加</div>

        <template v-else>
            <!-- 管理员不选孩子：按年级看平台课本（和孩子端看到的一样） -->
            <div v-if="staff" class="grade-bar card" role="tablist" aria-label="年级">
                <button v-for="g in staffGrades" :key="g" type="button" role="tab" class="grade-pill" :class="{ on: staffGrade === g }" :aria-selected="staffGrade === g" @click="pickGrade(g)">{{ gradeLabel(g) }}</button>
            </div>
            <div v-if="staff && !loading && !gradeBooks.length" class="card empty">课程库里还没有{{ gradeLabel(staffGrade) }}的平台课本</div>
            <!-- 书架：只放孩子这个年级的课本；放不下就左右滑，常用的排在左边 -->
            <div v-if="gradeBooks.length" class="shelf card">
                <div ref="shelfRef" class="shelf-books" role="list" aria-label="课本">
                    <button v-for="b in gradeBooks" :key="b.id" type="button" role="listitem" class="book" :class="{ on: bookId === b.id }" :style="{ '--c': subjectMeta(b.subject).color }" :aria-pressed="bookId === b.id" @click="pickBook(b.id)">
                        <span class="spine">
                            <small>{{ subjectMeta(b.subject).label }}</small>
                            <b>{{ b.grade }}</b>
                            <small>{{ TERMS[b.term] }}</small>
                        </span>
                        <span class="book-info">
                            <b>{{ b.title }}</b>
                            <span class="bar"><i :style="{ width: `${percent(b)}%` }" /></span>
                            <span v-if="!staff" class="muted">学完 {{ b.done }} / {{ b.point_count }}</span>
                            <span v-else class="muted">{{ b.unit_count }} 个单元</span>
                        </span>
                    </button>
                </div>
            </div>

            <n-spin :show="bookLoading">
                <div v-if="book" ref="readerRef" class="reader" :class="{ fs: fullscreen, 'fake-fs': fakeFs }">
                    <!-- 目录 -->
                    <nav class="toc card" :class="{ open: tocOpen }" aria-label="目录">
                        <button type="button" class="toc-toggle" @click="tocOpen = !tocOpen">📑 目录 {{ tocOpen ? '▴' : '▾' }}</button>
                        <div class="toc-title">目 录</div>
                        <div v-for="u in book.units" :key="u.id" class="toc-unit">
                            <button type="button" class="toc-unit-head" :class="{ on: sel?.type === 'unit' && sel.unitId === u.id }" @click="selectUnit(u.id)">
                                <span>{{ u.no || '★' }}</span>
                                <span class="toc-unit-title">{{ u.title }}</span>
                                <span class="dots" aria-hidden="true">
                                    <i v-for="p in u.points" :key="p.id" :class="`s${prog(p.id).status}`" />
                                </span>
                            </button>
                            <button v-for="l in u.lessons" :key="l.id" type="button" class="toc-lesson" :class="{ on: sel?.type === 'lesson' && sel.lessonId === l.id, sub: !l.no }" @click="selectLesson(u.id, l.id)">
                                <span class="toc-no">{{ l.no }}{{ l.optional ? '*' : '' }}</span>
                                <span class="toc-name">{{ l.title }}</span>
                                <span class="leader" aria-hidden="true" />
                                <span class="toc-page">{{ l.page ?? '' }}</span>
                            </button>
                        </div>
                        <div v-if="file" class="file-info">📄 已上传电子课本 · {{ file.page_count }} 页</div>
                        <button v-else-if="canEdit" type="button" class="upload-link" :disabled="uploading" @click="pickFile">{{ uploading ? '正在上传…' : '⬆️ 上传电子课本 PDF' }}</button>
                    </nav>

                    <!-- 课本页 -->
                    <article v-if="sel" class="paper" :class="book.subject">
                        <div class="paper-head">
                            <span>{{ curUnit?.no }} {{ curUnit?.title }}</span>
                            <span class="paper-head-right">
                                <span>{{ book.title }}</span>
                                <button type="button" class="fs-btn" :aria-label="fullscreen ? '退出全屏' : '全屏'" @click="toggleFullscreen">{{ fullscreen ? '退出全屏 ✕' : '⛶ 全屏' }}</button>
                            </span>
                        </div>

                        <!-- 课本原页 / 纸艺动画；没有纸艺动画的课：课本原页 / 讲一讲 / 作业 -->
                        <div class="view-switch" role="tablist" aria-label="显示方式">
                            <button v-for="v in shownViews" :key="v.key" type="button" role="tab" :aria-selected="view === v.key" :class="{ on: view === v.key }" @click="pickView(v.key)">{{ v.label }}</button>
                        </div>
                        <template v-if="view === 'pdf'">
                        <div v-if="file" class="pdf-wrap">
                            <div class="pdf-title">
                                <b>{{ curLesson ? [curLesson.no, curLesson.title].filter(Boolean).join(' ') : [curUnit?.no, curUnit?.title].filter(Boolean).join(' ') }}</b>
                                <span v-if="file.offset > 0 && printedPage > 0" class="muted small">课本第 {{ printedPage }} 页</span>
                                <span v-if="studyHidden && !hasPaper" class="muted small">{{ hiddenReason }}，还不能讲一讲、做作业</span>
                                <span v-if="!startPage" class="muted small">还不知道这一课在第几页{{ canEdit ? '，翻到后点「这一课从本页开始」' : '，可以自己翻一翻' }}</span>
                            </div>
                            <PdfBook v-model:page="pdfPage" :url="file.url">
                                <template v-if="canEdit" #tools>
                                    <n-button size="small" round :loading="docBusy" :disabled="!pageStarts.length || docWorking || (docState?.status === 'done' && !docMissing)" title="整本交给 AI 读懂、整理好（每一页只整理一次），老师才能按课本内容备课、出作业" @click="organizeAll()">✨ {{ docButtonText }}</n-button>
                                    <n-button size="small" round :type="markedHere ? 'primary' : 'default'" @click="markHere">📌 {{ markedHere ? '本课从这页开始' : '这一课从本页开始' }}</n-button>
                                    <n-dropdown trigger="click" :to="false" :options="fileMenu" @select="onFileMenu">
                                        <n-button size="small" round aria-label="电子课本设置">⚙️</n-button>
                                    </n-dropdown>
                                </template>
                            </PdfBook>
                            <div class="muted small">这是爸爸妈妈上传的电子课本，只在自己家里可见，仅供家庭学习使用</div>
                        </div>
                        <div v-else class="placeholder">
                            <span>📖 还没有这本书的电子课本</span>
                            <n-button v-if="canEdit" size="small" round type="primary" :loading="uploading" @click="pickFile">⬆️ 上传电子课本 PDF</n-button>
                            <span class="muted small">{{ canEdit ? '上传整本课本的 PDF 后，这里可以直接翻课本，老师也能按课本内容讲一讲、出作业（只在自己家里可见）' : '请爸爸妈妈上传电子课本，先听老师讲一讲吧' }}</span>
                        </div>
                        </template>

                        <!-- 作业 -->
                        <LessonPractice v-else-if="view === 'practice' && curUnit" :child-id="family.currentId" :unit-id="curUnit.id" :lesson-id="curLesson?.id ?? 0" :title="pageTitle" :text="lessonText" :has-file="!!file" :book-id="bookId" :from="talkTarget.from" :to="talkTarget.to" />

                        <!-- 纸艺动画：这一课有故事课（3D 纸艺）。孩子端直接翻开立体书；后台把孩子端的故事页嵌进来 -->
                        <template v-else-if="view === 'paper' && curUnit">
                            <div v-if="popCourse" class="pop-card">
                                <div class="pop-book" aria-hidden="true">🎬</div>
                                <div class="pop-text">
                                    <b>纸艺动画「{{ curLesson?.title || curUnit.title }}」</b>
                                    <span>纸片人物会动起来，一步一步讲；讲到关键的地方停下来，请你动手点一点、翻一翻、答一答；最后在书里做作业。</span>
                                </div>
                                <div class="pop-acts">
                                    <n-button type="primary" size="large" @click="openPopCourse">播放 ▶</n-button>
                                </div>
                            </div>
                            <div v-else-if="paperUrl" class="paper-frame">
                                <iframe :src="paperUrl" title="纸艺动画" allow="autoplay; fullscreen" allowfullscreen />
                                <a class="paper-open" :href="paperUrl" target="_blank" rel="noopener">新窗口打开 ↗</a>
                            </div>
                            <div v-else class="placeholder"><span class="muted">正在打开纸艺动画…</span></div>
                        </template>

                        <!-- 讲一讲：老师在白板上边讲边写 -->
                        <TalkPlayer v-else-if="curUnit && (family.currentId || staff)" :target="talkTarget" :title="pageTitle" :subject="book.subject" :can-edit="canEdit" :has-pdf="!!file" :homework="!isOral" @homework="view = 'practice'" @page="openPdfPage" />

                        <!-- 翻页 -->
                        <div class="turn">
                            <button type="button" class="turn-btn" :disabled="navIndex <= 0" @click="go(-1)">‹ 上一课</button>
                            <span class="muted">{{ curLesson?.page ? `— ${curLesson.page} —` : '' }}</span>
                            <button type="button" class="turn-btn" :disabled="navIndex >= nav.length - 1" @click="go(1)">下一课 ›</button>
                        </div>
                    </article>
                </div>
            </n-spin>
        </template>

        <input ref="fileRef" type="file" accept="application/pdf,.pdf" hidden @change="onFile" />
        <!-- 页码对齐 -->
        <n-modal v-model:show="offsetShow" :to="fullscreen && !fakeFs && readerRef ? readerRef : undefined" preset="card" title="页码对齐" style="width: 460px; max-width: calc(100vw - 24px)">
            <n-alert type="default" :show-icon="false" style="margin-bottom: 12px; font-size: 13px">电子课本前面有封面、目录，所以 PDF 的页数和课本上印的页码对不上。告诉我课本上印着“1”的那一页是 PDF 的第几页，目录里带页码的课就能自动翻到。</n-alert>
            <n-space align="center">
                <span>课本第 1 页在 PDF 的第</span>
                <n-input-number v-model:value="offsetPage" :min="1" :max="file?.page_count || 999" style="width: 110px" />
                <span>页</span>
                <n-button size="small" @click="offsetPage = pdfPage">用当前这页（{{ pdfPage }}）</n-button>
            </n-space>
            <template #footer>
                <n-space justify="end">
                    <n-button @click="offsetShow = false">取消</n-button>
                    <n-button type="primary" :loading="saving" @click="saveOffset">保存</n-button>
                </n-space>
            </template>
        </n-modal>

    </div>
</template>

<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useDialog, useMessage } from 'naive-ui';
import PdfBook from '@/components/course/PdfBook.vue';
import LessonPractice from '@/components/course/LessonPractice.vue';
import TalkPlayer from '@/components/course/talk/TalkPlayer.vue';
import {
    bookDetail,
    bookFile,
    childBooks,
    courseProgress,
    listBooks,
    storyList,
    storyPreview,
    type CourseStory,
    type TalkTarget,
    removeBookFile,
    saveBookFileSetting,
    importBook,
    importBookWithFile,
    hideBook,
    lessonContent,
    bookDoc,
    organizeBook,
    type DocState,
    type LessonContentStatus,
    type OrganizePage,
    type LessonContent,
    uploadBookFile,
    type BookFile,
    type CourseBookDetail,
    type CourseBookItem,
    type PointProgress,
} from '@/api/course';
import { pdfPageCount, pdfRangeParagraphs } from '@/utils/pdf';
import { fetchFile } from '@/utils/filestore';
import { contentText, structureContent } from '@/utils/structure';
import { parseImportFile, withBasicPoints, type ImportParsed } from '@/utils/courseImport';
import { useUserStore } from '@/store/user';
import { useCurrentChild } from '@/utils/child';
import { gradeLabel, subjectMeta } from '@/utils/study';
import { TERMS } from '@/utils/course';
import { kidUrl } from '@/components/course/story';

const route = useRoute();
const message = useMessage();
const dialog = useDialog();
const store = useUserStore();
const canEdit = computed(() => store.can('course:text:edit') && !store.isChild() && !!store.member);
const tocOpen = ref(window.innerWidth >= 900);

type Book = CourseBookItem & { done: number; planned: number };
const books = ref<Book[]>([]);
const bookId = ref(0);
const book = ref<CourseBookDetail | null>(null);
/** 孩子端提供：有图画书故事课 / 立体书脚本的课用立体书讲（书里自带作业）；后台里没有，照旧白板课。换书时 load 一次（这本书哪些课有故事课） */
const popCourse = inject<{
    load?: (bookId: number) => Promise<void>;
    /** book：这本书的年级、上下册（手写样课只给对应的那一册，2026-12-21） */
    has: (subject: string, title: string, unitTitle?: string, book?: { grade: number; term: number }) => boolean;
    /** 讲完 true、中途合上 false；打不开（故事取不到、演不了）抛错 */
    open: (subject: string, title: string, unitTitle?: string, book?: { grade: number; term: number }) => Promise<boolean>;
} | null>('sb-pop-course', null);
async function openPopCourse() {
    if (!popCourse || !book.value) return;
    // 立体书盖在整个页面上：开着全屏（全屏的只是阅读区）会看不见书，先退出来
    if (fullscreen.value) await toggleFullscreen();
    // 立体书课自带作业（在书里做完），合上书就回到这一课
    // 故事取不到、脚本演不了（open 抛错）：改看白板课（不然点了按钮没反应）
    try {
        await popCourse.open(book.value.subject, curLesson.value?.title ?? '', curUnit.value?.title, { grade: book.value.grade, term: book.value.term });
    } catch {
        // 打不开就把讲一讲、作业放回来
        message.warning('这一课的纸艺动画打不开，先听老师讲一讲吧');
        paperBroken.value = selKey.value;
        view.value = 'talk';
    }
}

/**
 * 管理员（不是家庭成员）不选孩子：按年级看平台课本，没有学习进度；只看不改（上传、整理电子课本在「课程库」里做）。
 * 孩子端的页面只在有孩子（体验账号也算）时才显示，所以那边 staff 一直是 false
 */
const staff = computed(() => !store.member);
const GRADE_KEY = 'studybridges_book_grade';
const staffGrade = ref(Number(localStorage.getItem(GRADE_KEY)) || 1);
const staffGrades = computed(() => [...new Set(books.value.map((b) => b.grade))].sort((a, b) => a - b));
const pickGrade = (g: number) => {
    staffGrade.value = g;
    try {
        localStorage.setItem(GRADE_KEY, String(g));
    } catch {
        /* 隐私模式下不记 */
    }
    void selectBook(gradeBooks.value[0]?.id ?? 0);
};
async function loadStaffBooks() {
    loading.value = true;
    try {
        const list = await listBooks();
        books.value = list.filter((b) => !b.owner_id && b.status === 1).map((b) => ({ ...b, done: 0, planned: 0 }));
        if (!staffGrades.value.includes(staffGrade.value)) staffGrade.value = staffGrades.value[0] ?? 1;
        await selectBook(gradeBooks.value[0]?.id ?? 0);
    } finally {
        loading.value = false;
    }
}
onMounted(async () => {
    await family.load().catch(() => undefined);
    if (staff.value) await loadStaffBooks();
});

/** 后台没有孩子端的立体书：这本书确认过的故事课（白板课不算），纸艺动画嵌孩子端的故事页 */
const adminStories = ref<CourseStory[]>([]);
async function loadAdminStories(id: number) {
    adminStories.value = [];
    if (popCourse || !id) return;
    const res = await storyList(id).catch(() => null);
    if (res && bookId.value === id) adminStories.value = res.list.filter((x) => x.status === 'done' && x.confirmed);
}
const adminStory = computed(() => {
    const t = curLesson.value?.title ?? '';
    const u = curUnit.value?.title ?? '';
    return adminStories.value.find((x) => x.lesson_title === t && x.unit_title === u) ?? null;
});
/** 纸艺动画打不开的那一课（selKey）：这一课改回讲一讲、作业 */
const paperBroken = ref('');
/** 这一课有没有纸艺动画 */
const hasPaper = computed(() => {
    if (!book.value || !curUnit.value || paperBroken.value === selKey.value) return false;
    if (popCourse) return popCourse.has(book.value.subject, curLesson.value?.title ?? '', curUnit.value.title, { grade: book.value.grade, term: book.value.term });
    return !!adminStory.value;
});
function pickView(k: View) {
    view.value = k;
    // 孩子端：点了纸艺动画直接翻开立体书
    if (k === 'paper' && popCourse) void openPopCourse();
}
const loading = ref(false);
const bookLoading = ref(false);
const progress = ref(new Map<number, PointProgress>());
/** 书架只放孩子这个年级的课本：用得多的排左边，一样多时这学期的在前 */
const nowTerm = new Date().getMonth() >= 7 || new Date().getMonth() === 0 ? 1 : 2;
const USE_KEY = 'studybridges_book_use_';
const useCount = ref<Record<number, number>>({});
const readUse = (childId: number) => {
    try {
        useCount.value = JSON.parse(localStorage.getItem(USE_KEY + childId) || '{}');
    } catch {
        useCount.value = {};
    }
};
const SUBJECT_ORDER = ['chinese', 'math', 'english'];
const subjectRank = (s: string) => (SUBJECT_ORDER.indexOf(s) + 1 || 9);
const gradeBooks = computed(() =>
    books.value
        .filter((b) => b.grade === (staff.value ? staffGrade.value : family.current?.grade))
        .sort((a, b) => (useCount.value[b.id] ?? 0) - (useCount.value[a.id] ?? 0) || Number(b.term === nowTerm) - Number(a.term === nowTerm) || subjectRank(a.subject) - subjectRank(b.subject)),
);
const shelfRef = ref<HTMLElement | null>(null);
/** 孩子点了哪本书：记一次（只存在这台设备上），排序跟着变 */
const pickBook = (id: number) => {
    const n = { ...useCount.value, [id]: (useCount.value[id] ?? 0) + 1 };
    useCount.value = n;
    try {
        localStorage.setItem(USE_KEY + family.currentId, JSON.stringify(n));
    } catch {
        /* 隐私模式下不记 */
    }
    selectBook(id);
    nextTick(() => shelfRef.value?.scrollTo({ left: 0, behavior: 'smooth' }));
};
const percent = (b: Book) => (b.point_count ? Math.round((b.done / b.point_count) * 100) : 0);
const prog = (id: number) => progress.value.get(id) ?? { point_id: id, status: 0 as const, task_id: 0, plan_date: '', score: null };

const { family } = useCurrentChild(async (childId) => {
    loading.value = true;
    try {
        books.value = await childBooks(childId);
        readUse(childId);
        const list = gradeBooks.value;
        const keep = list.find((b) => b.id === bookId.value);
        await selectBook(keep?.id ?? (list.find((b) => b.id === Number(route.query.book)) ?? list[0])?.id ?? 0);
    } finally {
        loading.value = false;
    }
});

const selectBook = async (id: number) => {
    bookId.value = id;
    void popCourse?.load?.(id);
    void loadAdminStories(id);
    if (!id) {
        book.value = null;
        return;
    }
    bookLoading.value = true;
    try {
        const [b, list, f] = await Promise.all([bookDetail(id), family.currentId ? courseProgress(family.currentId, id) : Promise.resolve([]), bookFile(id, family.currentId).catch(() => null)]);
        book.value = b;
        file.value = f;
        view.value = 'talk';
        progress.value = new Map(list.map((x) => [x.point_id, x]));
        // 默认翻到正在学的地方：第一个没学完的知识点所在的课
        const next = b.units.flatMap((u) => u.points).find((p) => prog(p.id).status !== 2);
        // 孩子端书屋的助手问“想学哪一个？”时用（web/src/helper/thoughts.ts 读；只存本机，后台用也无妨）
        try {
            const nl = b.units.flatMap((u) => u.lessons).find((l) => l.id === next?.lesson_id);
            if (nl) localStorage.setItem('sb-desk-next', JSON.stringify({ book: id, lesson: nl.title, started: list.some((x) => x.status !== 0), ts: Date.now() }));
        } catch {
            /* 隐私模式下不记 */
        }
        const u = b.units.find((x) => x.id === next?.unit_id) ?? b.units[0];
        if (next?.lesson_id) selectLesson(next.unit_id, next.lesson_id);
        else if (u?.lessons.length) selectLesson(u.id, u.lessons[0].id);
        else if (u) selectUnit(u.id);
    } finally {
        bookLoading.value = false;
    }
};

// ---------------------------------------------------------------- 当前页
type Sel = { type: 'unit'; unitId: number } | { type: 'lesson'; unitId: number; lessonId: number };
const sel = ref<Sel | null>(null);
const curUnit = computed(() => book.value?.units.find((u) => u.id === sel.value?.unitId) ?? null);
const curLesson = computed(() => {
    const s = sel.value;
    return s?.type === 'lesson' ? (curUnit.value?.lessons.find((l) => l.id === s.lessonId) ?? null) : null;
});

/** 翻页顺序：有课的单元按课翻，没有课的单元整单元算一页 */
const nav = computed<Sel[]>(() => (book.value?.units ?? []).flatMap((u): Sel[] => (u.lessons.length ? u.lessons.map((l) => ({ type: 'lesson', unitId: u.id, lessonId: l.id })) : [{ type: 'unit', unitId: u.id }])));
const navIndex = computed(() => {
    const s = sel.value;
    if (!s) return -1;
    return nav.value.findIndex((x) => x.unitId === s.unitId && (x.type === 'unit' ? s.type === 'unit' : s.type === 'lesson' && x.lessonId === s.lessonId));
});
const go = (d: number) => {
    const x = nav.value[navIndex.value + d];
    if (!x) return;
    if (x.type === 'unit') selectUnit(x.unitId);
    else selectLesson(x.unitId, x.lessonId);
    document.querySelector('.paper')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

const selectUnit = (unitId: number) => {
    sel.value = { type: 'unit', unitId };
    if (window.innerWidth < 900) tocOpen.value = false;
    nextTick(jumpToSel);
};
const selectLesson = (unitId: number, lessonId: number) => {
    sel.value = { type: 'lesson', unitId, lessonId };
    if (window.innerWidth < 900) tocOpen.value = false;
    nextTick(jumpToSel);
};
/** 点了目录：课本原页不在这一课的页上就跳过去（点的是已经选中的那一课也一样） */
const jumpToSel = () => {
    if (!file.value || !startPage.value || sameSel(sel.value, lessonAtPage(pdfPage.value))) return;
    pdfPage.value = Math.min(startPage.value, file.value.page_count || startPage.value);
};

// ---------------------------------------------------------------- 家庭上传的电子课本
const MAX_PDF = 300 * 1024 * 1024;
const file = ref<BookFile | null>(null);
type View = 'pdf' | 'paper' | 'talk' | 'practice';
const VIEWS: { key: View; label: string }[] = [
    { key: 'pdf', label: '📖 课本原页' },
    { key: 'paper', label: '🎬 纸艺动画' },
    { key: 'talk', label: '🎙️ 讲一讲' },
    { key: 'practice', label: '✏️ 作业' },
];
const view = ref<View>('talk');
const pdfPage = ref(1);
const selKey = computed(() => (sel.value ? (sel.value.type === 'lesson' ? `l${sel.value.lessonId}` : `u${sel.value.unitId}`) : ''));
/** 这一课在 PDF 的第几页：家长标记的优先，其次用课本页码 + 页码对齐；都没有为 0 */
const startPage = computed(() => {
    const f = file.value;
    if (!f || !selKey.value) return 0;
    const pg = curLesson.value?.page;
    return f.marks[selKey.value] || (pg ? pg + f.offset : 0);
});
const printedPage = computed(() => (file.value ? pdfPage.value - file.value.offset : 0));
const markedHere = computed(() => !!file.value && file.value.marks[selKey.value] === pdfPage.value);
// 换课（或换了对齐）时翻到这一课；不知道在哪页就停在原处
watch([selKey, startPage], () => {
    if (!startPage.value) return;
    if (sameSel(sel.value, lessonAtPage(pdfPage.value))) return;
    pdfPage.value = Math.min(startPage.value, file.value?.page_count || startPage.value);
});

const fileRef = ref<HTMLInputElement | null>(null);
const uploading = ref(false);
const pickFile = () => fileRef.value?.click();
const onFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f || !bookId.value) return;
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) return message.warning('请选择 PDF 文件');
    if (f.size > MAX_PDF) return message.warning('文件太大了（超过 300 MB）');
    uploading.value = true;
    try {
        const pages = await pdfPageCount(f).catch(() => 0);
        if (!pages) return message.error('这个文件打不开，请确认是完整的 PDF');
        file.value = await uploadBookFile({ book_id: bookId.value, child_id: family.currentId, page_count: pages, file: f });
        view.value = 'pdf';
        pdfPage.value = 1;
        await alignWithPdf(f, pages);
        // 目录对好了：自动交给 AI 整理（已经整理过的同一份文件直接可用，不会重复整理）
        void organizeAll(true);
    } finally {
        uploading.value = false;
    }
};

// ---------------------------------------------------------------- 电子课本的目录和这本书的目录对一对
const normTitle = (t: string) => t.toLowerCase().replace(/[\s’'.,!?，。！？:：、·《》“”（）()*＊]/g, '');
const sameTitle = (a: string, b: string) => {
    const x = normTitle(a);
    const y = normTitle(b);
    return !!x && !!y && (x === y || (x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x))));
};
/**
 * 上传电子课本以后：目录以电子课本为准（按它自己的书签或目录页，顺序也照它）
 *   电子课本的目录和这本书一模一样（标题、顺序都对得上）—— 只把每个单元 / 课在 PDF 里的页码记好
 *   不一样 —— 按电子课本重建目录：自己家的书直接替换；平台的书在自己家复制一本来替换（平台那本从自己家移除，别的家庭不受影响）
 *   读不出目录（扫描版）—— 保留原目录，请家长翻到某一课后标记起始页
 */
const alignWithPdf = async (f: File, pages: number, quiet = false) => {
    const b = book.value;
    const tip = quiet ? '' : `已上传，共 ${pages} 页。`;
    const parsed = await parseImportFile(f).catch(() => null);
    if (!b || !parsed?.units.length) {
        message.info(`${tip}没读到电子课本自己的目录，翻到某一课后点「这一课从本页开始」，以后点目录就能直接跳过去`);
        return;
    }
    const pdfItems = parsed.units.flatMap((u) => [{ title: u.title, pg: u.pdf_page }, ...u.lessons.map((l) => ({ title: l.title, pg: l.pdf_page }))]);
    const bookItems = b.units.flatMap((u) => [{ key: `u${u.id}`, title: u.title }, ...u.lessons.map((l) => ({ key: `l${l.id}`, title: l.title }))]);
    const same = pdfItems.length === bookItems.length && pdfItems.every((x, i) => sameTitle(x.title, bookItems[i].title));
    if (!same) return rebuildFromPdf(f, pages, parsed);
    const marks: Record<string, number> = {};
    bookItems.forEach((y, i) => {
        if (pdfItems[i].pg) marks[y.key] = pdfItems[i].pg!;
    });
    file.value = await saveBookFileSetting({ book_id: b.id, child_id: family.currentId, marks, ...(parsed.offset !== undefined ? { offset: parsed.offset } : {}) });
    const n = Object.keys(marks).length;
    message.success(n || parsed.offset !== undefined ? `${tip}目录和电子课本一致，已对好页码，点目录就能跳过去` : `${tip}目录和电子课本一致，但没算出页码，可以用「页码对齐」设置一次`);
};
/** 按电子课本的目录重建：自己家的书直接替换目录；平台的书复制成自己家的一本，放在书架上原来的位置 */
const rebuildFromPdf = async (f: File, pages: number, parsed: ImportParsed) => {
    const b = book.value;
    if (!b) return;
    const m = parsed.meta;
    const subject = m.subject || b.subject;
    const term = m.term || b.term;
    // 书架按孩子的年级显示：书留在这个孩子的书架上，名字照电子课本（比如给三年级的孩子用二年级的书复习）
    const title = `${subjectMeta(subject).label} ${gradeLabel(m.grade || b.grade)}${TERMS[term]}`;
    const data = {
        id: b.editable && b.owner_id ? b.id : undefined,
        book: { subject, grade: b.grade, term, edition: m.edition || b.edition, version: '按电子课本目录', title, cover: b.cover },
        units: withBasicPoints(parsed.units, subject),
    };
    // 新建一本（平台书复制成自己家的）：教材内容和电子课本一个请求一起存，失败就什么都不留
    const r = data.id ? await importBook(data) : await importBookWithFile(data, { child_id: family.currentId!, page_count: pages, file: f });
    if (r.id !== b.id) {
        await removeBookFile(b.id, family.currentId).catch(() => undefined);
        // 平台那本从自己家的书架上拿掉（课程库里可以恢复）
        if (!b.owner_id) await hideBook(b.id, true).catch(() => undefined);
    }
    file.value = await saveBookFileSetting({ book_id: r.id, child_id: family.currentId, marks: r.marks, ...(parsed.offset !== undefined ? { offset: parsed.offset } : {}) });
    books.value = await childBooks(family.currentId);
    await selectBook(r.id);
    view.value = 'pdf';
    const paged = Object.keys(r.marks).length || parsed.offset !== undefined;
    message.success(`目录已按电子课本《${title}》建好：${r.units} 个单元、${r.lessons} 课${paged ? '，点目录就能翻到那一页' : '；没算出页码，可以用「页码对齐」设置一次'}`);
};
/** 已经上传过的电子课本：重新读一遍它的目录，对齐页码（老文件用） */
const realign = async () => {
    const f = file.value;
    if (!f) return;
    uploading.value = true;
    try {
        const data = await fetchFile(f.url);
        await alignWithPdf(new File([data], f.name, { type: 'application/pdf' }), f.page_count, true);
        void organizeAll(true);
    } catch (e) {
        message.error((e as Error).message || '电子课本读取失败');
    } finally {
        uploading.value = false;
    }
};
const markHere = async () => {
    if (!file.value || !selKey.value) return;
    file.value = await saveBookFileSetting({ book_id: bookId.value, child_id: family.currentId, key: selKey.value, page: markedHere.value ? 0 : pdfPage.value });
    message.success(markedHere.value ? '已记住：这一课从这页开始' : '已取消标记');
};
/** 平台提供的电子课本：家长不能删（可以“更换文件”换成自己的一份），管理员可以删 */
const fileMenu = computed(() => [
    { label: '按电子课本重新对齐目录', key: 'realign' },
    { label: '页码对齐', key: 'offset' },
    { label: file.value?.platform ? '换成自己的文件' : '更换文件', key: 'replace' },
    ...(!file.value?.platform || store.isSuper ? [{ label: file.value?.platform ? '删除平台电子课本' : '删除电子课本', key: 'remove' }] : []),
]);
const offsetShow = ref(false);
const offsetPage = ref(1);
const onFileMenu = (key: string) => {
    if (key === 'replace') return pickFile();
    if (key === 'realign') return realign();
    if (key === 'offset') {
        offsetPage.value = (file.value?.offset ?? 0) + 1;
        offsetShow.value = true;
        return;
    }
    dialog.warning({
        title: '删除电子课本',
        content: file.value?.platform
            ? `「${file.value?.name}」是平台电子课本，所有家庭都在用。确定删除吗？各家庭标记过的页码也会一起删除。`
            : `确定删除「${file.value?.name}」吗？标记过的页码也会一起删除。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeBookFile(bookId.value, family.currentId);
            file.value = null;
        },
    });
};
const saveOffset = async () => {
    saving.value = true;
    try {
        file.value = await saveBookFileSetting({ book_id: bookId.value, child_id: family.currentId, offset: offsetPage.value - 1 });
        offsetShow.value = false;
        message.success('已对齐');
    } finally {
        saving.value = false;
    }
};

const saving = ref(false);
const pageTitle = computed(() => (curLesson.value ? [curLesson.value.no, curLesson.value.title].filter(Boolean).join(' ') : [curUnit.value?.no, curUnit.value?.title].filter(Boolean).join(' ')));

// ---------------------------------------------------------------- 讲一讲
/** 老师备课用哪一课：有电子课本的带上这一课的页码（后端用整理好的那几页） */
const talkTarget = computed<TalkTarget>(() => {
    const x = sel.value;
    const [from, to] = x && file.value && needsContent(x) ? paraRange.value : [0, 0];
    return { child_id: family.currentId!, book_id: bookId.value, unit_id: curUnit.value?.id ?? 0, lesson_id: curLesson.value?.id ?? 0, from, to };
});
/** 讲一讲里点了“看课本这一页” */
const openPdfPage = (page: number) => {
    view.value = 'pdf';
    nextTick(() => (pdfPage.value = page));
};

// ---------------------------------------------------------------- 课本原页和目录、讲一讲、作业同步
/** 每一课（没有课的单元整单元算一页）在 PDF 里从第几页开始；按页码排好 */
const pageStarts = computed(() => {
    const f = file.value;
    const b = book.value;
    if (!f || !b) return [];
    return nav.value
        .map((x) => {
            let pg = 0;
            if (x.type === 'lesson') {
                const l = b.units.find((u) => u.id === x.unitId)?.lessons.find((y) => y.id === x.lessonId);
                pg = f.marks[`l${x.lessonId}`] || (l?.page ? l.page + f.offset : 0);
            } else pg = f.marks[`u${x.unitId}`] || 0;
            return { x, pg };
        })
        .filter((e) => e.pg > 0)
        .sort((a, b2) => a.pg - b2.pg);
});
/** PDF 的某一页属于哪一课：最后一个开始页不晚于这一页的 */
const lessonAtPage = (pg: number) => [...pageStarts.value].reverse().find((e) => e.pg <= pg)?.x;
const sameSel = (a: Sel | null, b: Sel | undefined) => !!a && !!b && a.unitId === b.unitId && (a.type === 'lesson' ? b.type === 'lesson' && a.lessonId === b.lessonId : b.type === 'unit');
// 在课本原页上翻页、跳页：目录高亮、讲一讲、作业跟着换到这一页所在的课（不再反过来跳页）
watch(pdfPage, (pg) => {
    if (view.value !== 'pdf') return;
    // 这一课还不知道从哪页开始：多半是家长正在翻找它的起始页准备标记，先别把目录换走
    if (!startPage.value) return;
    const hit = lessonAtPage(pg);
    if (!hit || sameSel(sel.value, hit)) return;
    sel.value = hit;
});
// 目录高亮跟着走：当前这一课滚到目录可见的地方
watch(selKey, () => nextTick(() => document.querySelector('.toc .on')?.scrollIntoView({ block: 'nearest' })));

// ---------------------------------------------------------------- 全屏（平板上用）
const readerRef = ref<HTMLElement | null>(null);
const fullscreen = ref(false);
/** 浏览器不支持网页元素全屏（如 iPhone）时，用铺满窗口的方式代替 */
const fakeFs = ref(false);
const fsElement = () => document.fullscreenElement ?? (document as any).webkitFullscreenElement ?? null;
const toggleFullscreen = async () => {
    if (fullscreen.value) {
        if (fsElement()) await (document.exitFullscreen?.() ?? (document as any).webkitExitFullscreen?.())?.catch?.(() => undefined);
        fakeFs.value = false;
        fullscreen.value = false;
        return;
    }
    const el = readerRef.value as any;
    const req = el?.requestFullscreen ?? el?.webkitRequestFullscreen;
    if (req) {
        try {
            await req.call(el);
            fullscreen.value = true;
            return;
        } catch {
            /* 不允许就用铺满窗口 */
        }
    }
    fakeFs.value = true;
    fullscreen.value = true;
};
const onFsChange = () => {
    if (!fsElement() && !fakeFs.value) fullscreen.value = false;
};
const onFsKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && fakeFs.value) {
        fakeFs.value = false;
        fullscreen.value = false;
    }
};
document.addEventListener('fullscreenchange', onFsChange);
document.addEventListener('webkitfullscreenchange', onFsChange);
document.addEventListener('keydown', onFsKey);
onBeforeUnmount(() => {
    document.removeEventListener('fullscreenchange', onFsChange);
    document.removeEventListener('webkitfullscreenchange', onFsChange);
    document.removeEventListener('keydown', onFsKey);
    if (fsElement()) document.exitFullscreen?.().catch(() => undefined);
});

// ---------------------------------------------------------------- 课本内容：电子课本 AI 整理（每份文件每一页只整理一次）
// 整理好的内容存在后端：老师备课（讲一讲）、出作业都按它来；没整理好之前这一课只能看课本原页
const content = ref<LessonContent | null>(null);
const contentState = ref<LessonContentStatus | 'idle'>('idle');
/** 这一课课本内容的纯文字（作业出题用） */
const lessonText = computed(() => contentText(content.value));

/** 某一课（或没有课的单元）在 PDF 里从第几页到第几页：到下一个已知起始页的前一页为止 */
const rangeOf = (x: Sel): [number, number] => {
    const f = file.value;
    if (!f) return [0, 0];
    const start = pageStarts.value.find((e) => sameSel(e.x, x))?.pg ?? 0;
    if (!start) return [0, 0];
    const cap = x.type === 'unit' ? 12 : 6;
    const after = pageStarts.value.find((e) => e.pg > start)?.pg;
    const end = after ? after - 1 : start + 3;
    return [start, Math.min(end, start + cap - 1, f.page_count || end)];
};
const paraRange = computed<[number, number]>(() => (sel.value ? rangeOf(sel.value) : [0, 0]));
/** 这一课要不要从电子课本整理：课里存着原文的（古诗文）不用，其余都要（老师按课本内容备课） */
const needsContent = (x: Sel) => {
    const u = book.value?.units.find((y) => y.id === x.unitId);
    const l = x.type === 'lesson' ? u?.lessons.find((y) => y.id === x.lessonId) : undefined;
    return !l?.content;
};
const selOf = (x: Sel) => {
    const u = book.value?.units.find((y) => y.id === x.unitId);
    return { unit: u, lesson: x.type === 'lesson' ? u?.lessons.find((y) => y.id === x.lessonId) : undefined };
};

let loadSeq = 0;
/** 读这一课整理好的内容（只读，不会触发整理） */
const loadContent = async () => {
    const seq = ++loadSeq;
    const x = sel.value;
    const b = book.value;
    const [from, to] = paraRange.value;
    if (!x || !b || !file.value || !from || !needsContent(x)) {
        content.value = null;
        contentState.value = 'idle';
        return;
    }
    const st = await lessonContent({ child_id: family.currentId, book_id: b.id, from, to }).catch(() => null);
    if (seq !== loadSeq) return;
    contentState.value = st?.status ?? 'none';
    content.value = st?.status === 'done' ? st.content : null;
};
watch(() => [selKey.value, file.value?.url, paraRange.value[0], paraRange.value[1]], () => loadContent());

// 整份电子课本的整理状态
const docState = ref<DocState | null>(null);
const docBusy = ref(false);
const docProgress = ref('');
const loadDoc = async () => {
    if (!book.value || !file.value) {
        docState.value = null;
        return;
    }
    docState.value = await bookDoc({ child_id: family.currentId, book_id: book.value.id }).catch(() => null);
};
watch(() => [book.value?.id, file.value?.url], loadDoc, { immediate: true });
const docWorking = computed(() => docState.value?.status === 'organizing');
// 整理中：每 3 秒看一下进度，当前这一课整理好了就显示出来
let docTimer: number | undefined;
watch(
    docWorking,
    (w) => {
        window.clearInterval(docTimer);
        if (w)
            docTimer = window.setInterval(async () => {
                await loadDoc();
                if (contentState.value !== 'done') loadContent();
            }, 3000);
        else loadContent();
    },
    { immediate: true },
);
onBeforeUnmount(() => window.clearInterval(docTimer));

/** 要整理哪些页：每一页属于哪一课（按目录的起始页切开），去掉已经整理过、正在整理的 */
const pagesToOrganize = () => {
    const owner = new Map<number, Sel>();
    for (const x of nav.value) {
        if (!needsContent(x)) continue;
        const [from, to] = rangeOf(x);
        for (let p = from; from && p <= to; p++) if (!owner.has(p)) owner.set(p, x);
    }
    const known = docState.value?.pages ?? {};
    const todo = [...owner.keys()].filter((p) => !known[p] || known[p] === 'failed').sort((a, c) => a - c);
    return { owner, todo };
};
/** 整理过的书里还有没交过的页（以前口语交际、有配套课文的英语课不整理，现在老师备课也要用） */
const docMissing = computed(() => (file.value && docState.value?.status === 'done' ? pagesToOrganize().todo.length : 0));

/**
 * AI 整理全书：把还没整理过的页读出来（文字 + 按规则整理的一份）一次交给后端，后端排队交给大模型
 *   整理过的页不再读、不再交；同一份文件后端只整理一次。auto：上传 / 重新对齐后自动开始（没配模型时不提示）
 */
const organizeAll = async (auto = false) => {
    const f = file.value;
    const b = book.value;
    if (!f || !b || docBusy.value || !canEdit.value) return;
    await loadDoc();
    if (!docState.value?.model_ready) {
        if (!auto) message.warning('还没有配置大模型：请管理员在「AI 模型管理」里添加并填好 API Key，再来整理');
        return;
    }
    const { owner, todo } = pagesToOrganize();
    if (!todo.length) {
        if (!auto) message.info(owner.size ? '这本电子课本已经整理过了，不会重复整理' : '还不知道每一课在电子课本的第几页：先用「按电子课本重新对齐目录」或标记起始页');
        return;
    }
    docBusy.value = true;
    try {
        const pages: OrganizePage[] = [];
        for (const [i, p] of todo.entries()) {
            docProgress.value = `读取第 ${i + 1}/${todo.length} 页`;
            const { unit, lesson } = selOf(owner.get(p)!);
            const titles = [lesson?.title, unit?.title, lesson ? [lesson.no, lesson.title].join('') : ''].filter((t): t is string => !!t);
            const raw = await pdfRangeParagraphs(f.url, p, p, titles, { poem: lesson?.kind === 'poem', lines: /识字/.test(unit?.title ?? ''), subject: b.subject }).catch(() => ({ paras: [], notes: {} }));
            const hint = { subject: b.subject, lesson_kind: lesson?.kind ?? '', unit_title: unit?.title ?? '', title: lesson?.title ?? unit?.title ?? '' };
            pages.push({ page: p, raw, hint, rules: structureContent(raw, hint) });
        }
        docProgress.value = '交给 AI 整理…';
        let queued = 0;
        for (let i = 0; i < pages.length; i += 40) {
            const st = await organizeBook({ child_id: family.currentId, book_id: b.id, pages: pages.slice(i, i + 40) });
            queued += st.queued ?? 0;
            docState.value = st;
        }
        if (queued) message.success(`已交给 AI 整理 ${queued} 页：整理好的课老师就能讲一讲、出作业，不用一直开着这个页面`);
        else if (!auto) message.info('这些页已经整理过了，不会重复整理');
    } catch {
        // 错误提示由请求拦截器统一弹出
    } finally {
        docBusy.value = false;
        docProgress.value = '';
        loadDoc();
    }
};
const docButtonText = computed(() => {
    const d = docState.value;
    if (docBusy.value) return docProgress.value || '准备中…';
    if (d?.status === 'organizing') return `AI 整理中 ${d.done}/${d.total}`;
    if (d?.status === 'partial') return `重试没整理好的 ${d.failed} 页`;
    if (d?.status === 'done' && docMissing.value) return `整理新加的 ${docMissing.value} 页`;
    if (d?.status === 'done') return '已整理';
    return 'AI 整理全书';
});

/** 有电子课本的书：这一课整理好了才能讲一讲、做作业（课里存着原文的、没有电子课本的书不用等） */
const lessonReady = computed(() => {
    const x = sel.value;
    if (!file.value || !x || !needsContent(x)) return true;
    return contentState.value === 'done';
});

/** 目录页、封面、插图页、还没整理好的课：不能讲一讲、做作业，只看课本原页 */
const firstStart = computed(() => pageStarts.value[0]?.pg ?? 0);
/** 口语交际：讲一讲里练说话，没有作业 */
const isOral = computed(() => curLesson.value?.kind === 'oral');
const studyHidden = computed(() => {
    if (!file.value) return false;
    if (!lessonReady.value) return true;
    if (view.value === 'pdf' && firstStart.value && pdfPage.value < firstStart.value) return true;
    return !!content.value && content.value.pageType !== 'content';
});
const hiddenReason = computed(() => {
    if (file.value && !lessonReady.value) {
        const d = docState.value;
        if (sel.value && needsContent(sel.value) && !paraRange.value[0]) return '还不知道这一课在电子课本的第几页';
        if (contentState.value === 'working' || d?.status === 'organizing') return `AI 正在整理这本电子课本（${d?.done ?? 0}/${d?.total ?? 0} 页），整理好之前`;
        if (contentState.value === 'failed') return '这一课有几页没整理成功' + (canEdit.value ? '（点「重试没整理好的页」）' : '');
        return canEdit.value ? '这本电子课本还没整理（点「AI 整理全书」）' : '这本电子课本还没整理好（请爸爸妈妈点「AI 整理全书」）';
    }
    if (view.value === 'pdf' && firstStart.value && pdfPage.value < firstStart.value) return '这几页是封面、编写人员名单、前言和目录';
    return { toc: '这一页是目录', credits: '这一页是编写人员名单和出版说明', illustration: '这一页主要是插图', empty: '这一页没有文字', content: '' }[content.value?.pageType ?? 'content'];
});
/**
 * 有纸艺动画的课（2026-12-15）：只有课本原页和纸艺动画（纸艺动画里自己讲、自己带作业，不用再讲一讲、做作业），也不用等电子课本整理好；
 * 没有纸艺动画的课（白板课）：课本原页、讲一讲、作业
 */
const shownViews = computed(() =>
    VIEWS.filter((v) => (hasPaper.value ? v.key === 'pdf' || v.key === 'paper' : v.key !== 'paper' && (studyHidden.value ? v.key === 'pdf' : !(isOral.value && v.key === 'practice')))),
);
const paperUrl = ref('');
watch(
    () => [view.value, adminStory.value?.id] as const,
    async ([v, id]) => {
        if (v !== 'paper' || popCourse || !id) return;
        paperUrl.value = '';
        // 能编辑故事课的（管理员）带上预览令牌；家长用孩子端自己的账号取确认过的故事
        const tok = await storyPreview(id).then((r) => r.token).catch(() => '');
        if (view.value === 'paper' && adminStory.value?.id === id) paperUrl.value = kidUrl(`#/sample?story=${id}${tok ? `&t=${encodeURIComponent(tok)}` : ''}`);
    },
);
/**
 * 正在看的不在可选的里面就换一个：有纸艺动画的课默认看纸艺动画；没有的回到讲一讲；
 * 讲一讲、作业都不能看（电子课本还没整理好、目录页……）的看课本原页；口语交际没有作业
 */
watch(
    [shownViews, view],
    ([list, v]) => {
        if (list.some((x) => x.key === v)) return;
        view.value = list.some((x) => x.key === 'paper') ? 'paper' : list.some((x) => x.key === 'talk') ? 'talk' : 'pdf';
    },
    { immediate: true },
);
</script>

<style scoped>
.page {
    display: grid;
    gap: 16px;
}
.card {
    background: var(--sb-surface);
    border: 1px solid var(--sb-border);
    border-radius: var(--sb-radius-lg);
    padding: 16px 18px;
}
.empty {
    text-align: center;
    color: var(--sb-text-3);
}
.small {
    font-size: 12px;
}
.nowrap {
    white-space: nowrap;
}
/* 管理员按年级看 */
.grade-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 14px;
}
.grade-pill {
    padding: 6px 14px;
    border-radius: 999px;
    border: 1px solid var(--sb-border-strong);
    background: var(--sb-surface);
    color: var(--sb-text-2);
    font-size: 14px;
    cursor: pointer;
}
.grade-pill.on {
    background: var(--sb-primary);
    border-color: var(--sb-primary);
    color: #fff;
    font-weight: 600;
}
/* 纸艺动画（后台嵌孩子端的故事页） */
.paper-frame {
    position: relative;
    margin: 12px 0;
}
.paper-frame iframe {
    display: block;
    width: 100%;
    aspect-ratio: 16 / 10;
    max-height: calc(100vh - 220px);
    border: 0;
    border-radius: 14px;
    background: #efe6d2;
}
.paper-open {
    display: inline-block;
    margin-top: 6px;
    font-size: 13px;
    color: var(--sb-text-3);
}
/* 书架 */
.shelf {
    display: flex;
    align-items: center;
    gap: 12px 16px;
    flex-wrap: wrap;
    padding: 12px 14px;
}
.shelf-books {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    flex: 1 1 auto;
    min-width: 0;
}
.book {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 12px 6px 6px;
    border-radius: 12px;
    border: 2px solid transparent;
    background: var(--sb-fill-2);
    color: var(--sb-text);
    cursor: pointer;
    text-align: left;
    min-width: 0;
}
.book.on {
    border-color: var(--c);
    background: var(--sb-surface);
}
.book:hover {
    border-color: var(--sb-primary-border);
}
.book:focus-visible {
    outline: 2px solid var(--c);
}
.spine {
    width: 34px;
    height: 44px;
    border-radius: 4px 6px 6px 4px;
    background: var(--c);
    color: #fff;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1.1;
    box-shadow: inset 4px 0 0 rgba(0, 0, 0, 0.12);
    flex: none;
}
.spine b {
    font-size: 16px;
}
.spine small {
    font-size: 9px;
}
.book-info {
    display: grid;
    gap: 3px;
    min-width: 0;
}
.book-info b {
    font-size: 14px;
    white-space: nowrap;
}
.book-info .muted {
    font-size: 12px;
}
.bar {
    display: block;
    width: 110px;
    height: 5px;
    border-radius: 3px;
    background: var(--sb-border-strong);
    overflow: hidden;
}
.bar i {
    display: block;
    height: 100%;
    background: var(--c);
}
/* 阅读区 */
.reader {
    display: grid;
    grid-template-columns: 260px minmax(0, 1fr);
    gap: 16px;
    align-items: start;
}
.toc {
    position: sticky;
    top: 0;
    max-height: calc(100vh - 110px);
    overflow-y: auto;
    padding: 14px 10px;
}
.toc-toggle {
    display: none;
}
.toc-title {
    text-align: center;
    letter-spacing: 12px;
    font-weight: 600;
    margin-bottom: 8px;
    font-family: 'KaiTi', 'STKaiti', '楷体', serif;
    font-size: 18px;
}
.toc-unit + .toc-unit {
    margin-top: 6px;
}
.toc-unit-head,
.toc-lesson {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    border: none;
    background: none;
    border-radius: 8px;
    cursor: pointer;
    font: inherit;
    color: inherit;
    text-align: left;
}
.toc-unit-head {
    padding: 6px 8px;
    font-weight: 600;
    font-size: 14px;
    flex-wrap: wrap;
}
.toc-unit-title {
    flex: 1;
}
.dots {
    display: flex;
    gap: 2px;
    flex-basis: 100%;
    flex-wrap: wrap;
}
.dots i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--sb-border-strong);
}
.dots i.s1 {
    background: #fab005;
}
.dots i.s2 {
    background: var(--sb-accent);
}
.toc-lesson {
    padding: 4px 8px 4px 14px;
    font-size: 13px;
    color: var(--sb-text-2);
}
.toc-lesson.sub {
    color: var(--sb-text-3);
}
.toc-unit-head:hover,
.toc-lesson:hover {
    background: var(--sb-fill-2);
}
.toc-unit-head.on,
.toc-lesson.on {
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
}
.toc-unit-head:focus-visible,
.toc-lesson:focus-visible {
    outline: 2px solid var(--sb-primary-border);
}
.toc-no {
    min-width: 18px;
    color: var(--sb-text-3);
    font-variant-numeric: tabular-nums;
}
.toc-name {
    flex-shrink: 1;
    min-width: 0;
}
.leader {
    flex: 1;
    min-width: 12px;
    border-bottom: 1px dotted var(--sb-border-strong);
    margin: 0 2px 4px;
}
.toc-page {
    color: var(--sb-text-3);
    min-width: 14px;
    text-align: right;
}
/* 课本页 */
.paper {
    background: var(--sb-paper);
    border: 1px solid var(--sb-border);
    border-radius: 6px 16px 16px 6px;
    box-shadow:
        inset 10px 0 18px -14px rgba(0, 0, 0, 0.25),
        0 4px 16px rgba(0, 0, 0, 0.05);
    padding: 22px 40px 26px;
    min-height: 520px;
    font-family: 'KaiTi', 'STKaiti', '楷体', serif;
    color: var(--sb-text);
}
.paper.english,
.paper.math {
    font-family: inherit;
}
.paper-head {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    color: var(--sb-text-3);
    border-bottom: 1px solid var(--sb-border);
    padding-bottom: 8px;
    font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.placeholder {
    margin: 36px auto 10px;
    max-width: 460px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    text-align: center;
    border: 2px dashed var(--sb-border-strong);
    border-radius: 16px;
    padding: 24px 18px;
    font-size: 18px;
}
.ph-btns {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
}
.turn {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 26px;
    font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.turn-btn {
    border: 1px solid var(--sb-border);
    background: var(--sb-surface);
    border-radius: 16px;
    padding: 6px 16px;
    cursor: pointer;
    font: inherit;
    color: var(--sb-text-2);
}
.turn-btn:disabled {
    opacity: 0.4;
    cursor: default;
}
.turn-btn:focus-visible {
    outline: 2px solid var(--sb-primary-border);
}
@media (max-width: 900px) {
    .reader {
        grid-template-columns: 1fr;
    }
    .toc {
        position: static;
        max-height: none;
    }
    .toc-toggle {
        display: block;
        width: 100%;
        border: none;
        background: none;
        font: inherit;
        font-weight: 600;
        text-align: left;
        cursor: pointer;
        padding: 2px 6px;
    }
    .toc:not(.open) > :not(.toc-toggle) {
        display: none;
    }
    .toc-title {
        margin-top: 8px;
    }
    .paper {
        padding: 16px 18px 20px;
        min-height: 0;
    }
    .lesson-title {
        font-size: 24px;
    }
    .poem-line,
    .poem-title {
        font-size: 20px;
    }
    .prose {
        font-size: 19px;
    }
}
@media (prefers-reduced-motion: reduce) {
    .book {
        transition: none;
    }
    .book:hover {
        transform: none;
    }
}
/* 家庭上传的电子课本 */
.file-info,
.upload-link {
    display: block;
    width: 100%;
    margin-top: 8px;
    padding: 6px 8px;
    border-radius: 8px;
    font-size: 12px;
    text-align: center;
    color: var(--sb-text-2);
    background: var(--sb-fill-2);
}
.upload-link {
    border: 1px dashed var(--sb-primary-border);
    background: none;
    color: var(--sb-primary-strong);
    cursor: pointer;
    font: inherit;
    font-size: 12px;
}
.upload-link:disabled {
    opacity: 0.6;
    cursor: default;
}
.view-switch {
    display: inline-flex;
    gap: 4px;
    padding: 3px;
    border-radius: 999px;
    background: var(--sb-fill);
    margin-bottom: 12px;
}
.view-switch button {
    border: none;
    background: none;
    color: var(--sb-text-2);
    border-radius: 999px;
    padding: 5px 14px;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
}
.view-switch button.on {
    background: var(--sb-surface);
    color: var(--sb-primary-strong);
    font-weight: 600;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
}
.view-switch button:focus-visible {
    outline: 2px solid var(--sb-primary);
}
.view-switch,
.pdf-wrap {
    font-family: var(--sb-font, system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif);
}
.pdf-wrap {
    display: grid;
    gap: 10px;
    min-width: 0;
}
.pdf-title {
    display: flex;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
}
.pdf-title b {
    font-size: 18px;
}
/* ================================================================ 书架：一行，放不下左右滑 */
.shelf {
    padding: 10px 12px;
}
.shelf-books {
    display: flex;
    flex-wrap: nowrap;
    gap: 10px;
    overflow-x: auto;
    scroll-snap-type: x proximity;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: thin;
    padding-bottom: 2px;
}
.shelf-books .book {
    flex: none;
    scroll-snap-align: start;
}

/* ================================================================ 全屏 */
.paper-head-right {
    display: inline-flex;
    align-items: center;
    gap: 12px;
}
.fs-btn {
    border: 1px solid var(--sb-border-strong);
    background: var(--sb-surface);
    color: var(--sb-text-2);
    border-radius: 999px;
    padding: 2px 10px;
    font: inherit;
    font-size: 12px;
    cursor: pointer;
}
.fs-btn:hover {
    border-color: var(--sb-primary);
    color: var(--sb-primary-strong);
}
.reader:fullscreen,
.reader.fake-fs {
    background: var(--sb-bg);
    padding: 12px;
    overflow: auto;
}
.reader:-webkit-full-screen {
    background: var(--sb-bg);
    padding: 12px;
    overflow: auto;
}
.reader.fake-fs {
    position: fixed;
    inset: 0;
    z-index: 3000;
}
.reader.fs .toc {
    max-height: calc(100vh - 24px);
}
.reader.fs .paper {
    min-height: calc(100vh - 24px);
}
/* 讲一讲：白板用黑体做界面字，全屏时铺满 */
.paper .talk {
    margin-top: 12px;
    font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.reader.fs .talk {
    height: calc(100vh - 150px);
}

.pop-card {
    display: flex;
    align-items: center;
    gap: 18px;
    margin: 12px 0;
    padding: 22px 24px;
    border-radius: 16px;
    background: var(--sb-primary-soft);
    box-shadow: inset 0 0 0 1px var(--sb-primary-border);
}
.pop-book {
    font-size: 54px;
}
.pop-text {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.pop-text b {
    font-size: 18px;
}
.pop-text span {
    font-size: 14px;
    color: var(--sb-text-2);
    line-height: 1.6;
}
.pop-acts {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
}
</style>
