<template>
    <n-grid cols="1 l:5" responsive="screen" :x-gap="16" :y-gap="16">
        <n-gi span="1 l:2">
            <n-card :bordered="false" title="打卡日历">
                <template #header-extra>
                    <n-space :size="4" align="center">
                        <n-button size="small" quaternary @click="shiftMonth(-1)">‹</n-button>
                        <b>{{ month.replace('-', ' 年 ') }} 月</b>
                        <n-button size="small" quaternary :disabled="month >= thisMonth" @click="shiftMonth(1)">›</n-button>
                    </n-space>
                </template>
                <div class="cal">
                    <div v-for="w in ['一', '二', '三', '四', '五', '六', '日']" :key="w" class="cal-week">{{ w }}</div>
                    <div v-for="n in lead" :key="'b' + n" />
                    <button
                        v-for="d in days"
                        :key="d.date"
                        type="button"
                        class="cal-day"
                        :class="{ active: query.date === d.date, today: d.date === today, future: d.date > today }"
                        :style="cellStyle(d)"
                        :title="d.total ? `${d.date} 完成 ${d.done}/${d.total}，${d.minutes} 分钟` : `${d.date} 无任务`"
                        @click="pickDay(d.date)"
                    >
                        <span>{{ Number(d.date.slice(8)) }}</span>
                        <small v-if="d.total">{{ d.done >= d.total ? '⭐' : `${d.done}/${d.total}` }}</small>
                    </button>
                </div>
                <div class="cal-legend">
                    <span>完成率</span>
                    <i v-for="c in RAMP" :key="c" :style="{ background: c }" />
                    <span>⭐ 全部完成</span>
                </div>
                <n-grid :cols="3" style="margin-top: 16px">
                    <n-gi><n-statistic label="本月打卡天数" :value="monthStats.days" /></n-gi>
                    <n-gi><n-statistic label="全勤天数" :value="monthStats.full" /></n-gi>
                    <n-gi><n-statistic label="学习时长" :value="duration(monthStats.minutes)" /></n-gi>
                </n-grid>
            </n-card>
        </n-gi>
        <n-gi span="1 l:3">
            <n-card :bordered="false" :title="query.date ? `${query.date} 的打卡` : '打卡记录'">
                <template #header-extra>
                    <n-button v-if="query.date" size="small" text type="primary" @click="pickDay('')">查看全部</n-button>
                </template>
                <n-data-table remote :columns="columns" :data="list" :loading="loading" :pagination="pagination" :row-key="(r: Checkin) => r.id" :scroll-x="880" />
            </n-card>
        </n-gi>
    </n-grid>
</template>

<script setup lang="ts">
import { computed, h, reactive, ref } from 'vue';
import { NTag, type DataTableColumns } from 'naive-ui';
import { checkinCalendar, listCheckin, type Checkin } from '@/api/study';
import { useCurrentChild } from '@/utils/child';
import { usePagedTable } from '@/utils/table';
import { formatTime } from '@/utils/format';
import { MOOD_LABELS, MOODS, duration, parseYmd, starsOf, subjectMeta, ymd } from '@/utils/study';

// 单色顺序色阶（蓝，浅 → 深），按完成率取档
const RAMP = ['#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#256abf'];

const today = ymd();
const thisMonth = today.slice(0, 7);
const month = ref(thisMonth);
const days = ref<{ date: string; done: number; total: number; minutes: number }[]>([]);
const query = reactive({ date: '' });

/** 当月 1 号是周几（周一为 0） */
const lead = computed(() => (parseYmd(month.value + '-01').getDay() + 6) % 7);
const monthStats = computed(() => ({
    days: days.value.filter((d) => d.done > 0).length,
    full: days.value.filter((d) => d.total && d.done >= d.total).length,
    minutes: days.value.reduce((s, d) => s + d.minutes, 0),
}));

const cellStyle = (d: { done: number; total: number }) => {
    if (!d.total || !d.done) return {};
    const idx = Math.min(RAMP.length - 1, Math.floor((d.done / d.total) * (RAMP.length - 1)));
    return { background: RAMP[idx], color: idx >= 3 ? '#fff' : '#1f2225' };
};

const { list, loading, pagination, search } = usePagedTable<Checkin>((p) =>
    listCheckin({ ...p, child_id: family.currentId, date: query.date, month: query.date ? '' : month.value }),
);

const loadCalendar = async () => {
    if (!family.currentId) return;
    days.value = (await checkinCalendar(family.currentId, month.value)).days;
};

const { family } = useCurrentChild(() => {
    loadCalendar();
    search();
});

const shiftMonth = (n: number) => {
    const d = parseYmd(month.value + '-01');
    d.setMonth(d.getMonth() + n);
    month.value = ymd(d).slice(0, 7);
    query.date = '';
    loadCalendar();
    search();
};

const pickDay = (date: string) => {
    query.date = query.date === date ? '' : date;
    search();
};

const columns: DataTableColumns<Checkin> = [
    { title: '时间', key: 'created_on', width: 140, render: (r) => formatTime(r.created_on) },
    {
        title: '任务',
        key: 'task_title',
        minWidth: 220,
        render: (r) => {
            const m = subjectMeta(r.subject);
            return h('div', null, [
                h(NTag, { size: 'small', bordered: false, type: r.track === 'main' ? 'info' : 'warning', style: 'margin-right:6px' }, () => (r.track === 'main' ? '主线' : '支线')),
                `${m.emoji} ${r.task_title}`,
            ]);
        },
    },
    { title: '用时', key: 'minutes', width: 80, render: (r) => `${r.minutes} 分钟` },
    {
        title: '练习',
        key: 'score',
        width: 120,
        render: (r) =>
            r.score === null || r.score === undefined
                ? h('span', { class: 'muted' }, '直接打卡')
                : h('span', null, [h('span', { style: 'color:#fab005' }, '★'.repeat(starsOf(r.score)) + '☆'.repeat(3 - starsOf(r.score))), ` ${r.correct}/${r.total}`]),
    },
    { title: '心情', key: 'mood', width: 90, render: (r) => h('span', { title: MOOD_LABELS[r.mood] }, `${MOODS[r.mood]} ${MOOD_LABELS[r.mood]}`) },
    { title: '积分', key: 'points', width: 60, render: (r) => `+${r.points}` },
    { title: '孩子的话', key: 'note', minWidth: 180, render: (r) => r.note || h('span', { class: 'muted' }, '-') },
];
</script>

<style scoped>
.cal {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 4px;
}
.cal-week {
    text-align: center;
    font-size: 12px;
    color: var(--sb-text-3);
    padding-bottom: 4px;
}
.cal-day {
    aspect-ratio: 1;
    border: 2px solid transparent;
    border-radius: 8px;
    background: #f5f6f7;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    color: var(--sb-text);
    padding: 0;
    line-height: 1.2;
}
.cal-day small {
    font-size: 11px;
}
.cal-day.today {
    border-color: var(--sb-primary);
}
.cal-day.active {
    box-shadow: 0 0 0 2px var(--sb-text);
}
.cal-day.future {
    opacity: 0.5;
}
.cal-legend {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    color: var(--sb-text-2);
    margin-top: 10px;
}
.cal-legend i {
    width: 16px;
    height: 10px;
    border-radius: 2px;
}
.cal-legend span:last-child {
    margin-left: 12px;
}
</style>
