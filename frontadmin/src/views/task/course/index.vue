<template>
    <n-card :bordered="false">
        <div class="toolbar">
            <n-select v-model:value="gradeFilter" :options="gradeOptions" style="width: 120px" aria-label="年级" @update:value="onFilter" />
            <n-select v-model:value="subjectFilter" :options="subjectFilterOptions" style="width: 120px" aria-label="学科" @update:value="onFilter" />
            <n-select v-model:value="bookId" :options="bookOptions" placeholder="选择教材" style="width: 260px" @update:value="loadBook" />
            <n-button v-if="canImport" type="primary" @click="openImport()">📥 导入教材</n-button>
            <n-button v-if="book" @click="exportBook">导出表格</n-button>
            <n-button v-if="book && (book.editable || canImport)" type="error" ghost @click="removeBookAsk">🗑 删除教材</n-button>
            <n-button v-if="hiddenList.length" text type="primary" @click="hiddenShow = true">已移除 {{ hiddenList.length }} 本 · 恢复</n-button>
            <template v-if="book && canManage">
                <n-switch v-model:value="storyOn" size="small" />
                <span class="small">📖 故事课</span>
                <template v-if="storyOn">
                    <n-button size="small" @click="story.exportFile()">导出故事课</n-button>
                    <n-button size="small" @click="storyFileRef?.click()">导入故事课</n-button>
                    <input ref="storyFileRef" type="file" accept=".json,application/json" hidden @change="onStoryFile" />
                    <span class="muted small">已上线 {{ story.confirmedCount.value }} 课</span>
                </template>
            </template>
            <span class="spacer" />
            <span v-if="book" class="muted">{{ [book.edition, book.version].filter(Boolean).join(' · ') }} · {{ book.units.length }} 个单元 · {{ pointTotal }} 个知识点</span>
        </div>
        <StoryBatchBar v-if="book && canManage && storyOn && story.editable.value" :story="story" />
        <n-alert type="default" :show-icon="false" class="tip">
            教材从文件导入：<b>PDF 电子课本</b>（自动读目录）或 <b>Excel / CSV 表格</b>（连知识点一起），任何年级都可以。
            <template v-if="!canManage">教材由平台统一导入和维护。</template>
            现代课文只放篇名，古诗、文言等公版作品可以放原文。导入后到「任务中心 → 自动排课」排进主线任务。
        </n-alert>
        <div v-if="book?.editable" class="own-bar">
            <n-tag v-if="book.owner_id" size="small" type="success" :bordered="false">我家导入</n-tag>
            <n-tag v-else size="small" :bordered="false">平台教材</n-tag>
            <n-button v-if="canImport" size="small" quaternary @click="openImport(book.id)">重新导入（替换内容）</n-button>
            <n-button size="small" quaternary @click="openBook(book)">教材信息</n-button>
            <span class="spacer" />
            <n-switch v-model:value="tweak" size="small" />
            <span class="muted small">手动微调</span>
        </div>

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
                    <!-- 没有分课的单元：整个单元一个故事 -->
                    <div v-if="storyOn && !u.lessons.length" class="story-row">
                        <StoryCell :api="story" :unit-id="u.id" :unit-title="u.title" :lesson-id="0" lesson-title="" @edit="openStoryEdit" @outline="openStoryOutline" @learned="openStoryLearned" />
                    </div>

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

                    <div v-for="(l, li) in u.lessons" :key="l.id" class="lesson">
                        <div class="lesson-head">
                            <span class="l-kind">{{ LESSON_KINDS[l.kind].emoji }}</span>
                            <b>{{ l.no ? `${l.no} ` : '' }}{{ l.title }}</b>
                            <n-tag v-if="l.optional" size="tiny" :bordered="false">略读</n-tag>
                            <span v-if="l.author" class="muted small">{{ l.author }}</span>
                            <span v-if="l.page" class="muted small">第 {{ l.page }} 页</span>
                            <n-button v-if="l.content" size="tiny" text @click="toggleContent(l.id)">{{ shownContent.has(l.id) ? '收起原文' : '原文' }}</n-button>
                            <span class="spacer" />
                            <template v-if="canEdit">
                                <n-button size="tiny" text :disabled="li === 0" @click="moveLesson(u, li, -1)">↑</n-button>
                                <n-button size="tiny" text :disabled="li === u.lessons.length - 1" @click="moveLesson(u, li, 1)">↓</n-button>
                                <n-button size="tiny" text @click="openPoint(u, undefined, l.id)">+ 知识点</n-button>
                                <n-button size="tiny" text type="primary" @click="openLesson(u, l)">修改</n-button>
                                <n-button size="tiny" text type="error" @click="removeRow('lesson', l.id, l.title)">删除</n-button>
                            </template>
                        </div>
                        <div v-if="storyOn" class="story-row">
                            <StoryCell :api="story" :unit-id="u.id" :unit-title="u.title" :lesson-id="l.id" :lesson-title="l.title" @edit="openStoryEdit" @outline="openStoryOutline" @learned="openStoryLearned" />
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
            <n-empty v-else-if="!bookLoading" :description="emptyText" style="padding: 40px 0">
                <template v-if="canImport" #extra>
                    <n-button type="primary" @click="openImport()">📥 导入教材</n-button>
                </template>
            </n-empty>
        </n-spin>
    </n-card>

    <CourseImport v-model:show="importShow" :books="books" :grade="gradeFilter || family.current?.grade" :replace-id="importReplace" :child-id="family.currentId || undefined" :child-name="family.current?.nickname || family.current?.name" @done="onImported" />

    <!-- 故事课：改脚本（JSON，格式同孩子端 PopLesson；保存后上线状态不变） -->
    <n-modal v-model:show="storyEditShow" preset="card" :title="`改脚本：${storyEditRow?.title || ''}`" style="width: 860px; max-width: calc(100vw - 24px)">
        <n-alert type="default" :show-icon="false" class="tip">
            能改讲的话（say）、选项（options / answer）、作业（homework）等。纸片坐标：右页 x 650～1150、y 260～600。答案是一个数的选择题写 calc（算式，或 count(纸片 id 前缀) 数书页上的纸片），保存时程序会核对数学、改正标错的答案；孩子端还会再检查一遍，不认识的内容不演。
        </n-alert>
        <n-input v-model:value="storyEditText" type="textarea" :autosize="{ minRows: 16, maxRows: 28 }" style="font-family: ui-monospace, Consolas, monospace; font-size: 12px" />
        <template #footer>
            <n-space justify="end">
                <n-button @click="storyEditShow = false">取消</n-button>
                <n-button type="primary" :loading="saving" @click="submitStoryEdit">保存</n-button>
            </n-space>
        </template>
    </n-modal>

    <!-- 故事课：拆解单（先拆课本再写故事；改了可以照它重写） -->
    <StoryOutline v-model:show="storyOutlineShow" :api="story" :target="storyOutlineTarget" />
    <StoryLearned v-model:show="storyLearnedShow" :api="story" :row="storyLearnedRow" />

    <!-- 从自己家移除的平台教材 -->
    <n-modal v-model:show="hiddenShow" preset="card" title="已移除的平台教材" style="width: 480px; max-width: calc(100vw - 24px)">
        <div v-for="b in hiddenList" :key="b.id" class="hidden-row">
            <span>{{ b.cover }} {{ b.title }}（{{ b.edition }}）</span>
            <n-button size="small" type="primary" secondary @click="restoreBook(b.id)">恢复</n-button>
        </div>
        <p class="muted small">恢复后，孩子的“我的课本”和自动排课里会重新出现；原来的学习进度都还在。</p>
    </n-modal>

    <!-- 教材 -->
    <n-modal v-model:show="bookShow" preset="card" title="教材信息" style="width: 520px; max-width: calc(100vw - 24px)">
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
            <n-form-item label="电子课本">
                <div class="items-field">
                    <n-input v-model:value="bookForm.ebook_url" placeholder="官方电子课本地址" />
                    <span class="muted small">国家中小学智慧教育平台“教材”里找到这一册，复制地址栏链接；默认是教材专区首页</span>
                </div>
            </n-form-item>
            <n-form-item label="状态">
                <n-switch v-model:value="bookForm.status" :checked-value="1" :unchecked-value="0"><template #checked>启用</template><template #unchecked>停用</template></n-switch>
            </n-form-item>
        </n-form>
        <template #footer>
            <n-space justify="end">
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
                <n-input-number v-model:value="lessonForm.page" clearable :min="1" :max="300" :show-button="false" placeholder="页码" style="width: 110px; margin-left: 8px"><template #prefix>第</template><template #suffix>页</template></n-input-number>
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
import { computed, ref } from 'vue';
import { useDialog, useMessage } from 'naive-ui';
import {
    bookDetail,
    hideBook,
    listBooks,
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
} from '@/api/course';
import { useUserStore } from '@/store/user';
import { useFamilyStore } from '@/store/family';
import { GRADES, gradeLabel, subjectMeta, subjectOptions } from '@/utils/study';
import CourseImport from '@/components/course/CourseImport.vue';
import StoryCell from '@/components/course/StoryCell.vue';
import StoryBatchBar from '@/components/course/StoryBatchBar.vue';
import StoryOutline from '@/components/course/StoryOutline.vue';
import StoryLearned from '@/components/course/StoryLearned.vue';
import { useCourseStory } from '@/components/course/story';
import type { CourseStory } from '@/api/course';
import { bookToCsv, downloadText } from '@/utils/courseImport';
import { ITEM_TIPS, LESSON_KINDS, POINT_KINDS, POINT_LEVELS, TERMS, lessonKindOptions, pointKindOptions, pointLevelOptions, termOptions } from '@/utils/course';

const store = useUserStore();
const family = useFamilyStore();
const message = useMessage();
const dialog = useDialog();
/** 管理员：能改平台教材；家长：能导入自己家的教材 */
const canManage = computed(() => store.can('course:manage:edit'));
// 教材只由平台导入（家长不能导入）：要有编辑教材内容的权限
const canImport = canManage;
/** 手动微调：默认关着，教材内容以导入的文件为准；打开后才显示逐条修改的按钮 */
const tweak = ref(false);
const canEdit = computed(() => !!book.value?.editable && tweak.value);
const saving = ref(false);

// ---------------------------------------------------------------- 教材内容
const books = ref<CourseBookItem[]>([]);
const bookId = ref<number | null>(null);
const book = ref<CourseBookDetail | null>(null);
const bookLoading = ref(false);
const gradeFilter = ref(0);
const subjectFilter = ref('');
const gradeOptions = computed(() => [{ label: '全部年级', value: 0 }, ...GRADES.map((g) => ({ label: `${g.label}${books.value.some((b) => b.grade === g.value) ? '' : '（暂无）'}`, value: g.value }))]);
const subjectFilterOptions = [{ label: '全部学科', value: '' }, ...subjectOptions];
const shownBooks = computed(() => books.value.filter((b) => (!gradeFilter.value || b.grade === gradeFilter.value) && (!subjectFilter.value || b.subject === subjectFilter.value)));
const bookOptions = computed(() => shownBooks.value.map((b) => ({ label: `${b.cover} ${b.title}（${b.edition}）${b.owner_id ? ' · 我家导入' : ''}${b.status ? '' : ' · 停用'}`, value: b.id })));
const emptyText = computed(() => `${gradeFilter.value ? gradeLabel(gradeFilter.value) : ''}${subjectFilter.value ? subjectMeta(subjectFilter.value).label : ''}还没有教材${canImport.value ? '，导入一本吧' : ''}`);
const onFilter = () => {
    if (!shownBooks.value.some((b) => b.id === bookId.value)) {
        bookId.value = shownBooks.value[0]?.id ?? null;
        loadBook();
    }
};

// 导入 / 导出
const importShow = ref(false);
const importReplace = ref(0);
const openImport = (replaceId = 0) => {
    importReplace.value = replaceId;
    importShow.value = true;
};
const onImported = async (id: number) => {
    books.value = await listBooks();
    const b = books.value.find((x) => x.id === id);
    // 导入的可能是别的年级：筛选条件跟着换过去
    if (b && gradeFilter.value) gradeFilter.value = b.grade;
    if (b && subjectFilter.value) subjectFilter.value = b.subject;
    bookId.value = id;
    await loadBook();
};
const exportBook = () => book.value && downloadText(`${book.value.title}（${book.value.edition}）.csv`, bookToCsv(book.value));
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

// 删除：自己能改的教材整本删掉；平台教材（家长）只是从自己家移除，可以恢复
const hiddenList = ref<CourseBookItem[]>([]);
const hiddenShow = ref(false);
const loadHidden = async () => {
    hiddenList.value = canImport.value ? await listBooks({ hidden: 1 }).catch(() => []) : [];
    if (!hiddenList.value.length) hiddenShow.value = false;
};
const removeBookAsk = () => {
    const b = book.value;
    if (!b) return;
    if (b.editable) return removeRow('book', b.id, b.title);
    dialog.warning({
        title: '从我家移除',
        content: `「${b.title}」是平台教材，所有家庭共用。移除后自己家的课程库、“我的课本”和自动排课里不再显示它，已经排好的任务和学习进度都保留，随时可以恢复。`,
        positiveText: '移除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await hideBook(b.id, true);
            message.success('已从我家移除');
            bookId.value = null;
            await loadBooks();
        },
    });
};
const restoreBook = async (id: number) => {
    await hideBook(id, false);
    message.success('已恢复');
    bookId.value = id;
    await loadBooks();
};

const loadBooks = async () => {
    books.value = await listBooks();
    loadHidden();
    if (!shownBooks.value.some((b) => b.id === bookId.value)) {
        // 默认显示当前孩子年级的第一本
        const grade = family.current?.grade;
        bookId.value = (shownBooks.value.find((b) => b.grade === grade) ?? shownBooks.value[0])?.id ?? null;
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
// ---------------------------------------------------------------- 图画书故事课（管理员：本地生成（写好直接上线）、预览、合成声音、导出；生产导入）
const storyOn = ref(false);
const story = useCourseStory(book, storyOn);
const storyFileRef = ref<HTMLInputElement | null>(null);
const onStoryFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (f) await story.importFile(f);
};
const storyEditShow = ref(false);
const storyEditRow = ref<CourseStory | null>(null);
const storyEditText = ref('');
const openStoryEdit = async (row: CourseStory) => {
    storyEditRow.value = row;
    storyEditText.value = await story.script(row);
    storyEditShow.value = true;
};
const storyOutlineShow = ref(false);
const storyOutlineTarget = ref<{ row: CourseStory; unitId: number; lessonId: number } | null>(null);
const openStoryOutline = (t: { row: CourseStory; unitId: number; lessonId: number }) => {
    storyOutlineTarget.value = t;
    storyOutlineShow.value = true;
};
const storyLearnedShow = ref(false);
const storyLearnedRow = ref<CourseStory | null>(null);
const openStoryLearned = (row: CourseStory) => {
    storyLearnedRow.value = row;
    storyLearnedShow.value = true;
};
const submitStoryEdit = async () => {
    if (!storyEditRow.value) return;
    saving.value = true;
    try {
        if (await story.saveScript(storyEditRow.value, storyEditText.value)) storyEditShow.value = false;
    } finally {
        saving.value = false;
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
// 单元里的课调先后（新加的课排在最后；英语第六单元新加的课要排到 Revision 前面，01-01）
const moveLesson = async (u: CourseUnitTree, i: number, d: number) => {
    const lessons = [...u.lessons];
    const [x] = lessons.splice(i, 1);
    lessons.splice(i + d, 0, x);
    await sortCourse('lesson', lessons.map((l) => l.id));
    u.lessons = lessons;
};

type RowType = 'book' | 'unit' | 'lesson' | 'point';
const REMOVERS: Record<RowType, (id: number) => Promise<unknown>> = { book: removeBook, unit: removeUnit, lesson: removeLesson, point: removePoint };
const ROW_NAMES: Record<RowType, string> = { book: '教材', unit: '单元', lesson: '课', point: '知识点' };
const removeRow = (type: RowType, id: number, name: string) =>
    dialog.warning({
        title: `删除${ROW_NAMES[type]}`,
        content: type === 'point' ? `确定删除「${name}」吗？已经排好的任务会保留，但不再算进课本进度。` : type === 'book' ? `确定删除整本「${name.trim()}」吗？里面的单元、课和知识点会一起删掉；已经排好的任务会保留，但不再算进课本进度。` : `确定删除「${name.trim()}」吗？`,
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
const EBOOK_HOME = 'https://basic.smartedu.cn/tchMaterial';
const bookForm = ref<Omit<CourseBook, 'created_on' | 'sort' | 'owner_id'>>({ id: 0, edition: '人教版', version: '', subject: 'chinese', grade: 3, term: 1, title: '', cover: '📖', ebook_url: EBOOK_HOME, status: 1 });
const openBook = (b: CourseBook) => {
    bookForm.value = { id: b.id, edition: b.edition, version: b.version, subject: b.subject, grade: b.grade, term: b.term, title: b.title, cover: b.cover, ebook_url: b.ebook_url, status: b.status };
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
const lessonForm = ref<Omit<CourseLesson, 'sort'>>({ id: 0, unit_id: 0, kind: 'text', no: '', title: '', optional: false, author: '', content: '', page: null });
const openLesson = (u: CourseUnitTree, l?: CourseLesson) => {
    lessonForm.value = l ? { ...l } : { id: 0, unit_id: u.id, kind: 'text', no: '', title: '', optional: false, author: '', content: '', page: null };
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

// 换孩子时默认显示这个孩子年级的教材由 loadBooks 处理
(async () => {
    await family.load().catch(() => undefined);
    await loadBooks();
})();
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
.hidden-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 0;
    border-bottom: 1px solid var(--sb-border);
}
.own-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    margin-bottom: 12px;
}
.tip {
    margin-bottom: 12px;
    font-size: 13px;
}
.small {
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
.story-row {
    margin: 4px 0 2px 26px;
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
.items-field {
    width: 100%;
    display: grid;
    gap: 4px;
}
</style>
