<template>
    <div>
        <div class="toolbar">
            <n-select v-model:value="query.region" :options="storyRegionOptions" clearable placeholder="中国 / 世界" style="width: 130px" @update:value="search" />
            <n-select v-model:value="query.era" :options="eraFilterOptions" clearable placeholder="时代" style="width: 190px" @update:value="search" />
            <n-input v-model:value="query.keyword" clearable placeholder="标题 / 介绍" style="width: 180px" @keydown.enter="search" @clear="search" />
            <n-button @click="search">查询</n-button>
            <span class="spacer" />
            <n-button v-permission="'story:manage:add'" type="primary" @click="openForm()">新增大事</n-button>
        </div>
        <div class="muted tip">历史大事会和故事一起，按年份排在孩子的“时间长河”里，帮孩子把故事放回历史中去理解。</div>
        <n-data-table remote :columns="columns" :data="list" :loading="loading" :pagination="pagination" :row-key="(r: HistoryEvent) => r.id" :scroll-x="900" />

        <n-modal v-model:show="show" preset="card" :title="form.id ? '修改大事' : '新增大事'" style="width: 560px; max-width: calc(100vw - 24px)" :mask-closable="false">
            <n-form label-placement="left" label-width="72">
                <n-form-item label="标题" required>
                    <n-input v-model:value="form.emoji" :maxlength="4" style="width: 64px" />
                    <n-input v-model:value="form.title" :maxlength="24" placeholder="如：秦统一六国" style="margin-left: 8px" />
                </n-form-item>
                <n-form-item label="时代">
                    <n-select v-model:value="form.region" :options="storyRegionOptions" style="width: 110px" />
                    <n-select v-model:value="form.era" :options="eraOptionsOf(form.region)" style="margin-left: 8px" />
                </n-form-item>
                <n-form-item label="时间">
                    <n-input-number v-model:value="form.year" clearable :min="-5000" :max="2100" :show-button="false" placeholder="年份" style="width: 96px" />
                    <n-input v-model:value="form.year_label" :maxlength="24" :placeholder="autoLabel || '如：公元前 221 年'" style="margin-left: 8px" />
                </n-form-item>
                <GeoFields v-model="form" />
                <n-form-item label="介绍">
                    <n-input v-model:value="form.desc" type="textarea" :maxlength="80" show-count :autosize="{ minRows: 2, maxRows: 4 }" placeholder="一句话说清楚发生了什么，用孩子听得懂的话" />
                </n-form-item>
                <n-form-item label="状态">
                    <n-switch v-model:value="form.status" :checked-value="1" :unchecked-value="0"><template #checked>显示</template><template #unchecked>隐藏</template></n-switch>
                </n-form-item>
            </n-form>
            <div class="muted small">年份公元前填负数，神话传说留空；时间说明不填时自动生成。</div>
            <template #footer>
                <n-space justify="end">
                    <n-button @click="show = false">取消</n-button>
                    <n-button type="primary" :loading="saving" @click="save">保存</n-button>
                </n-space>
            </template>
        </n-modal>
    </div>
</template>

<script setup lang="ts">
import { computed, h, reactive, ref } from 'vue';
import { NButton, NSpace, useDialog, useMessage, type DataTableColumns } from 'naive-ui';
import { addHistoryEvent, editHistoryEvent, listHistoryEvents, removeHistoryEvent, type HistoryEvent, type StoryRegion } from '@/api/story';
import { useUserStore } from '@/store/user';
import GeoFields from './GeoFields.vue';
import { usePagedTable } from '@/utils/table';
import { STORY_ERAS, STORY_REGIONS, eraName, storyRegionOptions, yearText } from '@/utils/story';

const store = useUserStore();
const message = useMessage();
const dialog = useDialog();

const query = reactive<{ region: string | null; era: string | null; keyword: string }>({ region: null, era: null, keyword: '' });
const { list, loading, pagination, load, search } = usePagedTable<HistoryEvent>((p) => listHistoryEvents({ ...p, ...query }));
defineExpose({ load });

const eraOptionsOf = (region: StoryRegion) => STORY_ERAS.map((e) => ({ label: `${e.emoji} ${e[region].name}`, value: e.key }));
const eraFilterOptions = STORY_ERAS.map((e) => ({ label: `${e.emoji} ${e.cn.name} / ${e.world.name}`, value: e.key }));

const columns: DataTableColumns<HistoryEvent> = [
    { title: '大事', key: 'title', width: 220, render: (r) => h('span', null, [h('span', { style: 'font-size:18px;margin-right:6px' }, r.emoji), h('b', null, r.title)]) },
    {
        title: '时代',
        key: 'era',
        width: 170,
        render: (r) =>
            h('div', { style: 'display:flex;flex-direction:column;line-height:1.5' }, [
                h('span', null, `${STORY_REGIONS[r.region].emoji} ${eraName(r.era, r.region)}`),
                h('span', { style: 'font-size:12px;color:#868e96' }, r.year_label),
            ]),
    },
    { title: '地点', key: 'place', width: 150, render: (r) => (r.lon === null ? h('span', { style: 'color:#adb5bd' }, r.place || '未标注') : `📍 ${r.place}`) },
    { title: '介绍', key: 'desc', minWidth: 260, ellipsis: { tooltip: true } },
    { title: '状态', key: 'status', width: 70, render: (r) => (r.status ? '显示' : h('span', { style: 'color:#adb5bd' }, '隐藏')) },
    {
        title: '操作',
        key: 'actions',
        width: 110,
        render: (r) =>
            h(NSpace, { size: 4 }, () => [
                store.can('story:manage:edit') ? h(NButton, { text: true, type: 'primary', onClick: () => openForm(r) }, () => '修改') : null,
                store.can('story:manage:remove') ? h(NButton, { text: true, type: 'error', onClick: () => remove(r) }, () => '删除') : null,
            ]),
    },
];

const empty = (): HistoryEvent => ({ id: 0, region: 'cn', era: 'axial', year: null, year_label: '', place: '', lon: null, lat: null, route: [], emoji: '📌', title: '', desc: '', status: 1, created_on: 0 });
const show = ref(false);
const saving = ref(false);
const form = ref<HistoryEvent>(empty());
const openForm = (r?: HistoryEvent) => {
    form.value = r ? { ...r } : empty();
    show.value = true;
};
const autoLabel = computed(() => (form.value.year === null ? eraName(form.value.era, form.value.region) : yearText(form.value.year)));
const save = async () => {
    if (!form.value.title.trim()) return message.warning('请填写标题');
    if (!form.value.desc.trim()) return message.warning('请写一句介绍');
    saving.value = true;
    try {
        const data = { ...form.value, title: form.value.title.trim(), year_label: form.value.year_label.trim() || autoLabel.value };
        if (data.id) await editHistoryEvent(data);
        else await addHistoryEvent(data);
        message.success('已保存');
        show.value = false;
        load();
    } finally {
        saving.value = false;
    }
};
const remove = (r: HistoryEvent) =>
    dialog.warning({
        title: '删除大事',
        content: `确定删除「${r.title}」吗？`,
        positiveText: '删除',
        negativeText: '取消',
        onPositiveClick: async () => {
            await removeHistoryEvent(r.id);
            message.success('已删除');
            load();
        },
    });
</script>

<style scoped>
.toolbar {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
    margin-bottom: 8px;
}
.spacer {
    flex: 1;
}
.tip {
    font-size: 12px;
    margin-bottom: 10px;
}
.small {
    font-size: 12px;
}
</style>
