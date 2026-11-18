<template>
    <n-modal :show="show" preset="card" title="导入教材" style="width: 720px; max-width: calc(100vw - 24px)" :mask-closable="!busy" @update:show="(v: boolean) => emit('update:show', v)">
        <!-- 第一步：选文件 -->
        <template v-if="!parsed && !batch.length">
            <label class="drop" :class="{ over, busy: parsing }" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="onDrop">
                <input ref="inputRef" type="file" multiple :accept="IMPORT_ACCEPT" class="file-input" :disabled="parsing" @change="onPick" />
                <n-spin v-if="parsing" size="small" />
                <span v-else class="drop-emoji">📥</span>
                <b>{{ parsing ? '正在读取文件…' : '点这里选择文件，或把文件拖进来' }}</b>
                <span class="muted small">支持 PDF 电子课本、Excel（.xlsx）、CSV 表格；可以一次选好几个文件，每个文件导入成一本教材</span>
            </label>
            <n-alert v-if="error" type="error" :show-icon="false" class="gap">{{ error }}</n-alert>
            <div class="ways">
                <div class="way">
                    <b>📕 PDF 电子课本</b>
                    <p>自动读出课本的目录（单元和每一课），并可以直接当作“我的课本”里的电子课本来翻。任何年级、任何学科都可以。</p>
                </div>
                <div class="way">
                    <b>📊 Excel / CSV 表格</b>
                    <p>
                        一行一个知识点，适合想把知识点、单词、口算题一起导入的时候。
                        <n-button text type="primary" @click="downloadText('教材导入模板.csv', templateCsv())">下载模板</n-button>
                        （用 Excel 打开填写）
                    </p>
                </div>
            </div>
        </template>

        <!-- 批量：一次选了好几个文件，每个文件一本教材 -->
        <template v-else-if="batch.length">
            <div class="file-line">
                <span class="file-name">📚 一次导入 {{ batch.length }} 个文件，每个文件一本教材</span>
                <n-button size="tiny" quaternary :disabled="busy" @click="reset">重新选择</n-button>
            </div>
            <div class="muted small gap">学科、年级、学期是按文件名猜的，导入前请核对一下。读不出目录的文件不会导入。</div>
            <div class="batch">
                <div v-for="(it, i) in batch" :key="i" class="b-row" :class="it.state">
                    <div class="b-head">
                        <span class="b-name" :title="it.file.name">{{ /\.pdf$/i.test(it.file.name) ? '📕' : '📊' }} {{ it.file.name }}</span>
                        <span class="b-state">
                            <n-spin v-if="it.state === 'parsing' || it.state === 'saving'" :size="14" />
                            <template v-if="it.state === 'wait'">等待读取</template>
                            <template v-else-if="it.state === 'parsing'">正在读取…</template>
                            <template v-else-if="it.state === 'ready'">{{ batchCount(it).units }} 个单元 · {{ batchCount(it).lessons }} 课 · {{ batchCount(it).points }} 个知识点</template>
                            <template v-else-if="it.state === 'saving'">正在导入…</template>
                            <template v-else-if="it.state === 'done'">✅ 已导入{{ it.note }}</template>
                            <template v-else>⚠️ {{ it.error }}</template>
                        </span>
                        <n-button v-if="!busy && it.state !== 'done'" size="tiny" quaternary circle aria-label="不导入这个文件" @click="batch.splice(i, 1)">✕</n-button>
                    </div>
                    <div v-if="it.state === 'ready'" class="meta b-meta">
                        <n-select v-model:value="it.form.subject" :options="subjectOptions" size="small" style="width: 110px" aria-label="学科" />
                        <n-select v-model:value="it.form.grade" :options="GRADES" size="small" style="width: 100px" aria-label="年级" />
                        <n-select v-model:value="it.form.term" :options="termOptions" size="small" style="width: 84px" aria-label="学期" />
                        <n-select v-model:value="it.form.edition" :options="EDITIONS" filterable tag size="small" style="width: 130px" aria-label="版本" placeholder="版本" />
                    </div>
                </div>
            </div>
            <div class="opts">
                <n-checkbox v-model:checked="autoPoints">PDF 按学科给每一课补上基础知识点，导入后马上能排课</n-checkbox>
                <n-checkbox v-if="childId" v-model:checked="attach">同时把 PDF 作为{{ childName }}“我的课本”里的电子课本</n-checkbox>
            </div>
        </template>

        <!-- 第二步：确认 -->
        <template v-else-if="parsed">
            <div class="file-line">
                <span class="file-name">{{ parsed.source === 'pdf' ? '📕' : '📊' }} {{ fileName }}</span>
                <n-button size="tiny" quaternary :disabled="busy" @click="reset">换一个文件</n-button>
            </div>
            <div class="meta">
                <n-select v-model:value="form.subject" :options="subjectOptions" style="width: 120px" aria-label="学科" />
                <n-select v-model:value="form.grade" :options="GRADES" style="width: 110px" aria-label="年级" />
                <n-select v-model:value="form.term" :options="termOptions" style="width: 90px" aria-label="学期" />
                <n-select v-model:value="form.edition" :options="EDITIONS" filterable tag style="width: 140px" aria-label="版本" placeholder="版本" />
            </div>
            <div v-if="targets.length > 1" class="meta">
                <span class="muted">导入到</span>
                <n-select v-model:value="targetId" :options="targets" style="flex: 1; min-width: 220px" />
            </div>
            <n-alert v-if="targetId" type="warning" :show-icon="false" class="gap">会替换这本教材现在的全部内容；已经排好的任务保留，但不再算进课本进度。</n-alert>
            <n-alert v-for="w in parsed.warnings" :key="w" type="info" :show-icon="false" class="gap">{{ w }}</n-alert>

            <template v-if="units.length">
                <div class="summary">
                    读到 <b>{{ count.units }}</b> 个单元、<b>{{ count.lessons }}</b> 课、<b>{{ count.points }}</b> 个知识点
                    <span v-if="parsed.toc === 'outline'" class="muted">（来自 PDF 书签，带页码）</span>
                </div>
                <div class="tree" tabindex="0">
                    <div v-for="(u, ui) in units" :key="ui" class="t-unit">
                        <div class="t-unit-head">
                            <b>{{ [u.no, u.title].filter(Boolean).join(' · ') }}</b>
                            <span v-if="u.points.length" class="muted small">{{ u.points.length }} 个单元知识点</span>
                        </div>
                        <div v-for="(l, li) in u.lessons" :key="li" class="t-lesson">
                            <span>{{ LESSON_KINDS[l.kind].emoji }} {{ [l.no, l.title].filter(Boolean).join(' ') }}</span>
                            <n-tag v-if="l.optional" size="tiny" :bordered="false">略读</n-tag>
                            <span class="muted small">
                                <template v-if="l.page">第 {{ l.page }} 页</template>
                                <template v-else-if="l.pdf_page">PDF 第 {{ l.pdf_page }} 页</template>
                                <template v-if="l.points.length"> · {{ kindsOf(l) }}</template>
                            </span>
                        </div>
                    </div>
                </div>
                <div v-if="parsed.source === 'pdf'" class="opts">
                    <n-checkbox v-model:checked="autoPoints">按学科给每一课补上基础知识点（生字、朗读、背诵、例题、单词……），导入后马上能排课，之后可以改</n-checkbox>
                    <n-checkbox v-if="childId" v-model:checked="attach">同时把这个 PDF 作为{{ childName }}“我的课本”里的电子课本</n-checkbox>
                </div>
            </template>
            <n-alert v-else type="warning" :show-icon="false" class="gap">
                这个文件里没有读到目录，没法直接生成教材。可以换一份带文字和目录的 PDF，或者
                <n-button text type="primary" @click="downloadText('教材导入模板.csv', templateCsv())">下载表格模板</n-button>
                把目录填进去再导入。
            </n-alert>
        </template>

        <template #footer>
            <n-space justify="end">
                <n-button :disabled="busy" @click="emit('update:show', false)">取消</n-button>
                <n-button v-if="batch.length" type="primary" :loading="busy" :disabled="!batchReady.length" @click="submitBatch">导入 {{ batchReady.length }} 本</n-button>
                <n-button v-else-if="parsed" type="primary" :loading="busy" :disabled="!units.length" @click="submit">{{ targetId ? '替换内容' : '导入' }}</n-button>
            </n-space>
        </template>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useMessage } from 'naive-ui';
import { importBook, saveBookFileSetting, uploadBookFile, type CourseBookItem, type CourseTerm, type ImportLesson, type ImportUnit } from '@/api/course';
import { GRADES, gradeLabel, subjectMeta, subjectOptions } from '@/utils/study';
import { LESSON_KINDS, POINT_KINDS, TERMS, termOptions } from '@/utils/course';
import { IMPORT_ACCEPT, countOf, downloadText, parseImportFile, templateCsv, withBasicPoints, type ImportParsed } from '@/utils/courseImport';

/**
 * 导入教材：选文件（PDF 电子课本 / Excel / CSV）→ 核对学科年级和读到的目录 → 导入
 *   文件在浏览器里解析，提交的是整理好的 单元 → 课 → 知识点；PDF 还可以顺手存成家庭电子课本
 */
const props = defineProps<{
    show: boolean;
    /** 当前账号能改的教材（可以选一本替换内容） */
    books: CourseBookItem[];
    /** 默认年级、默认替换哪一本 */
    grade?: number;
    replaceId?: number;
    /** 当前孩子：PDF 作为这个孩子家的电子课本 */
    childId?: number;
    childName?: string;
}>();
const emit = defineEmits<{ 'update:show': [boolean]; done: [number] }>();
const message = useMessage();

const EDITIONS = ['人教版', '统编版', '人教 PEP', '北师大版', '苏教版', '外研版', '沪教版', '译林版'].map((x) => ({ label: x, value: x }));
const COVERS: Record<string, string> = { chinese: '📖', math: '🔢', english: '🔤' };

const inputRef = ref<HTMLInputElement | null>(null);
const over = ref(false);
const parsing = ref(false);
const saving = ref(false);
const busy = computed(() => parsing.value || saving.value);
const error = ref('');
const parsed = ref<ImportParsed | null>(null);
const fileName = ref('');
let file: File | null = null;
const form = reactive({ subject: 'chinese', grade: 3, term: 1 as CourseTerm, edition: '人教版' });
const targetId = ref(0);
const autoPoints = ref(true);
const attach = ref(true);

const targets = computed(() => [{ label: '新建一本教材', value: 0 }, ...props.books.filter((b) => b.editable).map((b) => ({ label: `替换：${b.cover} ${b.title}（${b.edition}）`, value: b.id }))]);
const units = computed(() => {
    const p = parsed.value;
    if (!p) return [];
    return p.source === 'pdf' && autoPoints.value ? withBasicPoints(p.units, form.subject) : p.units;
});
const count = computed(() => countOf(units.value));
const kindsOf = (l: ImportLesson) => l.points.map((x) => POINT_KINDS[x.kind].label).join('、');

const reset = () => {
    parsed.value = null;
    batch.value = [];
    file = null;
    error.value = '';
    if (inputRef.value) inputRef.value.value = '';
};
watch(
    () => props.show,
    (v) => {
        if (!v) return;
        reset();
        form.grade = props.grade ?? 3;
        targetId.value = props.replaceId ?? 0;
        autoPoints.value = true;
        attach.value = true;
    },
);

const read = async (f?: File | null) => {
    if (!f || parsing.value) return;
    error.value = '';
    parsing.value = true;
    try {
        const r = await parseImportFile(f);
        file = f;
        fileName.value = f.name;
        // 文件名里能看出来的学科、年级，替用户选好
        if (r.meta.subject) form.subject = r.meta.subject;
        if (r.meta.grade) form.grade = r.meta.grade;
        if (r.meta.term) form.term = r.meta.term;
        if (r.meta.edition) form.edition = r.meta.edition;
        const target = props.books.find((b) => b.id === targetId.value);
        if (target && !r.meta.subject) Object.assign(form, { subject: target.subject, grade: target.grade, term: target.term, edition: target.edition });
        parsed.value = r;
    } catch (e) {
        error.value = (e as Error).message || '这个文件读不出来';
        if (inputRef.value) inputRef.value.value = '';
    } finally {
        parsing.value = false;
    }
};
const pickFiles = (list?: FileList | null) => {
    const files = Array.from(list ?? []);
    // 从某一本教材点“重新导入”进来的，只替换那一本
    if (files.length > 1 && !props.replaceId) readMany(files);
    else read(files[0]);
};
const onPick = (e: Event) => pickFiles((e.target as HTMLInputElement).files);
const onDrop = (e: DragEvent) => {
    over.value = false;
    pickFiles(e.dataTransfer?.files);
};

// ---------------------------------------------------------------- 批量导入：一个文件一本教材，逐个读取、逐个导入（不同时进行，免得占满电脑）
interface BatchItem {
    file: File;
    state: 'wait' | 'parsing' | 'ready' | 'saving' | 'done' | 'error';
    parsed: ImportParsed | null;
    form: { subject: string; grade: number; term: CourseTerm; edition: string };
    error: string;
    note: string;
}
const MAX_BATCH = 20;
const batch = ref<BatchItem[]>([]);
const batchUnits = (it: BatchItem) => (it.parsed ? (it.parsed.source === 'pdf' && autoPoints.value ? withBasicPoints(it.parsed.units, it.form.subject) : it.parsed.units) : []);
const batchCount = (it: BatchItem) => countOf(batchUnits(it));
const batchReady = computed(() => batch.value.filter((x) => x.state === 'ready'));
const readMany = async (files: File[]) => {
    if (files.length > MAX_BATCH) message.warning(`一次最多 ${MAX_BATCH} 个文件，只取了前 ${MAX_BATCH} 个`);
    batch.value = files.slice(0, MAX_BATCH).map((f) => ({ file: f, state: 'wait', parsed: null, form: { subject: 'chinese', grade: props.grade ?? 3, term: 1, edition: '人教版' }, error: '', note: '' }));
    parsing.value = true;
    try {
        for (const it of batch.value) {
            it.state = 'parsing';
            try {
                const r = await parseImportFile(it.file);
                if (r.meta.subject) it.form.subject = r.meta.subject;
                if (r.meta.grade) it.form.grade = r.meta.grade;
                if (r.meta.term) it.form.term = r.meta.term;
                if (r.meta.edition) it.form.edition = r.meta.edition;
                it.parsed = r;
                if (r.units.length) it.state = 'ready';
                else {
                    it.state = 'error';
                    it.error = '没有读到目录';
                }
            } catch (e) {
                it.state = 'error';
                it.error = (e as Error).message || '读不出来';
            }
        }
    } finally {
        parsing.value = false;
    }
};
const submitBatch = async () => {
    saving.value = true;
    let ok = 0;
    let lastId = 0;
    try {
        for (const it of batch.value) {
            if (it.state !== 'ready' || !it.parsed) continue;
            it.state = 'saving';
            try {
                const r = await importOne(it.parsed, it.file, it.form, batchUnits(it), 0);
                it.note = r.note;
                it.state = 'done';
                lastId = r.id;
                ok++;
            } catch (e) {
                it.state = 'error';
                it.error = (e as Error).message || '导入失败';
            }
        }
    } finally {
        saving.value = false;
    }
    if (!ok) return;
    emit('done', lastId);
    const failed = batch.value.filter((x) => x.state === 'error').length;
    if (failed) message.warning(`导入了 ${ok} 本，${failed} 个文件没有导入，原因见列表`);
    else {
        message.success(`${ok} 本教材都导入好了`);
        emit('update:show', false);
    }
};

/** 导入一本：保存教材内容；是 PDF 且勾了选项时，顺手存成这个孩子的电子课本 */
const importOne = async (p: ImportParsed, f: File | null, meta: { subject: string; grade: number; term: CourseTerm; edition: string }, list: ImportUnit[], replaceId: number) => {
    const old = props.books.find((b) => b.id === replaceId);
    const title = `${subjectMeta(meta.subject).label} ${gradeLabel(meta.grade)}${TERMS[meta.term]}`;
    const r = await importBook({
        id: replaceId || undefined,
        book: { subject: meta.subject, grade: meta.grade, term: meta.term, edition: meta.edition || '人教版', version: old?.version ?? '', title, cover: old?.cover ?? COVERS[meta.subject] ?? '📘' },
        units: list,
    });
    let note = '';
    if (p.source === 'pdf' && attach.value && props.childId && f) {
        try {
            await uploadBookFile({ book_id: r.id, child_id: props.childId, page_count: p.pageCount ?? 0, file: f });
            if (Object.keys(r.marks).length) await saveBookFileSetting({ book_id: r.id, child_id: props.childId, marks: r.marks });
            note = '，电子课本也放好了';
        } catch {
            note = '；电子课本没有存上，可以到“我的课本”里再上传';
        }
    }
    return { ...r, note };
};

const submit = async () => {
    const p = parsed.value;
    if (!p || !units.value.length) return;
    saving.value = true;
    try {
        const r = await importOne(p, file, form, units.value, targetId.value);
        message.success(`导入了 ${r.units} 个单元、${r.lessons} 课、${r.points} 个知识点${r.note}`);
        emit('done', r.id);
        emit('update:show', false);
    } finally {
        saving.value = false;
    }
};
</script>

<style scoped>
.batch {
    display: grid;
    gap: 8px;
    max-height: 46vh;
    overflow: auto;
}
.b-row {
    border: 1px solid var(--sb-border-strong);
    border-radius: 12px;
    padding: 8px 12px;
    display: grid;
    gap: 6px;
}
.b-row.error {
    background: #fff5f5;
    border-color: #ffc9c9;
}
.b-row.done {
    background: var(--sb-accent-soft);
}
.b-head {
    display: flex;
    align-items: center;
    gap: 10px;
}
.b-name {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
    flex: 1;
}
.b-state {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--sb-text-2);
    flex: none;
}
.b-meta {
    margin: 0;
}
.drop {
    position: relative;
    display: grid;
    justify-items: center;
    gap: 6px;
    padding: 28px 16px;
    border: 2px dashed var(--sb-primary-border);
    border-radius: 16px;
    background: var(--sb-fill-2);
    cursor: pointer;
    text-align: center;
    transition:
        background 0.15s,
        border-color 0.15s;
}
.drop:hover,
.drop.over,
.drop:focus-within {
    background: var(--sb-primary-soft);
    border-color: var(--sb-primary);
}
.drop.busy {
    cursor: progress;
}
.drop-emoji {
    font-size: 34px;
    line-height: 1;
}
.file-input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: inherit;
}
.small {
    font-size: 12px;
}
.gap {
    margin-top: 10px;
    font-size: 13px;
}
.ways {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 10px;
    margin-top: 12px;
}
.way {
    border: 1px solid var(--sb-border);
    border-radius: 12px;
    padding: 10px 12px;
}
.way p {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--sb-text-2);
    line-height: 1.7;
}
.file-line {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
}
.file-name {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
}
.summary {
    margin: 12px 0 6px;
}
.tree {
    max-height: 300px;
    overflow: auto;
    border: 1px solid var(--sb-border);
    border-radius: 12px;
    padding: 8px 12px;
    display: grid;
    gap: 8px;
}
.t-unit {
    display: grid;
    gap: 2px;
}
.t-unit-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
}
.t-lesson {
    display: flex;
    align-items: baseline;
    gap: 6px;
    flex-wrap: wrap;
    padding-left: 14px;
    font-size: 13px;
}
.opts {
    display: grid;
    gap: 6px;
    margin-top: 10px;
}
</style>
