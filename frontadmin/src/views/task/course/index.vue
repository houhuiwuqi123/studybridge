<template>
    <n-card :bordered="false">
        <n-tabs v-model:value="tab" type="line" animated @update:value="onTab">
            <!-- ================================================================ 教材内容 -->
            <n-tab-pane name="content" tab="📚 教材内容">
                <div class="toolbar">
                    <n-select v-model:value="bookId" :options="bookOptions" placeholder="选择教材" style="width: 260px" @update:value="loadBook" />
                    <template v-if="canEdit">
                        <n-button v-if="book" @click="openBook(book)">修改教材</n-button>
                        <n-button @click="openBook()">新增教材</n-button>
                    </template>
                    <span class="spacer" />
                    <span v-if="book" class="muted">{{ book.edition }} · {{ book.version }} · {{ book.units.length }} 个单元 · {{ pointTotal }} 个知识点</span>
                </div>
                <n-alert type="default" :show-icon="false" class="tip">
                    现代课文只放篇名；古诗、文言等公版作品可以放原文，排课时自动生成背诵检查。单元要点和知识点是教研参考，可按孩子的实际情况调整。
                    <template v-if="!canEdit">教材内容由管理员维护，家长可以用「自动排课」把知识点排进孩子的主线任务。</template>
                </n-alert>

                <n-spin :show="bookLoading">
                    <div v-if="book" class="units">
                        <div v-for="(u, ui) in book.units" :key="u.id" class="unit">
                            <div class="unit-head">
                                <b>{{ u.no ? `${u.no} · ` : '' }}{{ u.title }}</b>
                                <span class="muted small">建议 {{ u.weeks }} 周 · {{ u.points.length }} 个知识点</span>
                                <span class="spacer" />
                                <template v-if="canEdit">
                                    <n-button size="tiny" quaternary :disabled="ui === 0" @click="moveUnit(ui, -1)">↑</n-button>
                                    <n-button size="tiny" quaternary :disabled="ui === book.units.length - 1" @click="moveUnit(ui, 1)">↓</n-button>
                                    <n-button size="tiny" quaternary @click="openLesson(u)">+ 课</n-button>
                                    <n-button size="tiny" quaternary @click="openPoint(u)">+ 知识点</n-button>
                                    <n-button size="tiny" quaternary type="primary" @click="openUnit(u)">修改</n-button>
                                    <n-button size="tiny" quaternary type="error" @click="removeRow('unit', u.id, `${u.no} ${u.title}`)">删除</n-button>
                                </template>
                            </div>
                            <div v-if="u.goal" class="goal">🎯 {{ u.goal }}</div>

                            <!-- 单元级知识点 -->
                            <div v-if="unitPoints(u).length" class="points">
                                <div v-for="p in unitPoints(u)" :key="p.id" class="point">
                                    <span class="kind" :style="{ color: POINT_KINDS[p.kind].color, background: `${POINT_KINDS[p.kind].color}14` }">{{ POINT_KINDS[p.kind].label }}</span>
                                    <span class="p-title" :title="p.detail">{{ p.title }}</span>
                                    <span class="muted small">{{ p.minutes }} 分钟 · {{ POINT_LEVELS[p.level] }}<template v-if="p.items.length"> · {{ p.items.length }} 条</template></span>
                                    <template v-if="canEdit">
                                        <n-button size="tiny" text type="primary" @click="openPoint(u, p)">修改</n-button>
                                        <n-button size="tiny" text type="error" @click="removeRow('point', p.id, p.title)">删除</n-button>
                                    </template>
                                </div>
                            </div>

                            <div v-for="l in u.lessons" :key="l.id" class="lesson">
                                <div class="lesson-head">
                                    <span class="l-kind">{{ LESSON_KINDS[l.kind].emoji }}</span>
                                    <b>{{ l.no ? `${l.no} ` : '' }}{{ l.title }}</b>
                                    <n-tag v-if="l.optional" size="tiny" :bordered="false">略读</n-tag>
                                    <span v-if="l.author" class="muted small">{{ l.author }}</span>
                                    <n-button v-if="l.content" size="tiny" text @click="toggleContent(l.id)">{{ shownContent.has(l.id) ? '收起原文' : '原文' }}</n-button>
                                    <span class="spacer" />
                                    <template v-if="canEdit">
                                        <n-button size="tiny" text @click="openPoint(u, undefined, l.id)">+ 知识点</n-button>
                                        <n-button size="tiny" text type="primary" @click="openLesson(u, l)">修改</n-button>
                                        <n-button size="tiny" text type="error" @click="removeRow('lesson', l.id, l.title)">删除</n-button>
                                    </template>
                                </div>
                                <pre v-if="shownContent.has(l.id)" class="content">{{ l.content }}</pre>
                                <div v-for="p in lessonPoints(u, l.id)" :key="p.id" class="point">
                                    <span class="kind" :style="{ color: POINT_KINDS[p.kind].color, background: `${POINT_KINDS[p.kind].color}14` }">{{ POINT_KINDS[p.kind].label }}</span>
                                    <span class="p-title" :title="p.detail">{{ p.title }}</span>
                                    <span class="muted small">{{ p.minutes }} 分钟 · {{ POINT_LEVELS[p.level] }}<template v-if="p.items.length"> · {{ p.items.length }} 条</template></span>
                                    <template v-if="canEdit">
                                        <n-button size="tiny" text type="primary" @click="openPoint(u, p)">修改</n-button>
                                        <n-button size="tiny" text type="error" @click="removeRow('point', p.id, p.title)">删除</n-button>
                                    </template>
                                </div>
                            </div>
                        </div>
                        <n-button v-if="canEdit" dashed block @click="openUnit()">+ 添加单元</n-button>
                        <n-empty v-if="!book.units.length && !canEdit" description="这本教材还没有内容" />
                    </div>
                    <n-empty v-else-if="!bookLoading" description="还没有教材" style="padding: 40px 0" />
                </n-spin>
            </n-tab-pane>

            <!-- ================================================================ 自动排课 -->
            <n-tab-pane name="plan" tab="📅 自动排课">
                <div v-if="!family.current" class="muted">请先在顶部选择一个孩子</div>
                <template v-else>
                    <div class="plan-form">
                        <div class="plan-who">
                            {{ family.current.avatar }} 给 <b>{{ family.current.nickname || family.current.name }}</b>（{{ gradeLabel(family.current.grade) }}）排课
                            <span class="muted">按课本顺序取还没学、还没排的知识点，每个知识点生成一个 10~15 分钟的主线任务</span>
                        </div>
                        <div v-if="!childBookList.length" class="muted">课程库里还没有{{ gradeLabel(family.current.grade) }}的教材</div>
                        <template v-else>
                            <n-form label-placement="left" label-width="84">
                                <n-form-item label="从哪周开始">
                                    <n-select v-model:value="plan.week_start" :options="weeks" style="width: 220px" />
                                    <span class="field-gap">排</span>
                                    <n-input-number v-model:value="plan.weeks" :min="1" :max="8" style="width: 100px" />
                                    <span class="field-gap">周</span>
                                    <span class="muted hint">今天以前的日子不排</span>
                                </n-form-item>
                                <n-form-item label="每周学习日">
                                    <n-checkbox-group v-model:value="plan.weekdays">
                                        <n-space>
                                            <n-checkbox v-for="(d, i) in WEEKDAYS" :key="i" :value="i + 1" :label="d" />
                                        </n-space>
                                    </n-checkbox-group>
                                </n-form-item>
                            </n-form>
                            <div class="subjects">
                                <div v-for="row in plan.rows" :key="row.subject" class="subject-row">
                                    <span class="sub-name" :style="{ color: subjectMeta(row.subject).color }">{{ subjectMeta(row.subject).emoji }} {{ subjectMeta(row.subject).label }}</span>
                                    <n-select v-model:value="row.book_id" :options="booksOf(row.subject)" style="width: 200px" @update:value="row.start_unit = null" />
                                    <n-select v-model:value="row.start_unit" :options="unitOptions(row.book_id)" clearable placeholder="从没学完的地方接着排" style="width: 240px" />
                                    <span>每天</span>
                                    <n-input-number v-model:value="row.per_day" :min="0" :max="3" style="width: 90px" />
                                    <span>个知识点</span>
                                    <span class="muted small">已学 {{ bookStat(row.book_id).done }} / {{ bookStat(row.book_id).point_count }}<template v-if="bookStat(row.book_id).planned"> · 已排 {{ bookStat(row.book_id).planned }}</template></span>
                                </div>
                            </div>
                            <n-space>
                                <n-button type="primary" :loading="previewing" @click="preview">生成预览</n-button>
                                <span class="muted hint">每天个数为 0 的科目不排</span>
                            </n-space>
                        </template>
                    </div>

                    <div v-if="previewed" class="preview">
                        <div class="preview-head">
                            <b>预览：{{ items.length }} 个任务</b>
                            <span class="muted">{{ leftText }}</span>
                            <span class="spacer" />
                            <n-button v-permission="'course:plan:apply'" type="primary" :disabled="!items.length" :loading="applying" @click="apply">确认排课</n-button>
                        </div>
                        <div v-for="d in previewDays" :key="d.date" class="day">
                            <div class="day-head">
                                <b>{{ md(d.date) }} {{ weekday(d.date) }}</b>
                                <span class="muted small">{{ d.items.length }} 个 · 约 {{ d.items.reduce((s, x) => s + x.minutes, 0) }} 分钟</span>
                            </div>
                            <div v-for="it in d.items" :key="it.point_id" class="plan-item">
                                <span class="dot" :style="{ background: subjectMeta(it.subject).color }" />
                                <div class="pi-body">
                                    <b>{{ it.title }}</b>
                                    <span class="muted small">{{ it.unit_title }}<template v-if="it.lesson_title"> · {{ it.lesson_title }}</template> · {{ it.minutes }} 分钟<template v-if="it.question_count"> · 自动出 {{ it.question_count }} 题</template></span>
                                </div>
                                <n-button size="tiny" quaternary title="不排这个" @click="items.splice(items.indexOf(it), 1)">✕</n-button>
                            </div>
                        </div>
                        <n-empty v-if="!items.length" description="没有可以排的知识点（可能都已学完或已排课，或选的日子都已过去）" />
                    </div>
                </template>
            </n-tab-pane>

            <!-- ================================================================ 学习进度 -->
            <n-tab-pane name="progress" tab="📈 学习进度">
                <div v-if="!family.current" class="muted">请先在顶部选择一个孩子</div>
                <div v-else-if="!childBookList.length" class="muted">课程库里还没有{{ gradeLabel(family.current.grade) }}的教材</div>
                <template v-else>
                    <div class="toolbar">
                        <n-radio-group v-model:value="progressBook">
                            <n-radio-button v-for="b in childBookList" :key="b.id" :value="b.id" :label="`${b.cover} ${b.title}`" />
                        </n-radio-group>
                        <span class="muted">✅ 已学（星级为练习成绩） · 📅 已排课 · ⚪ 未学</span>
                    </div>
                    <CourseProgress v-if="progressBook" :child-id="family.currentId" :book-id="progressBook" />
                </template>
            </n-tab-pane>
        </n-tabs>
    </n-card>

    <!-- 教材 -->
    <n-modal v-model:show="bookShow" preset="card" :title="bookForm.id ? '修改教材' : '新增教材'" style="width: 520px; max-width: calc(100vw - 24px)">
        <n-form label-placement="left" label-width="70">
            <n-form-item label="学科">
                <n-select v-model:value="bookForm.subject" :options="subjectOptions" />
            </n-form-item>
            <n-form-item label="年级">
                <n-select v-model:value="bookForm.grade" :options="GRADES" style="width: 120px" />
                <n-select v-model:value="bookForm.term" :options="termOptions" style="width: 100px; margin-left: 8px" />
            </n-form-item>
            <n-form-item label="名称" required>
                <n-input v-model:value="bookForm.title" :placeholder="`如：${subjectMeta(bookForm.subject).label} ${gradeLabel(bookForm.grade)}${TERMS[bookForm.term]}`" />
            </n-form-item>
            <n-form-item label="版本">
                <n-input v-model:value="bookForm.edition" placeholder="如：人教版 / 统编版 / 人教 PEP" style="width: 160px" />
                <n-input v-model:value="bookForm.version" placeholder="版次，如 2024 年审定" style="margin-left: 8px" />
            </n-form-item>
            <n-form-item label="封面">
                <n-input v-model:value="bookForm.cover" :maxlength="4" style="width: 80px" />
            </n-form-item>
            <n-form-item label="状态">
                <n-switch v-model:value="bookForm.status" :checked-value="1" :unchecked-value="0"><template #checked>启用</template><template #unchecked>停用</template></n-switch>
            </n-form-item>
        </n-form>
        <template #footer>
            <n-space justify="end">
                <n-button v-if="bookForm.id" type="error" quaternary @click="removeRow('book', bookForm.id, bookForm.title)">删除教材</n-button>
                <n-button @click="bookShow = false">取消</n-button>
                <n-button type="primary" :loading="saving" @click="submitBook">保存</n-button>
            </n-space>
        </template>
    </n-modal>

    <!-- 单元 -->
    <n-modal v-model:show="unitShow" preset="card" :title="unitForm.id ? '修改单元' : '添加单元'" style="width: 560px; max-width: calc(100vw - 24px)">
        <n-form label-placement="left" label-width="70">
            <n-form-item label="序号">
                <n-input v-model:value="unitForm.no" placeholder="如：第一单元 / Unit 1（综合与实践可留空）" />
            </n-form-item>
            <n-form-item label="标题" required>
                <n-input v-model:value="unitForm.title" placeholder="如：金秋时节" />
            </n-form-item>
            <n-form-item label="单元要点">
                <n-input v-model:value="unitForm.goal" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="阅读要素、学习目标等" />
            </n-form-item>
            <n-form-item label="建议周数">
                <n-input-number v-model:value="unitForm.weeks" :min="1" :max="8" style="width: 120px" />
            </n-form-item>
        </n-form>
        <template #footer>
            <n-space justify="end">
                <n-button @click="unitShow = false">取消</n-button>
                <n-button type="primary" :loading="saving" @click="submitUnit">保存</n-button>
            </n-space>
        </template>
    </n-modal>

    <!-- 课 -->
    <n-modal v-model:show="lessonShow" preset="card" :title="lessonForm.id ? '修改' : '添加课'" style="width: 600px; max-width: calc(100vw - 24px)">
        <n-form label-placement="left" label-width="70">
            <n-form-item label="类型">
                <n-select v-model:value="lessonForm.kind" :options="lessonKindOptions" style="width: 180px" />
                <n-checkbox v-model:checked="lessonForm.optional" style="margin-left: 12px">略读 / 选学</n-checkbox>
            </n-form-item>
            <n-form-item label="课号 / 标题" required>
                <n-input v-model:value="lessonForm.no" placeholder="课号" style="width: 90px" />
                <n-input v-model:value="lessonForm.title" placeholder="篇名，如：秋天的雨" style="margin-left: 8px" />
            </n-form-item>
            <n-form-item label="作者 / 出处">
                <n-input v-model:value="lessonForm.author" placeholder="古诗文填写，如 [唐] 杜牧" />
            </n-form-item>
            <n-form-item label="原文">
                <n-input v-model:value="lessonForm.content" type="textarea" :autosize="{ minRows: 3, maxRows: 10 }" placeholder="只填公版作品（古诗、文言等）；现代课文请留空" />
            </n-form-item>
        </n-form>
        <template #footer>
            <n-space justify="end">
                <n-button @click="lessonShow = false">取消</n-button>
                <n-button type="primary" :loading="saving" @click="submitLesson">保存</n-button>
            </n-space>
        </template>
    </n-modal>

    <!-- 知识点 -->
    <n-modal v-model:show="pointShow" preset="card" :title="pointForm.id ? '修改知识点' : '添加知识点'" style="width: 640px; max-width: calc(100vw - 24px)">
        <n-form label-placement="left" label-width="70">
            <n-form-item label="所属">
                <n-select v-model:value="pointForm.lesson_id" :options="lessonOptions" style="width: 100%" />
            </n-form-item>
            <n-form-item label="类型">
                <n-select v-model:value="pointForm.kind" :options="pointKindOptions" style="width: 150px" />
                <n-select v-model:value="pointForm.level" :options="pointLevelOptions" style="width: 100px; margin-left: 8px" />
                <n-input-number v-model:value="pointForm.minutes" :min="5" :max="30" style="width: 120px; margin-left: 8px"><template #suffix>分钟</template></n-input-number>
            </n-form-item>
            <n-form-item label="标题" required>
                <n-input v-model:value="pointForm.title" placeholder="生成任务时作为任务标题，如：背诵《山行》" />
            </n-form-item>
            <n-form-item label="要求">
                <n-input v-model:value="pointForm.detail" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="学习方法 / 要求，生成任务时作为任务内容" />
            </n-form-item>
            <n-form-item label="条目">
                <div class="items-field">
                    <n-input v-model:value="itemsText" type="textarea" :autosize="{ minRows: 2, maxRows: 8 }" placeholder="每行一条（可选）" />
                    <span class="muted small">{{ ITEM_TIPS[pointForm.kind] ?? '这个类型的条目只作展示，不自动出题' }}</span>
                </div>
            </n-form-item>
        </n-form>
        <template #footer>
            <n-space justify="end">
                <n-button @click="pointShow = false">取消</n-button>
                <n-button type="primary" :loading="saving" @click="submitPoint">保存</n-button>
            </n-space>
        </template>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useDialog, useMessage } from 'naive-ui';
import CourseProgress from '@/components/course/CourseProgress.vue';
import {
    bookDetail,
    childBooks,
    listBooks,
    planApply,
    planPreview,
    removeBook,
    removeLesson,
    removePoint,
    removeUnit,
    saveBook,
    saveLesson,
    savePoint,
    saveUnit,
    sortCourse,
    type CourseBook,
    type CourseBookDetail,
    type CourseBookItem,
    type CourseLesson,
    type CoursePoint,
    type CourseUnit,
    type CourseUnitTree,
    type PlanItem,
} from '@/api/course';
import { useUserStore } from '@/store/user';
import { useFamilyStore } from '@/store/family';
import { GRADES, SUBJECTS, addDays, gradeLabel, md, subjectMeta, subjectOptions, weekOptions, weekStart, weekday, ymd } from '@/utils/study';
import { ITEM_TIPS, LESSON_KINDS, POINT_KINDS, POINT_LEVELS, TERMS, lessonKindOptions, pointKindOptions, pointLevelOptions, termOptions } from '@/utils/course';

const store = useUserStore();
const family = useFamilyStore();
const message = useMessage();
const dialog = useDialog();
const canEdit = computed(() => store.can('course:manage:edit'));
const tab = ref('content');
const saving = ref(false);

// ---------------------------------------------------------------- 教材内容
const books = ref<CourseBookItem[]>([]);
const bookId = ref<number | null>(null);
const book = ref<CourseBookDetail | null>(null);
const bookLoading = ref(false);
const bookOptions = computed(() => books.value.map((b) => ({ label: `${b.cover} ${b.title}（${b.edition}）${b.status ? '' : ' · 停用'}`, value: b.id })));
const pointTotal = computed(() => book.value?.units.reduce((s, u) => s + u.points.length, 0) ?? 0);
const unitPoints = (u: CourseUnitTree) => u.points.filter((p) => !p.lesson_id);
const lessonPoints = (u: CourseUnitTree, lessonId: number) => u.points.filter((p) => p.lesson_id === lessonId);
const shownContent = ref(new Set<number>());
const toggleContent = (id: number) => {
    const s = new Set(shownContent.value);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    shownContent.value = s;
};

const loadBooks = async () => {
    books.value = await listBooks();
    if (!books.value.some((b) => b.id === bookId.value)) {
        // 默认显示当前孩子年级的第一本
        const grade = family.current?.grade;
        bookId.value = (books.value.find((b) => b.grade === grade) ?? books.value[0])?.id ?? null;
    }
    await loadBook();
};
const loadBook = async () => {
    if (!bookId.value) {
        book.value = null;
        return;
    }
    bookLoading.value = true;
    try {
        book.value = await bookDetail(bookId.value);
    } finally {
        bookLoading.value = false;
    }
};
const reloadBook = async () => {
    await loadBook();
    books.value = await listBooks();
};

const moveUnit = async (i: number, d: number) => {
    const units = [...book.value!.units];
    const [x] = units.splice(i, 1);
    units.splice(i + d, 0, x);
    await sortCourse('unit', units.map((u) => u.id));
    book.value!.units = units;
};

type RowType = 'book' | 'unit' | 'lesson' | 'point';
const REMOVERS: Record<RowType, (id: number) => Promise<unknown>> = { book: removeBook, unit: removeUnit, lesson: removeLesson, point: removePoint };
const ROW_NAMES: Record<RowType, string> = { book: '教材', unit: '单元', lesson: '课', point: '知识点' };
const removeRow = (type: RowType, id: number, name: string) =>
    dialog.warning({
        title: `删除${ROW_NAMES[type]}`,
        content: type === 'point' ? `确定删除「${name}」吗？已经排好的任务会保留，但不再算进课本进度。` : `确定删除「${name.trim()}」吗？`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await REMOVERS[type](id);
            message.success('已删除');
            if (type === 'book') {
                bookShow.value = false;
                bookId.value = null;
                await loadBooks();
            } else await reloadBook();
        },
    });

// 教材
const bookShow = ref(false);
const bookForm = ref<Omit<CourseBook, 'created_on' | 'sort'>>({ id: 0, edition: '人教版', version: '', subject: 'chinese', grade: 3, term: 1, title: '', cover: '📖', status: 1 });
const openBook = (b?: CourseBook) => {
    bookForm.value = b
        ? { id: b.id, edition: b.edition, version: b.version, subject: b.subject, grade: b.grade, term: b.term, title: b.title, cover: b.cover, status: b.status }
        : { id: 0, edition: '人教版', version: '', subject: 'chinese', grade: family.current?.grade ?? 3, term: 1, title: '', cover: '📖', status: 1 };
    bookShow.value = true;
};
const submitBook = async () => {
    const f = bookForm.value;
    if (!f.title.trim()) f.title = `${subjectMeta(f.subject).label} ${gradeLabel(f.grade)}${TERMS[f.term]}`;
    saving.value = true;
    try {
        const r = await saveBook({ ...f, title: f.title.trim() });
        message.success('已保存');
        bookShow.value = false;
        bookId.value = r.id;
        await loadBooks();
    } finally {
        saving.value = false;
    }
};

// 单元
const unitShow = ref(false);
const unitForm = ref<Omit<CourseUnit, 'sort'>>({ id: 0, book_id: 0, no: '', title: '', goal: '', weeks: 2 });
const openUnit = (u?: CourseUnitTree) => {
    unitForm.value = u ? { id: u.id, book_id: u.book_id, no: u.no, title: u.title, goal: u.goal, weeks: u.weeks } : { id: 0, book_id: bookId.value!, no: '', title: '', goal: '', weeks: 2 };
    unitShow.value = true;
};
const submitUnit = async () => {
    if (!unitForm.value.title.trim()) return message.warning('请填写单元标题');
    saving.value = true;
    try {
        await saveUnit({ ...unitForm.value, no: unitForm.value.no.trim(), title: unitForm.value.title.trim() });
        message.success('已保存');
        unitShow.value = false;
        await reloadBook();
    } finally {
        saving.value = false;
    }
};

// 课
const lessonShow = ref(false);
const lessonForm = ref<Omit<CourseLesson, 'sort'>>({ id: 0, unit_id: 0, kind: 'text', no: '', title: '', optional: false, author: '', content: '' });
const openLesson = (u: CourseUnitTree, l?: CourseLesson) => {
    lessonForm.value = l ? { ...l } : { id: 0, unit_id: u.id, kind: 'text', no: '', title: '', optional: false, author: '', content: '' };
    lessonShow.value = true;
};
const submitLesson = async () => {
    if (!lessonForm.value.title.trim()) return message.warning('请填写标题');
    saving.value = true;
    try {
        await saveLesson({ ...lessonForm.value, title: lessonForm.value.title.trim(), content: lessonForm.value.content.trim() });
        message.success('已保存');
        lessonShow.value = false;
        await reloadBook();
    } finally {
        saving.value = false;
    }
};

// 知识点
const pointShow = ref(false);
const pointUnit = ref<CourseUnitTree | null>(null);
const pointForm = ref<Omit<CoursePoint, 'sort' | 'items'>>({ id: 0, unit_id: 0, lesson_id: 0, kind: 'concept', title: '', detail: '', minutes: 10, level: 1 });
const itemsText = ref('');
const lessonOptions = computed(() => [{ label: '整个单元', value: 0 }, ...(pointUnit.value?.lessons ?? []).map((l) => ({ label: `${LESSON_KINDS[l.kind].emoji} ${[l.no, l.title].filter(Boolean).join(' ')}`, value: l.id }))]);
const openPoint = (u: CourseUnitTree, p?: CoursePoint, lessonId = 0) => {
    pointUnit.value = u;
    const defaultKind = book.value?.subject === 'english' ? 'words' : book.value?.subject === 'math' ? 'calc' : 'chars';
    pointForm.value = p
        ? { id: p.id, unit_id: p.unit_id, lesson_id: p.lesson_id, kind: p.kind, title: p.title, detail: p.detail, minutes: p.minutes, level: p.level }
        : { id: 0, unit_id: u.id, lesson_id: lessonId, kind: defaultKind, title: '', detail: '', minutes: 10, level: 1 };
    itemsText.value = (p?.items ?? []).join('\n');
    pointShow.value = true;
};
const submitPoint = async () => {
    const f = pointForm.value;
    if (!f.title.trim()) return message.warning('请填写标题');
    const items = itemsText.value
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean);
    if (['calc', 'measure'].includes(f.kind) && items.some((x) => !x.includes('='))) return message.warning('计算 / 测量的条目要写成“题目=答案”');
    saving.value = true;
    try {
        await savePoint({ ...f, title: f.title.trim(), items });
        message.success('已保存');
        pointShow.value = false;
        await reloadBook();
    } finally {
        saving.value = false;
    }
};

// ---------------------------------------------------------------- 自动排课
const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
type ChildBook = CourseBookItem & { done: number; planned: number };
const childBookList = ref<ChildBook[]>([]);
const bookUnits = ref<Record<number, CourseUnitTree[]>>({});
// 本周到 6 周后，按时间先后
const weeks = weekOptions(1, 6).reverse();
const plan = reactive({
    week_start: addDays(weekStart(), 7),
    weeks: 1,
    weekdays: [1, 2, 3, 4, 5],
    rows: SUBJECTS.map((s) => ({ subject: s.value, book_id: null as number | null, per_day: 1, start_unit: null as number | null })),
});
const booksOf = (subject: string) => childBookList.value.filter((b) => b.subject === subject).map((b) => ({ label: `${b.cover} ${b.title}`, value: b.id }));
const unitOptions = (id: number | null) => (id ? (bookUnits.value[id] ?? []).map((u) => ({ label: `从 ${[u.no, u.title].filter(Boolean).join(' ')} 开始`, value: u.id })) : []);
const bookStat = (id: number | null) => childBookList.value.find((b) => b.id === id) ?? { done: 0, planned: 0, point_count: 0 };

const loadChildBooks = async () => {
    if (!family.currentId) return;
    childBookList.value = await childBooks(family.currentId);
    // 默认：每科选这个年级的第一本（上学期 9~1 月选上册）
    const term = new Date().getMonth() >= 7 || new Date().getMonth() === 0 ? 1 : 2;
    for (const row of plan.rows) {
        const list = childBookList.value.filter((b) => b.subject === row.subject);
        if (!list.some((b) => b.id === row.book_id)) row.book_id = (list.find((b) => b.term === term) ?? list[0])?.id ?? null;
        if (!row.book_id) row.per_day = 0;
    }
    for (const b of childBookList.value) if (!bookUnits.value[b.id]) bookDetail(b.id).then((d) => (bookUnits.value = { ...bookUnits.value, [b.id]: d.units }));
    if (!childBookList.value.some((b) => b.id === progressBook.value)) progressBook.value = childBookList.value[0]?.id ?? 0;
};

const previewing = ref(false);
const previewed = ref(false);
const applying = ref(false);
const items = ref<PlanItem[]>([]);
const left = ref<Record<number, number>>({});
const previewDays = computed(() => {
    const map = new Map<string, PlanItem[]>();
    for (const it of items.value) map.set(it.plan_date, [...(map.get(it.plan_date) ?? []), it]);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, list]) => ({ date, items: list }));
});
const leftText = computed(() =>
    Object.entries(left.value)
        .map(([id, n]) => {
            const b = childBookList.value.find((x) => x.id === Number(id));
            return b ? `${subjectMeta(b.subject).label}还剩 ${n} 个未排` : '';
        })
        .filter(Boolean)
        .join(' · '),
);
const preview = async () => {
    const subjects = plan.rows.filter((r) => r.book_id && r.per_day > 0).map((r) => ({ book_id: r.book_id!, per_day: r.per_day }));
    if (!subjects.length) return message.warning('至少选一个科目，每天个数大于 0');
    if (!plan.weekdays.length) return message.warning('请至少选择一个学习日');
    previewing.value = true;
    try {
        const start_unit_ids: Record<number, number> = {};
        plan.rows.forEach((r) => r.book_id && r.start_unit && (start_unit_ids[r.book_id] = r.start_unit));
        const r = await planPreview({ child_id: family.currentId, week_start: plan.week_start, weeks: plan.weeks, weekdays: plan.weekdays, subjects, start_unit_ids });
        items.value = r.items;
        left.value = r.left;
        previewed.value = true;
    } finally {
        previewing.value = false;
    }
};
const apply = async () => {
    applying.value = true;
    try {
        const r = await planApply({ child_id: family.currentId, items: items.value });
        message.success(`已生成 ${r.added} 个主线任务${r.questions ? `，自动出了 ${r.questions} 道练习题` : ''}，可以在「主线任务」里调整`);
        items.value = [];
        previewed.value = false;
        await loadChildBooks();
    } finally {
        applying.value = false;
    }
};

// ---------------------------------------------------------------- 学习进度
const progressBook = ref(0);

// ---------------------------------------------------------------- 页签与孩子切换
const onTab = async (v: string) => {
    await family.load().catch(() => undefined);
    if (v === 'plan' || v === 'progress') await loadChildBooks();
};
watch(
    () => family.currentId,
    () => {
        previewed.value = false;
        items.value = [];
        if (tab.value !== 'content') loadChildBooks();
    },
);
(async () => {
    await family.load().catch(() => undefined);
    await loadBooks();
})();
// 今天以后才能排；如果默认的下周不在选项里就用本周
if (!weeks.some((w) => w.value === plan.week_start)) plan.week_start = weeks[0]?.value ?? weekStart(ymd());
</script>

<style scoped>
.toolbar {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
    margin-bottom: 12px;
}
.spacer {
    flex: 1;
}
.tip {
    margin-bottom: 12px;
    font-size: 13px;
}
.small {
    font-size: 12px;
}
.hint {
    margin-left: 10px;
    font-size: 12px;
}
.units {
    display: grid;
    gap: 12px;
}
.unit {
    border: 1px solid var(--sb-border);
    border-radius: 12px;
    padding: 12px 14px;
    display: grid;
    gap: 8px;
}
.unit-head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.unit-head b {
    font-size: 15px;
}
.goal {
    font-size: 13px;
    color: var(--sb-text-2);
    background: var(--sb-fill-2);
    border-radius: 8px;
    padding: 6px 10px;
}
.points {
    display: grid;
    gap: 4px;
}
.lesson {
    display: grid;
    gap: 4px;
    padding-left: 10px;
    border-left: 3px solid var(--sb-primary-soft);
}
.lesson-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
}
.content {
    margin: 2px 0 4px;
    background: #fff9db;
    border-radius: 8px;
    padding: 8px 12px;
    font-family: inherit;
    white-space: pre-wrap;
    line-height: 1.8;
}
.point {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 3px 4px 3px 22px;
    flex-wrap: wrap;
}
.kind {
    font-size: 12px;
    border-radius: 6px;
    padding: 1px 6px;
    white-space: nowrap;
}
.p-title {
    flex: 1;
    min-width: 160px;
}
.plan-form {
    display: grid;
    gap: 12px;
    max-width: 920px;
}
.plan-who {
    font-size: 15px;
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: baseline;
}
.plan-who .muted {
    font-size: 12px;
}
.field-gap {
    margin: 0 8px;
}
.subjects {
    display: grid;
    gap: 8px;
    margin: -8px 0 4px;
}
.subject-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.sub-name {
    width: 76px;
    font-weight: 600;
}
.preview {
    margin-top: 18px;
    border-top: 1px dashed var(--sb-border);
    padding-top: 14px;
    display: grid;
    gap: 12px;
}
.preview-head {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}
.day {
    border: 1px solid var(--sb-border);
    border-radius: 12px;
    padding: 10px 12px;
    display: grid;
    gap: 6px;
}
.day-head {
    display: flex;
    gap: 10px;
    align-items: baseline;
}
.plan-item {
    display: flex;
    align-items: center;
    gap: 10px;
}
.dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
}
.pi-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}
.items-field {
    width: 100%;
    display: grid;
    gap: 4px;
}
@media (max-width: 640px) {
    .sub-name {
        width: 100%;
    }
}
</style>
