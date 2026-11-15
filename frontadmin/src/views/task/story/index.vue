<template>
    <n-card :bordered="false">
        <n-tabs v-model:value="tab" type="line" animated @update:value="onTab">
            <n-tab-pane name="list" tab="📚 故事列表">
                <div class="toolbar">
                    <n-select v-model:value="query.category" :options="storyCategoryOptions" clearable placeholder="分类" style="width: 140px" @update:value="search" />
                    <n-select v-model:value="query.region" :options="storyRegionOptions" clearable placeholder="中国 / 世界" style="width: 130px" @update:value="search" />
                    <n-select v-model:value="query.era" :options="eraFilterOptions" clearable placeholder="时代" style="width: 170px" @update:value="search" />
                    <n-input v-model:value="query.keyword" clearable placeholder="标题 / 简介" style="width: 200px" @keydown.enter="search" @clear="search" />
                    <n-button @click="search">查询</n-button>
                    <span class="spacer" />
                    <n-popover v-if="store.can('story:manage:add')" trigger="click" placement="bottom-end" :show="genShow" @update:show="(v: boolean) => (genShow = v)">
                        <template #trigger>
                            <n-button type="warning">✨ AI 写故事</n-button>
                        </template>
                        <div class="gen">
                            <n-input v-model:value="gen.topic" placeholder="主题，如：后羿射日、孔融让梨、毕方鸟、牛顿和苹果" :maxlength="30" />
                            <n-space>
                                <n-select v-model:value="gen.category" :options="storyCategoryOptions" style="width: 140px" />
                                <n-select v-model:value="gen.grade" :options="GRADES" style="width: 110px" />
                            </n-space>
                            <n-space>
                                <n-select v-model:value="gen.region" :options="storyRegionOptions" style="width: 110px" />
                                <n-select v-model:value="gen.era" :options="eraOptionsOf(gen.region)" style="width: 140px" />
                            </n-space>
                            <n-button type="primary" :loading="generating" :disabled="!gen.topic.trim()" @click="generate">生成草稿</n-button>
                            <span class="muted">AI 生成分段和思考题，打开编辑器检查后再保存。历史故事请核对史实。</span>
                        </div>
                    </n-popover>
                    <n-button v-permission="'story:manage:add'" type="primary" @click="openForm()">新增故事</n-button>
                </div>
                <n-data-table remote :columns="columns" :data="list" :loading="loading" :pagination="pagination" :row-key="(r: StoryItem) => r.id" :scroll-x="1040" />
            </n-tab-pane>

            <n-tab-pane name="events" tab="📅 历史大事">
                <EventManager ref="eventsRef" />
            </n-tab-pane>

            <n-tab-pane name="reads" tab="💬 阅读记录">
                <div class="toolbar">
                    <span class="muted">孩子读了哪些故事、思考题答得怎样，以及在“说一说”里的想法和导师的回应</span>
                </div>
                <n-spin :show="readsLoading">
                    <div class="reads">
                        <div v-for="r in reads" :key="r.id" class="read">
                            <div class="read-head">
                                <n-tag size="small" :bordered="false" :color="{ color: '#f8f9fa', textColor: STORY_CATEGORIES[r.category].color }">{{ STORY_CATEGORIES[r.category].label }}</n-tag>
                                <b>《{{ r.story_title }}》</b>
                                <span class="muted">{{ r.child_name }} · {{ formatTime(r.created_on) }} · {{ r.minutes }} 分钟</span>
                                <span class="spacer" />
                                <span v-if="r.total" class="pill">🧠 {{ r.correct }}/{{ r.total }}</span>
                                <span v-if="r.predicted" class="pill">🔮 猜中 {{ r.predicted }}</span>
                                <span v-if="r.points" class="pill orange">+{{ r.points }} ⭐</span>
                            </div>
                            <div v-for="(t, i) in r.thoughts" :key="i" class="thought">
                                <div class="t-q">💬 {{ t.prompt }}</div>
                                <div class="t-a">🙋 {{ t.answer }}</div>
                                <div class="t-r">🦉 {{ t.reply }}</div>
                            </div>
                            <div v-if="!r.thoughts.length" class="muted small">这次没有在“说一说”里留下想法</div>
                        </div>
                        <n-empty v-if="!reads.length && !readsLoading" description="还没有阅读记录" />
                    </div>
                    <n-pagination v-if="readsTotal > readsQuery.page_size" v-model:page="readsQuery.page" :page-size="readsQuery.page_size" :item-count="readsTotal" style="margin-top: 12px; justify-content: flex-end" @update:page="loadReads" />
                </n-spin>
            </n-tab-pane>
        </n-tabs>
    </n-card>

    <!-- 编辑 -->
    <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改故事' : '新增故事'" style="width: 860px; max-width: calc(100vw - 24px)" :mask-closable="false">
        <n-spin :show="formLoading">
            <n-form label-placement="left" label-width="84" class="form">
                <div class="form-grid">
                    <n-form-item label="标题" required>
                        <n-input v-model:value="form.title" :maxlength="30" placeholder="如：精卫填海" />
                    </n-form-item>
                    <n-form-item label="分类">
                        <n-select v-model:value="form.category" :options="storyCategoryOptions" />
                    </n-form-item>
                    <n-form-item label="封面">
                        <n-input v-model:value="form.cover" :maxlength="4" placeholder="🐦" style="width: 80px" />
                        <n-input v-model:value="form.source" placeholder="出处，如《山海经·北山经》" style="margin-left: 8px" />
                    </n-form-item>
                    <n-form-item label="适合">
                        <n-select v-model:value="form.grade_min" :options="GRADES" style="width: 100px" />
                        <span class="dash">~</span>
                        <n-select v-model:value="form.grade_max" :options="GRADES" style="width: 100px" />
                    </n-form-item>
                    <n-form-item label="时代">
                        <n-select v-model:value="form.region" :options="storyRegionOptions" style="width: 110px" />
                        <n-select v-model:value="form.era" :options="eraOptionsOf(form.region)" style="margin-left: 8px" />
                    </n-form-item>
                    <n-form-item label="时间">
                        <n-input-number v-model:value="form.year" clearable :min="-5000" :max="2100" :show-button="false" placeholder="年份" style="width: 96px" />
                        <n-input v-model:value="form.year_label" :maxlength="24" :placeholder="autoYearLabel || '如：东汉 · 公元 132 年'" style="margin-left: 8px" />
                    </n-form-item>
                    <n-form-item label="时长 / 积分">
                        <n-input-number v-model:value="form.minutes" :min="1" :max="30" style="width: 110px"><template #suffix>分钟</template></n-input-number>
                        <n-input-number v-model:value="form.points" :min="0" :max="100" style="width: 110px; margin-left: 8px"><template #suffix>⭐</template></n-input-number>
                    </n-form-item>
                    <n-form-item label="状态">
                        <n-switch v-model:value="form.status" :checked-value="1" :unchecked-value="0"><template #checked>上架</template><template #unchecked>下架</template></n-switch>
                    </n-form-item>
                </div>
                <div class="muted year-tip">年份公元前填负数（如 -250），神话传说留空；时间说明不填时自动生成，显示在时间长河和故事卡片上。</div>
                <GeoFields v-model="form" />
                <n-form-item label="简介">
                    <n-input v-model:value="form.summary" :maxlength="60" placeholder="一句话简介，显示在故事卡片上" />
                </n-form-item>
                <n-form-item label="标签">
                    <n-dynamic-tags v-model:value="form.tags" />
                </n-form-item>
                <n-form-item label="异兽图鉴">
                    <n-switch :value="!!form.creature" @update:value="toggleCreature" />
                    <span class="muted" style="margin-left: 8px">读完解锁一张图鉴卡片（适合山海经、神话）</span>
                </n-form-item>
                <div v-if="form.creature" class="creature-form">
                    <n-input v-model:value="form.creature.emoji" :maxlength="4" placeholder="🐉" style="width: 70px" />
                    <n-input v-model:value="form.creature.name" placeholder="名称" style="width: 120px" />
                    <n-input v-model:value="form.creature.trait" placeholder="一句话特征，如 人脸蛇身" />
                    <n-input v-model:value="form.creature.desc" type="textarea" :autosize="{ minRows: 1, maxRows: 3 }" placeholder="图鉴介绍" class="full" />
                </div>

                <div class="seg-head">
                    <b>故事分段</b>
                    <span class="muted">每段 50~100 字最适合孩子阅读；思考题建议每篇 2~4 个，至少一个「说一说」</span>
                </div>
                <div class="segs">
                    <div v-for="(sg, i) in form.segments" :key="i" class="seg">
                        <div class="seg-row">
                            <span class="no">{{ i + 1 }}</span>
                            <n-input v-model:value="sg.emoji" :maxlength="4" placeholder="🌊" style="width: 64px" />
                            <n-input v-model:value="sg.text" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" placeholder="这一段的故事内容" />
                            <div class="seg-ops">
                                <n-button size="tiny" quaternary :disabled="i === 0" @click="moveSeg(i, -1)">↑</n-button>
                                <n-button size="tiny" quaternary :disabled="i === form.segments.length - 1" @click="moveSeg(i, 1)">↓</n-button>
                                <n-button size="tiny" quaternary type="error" :disabled="form.segments.length <= 1" @click="form.segments.splice(i, 1)">✕</n-button>
                            </div>
                        </div>
                        <div v-if="!sg.question" class="seg-q-add">
                            <n-dropdown trigger="click" :options="kindDropdown" @select="(k: StoryQuestionKind) => addQuestion(sg, k)">
                                <n-button size="tiny" dashed>+ 思考题</n-button>
                            </n-dropdown>
                        </div>
                        <div v-else class="seg-q">
                            <div class="seg-row">
                                <n-select v-model:value="sg.question.kind" :options="storyKindOptions" size="small" style="width: 120px" @update:value="(k: StoryQuestionKind) => onKind(sg, k)" />
                                <n-input v-model:value="sg.question.prompt" size="small" placeholder="题目" />
                                <n-button size="tiny" quaternary type="error" @click="sg.question = null">移除</n-button>
                            </div>
                            <template v-if="sg.question.kind !== 'open'">
                                <div v-for="(_, j) in sg.question.options" :key="j" class="opt">
                                    <n-radio :checked="sg.question.answer === j" @update:checked="sg.question.answer = j" />
                                    <n-input v-model:value="sg.question.options[j]" size="small" :placeholder="`选项 ${j + 1}`" />
                                    <n-button size="tiny" quaternary :disabled="sg.question.options.length <= 2" @click="removeOpt(sg.question, j)">✕</n-button>
                                </div>
                                <n-space align="center">
                                    <n-button v-if="sg.question.options.length < 4" size="tiny" dashed @click="sg.question.options.push('')">+ 选项</n-button>
                                    <span class="muted">{{ sg.question.kind === 'predict' ? '选中的是故事里真实发生的结果，下一页揭晓' : '选中圆点为正确答案' }}</span>
                                </n-space>
                                <n-input v-model:value="sg.question.explain" size="small" placeholder="讲解（答完后展示）" />
                            </template>
                            <n-input v-else v-model:value="sg.question.ai_hint" size="small" placeholder="给 AI 导师的回应要点（孩子看不到），如：强调不要自己下水救人" />
                        </div>
                    </div>
                    <n-button dashed block @click="form.segments.push(blankSeg())">+ 添加一段</n-button>
                </div>
            </n-form>
        </n-spin>
        <template #footer>
            <n-space justify="end">
                <n-button @click="formShow = false">取消</n-button>
                <n-button @click="preview(formToStory())">预览</n-button>
                <n-button type="primary" :loading="saving" @click="save">保存</n-button>
            </n-space>
        </template>
    </n-modal>

    <!-- 预览 -->
    <n-modal v-model:show="previewShow">
        <div class="reader-box">
            <StoryReader v-if="previewStory" :story="previewStory" preview @close="previewShow = false" />
        </div>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, h, nextTick, reactive, ref, watch } from 'vue';
import { NButton, NSpace, NSwitch, NTag, useDialog, useMessage, type DataTableColumns } from 'naive-ui';
import StoryReader from '@/components/story/StoryReader.vue';
import EventManager from '@/components/story/EventManager.vue';
import GeoFields from '@/components/story/GeoFields.vue';
import {
    addStory,
    editStory,
    generateStory,
    listStories,
    listStoryReads,
    removeStory,
    storyDetail,
    type Story,
    type StoryEra,
    type StoryItem,
    type StoryQuestion,
    type StoryQuestionKind,
    type StoryRead,
    type StoryRegion,
    type StorySegment,
} from '@/api/story';
import { useUserStore } from '@/store/user';
import { useFamilyStore } from '@/store/family';
import { usePagedTable } from '@/utils/table';
import { formatTime } from '@/utils/format';
import { GRADES } from '@/utils/study';
import { STORY_CATEGORIES, STORY_ERAS, STORY_QUESTION_KINDS, STORY_REGIONS, eraName, storyCategoryOptions, storyKindOptions, storyRegionOptions, yearText } from '@/utils/story';

const store = useUserStore();
const family = useFamilyStore();
const message = useMessage();
const dialog = useDialog();
const tab = ref('list');

// ---------------------------------------------------------------- 列表
const query = reactive<{ category: string | null; region: string | null; era: string | null; keyword: string }>({ category: null, region: null, era: null, keyword: '' });
const eraOptionsOf = (region: StoryRegion) => STORY_ERAS.map((e) => ({ label: `${e.emoji} ${e[region].name}`, value: e.key }));
const eraFilterOptions = STORY_ERAS.map((e) => ({ label: `${e.emoji} ${e.cn.name} / ${e.world.name}`, value: e.key }));
const { list, loading, pagination, load, search } = usePagedTable<StoryItem>((p) => listStories({ ...p, ...query }));
load();

const toggleStatus = async (r: StoryItem, v: number) => {
    const full = await storyDetail(r.id);
    await editStory({ ...full, status: v as 0 | 1 });
    r.status = v as 0 | 1;
    message.success(v ? '已上架' : '已下架');
};

const columns: DataTableColumns<StoryItem> = [
    {
        title: '故事',
        key: 'title',
        width: 260,
        render: (r) =>
            h('div', { class: 'cell-story' }, [
                h('span', { class: 'cell-cover', style: { background: STORY_CATEGORIES[r.category].bg } }, r.cover),
                h('div', null, [h('b', null, r.title), h('div', { class: 'cell-sum' }, r.summary)]),
            ]),
    },
    { title: '分类', key: 'category', width: 100, render: (r) => h('span', { style: { color: STORY_CATEGORIES[r.category].color } }, `${STORY_CATEGORIES[r.category].emoji} ${STORY_CATEGORIES[r.category].label}`) },
    {
        title: '时代',
        key: 'era',
        width: 170,
        render: (r) =>
            h('div', { style: 'display:flex;flex-direction:column;line-height:1.5' }, [
                h('span', null, `${STORY_REGIONS[r.region].emoji} ${eraName(r.era, r.region)}`),
                r.year_label ? h('span', { style: 'font-size:12px;color:#868e96' }, r.year_label) : null,
            ]),
    },
    { title: '年级', key: 'grade', width: 90, render: (r) => `${r.grade_min}~${r.grade_max} 年级` },
    { title: '内容', key: 'segment_count', width: 120, render: (r) => `${r.segment_count} 段 · ${r.question_count} 题` },
    { title: '图鉴', key: 'creature', width: 100, render: (r) => (r.creature ? `${r.creature.emoji} ${r.creature.name}` : '—') },
    { title: '阅读', key: 'read_count', width: 70 },
    {
        title: '状态',
        key: 'status',
        width: 80,
        render: (r) =>
            store.can('story:manage:edit')
                ? h(NSwitch, { size: 'small', value: r.status, checkedValue: 1, uncheckedValue: 0, onUpdateValue: (v: number) => toggleStatus(r, v) })
                : h(NTag, { size: 'small', bordered: false, type: r.status ? 'success' : 'default' }, () => (r.status ? '上架' : '下架')),
    },
    {
        title: '操作',
        key: 'actions',
        width: 160,
        fixed: 'right',
        render: (r) =>
            h(NSpace, { size: 4 }, () => [
                h(NButton, { size: 'small', text: true, onClick: async () => preview(await storyDetail(r.id)) }, () => '预览'),
                store.can('story:manage:edit') && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(r) }, () => '修改'),
                store.can('story:manage:remove') && h(NButton, { size: 'small', text: true, type: 'error', onClick: () => remove(r) }, () => '删除'),
            ]),
    },
];

const remove = (r: StoryItem) =>
    dialog.warning({
        title: '删除故事',
        content: `确定删除《${r.title}》吗？孩子的阅读记录会保留。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeStory(r.id);
            message.success('已删除');
            load();
        },
    });

// ---------------------------------------------------------------- 编辑
type Form = Omit<Story, 'read_count' | 'created_on'>;
const blankSeg = (): StorySegment => ({ emoji: '📖', text: '', question: null });
const empty = (): Form => ({
    id: 0,
    category: 'history',
    region: 'cn',
    era: 'axial',
    year: null,
    year_label: '',
    place: '',
    lon: null,
    lat: null,
    route: [],
    title: '',
    cover: '📖',
    summary: '',
    source: '',
    grade_min: 1,
    grade_max: 6,
    minutes: 4,
    points: 5,
    tags: [],
    segments: [blankSeg()],
    creature: null,
    status: 1,
});
const formShow = ref(false);
const formLoading = ref(false);
const saving = ref(false);
const form = ref<Form>(empty());

const openForm = async (r?: StoryItem, draft?: Partial<Story>) => {
    form.value = { ...empty(), ...(draft ?? {}) } as Form;
    formShow.value = true;
    if (r) {
        formLoading.value = true;
        try {
            // 深拷贝，取消编辑不影响原数据
            form.value = JSON.parse(JSON.stringify(await storyDetail(r.id)));
        } finally {
            formLoading.value = false;
        }
    }
};
const moveSeg = (i: number, d: number) => {
    const [x] = form.value.segments.splice(i, 1);
    form.value.segments.splice(i + d, 0, x);
};
const kindDropdown = storyKindOptions.map((o) => ({ label: `${o.label} · ${STORY_QUESTION_KINDS[o.value as StoryQuestionKind].tip}`, key: o.value }));
const addQuestion = (sg: StorySegment, kind: StoryQuestionKind) => {
    sg.question = { kind, prompt: '', options: kind === 'open' ? [] : ['', '', ''], answer: kind === 'open' ? -1 : 0, explain: '', ai_hint: '' };
};
const onKind = (sg: StorySegment, kind: StoryQuestionKind) => {
    const q = sg.question!;
    if (kind === 'open') Object.assign(q, { options: [], answer: -1 });
    else if (!q.options.length) Object.assign(q, { options: ['', '', ''], answer: 0 });
};
const removeOpt = (q: StoryQuestion, j: number) => {
    q.options.splice(j, 1);
    if (q.answer === j) q.answer = 0;
    else if (q.answer > j) q.answer--;
};
const toggleCreature = (on: boolean) => {
    form.value.creature = on ? { name: '', emoji: '🐾', trait: '', desc: '' } : null;
};
// 时间说明没填时按“时期 · 年份”生成
const autoYearLabel = computed(() => {
    const f = form.value;
    const name = eraName(f.era, f.region);
    return f.year === null ? name : `${name} · ${yearText(f.year)}`;
});
watch(
    () => form.value.category,
    (c) => {
        if (c === 'shanhai') Object.assign(form.value, { region: 'cn', era: 'legend', year: null });
    },
);
const formToStory = (): Story => ({ ...form.value, year_label: form.value.year_label.trim() || autoYearLabel.value, read_count: 0, created_on: 0 });

const invalid = (): string => {
    const f = form.value;
    if (!f.title.trim()) return '请填写标题';
    if (f.grade_min > f.grade_max) return '适合年级的范围不对';
    if (f.creature && !f.creature.name.trim()) return '请填写异兽名称';
    for (let i = 0; i < f.segments.length; i++) {
        const sg = f.segments[i];
        if (!sg.text.trim()) return `第 ${i + 1} 段还没有内容`;
        const q = sg.question;
        if (!q) continue;
        if (!q.prompt.trim()) return `第 ${i + 1} 段的思考题没有题目`;
        if (q.kind !== 'open' && q.options.some((o) => !o.trim())) return `第 ${i + 1} 段的思考题有空选项`;
        if (q.kind === 'predict' && i === f.segments.length - 1) return '预测题要在下一段揭晓，不能放在最后一段';
    }
    return '';
};
const save = async () => {
    const err = invalid();
    if (err) {
        message.warning(err);
        return;
    }
    saving.value = true;
    try {
        const data = { ...formToStory(), title: form.value.title.trim() };
        if (data.id) await editStory(data);
        else await addStory(data);
        message.success('已保存');
        formShow.value = false;
        load();
    } finally {
        saving.value = false;
    }
};

// ---------------------------------------------------------------- AI 写故事
const genShow = ref(false);
const generating = ref(false);
const gen = reactive({ topic: '', category: 'shanhai' as Story['category'], grade: 3, region: 'cn' as StoryRegion, era: 'legend' as StoryEra });
const generate = async () => {
    generating.value = true;
    try {
        const draft = await generateStory({ topic: gen.topic.trim(), category: gen.category, grade: gen.grade, region: gen.region, era: gen.era });
        genShow.value = false;
        gen.topic = '';
        openForm(undefined, draft);
        message.info('AI 草稿已生成，请补充和检查内容后保存');
    } finally {
        generating.value = false;
    }
};

// ---------------------------------------------------------------- 预览
const previewShow = ref(false);
const previewStory = ref<Story | null>(null);
const preview = (s: Story) => {
    previewStory.value = s;
    previewShow.value = true;
};

// ---------------------------------------------------------------- 阅读记录
const reads = ref<StoryRead[]>([]);
const readsLoading = ref(false);
const readsTotal = ref(0);
const readsQuery = reactive({ page: 1, page_size: 10 });
const loadReads = async () => {
    readsLoading.value = true;
    try {
        await family.load().catch(() => undefined);
        const r = await listStoryReads({ ...readsQuery, child_id: family.currentId || undefined });
        reads.value = r.list;
        readsTotal.value = r.pager.total_rows;
    } finally {
        readsLoading.value = false;
    }
};
const eventsRef = ref<InstanceType<typeof EventManager> | null>(null);
const onTab = (v: string) => {
    if (v === 'reads') loadReads();
    if (v === 'events') nextTick(() => eventsRef.value?.load());
};
</script>

<style scoped>
.year-tip {
    font-size: 12px;
    margin: -8px 0 12px 84px;
}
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
.gen {
    display: grid;
    gap: 10px;
    width: 300px;
}
:deep(.cell-story) {
    display: flex;
    gap: 10px;
    align-items: center;
}
:deep(.cell-cover) {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    font-size: 26px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}
:deep(.cell-sum) {
    font-size: 12px;
    color: var(--sb-text-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 180px;
}
.form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: 16px;
}
.dash {
    margin: 0 6px;
}
.creature-form {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: -8px 0 16px 84px;
    padding: 10px;
    background: #f3f0ff;
    border-radius: 10px;
}
.creature-form .full {
    flex-basis: 100%;
}
.seg-head {
    display: flex;
    gap: 10px;
    align-items: baseline;
    margin-bottom: 8px;
    flex-wrap: wrap;
}
.segs {
    display: grid;
    gap: 10px;
    max-height: 46vh;
    overflow-y: auto;
    padding-right: 4px;
}
.seg {
    border: 1px solid var(--sb-border);
    border-radius: 10px;
    padding: 10px;
    display: grid;
    gap: 8px;
}
.seg-row {
    display: flex;
    gap: 8px;
    align-items: flex-start;
}
.seg-ops {
    display: flex;
    flex-direction: column;
}
.no {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
    font-size: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 6px;
}
.seg-q-add {
    padding-left: 30px;
}
.seg-q {
    margin-left: 30px;
    padding: 8px 10px;
    border-left: 3px solid var(--sb-primary-border);
    background: var(--sb-paper);
    border-radius: 0 8px 8px 0;
    display: grid;
    gap: 6px;
}
.opt {
    display: flex;
    gap: 6px;
    align-items: center;
}
.reads {
    display: grid;
    gap: 12px;
}
.read {
    border: 1px solid var(--sb-border);
    border-radius: 12px;
    padding: 12px 14px;
    display: grid;
    gap: 8px;
}
.read-head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.pill {
    font-size: 12px;
    background: var(--sb-fill);
    border-radius: 10px;
    padding: 2px 8px;
}
.pill.orange {
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
}
.thought {
    background: #fafafa;
    border-radius: 10px;
    padding: 8px 12px;
    display: grid;
    gap: 4px;
    line-height: 1.6;
}
.t-q {
    font-weight: 600;
}
.t-a {
    color: #1864ab;
}
.t-r {
    color: var(--sb-text-2);
}
.small {
    font-size: 13px;
}
.reader-box {
    width: 720px;
    max-width: calc(100vw - 24px);
    border-radius: 20px;
    overflow: hidden;
    border: 3px solid var(--sb-primary-border);
    background: var(--sb-paper);
}
@media (max-width: 640px) {
    .form-grid {
        grid-template-columns: 1fr;
    }
    .creature-form {
        margin-left: 0;
    }
}
</style>
