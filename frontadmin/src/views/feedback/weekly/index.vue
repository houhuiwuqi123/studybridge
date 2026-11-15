<template>
    <div class="weekly">
        <n-card :bordered="false" class="side" size="small" title="周报列表">
            <template #header-extra>
                <n-popover v-if="store.can('feedback:weekly:generate')" trigger="click" placement="bottom-end">
                    <template #trigger>
                        <n-button size="small" type="warning" :disabled="!family.currentId">✨ 生成</n-button>
                    </template>
                    <div class="gen">
                        <n-select v-model:value="genWeek" :options="weeks" size="small" style="width: 230px" />
                        <n-button size="small" type="primary" :loading="generating" @click="generate">生成周报</n-button>
                    </div>
                </n-popover>
            </template>
            <n-spin :show="listLoading">
                <div v-for="r in reports" :key="r.id" class="item" :class="{ active: current?.id === r.id }" @click="current = r">
                    <div class="item-title">
                        <b>{{ weekLabel(r.week_start) }}</b>
                        <n-tag v-if="r.status === 1" size="tiny" type="warning" :bordered="false">待阅</n-tag>
                    </div>
                    <div class="muted">完成 {{ r.stats.done }}/{{ r.stats.total }} · {{ duration(r.stats.minutes) }}</div>
                </div>
                <n-empty v-if="!reports.length && !listLoading" size="small" description="还没有周报" style="margin: 24px 0" />
            </n-spin>
        </n-card>

        <n-card v-if="current" :bordered="false" class="main">
            <div class="head">
                <div>
                    <h2>{{ current.child_name }} 的学习周报</h2>
                    <div class="muted">{{ current.week_start }} ~ {{ current.week_end }} · 生成于 {{ formatTime(current.created_on) }}</div>
                </div>
                <n-button v-if="store.can('feedback:weekly:generate')" size="small" :loading="generating" @click="regenerate">重新生成</n-button>
            </div>

            <n-grid cols="2 s:4 l:8" responsive="screen" :y-gap="12" class="stats">
                <n-gi v-for="s in stats" :key="s.label">
                    <n-statistic :label="s.label" :value="s.value" />
                </n-gi>
            </n-grid>

            <n-grid cols="1 m:2" responsive="screen" :x-gap="24" :y-gap="16">
                <n-gi>
                    <h4>📊 学科完成情况</h4>
                    <div v-for="s in current.subjects" :key="s.track + s.subject" class="subject">
                        <span>{{ subjectMeta(s.subject).emoji }} {{ subjectMeta(s.subject).label }}</span>
                        <n-progress type="line" :percentage="s.total ? Math.round((s.done / s.total) * 100) : 0" :show-indicator="false" :height="10" :color="s.track === 'main' ? '#2a78d6' : '#eb6834'" rail-color="#f1f3f5" />
                        <span class="num">{{ s.done }}/{{ s.total }}</span>
                    </div>
                </n-gi>
                <n-gi>
                    <h4>🌟 本周亮点</h4>
                    <ul class="list">
                        <li v-for="(h, i) in current.highlights" :key="i">{{ h }}</li>
                    </ul>
                    <h4>💡 下周建议</h4>
                    <ul class="list">
                        <li v-for="(s, i) in current.suggestions" :key="i">{{ s }}</li>
                    </ul>
                </n-gi>
            </n-grid>

            <h4>🤖 AI 导师总结</h4>
            <div class="summary md" v-html="renderMarkdown(current.summary)" />

            <h4>👨‍👩‍👧 家长指导</h4>
            <n-input v-model:value="guidance" type="textarea" :autosize="{ minRows: 3, maxRows: 8 }" :maxlength="1000" show-count placeholder="写下对孩子下周的期望、陪伴计划或想对 TA 说的话；保存后周报标记为已阅" />
            <n-space justify="end" style="margin-top: 10px">
                <n-button type="primary" :loading="saving" @click="saveG">保存并标记已阅</n-button>
            </n-space>
        </n-card>
        <n-card v-else :bordered="false" class="main">
            <n-empty :description="family.currentId ? '选择左侧周报查看，或点击「生成」' : '请先在顶部选择孩子'" style="margin: 80px 0" />
        </n-card>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useMessage } from 'naive-ui';
import { generateWeekly, listWeekly, saveGuidance, type WeeklyReport } from '@/api/study';
import { useUserStore } from '@/store/user';
import { useCurrentChild } from '@/utils/child';
import { formatTime } from '@/utils/format';
import { renderMarkdown } from '@/utils/markdown';
import { addDays, duration, subjectMeta, weekLabel, weekOptions, weekStart } from '@/utils/study';

const store = useUserStore();
const message = useMessage();
const reports = ref<WeeklyReport[]>([]);
const current = ref<WeeklyReport | null>(null);
const listLoading = ref(false);
const generating = ref(false);
const saving = ref(false);
const guidance = ref('');
const weeks = weekOptions(8, 0);
// 默认生成上周的周报
const genWeek = ref(addDays(weekStart(), -7));

const load = async (id: number) => {
    listLoading.value = true;
    try {
        reports.value = (await listWeekly({ child_id: id, page: 1, page_size: 30 })).list;
        current.value = reports.value[0] ?? null;
    } finally {
        listLoading.value = false;
    }
};
const { family } = useCurrentChild(load);

watch(current, (r) => (guidance.value = r?.guidance ?? ''));

const stats = computed(() => {
    const s = current.value?.stats;
    if (!s) return [];
    return [
        { label: '完成任务', value: `${s.done}/${s.total}` },
        { label: '完成率', value: s.total ? `${Math.round((s.done / s.total) * 100)}%` : '-' },
        { label: '学习时长', value: duration(s.minutes) },
        { label: '连续打卡', value: `${s.streak} 天` },
        { label: '获得积分', value: s.points },
        { label: '新勋章', value: s.badges },
        { label: '练习正确率', value: s.accuracy === null || s.accuracy === undefined ? '-' : `${s.accuracy}%` },
        { label: '待复习错题', value: s.wrong_pending ?? 0 },
    ];
});

const runGenerate = async (week: string) => {
    generating.value = true;
    try {
        const r = await generateWeekly(family.currentId, week);
        const i = reports.value.findIndex((x) => x.id === r.id || x.week_start === r.week_start);
        if (i >= 0) reports.value.splice(i, 1, r);
        else reports.value.unshift(r);
        reports.value.sort((a, b) => b.week_start.localeCompare(a.week_start));
        current.value = r;
        message.success('周报已生成');
    } finally {
        generating.value = false;
    }
};
const generate = () => runGenerate(genWeek.value);
const regenerate = () => current.value && runGenerate(current.value.week_start);

const saveG = async () => {
    if (!current.value) return;
    saving.value = true;
    try {
        await saveGuidance(current.value.id, guidance.value.trim());
        current.value.guidance = guidance.value.trim();
        current.value.status = 2;
        message.success('已保存');
    } finally {
        saving.value = false;
    }
};
</script>

<style scoped>
.weekly {
    display: flex;
    gap: 16px;
    align-items: flex-start;
}
.side {
    width: 260px;
    flex-shrink: 0;
}
.main {
    flex: 1;
    min-width: 0;
}
.gen {
    display: flex;
    gap: 8px;
}
.item {
    padding: 8px 10px;
    border-radius: 8px;
    cursor: pointer;
    font-size: 13px;
}
.item:hover {
    background: var(--sb-fill-2);
}
.item.active {
    background: var(--sb-primary-soft);
}
.item-title {
    display: flex;
    justify-content: space-between;
    align-items: center;
}
.head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
}
.head h2 {
    margin: 0 0 4px;
}
.stats :deep(.n-statistic-value__content) {
    font-size: 20px;
    white-space: nowrap;
}
.stats {
    margin: 20px 0 8px;
    padding: 14px 16px;
    background: var(--sb-fill-2);
    border-radius: 10px;
}
h4 {
    margin: 20px 0 10px;
}
.subject {
    display: grid;
    grid-template-columns: 96px 1fr 44px;
    gap: 10px;
    align-items: center;
    margin-bottom: 10px;
    font-size: 14px;
}
.num {
    text-align: right;
    color: var(--sb-text-2);
    font-variant-numeric: tabular-nums;
}
.list {
    margin: 0;
    padding-left: 20px;
    line-height: 1.9;
}
.summary {
    background: var(--sb-paper);
    border: 1px solid var(--sb-primary-soft);
    border-radius: 10px;
    padding: 12px 16px;
    line-height: 1.8;
}
.summary :deep(p) {
    margin: 0 0 8px;
}
@media (max-width: 900px) {
    .weekly {
        flex-direction: column;
        align-items: stretch;
    }
    .side {
        width: 100%;
    }
}
</style>
