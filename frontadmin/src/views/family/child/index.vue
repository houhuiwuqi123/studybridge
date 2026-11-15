<template>
    <n-card :bordered="false" class="page-card">
        <div class="search-bar">
            <n-input v-model:value="query.keyword" placeholder="姓名 / 昵称" clearable @keyup.enter="search" />
            <n-select v-model:value="query.grade" :options="GRADES" placeholder="年级" clearable @update:value="search" />
            <n-button type="primary" @click="search">搜索</n-button>
        </div>
    </n-card>
    <n-card :bordered="false">
        <div class="toolbar">
            <n-button v-permission="'family:child:add'" type="primary" @click="openForm()">新增孩子</n-button>
        </div>
        <n-data-table remote :columns="columns" :data="list" :loading="loading" :pagination="pagination" :row-key="(r: Child) => r.id" :scroll-x="1200" />
    </n-card>

    <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改孩子档案' : '新增孩子'" style="width: 640px; max-width: calc(100vw - 32px)">
        <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="80">
            <n-form-item label="头像">
                <div class="avatars">
                    <button v-for="a in AVATARS" :key="a" type="button" :class="{ on: form.avatar === a }" @click="form.avatar = a">{{ a }}</button>
                </div>
            </n-form-item>
            <n-grid :cols="2" :x-gap="16" responsive="self" item-responsive>
                <n-form-item-gi label="姓名" path="name" span="2 400:1">
                    <n-input v-model:value="form.name" :maxlength="20" />
                </n-form-item-gi>
                <n-form-item-gi label="昵称" span="2 400:1">
                    <n-input v-model:value="form.nickname" :maxlength="20" placeholder="AI 导师会这样称呼 TA" />
                </n-form-item-gi>
                <n-form-item-gi label="性别" span="2 400:1">
                    <n-radio-group v-model:value="form.gender">
                        <n-radio :value="1">男孩</n-radio>
                        <n-radio :value="2">女孩</n-radio>
                        <n-radio :value="0">不填</n-radio>
                    </n-radio-group>
                </n-form-item-gi>
                <n-form-item-gi label="年级" path="grade" span="2 400:1">
                    <n-select v-model:value="form.grade" :options="GRADES" />
                </n-form-item-gi>
                <n-form-item-gi label="学校" span="2 400:1">
                    <n-input v-model:value="form.school" :maxlength="40" />
                </n-form-item-gi>
                <n-form-item-gi label="生日" span="2 400:1">
                    <n-date-picker v-model:formatted-value="form.birthday" value-format="yyyy-MM-dd" type="date" clearable style="width: 100%" />
                </n-form-item-gi>
                <n-form-item-gi label="兴趣" :span="2">
                    <n-select v-model:value="form.interests" multiple filterable tag :options="interestOptions" placeholder="选择或输入后回车，如：恐龙、编程、画画" />
                </n-form-item-gi>
                <n-form-item-gi label="家长" :span="2">
                    <n-select v-model:value="form.parent_ids" multiple :options="parentOptions" placeholder="选择家长（在「家长账户」中先创建）" />
                </n-form-item-gi>
                <n-form-item-gi label="登录账号" span="2 400:1">
                    <n-input v-model:value="form.username" :maxlength="32" placeholder="留空则不开通" :disabled="!!form.sys_user_id" />
                </n-form-item-gi>
                <n-form-item-gi label="密码" span="2 400:1">
                    <n-input v-model:value="form.password" type="password" show-password-on="click" :maxlength="32" :placeholder="form.sys_user_id ? '留空不修改' : '6~32 位'" />
                </n-form-item-gi>
                <n-form-item-gi label="状态" span="2 400:1">
                    <n-switch v-model:value="form.status" :checked-value="1" :unchecked-value="0" />
                </n-form-item-gi>
            </n-grid>
            <div class="muted">开通登录账号后，会在后台创建一个「孩子」角色的用户，孩子登录后进入儿童模式（学习空间、成长看板、AI 导师）。</div>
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
import { h, onMounted, reactive, ref } from 'vue';
import { NButton, NSpace, NTag, useDialog, useMessage, type DataTableColumns, type FormInst, type FormRules } from 'naive-ui';
import { addChild, editChild, listChild, listParent, removeChild, type Child } from '@/api/study';
import { useUserStore } from '@/store/user';
import { useFamilyStore } from '@/store/family';
import { usePagedTable } from '@/utils/table';
import { AVATARS, CATEGORIES, GRADES, gradeLabel } from '@/utils/study';

const store = useUserStore();
const family = useFamilyStore();
const message = useMessage();
const dialog = useDialog();

const query = reactive<{ keyword: string; grade: number | null }>({ keyword: '', grade: null });
const { list, loading, pagination, load, search } = usePagedTable<Child>((p) => listChild({ ...p, keyword: query.keyword, grade: query.grade ?? '' }));

const interestOptions = [...CATEGORIES.map((c) => c.label), '恐龙', '编程', '太空', '动物', '乐高', '下棋', '舞蹈', '手工'].map((v) => ({ label: v, value: v }));
const parentOptions = ref<{ label: string; value: number }[]>([]);

const columns: DataTableColumns<Child> = [
    {
        title: '孩子',
        key: 'name',
        width: 170,
        fixed: 'left',
        render: (r) =>
            h('div', { style: 'display:flex;align-items:center;gap:8px' }, [
                h('span', { style: 'font-size:28px' }, r.avatar || '🙂'),
                h('div', null, [h('b', null, r.name), r.nickname ? h('div', { class: 'muted' }, r.nickname) : null]),
            ]),
    },
    { title: '年级', key: 'grade', width: 90, render: (r) => gradeLabel(r.grade) },
    { title: '学校', key: 'school', width: 140, render: (r) => r.school || '-' },
    {
        title: '兴趣',
        key: 'interests',
        minWidth: 180,
        render: (r) => h(NSpace, { size: 4 }, () => r.interests.map((i) => h(NTag, { size: 'small', bordered: false, round: true }, () => i))),
    },
    { title: '家长', key: 'parents', width: 150, render: (r) => r.parents.map((p) => `${p.name}（${p.relation}）`).join('、') || '-' },
    { title: '登录账号', key: 'username', width: 110, render: (r) => r.username || h('span', { class: 'muted' }, '未开通') },
    { title: '积分', key: 'points', width: 70 },
    { title: '连续打卡', key: 'streak', width: 90, render: (r) => `🔥 ${r.streak} 天` },
    { title: '勋章', key: 'badge_count', width: 70, render: (r) => `🏅 ${r.badge_count}` },
    { title: '状态', key: 'status', width: 70, render: (r) => h(NTag, { size: 'small', bordered: false, type: r.status ? 'success' : 'default' }, () => (r.status ? '正常' : '停用')) },
    {
        title: '操作',
        key: 'actions',
        width: 110,
        fixed: 'right',
        render: (r) =>
            h(NSpace, { size: 4 }, () => [
                store.can('family:child:edit') && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(r) }, () => '修改'),
                store.can('family:child:remove') && h(NButton, { size: 'small', text: true, type: 'error', onClick: () => remove(r) }, () => '删除'),
            ]),
    },
];

const formShow = ref(false);
const saving = ref(false);
const formRef = ref<FormInst | null>(null);
const emptyForm = () => ({
    id: 0,
    avatar: '🐯',
    name: '',
    nickname: '',
    gender: 0 as 0 | 1 | 2,
    grade: 3,
    school: '',
    birthday: null as string | null,
    interests: [] as string[],
    parent_ids: [] as number[],
    sys_user_id: 0,
    username: '',
    password: '',
    status: 1,
});
const form = reactive(emptyForm());
const rules: FormRules = {
    name: { required: true, message: '请输入姓名', trigger: 'blur' },
    grade: { required: true, type: 'number', message: '请选择年级', trigger: 'change' },
};

const loadParents = async () => {
    const res = await listParent({ page: 1, page_size: 200 });
    parentOptions.value = res.list.map((p) => ({ label: `${p.name}（${p.relation}）`, value: p.id }));
};

const openForm = (row?: Child) => {
    Object.assign(form, emptyForm(), row ? { ...row, birthday: row.birthday || null, parent_ids: row.parents.map((p) => p.id), username: row.username ?? '', password: '' } : {});
    formShow.value = true;
    loadParents();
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
            await (form.id ? editChild(form) : addChild(form));
            message.success('保存成功');
            formShow.value = false;
            load();
            family.load(true);
        } finally {
            saving.value = false;
        }
    });

const remove = (row: Child) =>
    dialog.warning({
        title: '删除孩子档案',
        content: `确定删除「${row.name}」吗？TA 的任务、打卡记录、勋章与登录账号会一并删除，且无法恢复。`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeChild([row.id]);
            message.success('已删除');
            load();
            family.load(true);
        },
    });

onMounted(load);
</script>

<style scoped>
.avatars {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.avatars button {
    width: 42px;
    height: 42px;
    font-size: 24px;
    border-radius: 50%;
    border: 2px solid var(--sb-border);
    background: var(--sb-surface);
    cursor: pointer;
}
.avatars button.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
}
</style>
