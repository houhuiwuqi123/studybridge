<template>
    <n-card :bordered="false" class="page-card">
        <div class="search-bar">
            <n-input v-model:value="query.name" placeholder="菜单名称" clearable @keyup.enter="load" />
            <n-select v-model:value="query.status" :options="statusOptions" placeholder="状态" clearable />
            <n-button type="primary" @click="load">搜索</n-button>
        </div>
    </n-card>
    <n-card :bordered="false">
        <div class="toolbar">
            <n-button v-permission="'system:menu:add'" type="primary" @click="openForm()">新增</n-button>
        </div>
        <n-data-table
            :columns="columns"
            :data="tree"
            :loading="loading"
            :row-key="(r: TreeNode) => r.id"
            default-expand-all
            :scroll-x="1000"
        />
    </n-card>

    <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改菜单' : '新增菜单'" style="width: 640px; max-width: calc(100vw - 32px)">
        <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="90">
            <n-grid cols="1 s:2" responsive="screen" :x-gap="16">
                <n-form-item-gi label="上级菜单" :span="2">
                    <n-tree-select v-model:value="form.parent_id" :options="parentOptions" default-expand-all />
                </n-form-item-gi>
                <n-form-item-gi label="类型" :span="2">
                    <n-radio-group v-model:value="form.type">
                        <n-radio value="M">目录</n-radio>
                        <n-radio value="C">菜单</n-radio>
                        <n-radio value="F">按钮</n-radio>
                    </n-radio-group>
                </n-form-item-gi>
                <n-form-item-gi label="名称" path="name">
                    <n-input v-model:value="form.name" />
                </n-form-item-gi>
                <n-form-item-gi label="排序">
                    <n-input-number v-model:value="form.sort" :min="0" style="width: 100%" />
                </n-form-item-gi>
                <n-form-item-gi v-if="form.type !== 'F'" label="路由地址" path="path">
                    <n-input v-model:value="form.path" placeholder="相对上级，如 user" />
                </n-form-item-gi>
                <n-form-item-gi v-if="form.type !== 'F'" label="图标">
                    <n-select v-model:value="form.icon" :options="iconOptions" :render-label="renderIconLabel" clearable />
                </n-form-item-gi>
                <n-form-item-gi v-if="form.type === 'C'" label="组件路径" path="component" :span="2">
                    <n-input v-model:value="form.component" placeholder="views 下的路径，如 system/user/index" />
                </n-form-item-gi>
                <n-form-item-gi v-if="form.type !== 'M'" label="权限标识" path="perms" :span="2">
                    <n-input v-model:value="form.perms" placeholder="如 system:user:add，支持 * 通配（forum:post:*）" />
                </n-form-item-gi>
                <n-form-item-gi v-if="form.type !== 'F'" label="显示">
                    <n-radio-group v-model:value="form.visible">
                        <n-radio :value="1">显示</n-radio>
                        <n-radio :value="0">隐藏</n-radio>
                    </n-radio-group>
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
import { NButton, NIcon, NSpace, NTag, useDialog, useMessage, type DataTableColumns, type FormInst, type FormRules, type SelectOption } from 'naive-ui';
import { addMenu, editMenu, listMenu, removeMenu, type TreeNode } from '@/api/system';
import { useUserStore } from '@/store/user';
import { MENU_TYPES, toTreeOptions } from '@/utils/format';
import { ICONS, ICON_NAMES } from '@/utils/icons';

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
        tree.value = await listMenu(query);
    } finally {
        loading.value = false;
    }
};

const statusTag = (ok: boolean, yes: string, no: string) =>
    h(NTag, { size: 'small', type: ok ? 'success' : 'default', bordered: false }, () => (ok ? yes : no));

const columns: DataTableColumns<TreeNode> = [
    { title: '名称', key: 'name', width: 200 },
    {
        title: '图标',
        key: 'icon',
        width: 60,
        render: (r) => (ICONS[r.icon] ? h(NIcon, { size: 18 }, () => h(ICONS[r.icon])) : ''),
    },
    {
        title: '类型',
        key: 'type',
        width: 70,
        render: (r) => h(NTag, { size: 'small', bordered: false, type: MENU_TYPES[r.type]?.type }, () => MENU_TYPES[r.type]?.label),
    },
    { title: '排序', key: 'sort', width: 60 },
    { title: '权限标识', key: 'perms', width: 180 },
    { title: '组件路径', key: 'component', width: 180 },
    { title: '显示', key: 'visible', width: 70, render: (r) => (r.type === 'F' ? '' : statusTag(r.visible === 1, '显示', '隐藏')) },
    { title: '状态', key: 'status', width: 70, render: (r) => statusTag(r.status === 1, '正常', '停用') },
    {
        title: '操作',
        key: 'actions',
        width: 160,
        fixed: 'right',
        render: (r) =>
            h(NSpace, { size: 4 }, () => [
                store.can('system:menu:add') &&
                    r.type !== 'F' &&
                    h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(undefined, r) }, () => '新增'),
                store.can('system:menu:edit') && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(r) }, () => '修改'),
                store.can('system:menu:remove') && h(NButton, { size: 'small', text: true, type: 'error', onClick: () => remove(r) }, () => '删除'),
            ]),
    },
];

// ---------------------------------------------------------------- 表单
const iconOptions: SelectOption[] = ICON_NAMES.map((name) => ({ label: name, value: name }));
const renderIconLabel = (option: SelectOption) =>
    h(NSpace, { size: 8, align: 'center' }, () => [h(NIcon, { size: 16 }, () => h(ICONS[option.value as string])), option.label as string]);

const formShow = ref(false);
const saving = ref(false);
const formRef = ref<FormInst | null>(null);
const emptyForm = () => ({
    id: 0,
    parent_id: 0,
    type: 'M' as 'M' | 'C' | 'F',
    name: '',
    path: '',
    component: '',
    perms: '',
    icon: null as string | null,
    sort: 0,
    visible: 1,
    status: 1,
});
const form = reactive(emptyForm());
const rules = computed<FormRules>(() => ({
    name: { required: true, message: '请输入名称', trigger: 'blur' },
    path: { required: form.type !== 'F', message: '请输入路由地址', trigger: 'blur' },
    component: { required: form.type === 'C', message: '请输入组件路径', trigger: 'blur' },
    perms: { pattern: /^([A-Za-z0-9_\-*]+(:[A-Za-z0-9_\-*]+)*)?$/, message: '格式如 system:user:add', trigger: 'blur' },
}));

// 上级只能选目录 / 菜单，且不能选自己或自己的下级
const parentOptions = computed(() => {
    const strip = (nodes: TreeNode[]): TreeNode[] =>
        nodes.filter((n) => n.type !== 'F').map((n) => ({ ...n, children: n.children ? strip(n.children) : undefined }));
    return [{ key: 0, label: '顶级', children: toTreeOptions(strip(tree.value), form.id || undefined) }];
});

const openForm = (row?: TreeNode, parent?: TreeNode) => {
    Object.assign(form, emptyForm());
    if (row) {
        Object.assign(form, {
            id: row.id,
            parent_id: row.parent_id,
            type: row.type,
            name: row.name,
            path: row.path,
            component: row.component,
            perms: row.perms,
            icon: row.icon || null,
            sort: row.sort,
            visible: row.visible,
            status: row.status,
        });
    } else if (parent) {
        form.parent_id = parent.id;
        form.type = parent.type === 'C' ? 'F' : 'C';
    }
    formShow.value = true;
};

const save = () =>
    formRef.value?.validate(async (errors) => {
        if (errors) return;
        saving.value = true;
        try {
            const data = { ...form, icon: form.icon || '' };
            if (form.id) {
                await editMenu(data);
            } else {
                await addMenu(data);
            }
            message.success('保存成功，重新登录后侧边栏生效');
            formShow.value = false;
            load();
        } finally {
            saving.value = false;
        }
    });

const remove = (row: TreeNode) =>
    dialog.warning({
        title: '删除菜单',
        content: `确定删除「${row.name}」吗？存在下级时不能删除。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeMenu(row.id);
            message.success('已删除');
            load();
        },
    });

onMounted(load);
</script>
