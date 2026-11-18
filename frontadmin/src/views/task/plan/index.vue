<template>
    <n-card :bordered="false">
        <div v-if="!family.current" class="muted">请先在顶部选择一个孩子</div>
        <template v-else>
            <div class="plan-form">
                <div class="plan-who">
                    {{ family.current.avatar }} 给 <b>{{ family.current.nickname || family.current.name }}</b>（{{ gradeLabel(family.current.grade) }}）排课
                    <span class="muted">按课本顺序取还没学、还没排的知识点，每个知识点生成一个 10~15 分钟的主线任务</span>
                </div>
                <div v-if="loaded && !childBookList.length" class="muted">课程库里还没有{{ gradeLabel(family.current.grade) }}的教材</div>
                <template v-else-if="childBookList.length">
                    <n-form label-placement="left" label-width="84">
                        <n-form-item label="从哪周开始">
                            <div class="inline">
                                <n-select v-model:value="plan.week_start" :options="weeks" style="flex: 1 1 150px; max-width: 220px; min-width: 0" />
                                <span>排</span>
                                <n-input-number v-model:value="plan.weeks" :min="1" :max="8" style="width: 100px" />
                                <span>周</span>
                                <span class="muted small">今天以前的日子不排</span>
                            </div>
                        </n-form-item>
                        <n-form-item label="每周学习日">
                            <n-checkbox-group v-model:value="plan.weekdays">
                                <n-space>
                                    <n-checkbox v-for="(d, i) in WEEKDAYS" :key="i" :value="i + 1" :label="d" />
                                </n-space>
                            </n-checkbox-group>
                        </n-form-item>
                    </n-form>
                    <div class="subjects">
                        <div v-for="row in plan.rows" :key="row.subject" class="subject-row">
                            <span class="sub-name" :style="{ color: subjectMeta(row.subject).color }">{{ subjectMeta(row.subject).emoji }} {{ subjectMeta(row.subject).label }}</span>
                            <n-select v-model:value="row.book_id" :options="booksOf(row.subject)" style="width: 200px" @update:value="row.start_unit = null" />
                            <n-select v-model:value="row.start_unit" :options="unitOptions(row.book_id)" clearable placeholder="从没学完的地方接着排" style="width: 240px" />
                            <span>每天</span>
                            <n-input-number v-model:value="row.per_day" :min="0" :max="3" style="width: 90px" />
                            <span>个知识点</span>
                            <span class="muted small">已学 {{ bookStat(row.book_id).done }} / {{ bookStat(row.book_id).point_count }}<template v-if="bookStat(row.book_id).planned"> · 已排 {{ bookStat(row.book_id).planned }}</template></span>
                        </div>
                    </div>
                    <n-space align="center">
                        <n-button type="primary" :loading="previewing" @click="preview">生成预览</n-button>
                        <span class="muted hint">每天个数为 0 的科目不排</span>
                    </n-space>
                </template>
            </div>

            <n-alert v-if="lastAdded" type="success" class="done" closable @close="lastAdded = ''">
                {{ lastAdded }}
                <n-button text type="primary" @click="router.push('/task/main')">去主线任务查看 →</n-button>
            </n-alert>

            <div v-if="previewed" class="preview">
                <div class="preview-head">
                    <b>预览：{{ items.length }} 个任务</b>
                    <span class="muted">{{ leftText }}</span>
                    <span class="spacer" />
                    <n-button v-permission="'course:plan:apply'" type="primary" :disabled="!items.length" :loading="applying" @click="apply">确认排课</n-button>
                </div>
                <div v-for="d in previewDays" :key="d.date" class="day">
                    <div class="day-head">
                        <b>{{ md(d.date) }} {{ weekday(d.date) }}</b>
                        <span class="muted small">{{ d.items.length }} 个 · 约 {{ d.items.reduce((s, x) => s + x.minutes, 0) }} 分钟</span>
                    </div>
                    <div v-for="it in d.items" :key="it.point_id" class="plan-item">
                        <span class="dot" :style="{ background: subjectMeta(it.subject).color }" />
                        <div class="pi-body">
                            <b>{{ it.title }}</b>
                            <span class="muted small">{{ it.unit_title }}<template v-if="it.lesson_title"> · {{ it.lesson_title }}</template> · {{ it.minutes }} 分钟<template v-if="it.question_count"> · 自动出 {{ it.question_count }} 题</template></span>
                        </div>
                        <n-button size="tiny" quaternary title="不排这个" @click="items.splice(items.indexOf(it), 1)">✕</n-button>
                    </div>
                </div>
                <n-empty v-if="!items.length" description="没有可以排的知识点（可能都已学完或已排课，或选的日子都已过去）" />
            </div>
        </template>
    </n-card>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useMessage } from 'naive-ui';
import { bookDetail, childBooks, planApply, planPreview, type CourseBookItem, type CourseUnitTree, type PlanItem } from '@/api/course';
import { useFamilyStore } from '@/store/family';
import { SUBJECTS, addDays, gradeLabel, md, subjectMeta, weekOptions, weekStart, weekday, ymd } from '@/utils/study';

/** 自动排课：把课程库里还没学的知识点按课本顺序排进孩子的主线任务 */
const family = useFamilyStore();
const message = useMessage();
const router = useRouter();

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
type ChildBook = CourseBookItem & { done: number; planned: number };
const childBookList = ref<ChildBook[]>([]);
const bookUnits = ref<Record<number, CourseUnitTree[]>>({});
const loaded = ref(false);
// 本周到 6 周后，按时间先后
const weeks = weekOptions(1, 6).reverse();
const plan = reactive({
    week_start: addDays(weekStart(), 7),
    weeks: 1,
    weekdays: [1, 2, 3, 4, 5],
    rows: SUBJECTS.map((s) => ({ subject: s.value, book_id: null as number | null, per_day: 1, start_unit: null as number | null })),
});
const booksOf = (subject: string) => childBookList.value.filter((b) => b.subject === subject).map((b) => ({ label: `${b.cover} ${b.title}`, value: b.id }));
const unitOptions = (id: number | null) => (id ? (bookUnits.value[id] ?? []).map((u) => ({ label: `从 ${[u.no, u.title].filter(Boolean).join(' ')} 开始`, value: u.id })) : []);
const bookStat = (id: number | null) => childBookList.value.find((b) => b.id === id) ?? { done: 0, planned: 0, point_count: 0 };

const loadChildBooks = async () => {
    if (!family.currentId) return;
    childBookList.value = await childBooks(family.currentId);
    loaded.value = true;
    // 默认：每科选这个年级的第一本（上学期 9~1 月选上册）
    const term = new Date().getMonth() >= 7 || new Date().getMonth() === 0 ? 1 : 2;
    for (const row of plan.rows) {
        const list = childBookList.value.filter((b) => b.subject === row.subject);
        if (!list.some((b) => b.id === row.book_id)) row.book_id = (list.find((b) => b.term === term) ?? list[0])?.id ?? null;
        if (!row.book_id) row.per_day = 0;
    }
    for (const b of childBookList.value) if (!bookUnits.value[b.id]) bookDetail(b.id).then((d) => (bookUnits.value = { ...bookUnits.value, [b.id]: d.units }));
};

const previewing = ref(false);
const previewed = ref(false);
const applying = ref(false);
const lastAdded = ref('');
const items = ref<PlanItem[]>([]);
const left = ref<Record<number, number>>({});
const previewDays = computed(() => {
    const map = new Map<string, PlanItem[]>();
    for (const it of items.value) map.set(it.plan_date, [...(map.get(it.plan_date) ?? []), it]);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, list]) => ({ date, items: list }));
});
const leftText = computed(() =>
    Object.entries(left.value)
        .map(([id, n]) => {
            const b = childBookList.value.find((x) => x.id === Number(id));
            return b ? `${subjectMeta(b.subject).label}还剩 ${n} 个未排` : '';
        })
        .filter(Boolean)
        .join(' · '),
);
const preview = async () => {
    const subjects = plan.rows.filter((r) => r.book_id && r.per_day > 0).map((r) => ({ book_id: r.book_id!, per_day: r.per_day }));
    if (!subjects.length) return message.warning('至少选一个科目，每天个数大于 0');
    if (!plan.weekdays.length) return message.warning('请至少选择一个学习日');
    previewing.value = true;
    try {
        const start_unit_ids: Record<number, number> = {};
        plan.rows.forEach((r) => r.book_id && r.start_unit && (start_unit_ids[r.book_id] = r.start_unit));
        const r = await planPreview({ child_id: family.currentId, week_start: plan.week_start, weeks: plan.weeks, weekdays: plan.weekdays, subjects, start_unit_ids });
        items.value = r.items;
        left.value = r.left;
        previewed.value = true;
        lastAdded.value = '';
    } finally {
        previewing.value = false;
    }
};
const apply = async () => {
    applying.value = true;
    try {
        const r = await planApply({ child_id: family.currentId, items: items.value });
        lastAdded.value = `已生成 ${r.added} 个主线任务${r.questions ? `，自动出了 ${r.questions} 道练习题` : ''}。`;
        message.success('排课完成');
        items.value = [];
        previewed.value = false;
        await loadChildBooks();
    } finally {
        applying.value = false;
    }
};

watch(
    () => family.currentId,
    () => {
        previewed.value = false;
        items.value = [];
        lastAdded.value = '';
        loadChildBooks();
    },
);
(async () => {
    await family.load().catch(() => undefined);
    await loadChildBooks();
})();
// 今天以后才能排；如果默认的下周不在选项里就用本周
if (!weeks.some((w) => w.value === plan.week_start)) plan.week_start = weeks[0]?.value ?? weekStart(ymd());
</script>

<style scoped>
.spacer {
    flex: 1;
}
.small {
    font-size: 12px;
}
.hint {
    margin-left: 10px;
    font-size: 12px;
}
.plan-form {
    display: grid;
    gap: 12px;
    max-width: 920px;
}
.plan-who {
    font-size: 15px;
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: baseline;
}
.plan-who .muted {
    font-size: 12px;
}
.inline {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.subjects {
    display: grid;
    gap: 8px;
    margin: -8px 0 4px;
}
.subject-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.sub-name {
    width: 76px;
    font-weight: 600;
}
.done {
    margin-top: 16px;
    max-width: 920px;
}
.preview {
    margin-top: 18px;
    border-top: 1px dashed var(--sb-border);
    padding-top: 14px;
    display: grid;
    gap: 12px;
}
.preview-head {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}
.day {
    border: 1px solid var(--sb-border);
    border-radius: 12px;
    padding: 10px 12px;
    display: grid;
    gap: 6px;
}
.day-head {
    display: flex;
    gap: 10px;
    align-items: baseline;
}
.plan-item {
    display: flex;
    align-items: center;
    gap: 10px;
}
.dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
}
.pi-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}
@media (max-width: 640px) {
    .sub-name {
        width: 100%;
    }
}
</style>
