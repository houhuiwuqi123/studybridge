<template>
    <n-grid cols="1 l:24" responsive="screen" :x-gap="16" :y-gap="16">
        <n-gi span="1 l:5">
            <n-card :bordered="false" title="部门" size="small">
                <n-input v-model:value="deptFilter" placeholder="搜索部门" clearable size="small" style="margin-bottom: 8px" />
                <n-tree
                    block-line
                    default-expand-all
                    :data="deptOptions"
                    :pattern="deptFilter"
                    :selected-keys="query.dept_id ? [query.dept_id] : []"
                    @update:selected-keys="onDeptSelect"
                />
            </n-card>
        </n-gi>
        <n-gi span="1 l:19">
            <n-card :bordered="false" class="page-card">
                <div class="search-bar">
                    <n-input v-model:value="query.keyword" placeholder="账号 / 昵称 / 手机号" clearable @keyup.enter="search" />
                    <n-select v-model:value="query.status" :options="statusOptions" placeholder="状态" clearable />
                    <n-button type="primary" @click="search">搜索</n-button>
                    <n-button @click="resetQuery">重置</n-button>
                </div>
            </n-card>
            <n-card :bordered="false">
                <div class="toolbar">
                    <n-button v-permission="'system:user:add'" type="primary" @click="openForm()">新增用户</n-button>
                </div>
                <n-data-table
                    remote
                    :columns="visibleColumns"
                    :data="list"
                    :loading="loading"
                    :pagination="pagination"
                    :row-key="(r: SysUser) => r.id"
                    :scroll-x="1000"
                />
            </n-card>
        </n-gi>
    </n-grid>

    <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改用户' : '新增用户'" style="width: 600px; max-width: calc(100vw - 32px)">
        <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="80">
            <n-grid cols="1 s:2" responsive="screen" :x-gap="16">
                <n-form-item-gi label="账号" path="username">
                    <n-input v-model:value="form.username" :disabled="!!form.id" placeholder="字母、数字、下划线" />
                </n-form-item-gi>
                <n-form-item-gi v-if="!form.id" label="密码" path="password">
                    <n-input v-model:value="form.password" type="password" show-password-on="click" placeholder="6~32 位" />
                </n-form-item-gi>
                <n-form-item-gi label="昵称" path="nickname">
                    <n-input v-model:value="form.nickname" />
                </n-form-item-gi>
                <n-form-item-gi label="部门" path="dept_id">
                    <n-tree-select v-model:value="form.dept_id" :options="deptOptions" default-expand-all placeholder="选择部门" />
                </n-form-item-gi>
                <n-form-item-gi label="手机" path="phone">
                    <n-input v-model:value="form.phone" />
                </n-form-item-gi>
                <n-form-item-gi label="邮箱" path="email">
                    <n-input v-model:value="form.email" />
                </n-form-item-gi>
                <n-form-item-gi label="状态" path="status">
                    <n-radio-group v-model:value="form.status">
                        <n-radio :value="1">正常</n-radio>
                        <n-radio :value="0">停用</n-radio>
                    </n-radio-group>
                </n-form-item-gi>
                <n-form-item-gi label="角色" path="role_ids" :span="2">
                    <n-select v-model:value="form.role_ids" multiple :options="roleSelect" placeholder="选择角色" />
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

    <n-modal v-model:show="pwdShow" preset="dialog" title="重置密码" positive-text="确定" negative-text="取消" @positive-click="savePwd">
        <div class="muted" style="margin-bottom: 8px">为「{{ pwdUser?.nickname }}」设置新密码，重置后该用户需重新登录</div>
        <n-input v-model:value="newPwd" type="password" show-password-on="click" placeholder="6~32 位" />
    </n-modal>
</template>

<script setup lang="ts">
import { computed, h, onMounted, reactive, ref } from 'vue';
import { NButton, NSpace, NTag, useDialog, useMessage, type DataTableColumns, type FormInst, type FormRules } from 'naive-ui';
import {
    addUser,
    deptTreeselect,
    editUser,
    getUser,
    listUser,
    removeUser,
    resetUserPwd,
    roleOptions,
    type SysUser,
} from '@/api/system';
import { useUserStore } from '@/store/user';
import { formatTime, toTreeOptions } from '@/utils/format';
import { usePagedTable } from '@/utils/table';

const store = useUserStore();
const message = useMessage();
const dialog = useDialog();
const statusOptions = [
    { label: '正常', value: 1 },
    { label: '停用', value: 0 },
];

// ---------------------------------------------------------------- 部门树
const deptOptions = ref<any[]>([]);
const deptFilter = ref('');
const roleSelect = ref<{ label: string; value: number }[]>([]);

// ---------------------------------------------------------------- 列表
const query = reactive<{ keyword: string; status: number | null; dept_id: number | null }>({ keyword: '', status: null, dept_id: null });
const { list, loading, pagination, load, search } = usePagedTable<SysUser>((params) => listUser({ ...params, ...query }));

const resetQuery = () => {
    Object.assign(query, { keyword: '', status: null, dept_id: null });
    search();
};
const onDeptSelect = (keys: number[]) => {
    query.dept_id = keys[0] ?? null;
    search();
};

const columns: DataTableColumns<SysUser> = [
    { title: 'ID', key: 'id', width: 70 },
    { title: '账号', key: 'username', width: 120 },
    { title: '昵称', key: 'nickname', width: 120 },
    { title: '部门', key: 'dept_name', width: 120 },
    {
        title: '角色',
        key: 'roles',
        render: (r) => h(NSpace, { size: 4 }, () => (r.roles || []).map((role) => h(NTag, { size: 'small', bordered: false }, () => role.name))),
    },
    {
        title: '状态',
        key: 'status',
        width: 80,
        render: (r) => h(NTag, { size: 'small', type: r.status === 1 ? 'success' : 'error', bordered: false }, () => (r.status === 1 ? '正常' : '停用')),
    },
    { title: '最后登录', key: 'login_on', width: 150, render: (r) => formatTime(r.login_on) },
    {
        title: '操作',
        key: 'actions',
        width: 200,
        fixed: 'right',
        render: (r) =>
            h(NSpace, { size: 4 }, () => [
                store.can('system:user:edit') && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(r.id) }, () => '修改'),
                store.can('system:user:resetPwd') && h(NButton, { size: 'small', text: true, type: 'warning', onClick: () => openPwd(r) }, () => '重置密码'),
                store.can('system:user:remove') &&
                    r.id !== store.user?.id &&
                    h(NButton, { size: 'small', text: true, type: 'error', onClick: () => remove(r) }, () => '删除'),
            ]),
    },
];

// 没有任何操作权限时不显示操作列
const visibleColumns = computed(() =>
    store.can(['system:user:edit', 'system:user:resetPwd', 'system:user:remove']) ? columns : columns.filter((c) => (c as { key?: string }).key !== 'actions'),
);

// ---------------------------------------------------------------- 表单
const formShow = ref(false);
const saving = ref(false);
const formRef = ref<FormInst | null>(null);
const emptyForm = () => ({
    id: 0,
    username: '',
    password: '',
    nickname: '',
    dept_id: null as number | null,
    phone: '',
    email: '',
    status: 1,
    role_ids: [] as number[],
    remark: '',
});
const form = reactive(emptyForm());
const rules: FormRules = {
    username: { required: true, pattern: /^[A-Za-z0-9_]{3,32}$/, message: '3~32 位字母、数字、下划线', trigger: 'blur' },
    password: { required: true, min: 6, max: 32, message: '密码长度 6~32 位', trigger: 'blur' },
    nickname: { required: true, message: '请输入昵称', trigger: 'blur' },
    dept_id: { required: true, type: 'number', message: '请选择部门', trigger: 'change' },
};

const loadOptions = async () => {
    const [depts, roles] = await Promise.all([
        deptTreeselect(),
        store.can(['system:user:add', 'system:user:edit', 'system:role:list']) ? roleOptions() : Promise.resolve([]),
    ]);
    deptOptions.value = toTreeOptions(depts);
    roleSelect.value = roles.map((r) => ({ label: r.name, value: r.id }));
};

const openForm = async (id?: number) => {
    Object.assign(form, emptyForm());
    if (id) {
        const user = await getUser(id);
        Object.assign(form, {
            id: user.id,
            username: user.username,
            nickname: user.nickname,
            dept_id: user.dept_id || null,
            phone: user.phone,
            email: user.email,
            status: user.status,
            role_ids: user.role_ids || [],
            remark: user.remark,
        });
    } else if (query.dept_id) {
        form.dept_id = query.dept_id;
    }
    formShow.value = true;
};

const save = () =>
    formRef.value?.validate(async (errors) => {
        if (errors) return;
        saving.value = true;
        try {
            if (form.id) {
                await editUser(form);
            } else {
                await addUser(form);
            }
            message.success('保存成功');
            formShow.value = false;
            load();
        } finally {
            saving.value = false;
        }
    });

// ---------------------------------------------------------------- 重置密码 / 删除
const pwdShow = ref(false);
const pwdUser = ref<SysUser | null>(null);
const newPwd = ref('');
const openPwd = (user: SysUser) => {
    pwdUser.value = user;
    newPwd.value = '';
    pwdShow.value = true;
};
const savePwd = async () => {
    if (newPwd.value.length < 6 || newPwd.value.length > 32) {
        message.warning('密码长度 6~32 位');
        return false;
    }
    await resetUserPwd(pwdUser.value!.id, newPwd.value);
    message.success('密码已重置');
    return true;
};

const remove = (user: SysUser) =>
    dialog.warning({
        title: '删除用户',
        content: `确定删除用户「${user.nickname}」吗？`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeUser([user.id]);
            message.success('已删除');
            load();
        },
    });

onMounted(() => {
    loadOptions();
    load();
});
</script>
