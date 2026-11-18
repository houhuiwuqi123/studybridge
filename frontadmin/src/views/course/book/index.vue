<template>
    <div class="page">
        <div v-if="!family.currentId" class="card empty">请先在顶部选择一个孩子</div>
        <div v-else-if="!loading && !gradeBooks.length" class="card empty">课程库里还没有{{ family.current ? gradeLabel(family.current.grade) : '' }}的课本，请爸爸妈妈先在「课程库」里添加</div>

        <template v-else>
            <!-- 书架：只放孩子这个年级的课本；放不下就左右滑，常用的排在左边 -->
            <div class="shelf card">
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
                            <span class="muted">学完 {{ b.done }} / {{ b.point_count }}</span>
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

                        <!-- 课本原页 / 学习页 / 练习页 -->
                        <div class="view-switch" role="tablist" aria-label="显示方式">
                            <button v-for="v in shownViews" :key="v.key" type="button" role="tab" :aria-selected="view === v.key" :class="{ on: view === v.key }" @click="view = v.key">{{ v.label }}</button>
                        </div>
                        <template v-if="view === 'pdf'">
                        <div v-if="file" class="pdf-wrap">
                            <div class="pdf-title">
                                <b>{{ curLesson ? [curLesson.no, curLesson.title].filter(Boolean).join(' ') : [curUnit?.no, curUnit?.title].filter(Boolean).join(' ') }}</b>
                                <span v-if="file.offset > 0 && printedPage > 0" class="muted small">课本第 {{ printedPage }} 页</span>
                                <span v-if="studyHidden" class="muted small">{{ hiddenReason }}，没有学习页和练习页</span>
                                <span v-if="!startPage" class="muted small">还不知道这一课在第几页{{ canEdit ? '，翻到后点「这一课从本页开始」' : '，可以自己翻一翻' }}</span>
                            </div>
                            <PdfBook v-model:page="pdfPage" :url="file.url">
                                <template v-if="canEdit" #tools>
                                    <n-button size="small" round :loading="docBusy" :disabled="!pageStarts.length || docWorking || docState?.status === 'done'" title="整本交给 AI 整理成学习页：每一页只整理一次，整理好的存下来，以后直接显示" @click="organizeAll()">✨ {{ docButtonText }}</n-button>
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
                            <span class="muted small">{{ canEdit ? '上传整本课本的 PDF 后，这里可以直接翻课本，学习页也会显示课文、练习页能按课文出题（只在自己家里可见）' : '请爸爸妈妈上传电子课本，先看看学习页和练习页吧' }}</span>
                        </div>
                        </template>

                        <!-- 练习页 -->
                        <LessonPractice v-else-if="view === 'practice' && curUnit" :child-id="family.currentId" :unit-id="curUnit.id" :lesson-id="curLesson?.id ?? 0" :title="pageTitle" :text="lessonText" :has-file="!!file" />

                        <!-- 学习页：只放标题、作者和正文；注释、知识总结、注意事项、知识关联挂在正文的词句上，点一下从右边滑出 -->
                        <div v-else class="study">
                            <!-- 单元页 -->
                            <template v-if="sel.type === 'unit' && curUnit">
                                <div class="unit-no">{{ curUnit.no || '综合与实践' }}</div>
                                <AnnoText id="blk-title" tag="h1" class="unit-title" :segs="doc.title" :active="activeSeg('title')" @pick="(i: number, ids: string[]) => pick('title', i, ids)" />
                            </template>
                            <!-- 课 -->
                            <template v-else-if="curLesson">
                                <h1 id="blk-title" class="lesson-title">
                                    <span v-if="curLesson.no" class="lesson-no">{{ curLesson.no }}</span>
                                    <AnnoText tag="span" :segs="doc.title" :active="activeSeg('title')" @pick="(i: number, ids: string[]) => pick('title', i, ids)" />
                                </h1>
                                <div v-if="curLesson.author && !poemBlocks.some((b) => b.title)" class="author">{{ curLesson.author }}</div>
                            </template>

                            <!-- 正文 -->
                            <div v-if="doc.blocks.length" class="body" :class="`body-${doc.kind}`">
                                <template v-for="b in doc.blocks" :key="b.key">
                                    <div v-if="b.kind === 'en-title'" :class="b.cls">{{ b.text }}</div>
                                    <section v-else-if="b.kind === 'en'" :id="`blk-${b.key}`" class="en-sentence">
                                        <span class="s-no">{{ String(b.no ?? 0).padStart(2, '0') }}</span>
                                        <p class="en-line">
                                            <b v-if="b.speaker" class="speaker">{{ b.speaker }}:</b>
                                            <AnnoText tag="span" :segs="b.segs" :active="activeSeg(b.key)" @pick="(i: number, ids: string[]) => pick(b.key, i, ids)" />
                                        </p>
                                        <button type="button" class="s-say" :aria-label="`听：${b.text}`" @click="sayEn(b.text)">🔊</button>
                                    </section>
                                    <div v-else-if="b.kind === 'math'" :id="`blk-${b.key}`" :class="b.cls">
                                        <span v-if="b.mathNo" class="m-no">{{ b.cls.includes('sub') ? `（${b.mathNo}）` : b.mathNo }}</span>
                                        <MathText :text="b.text" />
                                    </div>
                                    <AnnoText v-else :id="`blk-${b.key}`" :tag="b.tag" :class="b.cls" :segs="b.segs" :active="activeSeg(b.key)" @pick="(i: number, ids: string[]) => pick(b.key, i, ids)" />
                                </template>
                            </div>
                            <div v-else-if="enLoading" class="placeholder"><n-spin size="small" /></div>
                            <!-- 单元页没有读出正文时，列出这个单元的课 -->
                            <ul v-else-if="sel.type === 'unit' && curUnit?.lessons.length" class="unit-lessons">
                                <li v-for="l in curUnit.lessons" :key="l.id">
                                    <button type="button" @click="selectLesson(curUnit.id, l.id)">
                                        <span class="toc-no">{{ l.no }}{{ l.optional ? '*' : '' }}</span>
                                        {{ l.title }}
                                    </button>
                                </li>
                            </ul>
                            <div v-else class="placeholder">
                                <span>📖 {{ file ? (startPage ? '这几页读不出文字（可能是扫描版），请切到「课本原页」看' : '还不知道这一页在电子课本的第几页') : '正文在课本里' }}</span>
                                <span v-if="file && !startPage" class="muted small">{{ canEdit ? '到「课本原页」翻到这里，点「这一课从本页开始」，以后这里就会显示正文' : '请爸爸妈妈在「课本原页」里标一下从哪页开始' }}</span>
                                <n-button v-if="canEdit && !file" size="small" round type="primary" :loading="uploading" @click="pickFile">⬆️ 上传电子课本 PDF</n-button>
                            </div>

                            <!-- 批注：从右边滑出 -->
                            <transition name="side">
                                <aside v-if="card" class="anno-side" aria-label="批注">
                                    <AnnoCard v-bind="card" :english="book.subject === 'english'" @close="active = null" @say="sayItem" @read="readActive" @link="goLink" />
                                </aside>
                            </transition>
                        </div>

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
import { computed, h, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDialog, useMessage } from 'naive-ui';
import PdfBook from '@/components/course/PdfBook.vue';
import LessonPractice from '@/components/course/LessonPractice.vue';
import AnnoText from '@/components/course/AnnoText.vue';
import AnnoCard from '@/components/course/AnnoCard.vue';
import { noteHead, segmentText, type Anchor, type Seg } from '@/utils/annotate';
import {
    bookDetail,
    bookFile,
    childBooks,
    courseProgress,
    lessonGuide,
    type LessonGuide,
    type PointLink,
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
    type CoursePoint,
    type PointProgress,
} from '@/api/course';
import { pdfPageCount, pdfRangeParagraphs } from '@/utils/pdf';
import { fetchFile } from '@/utils/filestore';
import { contentText, structureContent } from '@/utils/structure';
import MathText from '@/components/course/MathText.vue';
import { parseImportFile, withBasicPoints, type ImportParsed } from '@/utils/courseImport';
import { listTexts, textDetail, type EnText, type EnTextItem } from '@/api/english';
import { useUserStore } from '@/store/user';
import { useCurrentChild } from '@/utils/child';
import { gradeLabel, md, starsOf, subjectMeta, ymd } from '@/utils/study';
import { POINT_KINDS, POINT_STATUS, TERMS } from '@/utils/course';
import { speak } from '@/utils/speech';

const route = useRoute();
const router = useRouter();
const message = useMessage();
const dialog = useDialog();
const store = useUserStore();
const today = ymd();
const canEdit = computed(() => store.can('course:text:edit') && !store.isChild());
const tocOpen = ref(window.innerWidth >= 900);

type Book = CourseBookItem & { done: number; planned: number };
const books = ref<Book[]>([]);
const bookId = ref(0);
const book = ref<CourseBookDetail | null>(null);
const loading = ref(false);
const bookLoading = ref(false);
const progress = ref(new Map<number, PointProgress>());
const enTexts = ref<{ id: number; texts: EnTextItem[] }[]>([]);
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
        .filter((b) => b.grade === family.current?.grade)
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
    if (!id) {
        book.value = null;
        return;
    }
    bookLoading.value = true;
    try {
        const [b, list, f] = await Promise.all([bookDetail(id), courseProgress(family.currentId, id), bookFile(id, family.currentId).catch(() => null)]);
        book.value = b;
        file.value = f;
        view.value = 'study';
        progress.value = new Map(list.map((x) => [x.point_id, x]));
        enTexts.value = b.subject === 'english' ? ((await listTexts(family.currentId).catch(() => null))?.units ?? []) : [];
        // 默认翻到正在学的地方：第一个没学完的知识点所在的课
        const next = b.units.flatMap((u) => u.points).find((p) => prog(p.id).status !== 2);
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
const isText = computed(() => curLesson.value?.kind === 'text');
const pagePoints = computed(() => {
    const u = curUnit.value;
    if (!u) return [];
    if (sel.value?.type === 'unit') return u.lessons.length ? u.points.filter((p) => !p.lesson_id) : u.points;
    return u.points.filter((p) => p.lesson_id === curLesson.value?.id);
});
const unitTexts = computed(() => enTexts.value.find((u) => u.id === curUnit.value?.id)?.texts ?? []);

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
const VIEWS: { key: 'pdf' | 'study' | 'practice'; label: string }[] = [
    { key: 'pdf', label: '📖 课本原页' },
    { key: 'study', label: '📝 学习页' },
    { key: 'practice', label: '✏️ 练习页' },
];
const view = ref<'pdf' | 'study' | 'practice'>('study');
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

// ---------------------------------------------------------------- 古诗文排版
/** 原文格式：多首诗用空行分开，每首“题目 / 作者 / 正文”三行；只有一段的是文言或散文 */
const poemBlocks = computed(() =>
    (curLesson.value?.content ?? '')
        .split(/\n\s*\n/)
        .map((block) =>
            block
                .split('\n')
                .map((x) => x.trim())
                .filter(Boolean),
        )
        .filter((ls) => ls.length)
        .map((ls) => (ls.length >= 3 ? { title: ls[0], author: ls[1], lines: ls.slice(2).join('').match(/[^。！？]+[。！？]?/g) ?? [] } : { title: '', author: '', lines: ls })),
);
const saving = ref(false);
const say = (text: string) => speak(text, { rate: 0.8 });
const sayEn = (text: string) => speak(text, { lang: 'en-US', rate: 0.85 });
const pageTitle = computed(() => (curLesson.value ? [curLesson.value.no, curLesson.value.title].filter(Boolean).join(' ') : [curUnit.value?.no, curUnit.value?.title].filter(Boolean).join(' ')));

// ---------------------------------------------------------------- 学习页：注意事项（接大模型后按课本内容生成）
const tips = ref<string[]>([]);
const guide = ref<LessonGuide | null>(null);
const guideOf = (pointId: number) => guide.value?.points.find((x) => x.point_id === pointId);
watch(selKey, async (k) => {
    tips.value = [];
    guide.value = null;
    if (!k || !curUnit.value || !family.currentId) return;
    const r = await lessonGuide({ child_id: family.currentId, unit_id: curUnit.value.id, lesson_id: curLesson.value?.id ?? 0 }).catch(() => null);
    if (k !== selKey.value || !r) return;
    tips.value = r.tips;
    guide.value = r;
});
/** 知识关联：跳到那一课，并展开那个知识点的批注 */
const goLink = (l: PointLink) => {
    const target: Sel = l.lesson_id ? { type: 'lesson', unitId: l.unit_id, lessonId: l.lesson_id } : { type: 'unit', unitId: l.unit_id };
    if (sameSel(sel.value, target)) return openPointAnno(l.point_id);
    if (l.lesson_id) selectLesson(l.unit_id, l.lesson_id);
    else selectUnit(l.unit_id);
    view.value = 'study';
    // 等新一课的知识点加载出来再展开
    const stop = watch(guide, (g) => {
        if (!g) return;
        stop();
        nextTick(() => {
            openPointAnno(l.point_id);
            nextTick(() => document.getElementById(`blk-${active.value?.block}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
        });
    });
    document.querySelector('.paper')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

// ---------------------------------------------------------------- 课本原页和目录、学习页、练习页同步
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
// 在课本原页上翻页、跳页：目录高亮、学习页、练习页跟着换到这一页所在的课（不再反过来跳页）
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
    if (e.key === 'Escape' && active.value) {
        active.value = null;
        return;
    }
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

// ---------------------------------------------------------------- 学习页：正文 + 下划线批注
interface Block {
    key: string;
    /** goal 单元要点 / para 课文段落 / poem-title / poem-author / poem-line / prose / say 朗读按钮 / en-title / en */
    kind: string;
    tag: string;
    cls: string;
    text: string;
    segs: Seg[];
    speaker?: string;
    zh?: string;
    textId?: number;
    /** 英语句子的序号（同英语精读） */
    no?: number;
    /** 数学题号 */
    mathNo?: string;
}
/** 知识点要在正文里找的词：条目里的字词、单词、句子（算式不在正文里，不找） */
const termsOf = (p: CoursePoint) => [
    // “背诵《望天门山》”这类：书名号里的诗题 / 课题，挂到正文里对应的标题上
    ...[...p.title.matchAll(/《([^》]+)》/g)].map((m) => m[1]),
    ...p.items
        .map((x) => x.split('|')[0].trim())
        .filter((x) => x && !x.includes('='))
        .slice(0, 8),
];
const doc = computed(() => {
    // 英语“句型”知识点没写条目时：这一页正文里的问句就是要学的句型
    const sentences = (content.value?.blocks ?? []).filter((x) => x.t === 'sentence').map((x) => (x as { text: string }).text);
    const questions = [...new Set(sentences.filter((x) => /\?$/.test(x) && x.length >= 8 && x.length <= 60))].slice(0, 4);
    const anchors: Anchor[] = pagePoints.value.flatMap((p) => (p.kind === 'sentence' && !termsOf(p).length ? questions : termsOf(p)).map((term) => ({ id: `p${p.id}`, term })));
    // 正文里没找到 ①② 标记的注释（标记有时排在拼音行上读不出来）：按注释开头的词，挂到正文里第一次出现的地方
    const allText = lessonText.value + JSON.stringify(content.value?.blocks ?? []);
    for (const [mark, note] of Object.entries(lessonNotes.value)) if (!allText.includes(mark)) anchors.unshift({ id: `n${mark}`, term: noteHead(note) });
    const used = new Set<string>();
    const raw: Omit<Block, 'segs'>[] = [];
    const add = (key: string, kind: string, text: string, tag = 'p', cls = kind, extra: Partial<Block> = {}) => raw.push({ key, kind, tag, cls, text, ...extra });
    let kind = 'none';
    const english = book.value?.subject === 'english';
    if (curLesson.value?.content) {
        kind = 'poem';
        poemBlocks.value.forEach((b, i) => {
            if (b.title) {
                add(`pt${i}`, 'poem-title', b.title, 'div');
                if (b.author) add(`pa${i}`, 'poem-author', b.author, 'div');
                b.lines.forEach((l, j) => add(`pl${i}-${j}`, 'poem-line', l, 'div'));
            } else add(`pr${i}`, 'prose', b.lines.join(''));
        });
    } else if (english && curLesson.value && enDetails.value.length) {
        kind = 'en';
        enDetails.value.forEach((t) => {
            add(`et${t.id}`, 'en-title', t.title, 'div', 'en-head', { textId: t.id });
            t.sentences.forEach((x, k) => add(`e${t.id}-${k}`, 'en', x.en, 'span', 'en', { speaker: x.speaker, zh: x.zh, no: k + 1 }));
        });
    } else if (content.value?.blocks.length) {
        // AI 整理好的内容：语文（古诗 / 儿歌 / 文章）、数学（题目，按数学格式排）、英语（一句一句）
        const c = content.value;
        kind = c.subject === 'math' ? 'math' : c.subject === 'english' ? 'en' : c.blocks.some((x) => x.t === 'poem') ? 'poem' : 'text';
        let n = 0;
        c.blocks.forEach((x, i) => {
            if (x.t === 'heading') add(`h${i}`, 'en-title', x.text, 'div', 'sec-head');
            else if (x.t === 'poem') {
                if (x.title) add(`pt${i}`, 'poem-title', x.title, 'div');
                if (x.author) add(`pa${i}`, 'poem-author', x.author, 'div');
                x.lines.forEach((l, j) => add(`pl${i}-${j}`, 'poem-line', l, 'div'));
            } else if (x.t === 'para') add(`p${i}`, 'para', x.text, 'p', 'para');
            else if (x.t === 'sentence') add(`e${i}`, 'en', x.text, 'span', 'en', { speaker: x.speaker, zh: x.zh, no: ++n });
            else add(`m${i}`, 'math', x.text, 'div', x.sub ? 'math-item sub' : 'math-item', { mathNo: x.no });
        });
    }
    const blocks: Block[] = raw.map((b) => ({ ...b, segs: ['say', 'en-title', 'math'].includes(b.kind) ? [] : segmentText(b.text, lessonNotes.value, anchors, used) }));
    // 在正文里一个词都没找到的知识点，和整课的提示一起挂在课题上
    const found = new Set([...used].map((k) => k.split('|')[0]));
    const titlePoints = pagePoints.value.filter((p) => !found.has(`p${p.id}`));
    const titleText = curLesson.value?.title ?? curUnit.value?.title ?? '';
    const title: Seg[] = [{ text: titleText, ids: titlePoints.length || titleTips.value.length ? ['t'] : [] }];
    return { kind, blocks, title, titlePoints };
});
/** 挂在课题上的提示：单元学习要点（不是课本原文）+ 课本里的阅读提示 / 学习要求 + 整课提示 */
const titleTips = computed(() => [
    ...(sel.value?.type === 'unit' && curUnit.value?.goal ? [`本单元学习要点：${curUnit.value.goal.replace(/（参考）$/, '')}`] : []),
    ...(content.value?.tips ?? []).map((t) => `课本提示：${t}`),
    ...tips.value,
]);
const docHas = computed(() => {
    const ids = [...doc.value.title, ...doc.value.blocks.flatMap((b) => b.segs)].flatMap((s) => s.ids);
    return { note: ids.some((x) => x.startsWith('n')), point: ids.some((x) => !x.startsWith('n')) };
});

/** 当前展开的批注：在哪一段、第几个片段 */
const active = ref<{ block: string; seg: number; ids: string[]; term: string } | null>(null);
const activeSeg = (block: string) => (active.value?.block === block ? active.value.seg : -1);
const pick = (block: string, seg: number, ids: string[]) => {
    if (active.value?.block === block && active.value.seg === seg) {
        active.value = null;
        return;
    }
    const segs = block === 'title' ? doc.value.title : (doc.value.blocks.find((b) => b.key === block)?.segs ?? []);
    active.value = { block, seg, ids, term: segs[seg]?.text ?? '' };
};
watch(selKey, () => (active.value = null));
/** 展开框里的内容：注释、知识总结、注意事项、知识关联 */
const card = computed(() => {
    const a = active.value;
    if (!a) return null;
    const points: CoursePoint[] = [];
    const notes: string[] = [];
    for (const id of a.ids) {
        if (id.startsWith('n')) notes.push(lessonNotes.value[id.slice(1)] ?? '');
        else if (id === 't') points.push(...doc.value.titlePoints);
        else {
            const p = pagePoints.value.find((x) => `p${x.id}` === id);
            if (p) points.push(p);
        }
    }
    const tipList = [...(a.ids.includes('t') ? titleTips.value : []), ...points.flatMap((p) => guideOf(p.id)?.notes ?? [])];
    const links = points.flatMap((p) => guideOf(p.id)?.links ?? []).filter((l, i, arr) => arr.findIndex((x) => x.point_id === l.point_id) === i);
    const blk = doc.value.blocks.find((b) => b.key === a.block);
    return { term: a.term, notes: notes.filter(Boolean), points: [...new Set(points)], tips: [...new Set(tipList)], links, translation: blk?.zh ?? '', reading: blk?.text ?? a.term };
});
/** 读出点中的那一句 / 那一段 */
const readActive = () => {
    const t = card.value?.reading;
    if (!t) return;
    if (book.value?.subject === 'english') sayEn(t.replace(/[①-⑳]/g, ''));
    else say(t.replace(/[①-⑳]/g, ''));
};
const sayItem = (text: string) => (book.value?.subject === 'english' ? sayEn(text.split(' ')[0]) : say(text));
/** 打开某个知识点的批注：正文里有它的词就展开那一处，没有就展开课题 */
const openPointAnno = (pointId: number) => {
    const id = `p${pointId}`;
    for (const b of doc.value.blocks) {
        const i = b.segs.findIndex((s) => s.ids.includes(id));
        if (i >= 0) return pick(b.key, i, b.segs[i].ids);
    }
    if (doc.value.title[0]?.ids.length) pick('title', 0, doc.value.title[0].ids);
};

// ---------------------------------------------------------------- 学习页：英语课文直接显示
const enDetails = ref<EnText[]>([]);
const enLoading = ref(false);
watch(
    () => [curUnit.value?.id, unitTexts.value.length],
    async () => {
        enDetails.value = [];
        if (book.value?.subject !== 'english' || !unitTexts.value.length) return;
        const unit = curUnit.value?.id;
        enLoading.value = true;
        try {
            const list = await Promise.all(unitTexts.value.slice(0, 3).map((t) => textDetail(t.id, family.currentId).then((d) => d.text).catch(() => null)));
            if (unit === curUnit.value?.id) enDetails.value = list.filter((x): x is EnText => !!x);
        } finally {
            enLoading.value = false;
        }
    },
);

// ---------------------------------------------------------------- 学习页内容：电子课本 AI 整理（每份文件每一页只整理一次）
// 整理好的内容存在后端，以后直接显示，不会再调用大模型；没整理好之前这一课只能看课本原页
const content = ref<LessonContent | null>(null);
const contentState = ref<LessonContentStatus | 'idle'>('idle');
/** 课本注释：圈码 → 内容 */
const lessonNotes = computed(() => content.value?.notes ?? {});
/** 学习内容里的纯文字（练习页出题用） */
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
/** 这一课要不要从电子课本整理：古诗文有原文、英语有配套课文、口语交际的不用 */
const needsContent = (x: Sel) => {
    const u = book.value?.units.find((y) => y.id === x.unitId);
    const l = x.type === 'lesson' ? u?.lessons.find((y) => y.id === x.lessonId) : undefined;
    if (l?.content || l?.kind === 'oral') return false;
    if (book.value?.subject === 'english' && l && enTexts.value.find((e) => e.id === x.unitId)?.texts.length) return false;
    return true;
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
watch(() => [selKey.value, file.value?.url, paraRange.value[0], paraRange.value[1], unitTexts.value.length], () => loadContent());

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
const docOrganized = computed(() => docState.value?.status === 'done' || docState.value?.status === 'partial');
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
    // 每一页属于哪一课：按目录的起始页切开
    const owner = new Map<number, Sel>();
    for (const x of nav.value) {
        if (!needsContent(x)) continue;
        const [from, to] = rangeOf(x);
        for (let p = from; from && p <= to; p++) if (!owner.has(p)) owner.set(p, x);
    }
    const known = docState.value?.pages ?? {};
    const todo = [...owner.keys()].filter((p) => !known[p] || known[p] === 'failed').sort((a, c) => a - c);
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
        if (queued) message.success(`已交给 AI 整理 ${queued} 页：整理好的课会出现学习页和练习页，不用一直开着这个页面`);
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
    if (d?.status === 'done') return '已整理';
    return 'AI 整理全书';
});

/** 有电子课本的书：这一课整理好了才有学习页和练习页（没有电子课本的书照旧） */
const lessonReady = computed(() => {
    const x = sel.value;
    if (!file.value || !x) return true;
    if (!needsContent(x)) return docOrganized.value;
    return contentState.value === 'done';
});

/** 目录页、封面、插图页、口语交际、还没整理好的课：没有学习页和练习页，只看课本原页 */
const firstStart = computed(() => pageStarts.value[0]?.pg ?? 0);
/** 口语交际是在课堂上说一说、听一听，不出学习页和练习页 */
const isOral = computed(() => curLesson.value?.kind === 'oral');
const studyHidden = computed(() => {
    if (isOral.value) return true;
    if (!file.value) return false;
    if (!lessonReady.value) return true;
    if (view.value === 'pdf' && firstStart.value && pdfPage.value < firstStart.value) return true;
    return !!content.value && content.value.pageType !== 'content';
});
const hiddenReason = computed(() => {
    if (isOral.value) return '口语交际是和家人、同学说一说、听一听';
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
const shownViews = computed(() => (studyHidden.value ? VIEWS.filter((v) => v.key === 'pdf') : VIEWS));
watch(studyHidden, (h) => {
    if (h && view.value !== 'pdf') view.value = 'pdf';
});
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
.unit-no {
    margin-top: 40px;
    text-align: center;
    letter-spacing: 6px;
    color: var(--sb-primary-strong);
    font-size: 18px;
}
.unit-title {
    text-align: center;
    font-size: 34px;
    margin: 8px 0 24px;
    font-weight: 600;
}
.goal {
    display: grid;
    gap: 4px;
    max-width: 520px;
    margin: 0 auto 20px;
    background: var(--sb-surface);
    border: 1px dashed var(--sb-primary-border);
    border-radius: 12px;
    padding: 12px 16px;
    font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
    line-height: 1.7;
}
.unit-lessons {
    list-style: none;
    padding: 0;
    max-width: 420px;
    margin: 0 auto;
    display: grid;
    gap: 4px;
}
.unit-lessons button {
    width: 100%;
    display: flex;
    gap: 10px;
    border: none;
    background: none;
    font: inherit;
    font-size: 18px;
    cursor: pointer;
    padding: 6px 10px;
    border-radius: 8px;
    color: inherit;
    text-align: left;
}
.unit-lessons button:hover {
    background: var(--sb-fill-2);
}
.lesson-title {
    text-align: center;
    font-size: 30px;
    font-weight: 600;
    margin: 30px 0 6px;
}
.lesson-no {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 40px;
    height: 40px;
    padding: 0 8px;
    border-radius: 20px;
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
    font-size: 20px;
    margin-right: 6px;
    vertical-align: middle;
}
.optional-tag {
    font-size: 13px;
    color: var(--sb-text-3);
    border: 1px solid var(--sb-border-strong);
    border-radius: 6px;
    padding: 0 6px;
    vertical-align: middle;
    margin-left: 6px;
}
.author {
    text-align: center;
    color: var(--sb-text-2);
    margin-bottom: 10px;
}
.en-unit {
    font-family: var(--sb-font-en);
    font-size: 16px;
}
.poems {
    display: grid;
    gap: 28px;
    margin-top: 22px;
}
.poem {
    text-align: center;
}
.poem-title {
    font-size: 24px;
    font-weight: 600;
}
.poem-author {
    color: var(--sb-text-2);
    margin: 4px 0 10px;
}
.poem-line {
    font-size: 24px;
    line-height: 2;
    letter-spacing: 2px;
}
.prose {
    font-size: 22px;
    line-height: 2.1;
    text-indent: 2em;
    text-align: left;
    max-width: 600px;
    margin: 0 auto;
}
.say {
    margin-top: 8px;
    border: 1px solid var(--sb-border);
    background: var(--sb-surface);
    border-radius: 14px;
    padding: 3px 12px;
    cursor: pointer;
    font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
    font-size: 13px;
    color: var(--sb-text-2);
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
.en-texts {
    display: grid;
    gap: 10px;
    margin-top: 18px;
}
.en-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-align: left;
    border: 1px solid var(--sb-border);
    border-radius: 12px;
    background: var(--sb-surface);
    padding: 12px 90px 12px 14px;
    cursor: pointer;
    font: inherit;
    color: inherit;
    position: relative;
}
.pdf-text {
    margin-top: 16px;
}
.pdf-text p {
    font-size: 19px;
    line-height: 2;
    text-indent: 2em;
    margin: 0 0 6px;
}
.en-text {
    border: 1px solid var(--sb-border);
    border-radius: 12px;
    padding: 10px 14px;
    margin-bottom: 10px;
    background: var(--sb-surface);
}
.en-head {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 6px;
}
.en-line {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 2px 8px;
    padding: 3px 0;
    line-height: 1.7;
}
.en-line .en {
    font-size: 17px;
}
.say-mini {
    border: none;
    background: none;
    cursor: pointer;
    font-size: 14px;
    padding: 0 2px;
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

/* ================================================================ 学习页：排版
 * 课文用楷体（和课本一致），其余用黑体；字号 / 行高 / 间距按 4 的倍数统一，阅读区最宽 46 个字
 */
.study {
    --kai: 'KaiTi', 'STKaiti', 'Kaiti SC', '楷体', serif;
    --hei: -apple-system, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif;
    max-width: 46em;
    margin: 0 auto;
    padding: 8px 0 4px;
    font-family: var(--hei);
    font-size: 16px;
    line-height: 1.75;
    color: var(--sb-text);
    font-feature-settings: 'tnum';
}
.study .unit-no {
    margin: 28px 0 4px;
    font-size: 14px;
    letter-spacing: 0.3em;
    font-weight: 500;
}
.study .unit-title,
.study .lesson-title {
    font-family: var(--kai);
    font-size: 30px;
    line-height: 1.35;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-align: center;
    margin: 20px 0 8px;
}
.study .lesson-no {
    font-family: var(--hei);
    font-size: 15px;
    font-weight: 600;
    vertical-align: 0.35em;
    margin-right: 8px;
}
.study .author {
    text-align: center;
    color: var(--sb-text-3);
    font-size: 15px;
    margin-bottom: 24px;
}
.study .goal {
    font-size: 15px;
    line-height: 1.8;
    margin: 20px 0;
}
/* 课文正文 */
.study .poem-line,
.study .poem-title {
    font-family: var(--kai);
}
.study .prose {
    font-family: var(--kai);
    font-size: 20px;
    line-height: 2;
}
.study .placeholder {
    font-size: 15px;
}

.learn-go {
    margin-top: 20px;
    text-align: center;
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

@media (max-width: 640px) {
    .study .unit-title,
    .study .lesson-title {
        font-size: 24px;
    }
    .study .para,
    .study .prose {
        font-size: 18px;
    }
    .study .poem-line {
        font-size: 20px;
    }
}
/* ================================================================ 学习页正文（批注版） */
.study .body {
    margin: 24px 0 8px;
}
.study .para {
    font-family: var(--kai);
    font-size: 20px;
    line-height: 2.1;
    text-indent: 2em;
    margin: 0 0 14px;
    letter-spacing: 0.02em;
    text-align: justify;
}
.study .goal {
    font-size: 16px;
    line-height: 1.9;
    background: var(--sb-fill-2);
    border-radius: 10px;
    padding: 12px 16px;
}
.study .body-poem {
    text-align: center;
}
.study .poem-title {
    font-family: var(--kai);
    font-size: 24px;
    font-weight: 600;
    margin-top: 12px;
}
.study .poem-author {
    font-size: 15px;
    color: var(--sb-text-3);
    margin: 2px 0 10px;
}
.study .poem-line {
    font-family: var(--kai);
    font-size: 24px;
    line-height: 2;
    letter-spacing: 0.12em;
}
/* ================================================================ 批注面板：从右边滑出，不遮住整页（正文还能接着点） */
.anno-side {
    position: fixed;
    top: 72px;
    right: 16px;
    bottom: 16px;
    width: min(380px, calc(100vw - 32px));
    z-index: 50;
    overflow-y: auto;
    background: var(--sb-surface);
    border: 1px solid var(--sb-primary-border);
    border-left: 4px solid var(--sb-primary);
    border-radius: 14px;
    box-shadow: -8px 8px 32px rgba(0, 0, 0, 0.12);
}
.reader.fs .anno-side {
    top: 16px;
}
.side-enter-active,
.side-leave-active {
    transition:
        transform 0.22s ease,
        opacity 0.22s ease;
}
.side-enter-from,
.side-leave-to {
    transform: translateX(calc(100% + 24px));
    opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
    .side-enter-active,
    .side-leave-active {
        transition: none;
    }
}
/* 英文正文：不用楷体、不缩进 */
.study .en-para,
.study .en-line {
    font-family: var(--sb-font-en);
    font-size: 19px;
    line-height: 1.8;
    margin: 0 0 10px;
}
.study .en-line .speaker {
    margin-right: 6px;
    color: var(--sb-text-2);
    font-weight: 600;
}
.study .en-head {
    margin: 24px 0 10px;
    padding-left: 12px;
    border-left: 3px solid var(--sb-primary-border);
    font-family: var(--sb-font-en);
    font-size: 17px;
    font-weight: 600;
}
/* ================================================================ 学习页：三科的排法 */
/* 小标题（英语板块名、数学“做一做”） */
.study .sec-head {
    margin: 28px 0 10px;
    padding-left: 10px;
    border-left: 3px solid var(--sb-primary);
    font-family: var(--hei);
    font-size: 15px;
    font-weight: 600;
    color: var(--sb-text-2);
}
/* 英语：一句一行，和英语精读一样带序号、说话人 */
.study .en-sentence {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 4px 10px;
    padding: 12px 0;
    border-bottom: 1px solid var(--sb-border);
}
.study .en-sentence .s-no {
    font-size: 12px;
    color: var(--sb-text-4);
    font-variant-numeric: tabular-nums;
}
.study .en-sentence .en-line {
    margin: 0;
    font-family: var(--sb-font-en);
    font-size: 20px;
    line-height: 1.7;
}
.study .en-sentence .speaker {
    display: block;
    font-family: var(--hei);
    font-size: 13px;
    font-weight: 500;
    color: var(--sb-primary-strong);
    margin: 0 0 2px;
}
.study .s-say {
    border: none;
    background: none;
    cursor: pointer;
    font-size: 14px;
    opacity: 0.55;
}
.study .s-say:hover {
    opacity: 1;
}
/* 数学：一题一行，题号是圆标，算式按数学格式 */
.study .math-item {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin: 0 0 12px;
    font-family: var(--hei);
    font-size: 18px;
    line-height: 1.9;
}
.study .math-item.sub {
    padding-left: 34px;
    font-size: 17px;
}
.study .m-no {
    flex: none;
    display: inline-grid;
    place-items: center;
    min-width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
    font-size: 14px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}
.study .math-item.sub .m-no {
    background: none;
    min-width: 0;
    color: var(--sb-text-2);
    font-weight: 500;
}
.study .ai-working {
    gap: 8px;
}
</style>
