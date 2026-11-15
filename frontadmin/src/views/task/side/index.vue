<template>
    <n-card :bordered="false">
        <n-tabs v-model:value="tab" type="line" animated>
            <n-tab-pane name="task" tab="支线任务">
                <TaskTable track="side" />
            </n-tab-pane>

            <n-tab-pane name="box" tab="🎁 兴趣盲盒库">
                <div class="search-bar">
                    <n-select v-model:value="boxQuery.category" :options="categoryOptions" placeholder="兴趣类别" clearable @update:value="box.search" />
                    <n-input v-model:value="boxQuery.keyword" placeholder="搜索" clearable @keyup.enter="box.search" />
                    <n-button type="primary" @click="box.search">搜索</n-button>
                </div>
                <div class="toolbar" style="margin-top: 12px">
                    <n-button v-permission="'task:side:edit'" type="primary" @click="openBox()">新增盲盒</n-button>
                    <span class="muted" style="align-self: center">孩子在学习空间点开盲盒时，会按 TA 的兴趣标签与年级从启用的条目中随机抽取</span>
                </div>
                <n-data-table remote :columns="boxColumns" :data="box.list.value" :loading="box.loading.value" :pagination="box.pagination" :row-key="(r: BoxItem) => r.id" :scroll-x="980" />
            </n-tab-pane>

            <n-tab-pane name="wish" :tab="`🌠 愿望清单${pendingWish ? `（${pendingWish}）` : ''}`">
                <div class="search-bar">
                    <n-radio-group v-model:value="wishQuery.status" size="small" @update:value="wishTable.search">
                        <n-radio-button :value="-1" label="全部" />
                        <n-radio-button v-for="(s, k) in WISH_STATUS" :key="k" :value="Number(k)" :label="s.label" />
                    </n-radio-group>
                    <n-checkbox v-model:checked="wishQuery.all" @update:checked="wishTable.search">显示全部孩子</n-checkbox>
                </div>
                <n-data-table
                    remote
                    style="margin-top: 12px"
                    :columns="wishColumns"
                    :data="wishTable.list.value"
                    :loading="wishTable.loading.value"
                    :pagination="wishTable.pagination"
                    :row-key="(r: Wish) => r.id"
                    :scroll-x="900"
                />
            </n-tab-pane>
        </n-tabs>
    </n-card>

    <!-- 盲盒表单 -->
    <n-modal v-model:show="boxShow" preset="card" :title="boxForm.id ? '修改盲盒' : '新增盲盒'" style="width: 560px; max-width: calc(100vw - 32px)">
        <n-form ref="boxRef" :model="boxForm" :rules="boxRules" label-placement="left" label-width="80">
            <n-form-item label="类别" path="category">
                <n-select v-model:value="boxForm.category" :options="categoryOptions" />
            </n-form-item>
            <n-form-item label="名称" path="title">
                <n-input v-model:value="boxForm.title" :maxlength="60" placeholder="如：画一张属于自己的恐龙图鉴" />
            </n-form-item>
            <n-form-item label="玩法说明">
                <n-input v-model:value="boxForm.content" type="textarea" :autosize="{ minRows: 3, maxRows: 6 }" :maxlength="500" />
            </n-form-item>
            <n-form-item label="难度">
                <n-radio-group v-model:value="boxForm.difficulty">
                    <n-radio-button v-for="(l, k) in DIFFICULTY" :key="k" :value="Number(k)" :label="l" />
                </n-radio-group>
            </n-form-item>
            <n-form-item label="适合年级">
                <n-select v-model:value="boxForm.grade_min" :options="GRADES" style="width: 45%" />
                <span style="margin: 0 6px">~</span>
                <n-select v-model:value="boxForm.grade_max" :options="GRADES" style="width: 45%" />
            </n-form-item>
            <n-form-item label="时长 / 积分">
                <n-input-number v-model:value="boxForm.minutes" :min="5" :max="180" :step="5" style="width: 45%">
                    <template #suffix>分钟</template>
                </n-input-number>
                <span style="margin: 0 6px" />
                <n-input-number v-model:value="boxForm.points" :min="0" :max="100" style="width: 45%">
                    <template #suffix>分</template>
                </n-input-number>
            </n-form-item>
            <n-form-item label="启用">
                <n-switch v-model:value="boxForm.status" :checked-value="1" :unchecked-value="0" />
            </n-form-item>
        </n-form>
        <template #footer>
            <n-space justify="end">
                <n-button @click="boxShow = false">取消</n-button>
                <n-button type="primary" :loading="saving" @click="saveBox">确定</n-button>
            </n-space>
        </template>
    </n-modal>

    <!-- 愿望审核 -->
    <n-modal v-model:show="auditShow" preset="card" :title="`回复愿望：${auditRow?.title || ''}`" style="width: 520px; max-width: calc(100vw - 32px)">
        <p v-if="auditRow?.reason" class="reason">“{{ auditRow.reason }}” —— {{ auditRow.child_name }}</p>
        <n-form label-placement="left" label-width="80">
            <n-form-item label="结果">
                <n-radio-group v-model:value="audit.status">
                    <n-radio-button :value="1" label="同意，生成支线任务" />
                    <n-radio-button :value="3" label="暂不同意" />
                </n-radio-group>
            </n-form-item>
            <template v-if="audit.status === 1">
                <n-form-item label="安排日期">
                    <n-date-picker v-model:formatted-value="audit.plan_date" value-format="yyyy-MM-dd" type="date" style="width: 100%" />
                </n-form-item>
                <n-form-item label="时长 / 积分">
                    <n-input-number v-model:value="audit.minutes" :min="5" :max="240" :step="5" style="width: 45%">
                        <template #suffix>分钟</template>
                    </n-input-number>
                    <span style="margin: 0 6px" />
                    <n-input-number v-model:value="audit.points" :min="0" :max="200" style="width: 45%">
                        <template #suffix>分</template>
                    </n-input-number>
                </n-form-item>
            </template>
            <n-form-item label="对孩子说">
                <n-input v-model:value="audit.reply" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" :maxlength="200" :placeholder="audit.status === 1 ? '好主意！我们周末一起试试吧' : '这个愿望很棒，等期末考完我们再一起做'" />
            </n-form-item>
        </n-form>
        <template #footer>
            <n-space justify="end">
                <n-button @click="auditShow = false">取消</n-button>
                <n-button type="primary" :loading="saving" @click="saveAudit">确定</n-button>
            </n-space>
        </template>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, h, reactive, ref } from 'vue';
import { NButton, NEllipsis, NSpace, NTag, useDialog, useMessage, type DataTableColumns, type FormInst, type FormRules } from 'naive-ui';
import TaskTable from '@/components/TaskTable.vue';
import { addBox, auditWish, editBox, listBox, listWish, removeBox, type BoxItem, type Wish } from '@/api/study';
import { useUserStore } from '@/store/user';
import { useCurrentChild } from '@/utils/child';
import { usePagedTable } from '@/utils/table';
import { formatTime } from '@/utils/format';
import { DIFFICULTY, GRADES, WISH_STATUS, categoryOptions, gradeLabel, subjectMeta, ymd } from '@/utils/study';

const store = useUserStore();
const message = useMessage();
const dialog = useDialog();
const tab = ref('task');
const saving = ref(false);

const catTag = (v: string) => {
    const m = subjectMeta(v);
    return h(NTag, { size: 'small', bordered: false, color: { color: m.color + '1a', textColor: '#1f2225' } }, () => `${m.emoji} ${m.label}`);
};

// ---------------------------------------------------------------- 兴趣盲盒
const boxQuery = reactive<{ category: string | null; keyword: string }>({ category: null, keyword: '' });
const box = usePagedTable<BoxItem>((p) => listBox({ ...p, category: boxQuery.category ?? '', keyword: boxQuery.keyword }));

const boxColumns: DataTableColumns<BoxItem> = [
    { title: '类别', key: 'category', width: 110, render: (r) => catTag(r.category) },
    {
        title: '盲盒',
        key: 'title',
        minWidth: 260,
        render: (r) => h('div', null, [h('b', null, r.title), r.content ? h(NEllipsis, { lineClamp: 1, style: 'color:#8a8f99;font-size:12px' }, () => r.content) : null]),
    },
    { title: '难度', key: 'difficulty', width: 70, render: (r) => DIFFICULTY[r.difficulty] },
    { title: '年级', key: 'grade_min', width: 150, render: (r) => `${gradeLabel(r.grade_min)} ~ ${gradeLabel(r.grade_max)}` },
    { title: '时长', key: 'minutes', width: 80, render: (r) => `${r.minutes} 分钟` },
    { title: '积分', key: 'points', width: 60 },
    { title: '被抽中', key: 'draw_count', width: 80 },
    { title: '状态', key: 'status', width: 70, render: (r) => h(NTag, { size: 'small', bordered: false, type: r.status ? 'success' : 'default' }, () => (r.status ? '启用' : '停用')) },
    {
        title: '操作',
        key: 'actions',
        width: 110,
        fixed: 'right',
        render: (r) =>
            store.can('task:side:edit')
                ? h(NSpace, { size: 4 }, () => [
                      h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openBox(r) }, () => '修改'),
                      h(NButton, { size: 'small', text: true, type: 'error', onClick: () => delBox(r) }, () => '删除'),
                  ])
                : null,
    },
];

const boxShow = ref(false);
const boxRef = ref<FormInst | null>(null);
const emptyBox = () => ({ id: 0, category: 'science', title: '', content: '', difficulty: 2, grade_min: 1, grade_max: 6, minutes: 30, points: 8, status: 1 });
const boxForm = reactive(emptyBox());
const boxRules: FormRules = {
    category: { required: true, message: '请选择类别', trigger: 'change' },
    title: { required: true, message: '请输入名称', trigger: 'blur' },
};
const openBox = (row?: BoxItem) => {
    Object.assign(boxForm, emptyBox(), row ?? {});
    boxShow.value = true;
};
const saveBox = () =>
    boxRef.value?.validate(async (errors) => {
        if (errors) return;
        saving.value = true;
        try {
            await (boxForm.id ? editBox(boxForm) : addBox(boxForm));
            message.success('保存成功');
            boxShow.value = false;
            box.load();
        } finally {
            saving.value = false;
        }
    });
const delBox = (row: BoxItem) =>
    dialog.warning({
        title: '删除盲盒',
        content: `确定删除「${row.title}」吗？已抽到的任务不受影响。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeBox([row.id]);
            message.success('已删除');
            box.load();
        },
    });

// ---------------------------------------------------------------- 愿望清单
const wishQuery = reactive({ status: 0, all: false });
const pendingWish = ref(0);
const wishTable = usePagedTable<Wish>(async (p) => {
    const res = await listWish({ ...p, status: wishQuery.status < 0 ? '' : wishQuery.status, child_id: wishQuery.all ? '' : family.currentId });
    if (wishQuery.status === 0) pendingWish.value = res.pager.total_rows;
    return res;
});
const { family } = useCurrentChild(() => wishTable.search());

const wishColumns = computed<DataTableColumns<Wish>>(() => [
    { title: '孩子', key: 'child_name', width: 90 },
    { title: '类别', key: 'category', width: 110, render: (r) => catTag(r.category) },
    {
        title: '愿望',
        key: 'title',
        minWidth: 240,
        render: (r) => h('div', null, [h('b', null, r.title), r.reason ? h('div', { class: 'muted' }, `“${r.reason}”`) : null]),
    },
    { title: '提出时间', key: 'created_on', width: 140, render: (r) => formatTime(r.created_on) },
    { title: '状态', key: 'status', width: 80, render: (r) => h(NTag, { size: 'small', type: WISH_STATUS[r.status].type, bordered: false }, () => WISH_STATUS[r.status].label) },
    { title: '家长回复', key: 'reply', minWidth: 160, render: (r) => r.reply || '-' },
    {
        title: '操作',
        key: 'actions',
        width: 80,
        fixed: 'right',
        render: (r) =>
            r.status === 0 && store.can('task:wish:audit') ? h(NButton, { size: 'small', type: 'primary', onClick: () => openAudit(r) }, () => '回复') : null,
    },
]);

const auditShow = ref(false);
const auditRow = ref<Wish | null>(null);
const audit = reactive({ status: 1 as 1 | 3, points: 10, reply: '', plan_date: ymd() as string | null, minutes: 30 });
const openAudit = (row: Wish) => {
    auditRow.value = row;
    Object.assign(audit, { status: 1, points: 10, reply: '', plan_date: ymd(), minutes: 30 });
    auditShow.value = true;
};
const saveAudit = async () => {
    if (!auditRow.value) return;
    saving.value = true;
    try {
        await auditWish({ id: auditRow.value.id, ...audit, plan_date: audit.plan_date ?? ymd() });
        message.success(audit.status === 1 ? '已同意，并生成了支线任务' : '已回复');
        auditShow.value = false;
        wishTable.load();
    } finally {
        saving.value = false;
    }
};

box.load();
</script>

<style scoped>
.search-bar .n-radio-group {
    width: auto;
}
.reason {
    background: #fff9db;
    border-radius: 8px;
    padding: 10px 12px;
    margin: 0 0 16px;
    color: #7a5a2e;
}
</style>
