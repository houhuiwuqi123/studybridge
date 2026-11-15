<template>
    <n-card :bordered="false" class="page-card">
        <div class="search-bar">
            <n-input v-model:value="query.keyword" placeholder="姓名 / 手机号" clearable @keyup.enter="search" />
            <n-button type="primary" @click="search">搜索</n-button>
        </div>
    </n-card>
    <n-card :bordered="false">
        <div class="toolbar">
            <n-button v-permission="'family:parent:edit'" type="primary" @click="openForm()">新增家长</n-button>
        </div>
        <n-data-table remote :columns="columns" :data="list" :loading="loading" :pagination="pagination" :row-key="(r: Parent) => r.id" :scroll-x="980" />
    </n-card>

    <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改家长' : '新增家长'" style="width: 560px; max-width: calc(100vw - 32px)">
        <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="90">
            <n-form-item label="姓名" path="name">
                <n-input v-model:value="form.name" :maxlength="20" />
            </n-form-item>
            <n-form-item label="关系">
                <n-select v-model:value="form.relation" :options="RELATIONS.map((r) => ({ label: r, value: r }))" />
            </n-form-item>
            <n-form-item label="手机号" path="phone">
                <n-input v-model:value="form.phone" :maxlength="20" />
            </n-form-item>
            <n-form-item label="孩子">
                <n-select v-model:value="form.child_ids" multiple :options="childSelect" />
            </n-form-item>
            <n-form-item label="登录账号">
                <n-input v-model:value="form.username" :maxlength="32" placeholder="留空则不开通" :disabled="!!form.sys_user_id" />
            </n-form-item>
            <n-form-item label="密码">
                <n-input v-model:value="form.password" type="password" show-password-on="click" :maxlength="32" :placeholder="form.sys_user_id ? '留空不修改' : '6~32 位'" />
            </n-form-item>
            <n-form-item label="反馈提醒">
                <n-time-picker v-model:formatted-value="form.remind_at" value-format="HH:mm" format="HH:mm" clearable placeholder="每天提醒查看孩子的学习情况" style="width: 100%" />
            </n-form-item>
            <n-form-item label="状态">
                <n-switch v-model:value="form.status" :checked-value="1" :unchecked-value="0" />
            </n-form-item>
            <div class="muted">开通登录账号后会创建「家长」角色的后台用户，只能查看和管理自己孩子的数据。</div>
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
import { addParent, editParent, listParent, removeParent, type Parent } from '@/api/study';
import { useUserStore } from '@/store/user';
import { useFamilyStore } from '@/store/family';
import { usePagedTable } from '@/utils/table';
import { formatTime } from '@/utils/format';
import { RELATIONS } from '@/utils/study';

const store = useUserStore();
const family = useFamilyStore();
const message = useMessage();
const dialog = useDialog();

const query = reactive({ keyword: '' });
const { list, loading, pagination, load, search } = usePagedTable<Parent>((p) => listParent({ ...p, ...query }));
const childSelect = computed(() => family.children.map((c) => ({ label: `${c.avatar} ${c.nickname || c.name}`, value: c.id })));

const columns: DataTableColumns<Parent> = [
    { title: '姓名', key: 'name', width: 120, render: (r) => h('b', null, r.name) },
    { title: '关系', key: 'relation', width: 80 },
    { title: '手机号', key: 'phone', width: 130, render: (r) => r.phone || '-' },
    { title: '孩子', key: 'children', minWidth: 160, render: (r) => h(NSpace, { size: 4 }, () => r.children.map((c) => h(NTag, { size: 'small', bordered: false }, () => c.name))) },
    { title: '登录账号', key: 'username', width: 110, render: (r) => r.username || h('span', { class: 'muted' }, '未开通') },
    { title: '反馈提醒', key: 'remind_at', width: 90, render: (r) => r.remind_at || '-' },
    { title: '状态', key: 'status', width: 70, render: (r) => h(NTag, { size: 'small', bordered: false, type: r.status ? 'success' : 'default' }, () => (r.status ? '正常' : '停用')) },
    { title: '创建时间', key: 'created_on', width: 140, render: (r) => formatTime(r.created_on) },
    {
        title: '操作',
        key: 'actions',
        width: 110,
        fixed: 'right',
        render: (r) =>
            store.can('family:parent:edit')
                ? h(NSpace, { size: 4 }, () => [
                      h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(r) }, () => '修改'),
                      h(NButton, { size: 'small', text: true, type: 'error', onClick: () => remove(r) }, () => '删除'),
                  ])
                : null,
    },
];

const formShow = ref(false);
const saving = ref(false);
const formRef = ref<FormInst | null>(null);
const emptyForm = () => ({
    id: 0,
    name: '',
    relation: '妈妈',
    phone: '',
    child_ids: [] as number[],
    sys_user_id: 0,
    username: '',
    password: '',
    remind_at: '20:30' as string | null,
    status: 1,
});
const form = reactive(emptyForm());
const rules: FormRules = {
    name: { required: true, message: '请输入姓名', trigger: 'blur' },
    phone: { pattern: /^$|^1\d{10}$/, message: '手机号格式不正确', trigger: 'blur' },
};

const openForm = (row?: Parent) => {
    Object.assign(form, emptyForm(), row ? { ...row, child_ids: row.children.map((c) => c.id), username: row.username ?? '', password: '', remind_at: row.remind_at || null } : {});
    formShow.value = true;
};

const save = () =>
    formRef.value?.validate(async (errors) => {
        if (errors) return;
        if (form.username && !form.sys_user_id && form.password.length < 6) {
            message.warning('开通登录账号需要设置 6 位以上的密码');
            return;
        }
        saving.value = true;
        try {
            const data = { ...form, remind_at: form.remind_at ?? '' };
            await (form.id ? editParent(data) : addParent(data));
            message.success('保存成功');
            formShow.value = false;
            load();
        } finally {
            saving.value = false;
        }
    });

const remove = (row: Parent) =>
    dialog.warning({
        title: '删除家长',
        content: `确定删除「${row.name}」吗？TA 的登录账号会一并删除，孩子档案保留。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeParent([row.id]);
            message.success('已删除');
            load();
        },
    });

onMounted(() => {
    load();
    family.load().catch(() => undefined);
});
</script>
