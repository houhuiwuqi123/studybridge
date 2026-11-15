<template>
    <n-card :bordered="false" class="page-card">
        <div class="search-bar">
            <n-radio-group v-model:value="query.days" size="small" @update:value="search">
                <n-radio-button :value="1" label="今天" />
                <n-radio-button :value="7" label="近 7 天" />
                <n-radio-button :value="30" label="近 30 天" />
            </n-radio-group>
            <n-select v-model:value="query.scene" :options="sceneOptions" placeholder="场景" clearable filterable />
            <n-select v-model:value="query.ok" :options="okOptions" placeholder="结果" clearable />
            <n-input v-model:value="query.keyword" placeholder="搜索提示词 / 输出 / 错误" clearable @keyup.enter="search" />
            <n-button type="primary" @click="search">搜索</n-button>
        </div>
        <n-grid cols="2 s:3 l:5" responsive="screen" :x-gap="16" :y-gap="12" style="margin-top: 16px">
            <n-gi v-for="s in totals" :key="s.label">
                <n-statistic :label="s.label" :value="s.value" />
            </n-gi>
        </n-grid>
        <div v-if="stats?.by_scene.length" class="by-scene">
            <div v-for="s in stats.by_scene" :key="s.scene" class="scene-row">
                <span class="scene-name">{{ s.scene_name }}</span>
                <n-progress type="line" :percentage="pct(s.calls)" :show-indicator="false" :height="8" color="#2a78d6" class="scene-bar" />
                <span class="scene-num">{{ s.calls }} 次<template v-if="s.fails"> · <span class="fail">失败 {{ s.fails }}</span></template> · {{ tokens(s.input_tokens + s.output_tokens) }} tokens</span>
            </div>
        </div>
    </n-card>

    <n-card :bordered="false">
        <n-data-table remote :columns="columns" :data="list" :loading="loading" :pagination="pagination" :row-key="(r: AiLogRow) => r.id" :scroll-x="1080" />
    </n-card>

    <n-modal v-model:show="detailShow" preset="card" title="调用详情" style="width: 820px; max-width: calc(100vw - 32px)">
        <n-spin :show="detailLoading">
            <template v-if="detail">
                <n-descriptions :column="3" label-placement="left" size="small">
                    <n-descriptions-item label="场景">{{ detail.scene_name }}</n-descriptions-item>
                    <n-descriptions-item label="模型">{{ detail.provider_name }}（{{ detail.model }}）</n-descriptions-item>
                    <n-descriptions-item label="时间">{{ formatTime(detail.created_on) }}</n-descriptions-item>
                    <n-descriptions-item label="结果">{{ detail.ok ? '成功' : '失败' }}</n-descriptions-item>
                    <n-descriptions-item label="耗时">{{ (detail.duration_ms / 1000).toFixed(1) }} 秒</n-descriptions-item>
                    <n-descriptions-item label="tokens">输入 {{ detail.input_tokens }} / 输出 {{ detail.output_tokens }}</n-descriptions-item>
                </n-descriptions>
                <div v-if="detail.error" class="error">{{ detail.error }}</div>
                <div class="muted section">提示词</div>
                <pre class="text">{{ detail.request }}</pre>
                <div class="muted section">输出</div>
                <pre class="text">{{ detail.response || '（无）' }}</pre>
            </template>
        </n-spin>
    </n-modal>
</template>

<script setup lang="ts">
import { computed, h, onMounted, reactive, ref } from 'vue';
import { NButton, NEllipsis, NTag, type DataTableColumns } from 'naive-ui';
import { listLogs, logDetail, logStats, type AiLogDetail, type AiLogRow, type Option } from '@/api/ai';
import { formatTime } from '@/utils/format';
import { usePagedTable } from '@/utils/table';

const okOptions = [
    { label: '成功', value: 1 },
    { label: '失败', value: 0 },
];
const scenes = ref<Option[]>([]);
const sceneOptions = computed(() => scenes.value);

const query = reactive<{ days: number; scene: string | null; ok: number | null; keyword: string }>({ days: 1, scene: null, ok: null, keyword: '' });
const params = () => ({ days: query.days, scene: query.scene ?? '', ok: query.ok ?? '', keyword: query.keyword });

const stats = ref<Awaited<ReturnType<typeof logStats>> | null>(null);
const { list, loading, pagination, load } = usePagedTable<AiLogRow>(async (p) => {
    const res = await listLogs({ ...p, ...params() });
    scenes.value = res.scenes;
    return res;
});
const search = () => {
    pagination.page = 1;
    load();
    logStats(params()).then((s) => (stats.value = s));
};

const tokens = (n: number) => (n >= 10000 ? (n / 10000).toFixed(1) + ' 万' : String(n));
const totals = computed(() => {
    const t = stats.value?.total;
    return [
        { label: '调用次数', value: t?.calls ?? '-' },
        { label: '失败', value: t ? `${t.fails}${t.calls ? `（${((t.fails / t.calls) * 100).toFixed(1)}%）` : ''}` : '-' },
        { label: '输入 tokens', value: t ? tokens(t.input_tokens) : '-' },
        { label: '输出 tokens', value: t ? tokens(t.output_tokens) : '-' },
        { label: '平均耗时', value: t ? `${(t.avg_ms / 1000).toFixed(1)} 秒` : '-' },
    ];
});
const maxCalls = computed(() => Math.max(1, ...(stats.value?.by_scene ?? []).map((s) => s.calls)));
const pct = (n: number) => Math.round((n / maxCalls.value) * 100);

const columns: DataTableColumns<AiLogRow> = [
    { title: '时间', key: 'created_on', width: 140, render: (r) => formatTime(r.created_on) },
    { title: '场景', key: 'scene_name', width: 170 },
    { title: '模型', key: 'model', width: 180, render: (r) => h(NEllipsis, { style: 'max-width: 170px' }, () => `${r.provider_name || '#' + r.provider_id} · ${r.model}`) },
    {
        title: '结果',
        key: 'ok',
        width: 200,
        render: (r) =>
            r.ok
                ? h(NTag, { size: 'small', type: 'success', bordered: false }, () => '成功')
                : h(NEllipsis, { style: 'max-width: 190px; color: #d03b3b' }, () => r.error || '失败'),
    },
    { title: '输入 / 输出 tokens', key: 'input_tokens', width: 140, render: (r) => `${r.input_tokens} / ${r.output_tokens}` },
    { title: '耗时', key: 'duration_ms', width: 80, render: (r) => `${(r.duration_ms / 1000).toFixed(1)}s` },
    { title: '操作', key: 'actions', width: 70, fixed: 'right', render: (r) => h(NButton, { size: 'small', text: true, type: 'primary', onClick: () => open(r) }, () => '详情') },
];

const detail = ref<AiLogDetail | null>(null);
const detailShow = ref(false);
const detailLoading = ref(false);
const open = async (r: AiLogRow) => {
    detail.value = null;
    detailShow.value = true;
    detailLoading.value = true;
    try {
        detail.value = await logDetail(r.id);
    } finally {
        detailLoading.value = false;
    }
};

onMounted(search);
</script>

<style scoped>
.search-bar .n-radio-group {
    width: auto;
}
.by-scene {
    margin-top: 16px;
    display: grid;
    gap: 6px;
}
.scene-row {
    display: grid;
    grid-template-columns: 170px 1fr auto;
    gap: 12px;
    align-items: center;
    font-size: 13px;
}
.scene-num {
    color: var(--sb-text-2);
    font-variant-numeric: tabular-nums;
}
.scene-num .fail {
    color: #d03b3b;
}
@media (max-width: 640px) {
    .scene-row {
        grid-template-columns: 1fr;
        gap: 2px;
    }
}
.error {
    color: #d03b3b;
    margin-top: 8px;
}
.section {
    margin-top: 12px;
}
.text {
    white-space: pre-wrap;
    word-break: break-word;
    background: var(--sb-fill-2);
    border-radius: 6px;
    padding: 10px 12px;
    max-height: 320px;
    overflow: auto;
    font-size: 12.5px;
    line-height: 1.6;
}
</style>
