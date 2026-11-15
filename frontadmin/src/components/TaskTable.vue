<template>
    <div>
        <div class="search-bar">
            <n-select v-model:value="query.week_start" :options="weeks" placeholder="周次" clearable style="width: 230px" @update:value="search" />
            <n-select v-model:value="query.subject" :options="subjectSelect" :placeholder="track === 'main' ? '学科' : '兴趣类别'" clearable @update:value="search" />
            <n-select v-model:value="query.status" :options="taskStatusOptions" placeholder="状态" clearable @update:value="search" />
            <n-input v-model:value="query.keyword" placeholder="搜索任务名称" clearable @keyup.enter="search" />
            <n-button type="primary" @click="search">搜索</n-button>
        </div>
        <div class="toolbar" style="margin-top: 12px">
            <n-button v-permission="`task:${track}:add`" type="primary" :disabled="!family.currentId" @click="openForm()">新增任务</n-button>
            <slot name="toolbar" />
            <n-button v-permission="`task:${track}:remove`" :disabled="!checked.length" @click="remove(checked)">批量删除</n-button>
            <span v-if="!family.currentId" class="muted" style="align-self: center">请先在顶部选择孩子</span>
        </div>
        <n-data-table
            remote
            :columns="columns"
            :data="list"
            :loading="loading"
            :pagination="pagination"
            :row-key="(r: Task) => r.id"
            :checked-row-keys="checked"
            :scroll-x="1260"
            @update:checked-row-keys="(k: Array<string | number>) => (checked = k as number[])"
        />

        <n-modal v-model:show="questionShow" preset="card" :title="`练习题 · ${questionTask?.title ?? ''}`" style="width: 820px; max-width: calc(100vw - 32px)" :mask-closable="false">
            <QuestionEditor v-if="questionShow && questionTask" :task="questionTask" @close="questionShow = false" @saved="onQuestionsSaved" />
        </n-modal>

        <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改任务' : '新增任务'" style="width: 620px; max-width: calc(100vw - 32px)">
            <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="80">
                <n-grid :cols="2" :x-gap="16" responsive="self" item-responsive>
                    <n-form-item-gi label="孩子" path="child_id" span="2 400:1">
                        <n-select v-model:value="form.child_id" :options="childSelect" :disabled="!!form.id" />
                    </n-form-item-gi>
                    <n-form-item-gi :label="track === 'main' ? '学科' : '类别'" path="subject" span="2 400:1">
                        <n-select v-model:value="form.subject" :options="subjectSelect" />
                    </n-form-item-gi>
                    <n-form-item-gi label="任务名称" path="title" :span="2">
                        <n-input v-model:value="form.title" :maxlength="60" :placeholder="track === 'main' ? '如：认识分数的分子和分母' : '如：用积木搭一座拱桥'" />
                    </n-form-item-gi>
                    <n-form-item-gi label="任务说明" :span="2">
                        <n-input v-model:value="form.content" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" :maxlength="500" placeholder="学习目标、步骤或练习题，孩子在学习空间能看到" />
                    </n-form-item-gi>
                    <n-form-item-gi label="计划日期" path="plan_date" span="2 400:1">
                        <n-date-picker v-model:formatted-value="form.plan_date" value-format="yyyy-MM-dd" type="date" style="width: 100%" />
                    </n-form-item-gi>
                    <n-form-item-gi label="时长" span="2 400:1">
                        <n-input-number v-model:value="form.minutes" :min="5" :max="120" :step="5" style="width: 100%">
                            <template #suffix>分钟</template>
                        </n-input-number>
                    </n-form-item-gi>
                    <n-form-item-gi label="权重" span="2 400:1">
                        <n-rate v-model:value="form.weight" :count="5" />
                    </n-form-item-gi>
                    <n-form-item-gi label="奖励积分" span="2 400:1">
                        <n-input-number v-model:value="form.points" :min="0" :max="100" style="width: 100%" />
                    </n-form-item-gi>
                    <n-form-item-gi v-if="form.id" label="状态" span="2 400:1">
                        <n-select v-model:value="form.status" :options="taskStatusOptions" />
                    </n-form-item-gi>
                </n-grid>
            </n-form>
            <template #footer>
                <n-space justify="end">
                    <n-button @click="formShow = false">取消</n-button>
                    <n-button type="primary" :loading="saving" @click="save">确定</n-button>
                </n-space>
            </template>
        </n-modal>
    </div>
</template>

<script setup lang="ts">
import { computed, h, reactive, ref } from 'vue';
import { NButton, NEllipsis, NRate, NSelect, NSpace, NTag, useDialog, useMessage, type DataTableColumns, type FormInst, type FormRules } from 'naive-ui';
import QuestionEditor from '@/components/practice/QuestionEditor.vue';
import { addTask, editTask, listTask, removeTask, setTaskStatus, type Task } from '@/api/study';
import { useUserStore } from '@/store/user';
import { useCurrentChild } from '@/utils/child';
import { usePagedTable } from '@/utils/table';
import { TASK_SOURCE, TASK_STATUS, categoryOptions, md, subjectMeta, subjectOptions, taskStatusOptions, weekOptions, weekday, ymd } from '@/utils/study';

const props = defineProps<{ track: Task['track'] }>();

const store = useUserStore();
const message = useMessage();
const dialog = useDialog();

const weeks = weekOptions();
const subjectSelect = computed(() => (props.track === 'main' ? subjectOptions : categoryOptions));
const query = reactive<{ week_start: string | null; subject: string | null; status: number | null; keyword: string }>({
    week_start: weeks[2].value,
    subject: null,
    status: null,
    keyword: '',
});
const checked = ref<number[]>([]);

const { list, loading, pagination, load, search } = usePagedTable<Task>((p) =>
    listTask({
        ...p,
        track: props.track,
        child_id: family.currentId,
        week_start: query.week_start ?? '',
        subject: query.subject ?? '',
        status: query.status ?? '',
        keyword: query.keyword,
    }),
);
const { family } = useCurrentChild(() => {
    checked.value = [];
    search();
});
const childSelect = computed(() => family.children.map((c) => ({ label: `${c.avatar} ${c.nickname || c.name}`, value: c.id })));

const canEdit = computed(() => store.can(`task:${props.track}:edit`));

const changeStatus = async (row: Task, status: Task['status']) => {
    await setTaskStatus(row.id, status);
    row.status = status;
    message.success('状态已更新');
};

const columns = computed<DataTableColumns<Task>>(() => [
    { type: 'selection' },
    { title: '日期', key: 'plan_date', width: 100, render: (r) => h('div', null, [md(r.plan_date), h('div', { class: 'muted' }, weekday(r.plan_date))]) },
    {
        title: props.track === 'main' ? '学科' : '类别',
        key: 'subject',
        width: 110,
        render: (r) => {
            const m = subjectMeta(r.subject);
            return h(NTag, { size: 'small', bordered: false, color: { color: m.color + '1a', textColor: '#1f2225' } }, () => `${m.emoji} ${m.label}`);
        },
    },
    {
        title: '任务',
        key: 'title',
        minWidth: 260,
        render: (r) =>
            h('div', null, [
                h('b', null, r.title),
                r.content ? h(NEllipsis, { lineClamp: 1, style: 'color:#8a8f99;font-size:12px', tooltip: true }, () => r.content) : null,
            ]),
    },
    { title: '时长', key: 'minutes', width: 80, render: (r) => `${r.minutes} 分钟` },
    { title: '权重', key: 'weight', width: 120, render: (r) => h(NRate, { value: r.weight, readonly: true, size: 'small' }) },
    {
        title: '练习',
        key: 'question_count',
        width: 110,
        render: (r) => {
            const label = r.question_count ? `📝 ${r.question_count} 题` : '无';
            const score = r.score !== null && r.score !== undefined ? h('div', { class: 'muted' }, `得分 ${r.score}`) : null;
            return h('div', null, [
                canEdit.value
                    ? h(NButton, { size: 'small', text: true, type: r.question_count ? 'primary' : 'default', onClick: () => openQuestions(r) }, () => (r.question_count ? label : '+ 添加'))
                    : label,
                score,
            ]);
        },
    },
    { title: '积分', key: 'points', width: 60 },
    { title: '来源', key: 'source', width: 90, render: (r) => TASK_SOURCE[r.source] ?? r.source },
    {
        title: '状态',
        key: 'status',
        width: 110,
        render: (r) =>
            canEdit.value
                ? h(NSelect, { size: 'small', value: r.status, options: taskStatusOptions, consistentMenuWidth: false, onUpdateValue: (v: Task['status']) => changeStatus(r, v) })
                : h(NTag, { size: 'small', type: TASK_STATUS[r.status].type, bordered: false }, () => TASK_STATUS[r.status].label),
    },
    {
        title: '操作',
        key: 'actions',
        width: 150,
        fixed: 'right',
        render: (r) =>
            h(NSpace, { size: 4 }, () => [
                canEdit.value && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openQuestions(r) }, () => '练习题'),
                canEdit.value && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(r) }, () => '修改'),
                store.can(`task:${props.track}:remove`) && h(NButton, { size: 'small', text: true, type: 'error', onClick: () => remove([r.id]) }, () => '删除'),
            ]),
    },
]);

// ---------------------------------------------------------------- 练习题
const questionTask = ref<Task | null>(null);
const questionShow = ref(false);
const openQuestions = (row: Task) => {
    questionTask.value = row;
    questionShow.value = true;
};
const onQuestionsSaved = (count: number) => {
    if (questionTask.value) questionTask.value.question_count = count;
    questionShow.value = false;
};

// ---------------------------------------------------------------- 表单
const formShow = ref(false);
const saving = ref(false);
const formRef = ref<FormInst | null>(null);
const emptyForm = () => ({
    id: 0,
    child_id: family.currentId,
    track: props.track,
    subject: props.track === 'main' ? 'math' : 'science',
    title: '',
    content: '',
    plan_date: ymd() as string | null,
    minutes: props.track === 'main' ? 15 : 30,
    weight: 3,
    points: props.track === 'main' ? 5 : 8,
    status: 0 as Task['status'],
});
const form = reactive(emptyForm());
const rules: FormRules = {
    child_id: { required: true, type: 'number', message: '请选择孩子', trigger: 'change' },
    subject: { required: true, message: '请选择', trigger: 'change' },
    title: { required: true, message: '请输入任务名称', trigger: 'blur' },
    plan_date: { required: true, message: '请选择日期', trigger: 'change' },
};

const openForm = (row?: Task) => {
    Object.assign(form, emptyForm(), row ? { ...row } : {});
    formShow.value = true;
};

const save = () =>
    formRef.value?.validate(async (errors) => {
        if (errors) return;
        saving.value = true;
        try {
            await (form.id ? editTask(form) : addTask(form));
            message.success('保存成功');
            formShow.value = false;
            load();
        } finally {
            saving.value = false;
        }
    });

const remove = (ids: number[]) =>
    dialog.warning({
        title: '删除任务',
        content: `确定删除选中的 ${ids.length} 个任务吗？已有的打卡记录会保留。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeTask(ids);
            checked.value = [];
            message.success('已删除');
            load();
        },
    });

defineExpose({ reload: load });
</script>
