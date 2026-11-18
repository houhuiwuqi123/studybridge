<template>
    <n-card :bordered="false">
        <div class="toolbar">
            <n-button v-permission="'ai:model:edit'" type="primary" @click="openForm()">新增模型</n-button>
            <span class="muted" style="align-self: center">学习助手、大纲拆解、周报生成等默认使用「默认」模型，也可以在「家庭设置 → 学习助手」中单独指定；调用记录见「调用日志」</span>
        </div>
        <n-data-table :columns="columns" :data="list" :loading="loading" :row-key="(r: AiProvider) => r.id" :scroll-x="1180" />
    </n-card>

    <n-modal v-model:show="formShow" preset="card" :title="form.id ? '修改模型' : '新增模型'" style="width: 560px; max-width: calc(100vw - 32px)">
        <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="90">
            <n-form-item label="厂商" path="vendor">
                <n-select v-model:value="form.vendor" :options="vendorOptions" @update:value="onVendor" />
            </n-form-item>
            <n-alert v-if="form.vendor === 'anthropic'" type="info" :show-icon="false" style="margin: -8px 0 16px">
                需要在 Anthropic Console 创建的 API Key（sk-ant-…）。Claude Code 的订阅登录不能用于接口调用。
            </n-alert>
            <n-form-item label="名称" path="name">
                <n-input v-model:value="form.name" :maxlength="64" placeholder="如 Claude 主力 / DeepSeek 备用" />
            </n-form-item>
            <n-form-item label="接口地址" path="base_url">
                <n-input v-model:value="form.base_url" :maxlength="255" :input-props="{ autocomplete: 'off', name: 'llm-base-url' }" :placeholder="vendor?.base_url ? `留空使用 ${vendor.base_url}` : '如 https://dashscope.aliyuncs.com/compatible-mode/v1'" />
            </n-form-item>
            <n-form-item label="API Key" path="api_key">
                <n-input v-model:value="form.api_key" type="password" show-password-on="click" :maxlength="500" :input-props="{ autocomplete: 'new-password', name: 'llm-api-key' }"
                    :placeholder="form.id ? `留空不修改（当前 ${editingMask || '未设置'}）` : ''" />
            </n-form-item>
            <n-form-item label="模型" path="model">
                <div class="model-pick">
                    <!-- 下拉选模型；列表里没有的也可以直接输入 -->
                    <n-select
                        v-model:value="form.model"
                        :options="modelOptions"
                        filterable
                        tag
                        clearable
                        :placeholder="vendor?.model ? `留空使用 ${vendor.model}` : vendor?.hint || '选择或输入模型名'"
                    />
                    <n-button :loading="loadingModels" title="用填写的 API Key 向厂商读取这个账号能用的模型" @click="loadModels">读取可用模型</n-button>
                </div>
            </n-form-item>
            <n-form-item label="最大输出">
                <n-input-number v-model:value="form.max_tokens" :min="256" :max="64000" :step="512" style="width: 100%">
                    <template #suffix>tokens</template>
                </n-input-number>
            </n-form-item>
            <n-form-item label="状态">
                <n-switch v-model:value="form.status" :checked-value="1" :unchecked-value="0" />
            </n-form-item>
            <n-form-item label="备注">
                <n-input v-model:value="form.remark" :maxlength="255" />
            </n-form-item>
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
import { NButton, NEllipsis, NSpace, NTag, useDialog, useMessage, type DataTableColumns, type FormInst, type FormRules } from 'naive-ui';
import { addAi, defaultAi, editAi, listAi, listAiModels, removeAi, testAi, type AiProvider, type AiVendor } from '@/api/ai';
import { useUserStore } from '@/store/user';
import { formatTime } from '@/utils/format';

const store = useUserStore();
const message = useMessage();
const dialog = useDialog();

const list = ref<AiProvider[]>([]);
const vendors = ref<AiVendor[]>([]);
const loading = ref(false);
const load = async () => {
    loading.value = true;
    try {
        const res = await listAi();
        list.value = res.list;
        vendors.value = res.vendors;
    } finally {
        loading.value = false;
    }
};
const vendorOptions = computed(() => vendors.value.map((v) => ({ label: v.label, value: v.value })));
const vendorLabel = (v: string) => vendors.value.find((x) => x.value === v)?.label ?? v;

const testing = ref(0);
const test = async (row: AiProvider) => {
    testing.value = row.id;
    try {
        const res = await testAi(row.id);
        dialog.success({ title: `测试成功 · ${(res.ms / 1000).toFixed(1)} 秒`, content: res.reply, positiveText: '好的' });
    } finally {
        testing.value = 0;
        load();
    }
};

const columns: DataTableColumns<AiProvider> = [
    {
        title: '名称',
        key: 'name',
        width: 170,
        render: (r) =>
            h(NSpace, { size: 4, align: 'center' }, () => [
                r.name,
                r.is_default ? h(NTag, { size: 'small', type: 'success', bordered: false }, () => '默认') : null,
            ]),
    },
    { title: '厂商', key: 'vendor', width: 150, render: (r) => vendorLabel(r.vendor) },
    { title: '模型', key: 'model', width: 160, render: (r) => r.model || h('span', { class: 'muted' }, vendors.value.find((v) => v.value === r.vendor)?.model || '-') },
    { title: 'API Key', key: 'api_key', width: 170, render: (r) => h('code', null, r.api_key || '-') },
    {
        title: '状态',
        key: 'status',
        width: 70,
        render: (r) => h(NTag, { size: 'small', bordered: false, type: r.status ? 'success' : 'default' }, () => (r.status ? '启用' : '停用')),
    },
    { title: '调用 / 失败', key: 'call_count', width: 100, render: (r) => `${r.call_count} / ${r.fail_count}` },
    { title: '最近调用', key: 'last_used_on', width: 140, render: (r) => formatTime(r.last_used_on) },
    {
        title: '最近错误',
        key: 'last_error',
        minWidth: 160,
        render: (r) => (r.last_error ? h(NEllipsis, { style: 'max-width: 240px; color: #d03b3b' }, () => r.last_error) : '-'),
    },
    {
        title: '操作',
        key: 'actions',
        width: 210,
        fixed: 'right',
        render: (r) =>
            store.can('ai:model:edit')
                ? h(NSpace, { size: 4 }, () => [
                      h(NButton, { size: 'small', text: true, type: 'primary', loading: testing.value === r.id, onClick: () => test(r) }, () => '测试'),
                      !r.is_default && h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => setDefault(r) }, () => '设为默认'),
                      h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => openForm(r) }, () => '修改'),
                      h(NButton, { size: 'small', text: true, type: 'error', onClick: () => remove(r) }, () => '删除'),
                  ])
                : null,
    },
];

const formShow = ref(false);
const saving = ref(false);
const formRef = ref<FormInst | null>(null);
const editingMask = ref('');
const emptyForm = () => ({ id: 0, name: '', vendor: 'anthropic', base_url: '', api_key: '', model: '', max_tokens: 4096, status: 1, remark: '' });
const form = reactive(emptyForm());
const vendor = computed(() => vendors.value.find((v) => v.value === form.vendor));
const rules = computed<FormRules>(() => ({
    vendor: { required: true, message: '请选择厂商', trigger: 'change' },
    name: { required: true, message: '请输入名称', trigger: 'blur' },
    api_key: { required: !form.id, message: '请输入 API Key', trigger: 'blur' },
    base_url: [
        { required: !vendor.value?.base_url, message: '请输入接口地址', trigger: 'blur' },
        // 浏览器常把登录账号（如 admin）自动填进这一栏：不是完整地址就拦下来
        { validator: (_r: unknown, v: string) => !v || /^https?:\/\//i.test(v.trim()), message: '接口地址要以 http:// 或 https:// 开头，不确定就留空', trigger: ['blur', 'input'] },
    ],
    model: { required: !vendor.value?.model, message: '请输入模型', trigger: 'blur' },
}));

const onVendor = () => {
    if (!form.name || vendors.value.some((v) => v.label === form.name)) {
        form.name = vendor.value?.label ?? '';
    }
    // 换了厂商：之前读到的模型列表和选的模型不再适用
    liveModels.value = [];
    if (form.model && !(vendor.value?.models ?? []).includes(form.model)) form.model = '';
};

// ---------------------------------------------------------------- 模型下拉：推荐列表 + 从厂商接口读到的
const liveModels = ref<{ value: string; label: string }[]>([]);
const loadingModels = ref(false);
const modelOptions = computed(() => {
    const seen = new Set<string>();
    const out: { label: string; value: string }[] = [];
    const add = (value: string, label = value) => {
        if (value && !seen.has(value)) {
            seen.add(value);
            out.push({ value, label: value === vendor.value?.model ? `${label}（推荐）` : label });
        }
    };
    liveModels.value.forEach((m) => add(m.value, m.label));
    (vendor.value?.models ?? []).forEach((m) => add(m));
    if (form.model) add(form.model);
    return out;
});
const loadModels = async () => {
    if (!form.api_key && !form.id) return message.warning('先填写 API Key，再读取这个账号能用的模型');
    if (form.base_url && !/^https?:\/\//i.test(form.base_url.trim())) return message.warning('接口地址要以 http:// 或 https:// 开头');
    loadingModels.value = true;
    try {
        liveModels.value = await listAiModels({ id: form.id || undefined, vendor: form.vendor, base_url: form.base_url, api_key: form.api_key });
        message.success(liveModels.value.length ? `读到 ${liveModels.value.length} 个可用的模型` : '这个账号没有可用的模型');
    } finally {
        loadingModels.value = false;
    }
};

const openForm = (row?: AiProvider) => {
    Object.assign(form, emptyForm(), row ? { ...row, api_key: '' } : {});
    liveModels.value = [];
    editingMask.value = row?.api_key ?? '';
    if (!row) onVendor();
    formShow.value = true;
};

const save = () =>
    formRef.value?.validate(async (errors) => {
        if (errors) return;
        saving.value = true;
        try {
            await (form.id ? editAi(form) : addAi(form));
            message.success('保存成功');
            formShow.value = false;
            load();
        } finally {
            saving.value = false;
        }
    });

const setDefault = async (row: AiProvider) => {
    await defaultAi(row.id);
    message.success(`已将「${row.name}」设为默认`);
    load();
};

const remove = (row: AiProvider) =>
    dialog.warning({
        title: '删除模型',
        content: `确定删除「${row.name}」吗？${row.is_default ? '它是当前默认模型，删除后会改用第一个启用的模型。' : ''}`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeAi(row.id);
            message.success('已删除');
            load();
        },
    });

onMounted(load);
</script>

<style scoped>
.model-pick {
    display: flex;
    gap: 8px;
    width: 100%;
}
.model-pick :deep(.n-select) {
    flex: 1;
    min-width: 0;
}
</style>
