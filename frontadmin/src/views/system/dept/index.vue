<template>
    <n-card :bordered="false" class="page-card">
        <div class="search-bar">
            <n-input v-model:value="query.name" placeholder="部门名称" clearable @keyup.enter="load" />
            <n-select v-model:value="query.status" :options="statusOptions" placeholder="状态" clearable />
            <n-button type="primary" @click="load">搜索</n-button>
        </div>
    </n-card>
    <n-card :bordered="false">
        <div class="toolbar">
            <n-button v-if="store.isSuper" v-permission="'system:dept:add'" type="primary" @click="openForm()">新增顶级部门</n-button>
            <span class="muted" style="align-self: center">仅显示数据范围内的部门</span>
        </div>
        <n-data-table
            :columns="columns"
            :data="tree"
            :loading="loading"
            :row-key="(r: TreeNode) => r.id"
            default-expand-all
            :scroll-x="900"
        />
    </n-card>

    <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改部门' : '新增部门'" style="width: 560px; max-width: calc(100vw - 32px)">
        <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="80">
            <n-grid cols="1 s:2" responsive="screen" :x-gap="16">
                <n-form-item-gi v-if="form.parent_id !== 0 || !form.id" label="上级部门" :span="2">
                    <n-tree-select v-model:value="form.parent_id" :options="parentOptions" default-expand-all />
                </n-form-item-gi>
                <n-form-item-gi label="部门名称" path="name">
                    <n-input v-model:value="form.name" />
                </n-form-item-gi>
                <n-form-item-gi label="排序">
                    <n-input-number v-model:value="form.sort" :min="0" style="width: 100%" />
                </n-form-item-gi>
                <n-form-item-gi label="负责人">
                    <n-input v-model:value="form.leader" />
                </n-form-item-gi>
                <n-form-item-gi label="电话">
                    <n-input v-model:value="form.phone" />
                </n-form-item-gi>
                <n-form-item-gi label="邮箱">
                    <n-input v-model:value="form.email" />
                </n-form-item-gi>
                <n-form-item-gi label="状态">
                    <n-radio-group v-model:value="form.status">
                        <n-radio :value="1">正常</n-radio>
                        <n-radio :value="0">停用</n-radio>
                    </n-radio-group>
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
</template>

<script setup lang="ts">
import { computed, h, onMounted, reactive, ref } from 'vue';
import { NButton, NSpace, NTag, useDialog, useMessage, type DataTableColumns, type FormInst, type FormRules } from 'naive-ui';
import { addDept, editDept, listDept, removeDept, type TreeNode } from '@/api/system';
import { useUserStore } from '@/store/user';
import { formatTime, toTreeOptions } from '@/utils/format';

const store = useUserStore();
const message = useMessage();
const dialog = useDialog();
const statusOptions = [
    { label: '正常', value: 1 },
    { label: '停用', value: 0 },
];

const query = reactive<{ name: string; status: number | null }>({ name: '', status: null });
const tree = ref<TreeNode[]>([]);
const loading = ref(false);
const load = async () => {
    loading.value = true;
    try {
        tree.value = await listDept(query);
    } finally {
        loading.value = false;
    }
};

const columns: DataTableColumns<TreeNode> = [
    { title: '部门名称', key: 'name', width: 220 },
    { title: '负责人', key: 'leader', width: 110 },
    { title: '电话', key: 'phone', width: 130 },
    { title: '排序', key: 'sort', width: 70 },
    {
        title: '状态',
        key: 'status',
        width: 80,
        render: (r) => h(NTag, { size: 'small', type: r.status === 1 ? 'success' : 'error', bordered: false }, () => (r.status === 1 ? '正常' : '停用')),
    },
    { title: '创建时间', key: 'created_on', width: 150, render: (r) => formatTime(r.created_on) },
    {
        title: '操作',
        key: 'actions',
        width: 170,
        fixed: 'right',
        render: (r) =>
            h(NSpace, { size: 4 }, () => [
                store.can('system:dept:add') && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(undefined, r) }, () => '新增下级'),
                store.can('system:dept:edit') && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(r) }, () => '修改'),
                store.can('system:dept:remove') &&
                    r.parent_id !== 0 &&
                    h(NButton, { size: 'small', text: true, type: 'error', onClick: () => remove(r) }, () => '删除'),
            ]),
    },
];

// ---------------------------------------------------------------- 表单
const formShow = ref(false);
const saving = ref(false);
const formRef = ref<FormInst | null>(null);
const emptyForm = () => ({ id: 0, parent_id: 0, name: '', sort: 0, leader: '', phone: '', email: '', status: 1 });
const form = reactive(emptyForm());
const rules: FormRules = { name: { required: true, message: '请输入部门名称', trigger: 'blur' } };

// 上级不能选自己或自己的下级；超管可选“顶级”
const parentOptions = computed(() => {
    const options = toTreeOptions(tree.value, form.id || undefined);
    return store.isSuper ? [{ key: 0, label: '顶级', children: options }] : options;
});

const openForm = (row?: TreeNode, parent?: TreeNode) => {
    Object.assign(form, emptyForm());
    if (row) {
        Object.assign(form, {
            id: row.id,
            parent_id: row.parent_id,
            name: row.name,
            sort: row.sort,
            leader: row.leader,
            phone: row.phone,
            email: row.email,
            status: row.status,
        });
    } else if (parent) {
        form.parent_id = parent.id;
    }
    formShow.value = true;
};

const save = () =>
    formRef.value?.validate(async (errors) => {
        if (errors) return;
        saving.value = true;
        try {
            if (form.id) {
                await editDept(form);
            } else {
                await addDept(form);
            }
            message.success('保存成功');
            formShow.value = false;
            load();
        } finally {
            saving.value = false;
        }
    });

const remove = (row: TreeNode) =>
    dialog.warning({
        title: '删除部门',
        content: `确定删除「${row.name}」吗？存在下级部门或用户时不能删除。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeDept(row.id);
            message.success('已删除');
            load();
        },
    });

onMounted(load);
</script>
