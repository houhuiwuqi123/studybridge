<template>
    <n-card :bordered="false" class="page-card">
        <div class="search-bar">
            <n-input v-model:value="query.keyword" placeholder="角色名称 / 标识" clearable @keyup.enter="search" />
            <n-select v-model:value="query.status" :options="statusOptions" placeholder="状态" clearable />
            <n-button type="primary" @click="search">搜索</n-button>
        </div>
    </n-card>
    <n-card :bordered="false">
        <div class="toolbar">
            <n-button v-permission="'system:role:add'" type="primary" @click="openForm()">新增角色</n-button>
        </div>
        <n-data-table
            remote
            :columns="columns"
            :data="list"
            :loading="loading"
            :pagination="pagination"
            :row-key="(r: SysRole) => r.id"
            :scroll-x="900"
        />
    </n-card>

    <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改角色' : '新增角色'" style="width: 640px; max-width: calc(100vw - 32px)">
        <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="80">
            <n-grid cols="1 s:2" responsive="screen" :x-gap="16">
                <n-form-item-gi label="角色名称" path="name">
                    <n-input v-model:value="form.name" />
                </n-form-item-gi>
                <n-form-item-gi label="角色标识" path="role_key">
                    <n-input v-model:value="form.role_key" placeholder="如 operator" />
                </n-form-item-gi>
                <n-form-item-gi label="排序" path="sort">
                    <n-input-number v-model:value="form.sort" :min="0" style="width: 100%" />
                </n-form-item-gi>
                <n-form-item-gi label="状态" path="status">
                    <n-radio-group v-model:value="form.status">
                        <n-radio :value="1">正常</n-radio>
                        <n-radio :value="0">停用</n-radio>
                    </n-radio-group>
                </n-form-item-gi>
                <n-form-item-gi label="数据范围" path="data_scope" :span="2">
                    <n-select v-model:value="form.data_scope" :options="DATA_SCOPES" />
                </n-form-item-gi>
                <n-form-item-gi label="菜单权限" :span="2">
                    <div class="menu-tree">
                        <n-space size="small" style="margin-bottom: 6px">
                            <n-checkbox :checked="expandAll" @update:checked="(v: boolean) => (expandAll = v)">展开</n-checkbox>
                            <n-checkbox :checked="allChecked" @update:checked="checkAll">全选</n-checkbox>
                            <n-checkbox :checked="cascade" @update:checked="(v: boolean) => (cascade = v)">父子联动</n-checkbox>
                        </n-space>
                        <n-tree
                            checkable
                            :cascade="cascade"
                            block-line
                            :data="menuOptions"
                            :checked-keys="checkedKeys"
                            :expanded-keys="expandAll ? allKeys : undefined"
                            :render-suffix="renderPerm"
                            @update:checked-keys="onCheck"
                        />
                    </div>
                </n-form-item-gi>
                <n-form-item-gi label="备注" path="remark" :span="2">
                    <n-input v-model:value="form.remark" type="textarea" :autosize="{ minRows: 2 }" />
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
import { NButton, NSpace, NTag, useDialog, useMessage, type DataTableColumns, type FormInst, type FormRules, type TreeOption } from 'naive-ui';
import { addRole, editRole, getRole, listRole, menuTreeselect, removeRole, type SysRole, type TreeNode } from '@/api/system';
import { useUserStore } from '@/store/user';
import { DATA_SCOPES, formatTime, MENU_TYPES } from '@/utils/format';
import { usePagedTable } from '@/utils/table';

const store = useUserStore();
const message = useMessage();
const dialog = useDialog();
const statusOptions = [
    { label: '正常', value: 1 },
    { label: '停用', value: 0 },
];

const query = reactive<{ keyword: string; status: number | null }>({ keyword: '', status: null });
const { list, loading, pagination, load, search } = usePagedTable<SysRole>((params) => listRole({ ...params, ...query }));

const columns: DataTableColumns<SysRole> = [
    { title: 'ID', key: 'id', width: 70 },
    { title: '角色名称', key: 'name', width: 140 },
    { title: '角色标识', key: 'role_key', width: 140 },
    {
        title: '数据范围',
        key: 'data_scope',
        width: 130,
        render: (r) => DATA_SCOPES.find((s) => s.value === r.data_scope)?.label || '-',
    },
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
        width: 130,
        fixed: 'right',
        render: (r) =>
            r.role_key === 'admin'
                ? h('span', { class: 'muted' }, '内置超管')
                : h(NSpace, { size: 4 }, () => [
                      store.can('system:role:edit') && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(r.id) }, () => '修改'),
                      store.can('system:role:remove') && h(NButton, { size: 'small', text: true, type: 'error', onClick: () => remove(r) }, () => '删除'),
                  ]),
    },
];

// ---------------------------------------------------------------- 菜单权限树
const menuOptions = ref<TreeOption[]>([]);
const allKeys = ref<number[]>([]);
const leafKeys = ref<Set<number>>(new Set());
const expandAll = ref(true);
const cascade = ref(true);
const checkedKeys = ref<number[]>([]);

const toOptions = (nodes: TreeNode[]): TreeOption[] =>
    nodes.map((n) => {
        allKeys.value.push(n.id);
        if (!n.children?.length) leafKeys.value.add(n.id);
        return { key: n.id, label: n.name, type: n.type, perms: n.perms, children: n.children?.length ? toOptions(n.children) : undefined };
    });

const renderPerm = ({ option }: { option: TreeOption }) =>
    h(NSpace, { size: 4, align: 'center' }, () => [
        option.perms ? h('span', { class: 'muted' }, option.perms as string) : null,
        h(NTag, { size: 'tiny', bordered: false, type: MENU_TYPES[option.type as string]?.type }, () => MENU_TYPES[option.type as string]?.label),
    ]);

const onCheck = (keys: number[]) => {
    checkedKeys.value = keys;
};
const allChecked = computed(() => allKeys.value.length > 0 && checkedKeys.value.length === allKeys.value.length);
const checkAll = (v: boolean) => {
    checkedKeys.value = v ? [...allKeys.value] : [];
};

/**
 * 级联勾选时，半选的上级目录也需要授权（否则侧边栏不显示），保存时补齐所有勾选节点的上级
 */
const parentOf = new Map<number, number>();
const childrenOf = new Map<number, number[]>();
const collectParents = (nodes: TreeNode[], pid = 0) =>
    nodes.forEach((n) => {
        parentOf.set(n.id, pid);
        childrenOf.set(n.id, (n.children || []).map((c) => c.id));
        if (n.children) collectParents(n.children, n.id);
    });
/** 节点的任一下级是否在集合中 */
const hasDescendantIn = (id: number, set: Set<number>): boolean =>
    (childrenOf.get(id) || []).some((c) => set.has(c) || hasDescendantIn(c, set));
const withAncestors = (keys: number[]) => {
    const result = new Set(keys);
    keys.forEach((k) => {
        let p = parentOf.get(k);
        while (p) {
            result.add(p);
            p = parentOf.get(p);
        }
    });
    return [...result];
};

// ---------------------------------------------------------------- 表单
const formShow = ref(false);
const saving = ref(false);
const formRef = ref<FormInst | null>(null);
const emptyForm = () => ({ id: 0, name: '', role_key: '', sort: 0, data_scope: 4, status: 1, remark: '' });
const form = reactive(emptyForm());
const rules: FormRules = {
    name: { required: true, message: '请输入角色名称', trigger: 'blur' },
    role_key: { required: true, message: '请输入角色标识', trigger: 'blur' },
};

const loadMenus = async () => {
    if (menuOptions.value.length) return;
    const tree = await menuTreeselect();
    allKeys.value = [];
    leafKeys.value = new Set();
    menuOptions.value = toOptions(tree);
    collectParents(tree);
};

const openForm = async (id?: number) => {
    await loadMenus();
    Object.assign(form, emptyForm());
    checkedKeys.value = [];
    cascade.value = true;
    if (id) {
        const role = await getRole(id);
        Object.assign(form, {
            id: role.id,
            name: role.name,
            role_key: role.role_key,
            sort: role.sort,
            data_scope: role.data_scope,
            status: role.status,
            remark: role.remark,
        });
        // 级联模式下只回填叶子节点，上级的勾选状态由级联自动计算；
        // 若存在“只授权了菜单、没有授权其任何按钮”的节点，级联无法表达，自动关闭父子联动
        const ids = role.menu_ids || [];
        const set = new Set(ids);
        const standalone = ids.some((k) => !leafKeys.value.has(k) && !hasDescendantIn(k, set));
        cascade.value = !standalone;
        checkedKeys.value = standalone ? ids : ids.filter((k) => leafKeys.value.has(k));
    }
    formShow.value = true;
};

const save = () =>
    formRef.value?.validate(async (errors) => {
        if (errors) return;
        saving.value = true;
        try {
            const data = { ...form, menu_ids: withAncestors(checkedKeys.value) };
            if (form.id) {
                await editRole(data);
            } else {
                await addRole(data);
            }
            message.success('保存成功');
            formShow.value = false;
            load();
        } finally {
            saving.value = false;
        }
    });

const remove = (role: SysRole) =>
    dialog.warning({
        title: '删除角色',
        content: `确定删除角色「${role.name}」吗？已分配给用户的角色不能删除。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeRole([role.id]);
            message.success('已删除');
            load();
        },
    });

onMounted(load);
</script>

<style scoped>
.menu-tree {
    width: 100%;
    max-height: 360px;
    overflow: auto;
    border: 1px solid #eef0f3;
    border-radius: 4px;
    padding: 8px;
}
</style>
