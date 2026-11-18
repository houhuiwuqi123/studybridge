<template>
    <n-card :bordered="false">
        <div v-if="!family.current" class="muted">请先在顶部选择一个孩子</div>
        <n-tabs v-else v-model:value="tab" type="line" animated @update:value="onTab">
            <!-- ================================================================ 课本进度 -->
            <n-tab-pane name="book" tab="📈 课本进度">
                <div v-if="booksLoaded && !childBookList.length" class="muted">课程库里还没有{{ gradeLabel(family.current.grade) }}的教材</div>
                <template v-else-if="childBookList.length">
                    <div class="toolbar">
                        <n-radio-group v-model:value="progressBook">
                            <n-radio-button v-for="b in childBookList" :key="b.id" :value="b.id" :label="`${b.cover} ${b.title}`" />
                        </n-radio-group>
                        <span class="muted">✅ 已学（星级为练习成绩） · 📅 已排课 · ⚪ 未学</span>
                    </div>
                    <CourseProgress v-if="progressBook" :child-id="family.currentId" :book-id="progressBook" />
                </template>
            </n-tab-pane>

            <!-- ================================================================ 精读记录 -->
            <n-tab-pane name="english" tab="🔤 精读记录">
                <div class="stats">
                    <div class="stat"><b>{{ readStats.texts }}</b><span>读过的课文</span></div>
                    <div class="stat"><b>{{ readStats.times }}</b><span>精读次数</span></div>
                    <div class="stat"><b>{{ Math.round(readStats.seconds / 60) }}</b><span>累计分钟</span></div>
                    <div class="stat"><b>{{ wordStats.total }}</b><span>生词本</span></div>
                    <div class="stat" :class="{ warn: wordStats.due > 0 }"><b>{{ wordStats.due }}</b><span>今天待复习</span></div>
                    <div class="stat"><b>{{ wordStats.mastered }}</b><span>已巩固五轮</span></div>
                </div>
                <n-data-table remote :columns="readColumns" :data="readLogs" :loading="readLoading" :pagination="readPagination" :row-key="(r: ReadLog) => r.id" :scroll-x="720" />
            </n-tab-pane>

            <!-- ================================================================ 故事阅读 -->
            <n-tab-pane name="story" tab="💬 故事阅读">
                <div class="toolbar">
                    <span class="muted">读了哪些故事、思考题答得怎样，以及在“说一说”里的想法和学习助手的回应</span>
                </div>
                <n-spin :show="readsLoading">
                    <div class="reads">
                        <div v-for="r in reads" :key="r.id" class="read">
                            <div class="read-head">
                                <n-tag size="small" :bordered="false" :color="{ color: '#f8f9fa', textColor: STORY_CATEGORIES[r.category].color }">{{ STORY_CATEGORIES[r.category].label }}</n-tag>
                                <b>《{{ r.story_title }}》</b>
                                <span class="muted">{{ formatTime(r.created_on) }} · {{ r.minutes }} 分钟</span>
                                <span class="spacer" />
                                <span v-if="r.total" class="pill">🧠 {{ r.correct }}/{{ r.total }}</span>
                                <span v-if="r.predicted" class="pill">🔮 猜中 {{ r.predicted }}</span>
                                <span v-if="r.points" class="pill orange">+{{ r.points }} ⭐</span>
                            </div>
                            <div v-for="(t, i) in r.thoughts" :key="i" class="thought">
                                <div class="t-q">💬 {{ t.prompt }}</div>
                                <div class="t-a">🙋 {{ t.answer }}</div>
                                <div class="t-r">🦉 {{ t.reply }}</div>
                            </div>
                            <div v-if="!r.thoughts.length" class="muted small">这次没有在“说一说”里留下想法</div>
                        </div>
                        <n-empty v-if="!reads.length && !readsLoading" description="还没有阅读记录" />
                    </div>
                    <n-pagination v-if="readsTotal > readsQuery.page_size" v-model:page="readsQuery.page" :page-size="readsQuery.page_size" :item-count="readsTotal" style="margin-top: 12px; justify-content: flex-end" @update:page="loadReads" />
                </n-spin>
            </n-tab-pane>

            <!-- ================================================================ 星辰学院：点亮记录、想法、组队与聊天、作品 -->
            <n-tab-pane name="lab" tab="🚀 星辰学院">
                <StarReport v-if="tab === 'lab'" :child-id="family.currentId" />
                <h3 class="works-title">🧪 作品集</h3>
                <LabPortfolio :child-id="family.currentId" parent />
            </n-tab-pane>

            <!-- ================================================================ 视频观看 -->
            <n-tab-pane name="video" tab="🎬 视频观看">
                <div class="toolbar">
                    <span class="muted">按天汇总：看了哪些视频、看了多久、答题成绩</span>
                </div>
                <n-data-table remote :columns="watchColumns" :data="watches" :loading="watchesLoading" :pagination="watchPagination" :row-key="(r: VideoWatch) => r.id" :scroll-x="680" />
            </n-tab-pane>
        </n-tabs>
    </n-card>
</template>

<script setup lang="ts">
import { h, reactive, ref, watch } from 'vue';
import { NTag, type DataTableColumns } from 'naive-ui';
import CourseProgress from '@/components/course/CourseProgress.vue';
import LabPortfolio from '@/components/lab/LabPortfolio.vue';
import StarReport from '@/components/lab/StarReport.vue';
import { childBooks, type CourseBookItem } from '@/api/course';
import { listReadLogs, listWords, type ReadLog, type WordStats } from '@/api/english';
import { listStoryReads, type StoryRead } from '@/api/story';
import { listVideoWatches, type VideoWatch } from '@/api/video';
import { useFamilyStore } from '@/store/family';
import { usePagedTable } from '@/utils/table';
import { formatTime } from '@/utils/format';
import { gradeLabel, subjectMeta } from '@/utils/study';
import { STORY_CATEGORIES } from '@/utils/story';
import { minutesText } from '@/utils/video';

/** 学习足迹：一个孩子在课本、英语精读、故事馆、探索工坊、视频库里的学习记录（顶部切换孩子） */
const family = useFamilyStore();
const tab = ref('book');

// ---------------------------------------------------------------- 课本进度
type ChildBook = CourseBookItem & { done: number; planned: number };
const childBookList = ref<ChildBook[]>([]);
const booksLoaded = ref(false);
const progressBook = ref(0);
const loadBooks = async () => {
    childBookList.value = await childBooks(family.currentId);
    booksLoaded.value = true;
    if (!childBookList.value.some((b) => b.id === progressBook.value)) progressBook.value = childBookList.value[0]?.id ?? 0;
};

// ---------------------------------------------------------------- 精读记录
const readStats = ref({ texts: 0, times: 0, seconds: 0 });
const wordStats = ref<WordStats>({ total: 0, due: 0, mastered: 0 });
const readColumns: DataTableColumns<ReadLog> = [
    { title: '时间', key: 'created_on', width: 160, render: (r) => formatTime(r.created_on) },
    { title: '课文', key: 'text_title', width: 220 },
    { title: '单元', key: 'unit_title', width: 180 },
    { title: '第几遍', key: 'nth', width: 80, render: (r) => `第 ${r.nth} 遍` },
    { title: '用时', key: 'seconds', width: 100, render: (r) => minutesText(r.seconds) },
    { title: '积分', key: 'points', width: 70, render: (r) => (r.points ? `+${r.points}` : '—') },
];
const {
    list: readLogs,
    loading: readLoading,
    pagination: readPagination,
    search: searchReadLogs,
} = usePagedTable<ReadLog>(async (p) => {
    const r = await listReadLogs({ ...p, child_id: family.currentId });
    readStats.value = r.stats;
    return r;
});
const loadEnglish = async () => {
    searchReadLogs();
    wordStats.value = (await listWords({ child_id: family.currentId })).stats;
};

// ---------------------------------------------------------------- 故事阅读
const reads = ref<StoryRead[]>([]);
const readsLoading = ref(false);
const readsTotal = ref(0);
const readsQuery = reactive({ page: 1, page_size: 10 });
const loadReads = async () => {
    readsLoading.value = true;
    try {
        const r = await listStoryReads({ ...readsQuery, child_id: family.currentId });
        reads.value = r.list;
        readsTotal.value = r.pager.total_rows;
    } finally {
        readsLoading.value = false;
    }
};

// ---------------------------------------------------------------- 视频观看
const watchColumns: DataTableColumns<VideoWatch> = [
    { title: '日期', key: 'date', width: 110 },
    { title: '视频', key: 'video_title', width: 220, render: (r) => h('span', null, [h('span', { style: { color: subjectMeta(r.subject).color } }, `${subjectMeta(r.subject).emoji} `), r.video_title]) },
    { title: '观看', key: 'seconds', width: 100, render: (r) => minutesText(r.seconds) },
    { title: '完成', key: 'completed', width: 80, render: (r) => h(NTag, { size: 'small', bordered: false, type: r.completed ? 'success' : 'default' }, () => (r.completed ? '看完' : '没看完')) },
    { title: '答题', key: 'score', width: 110, render: (r) => (r.score === null ? '—' : `${r.score} 分（${r.correct}/${r.total}）`) },
    { title: '积分', key: 'points', width: 70, render: (r) => (r.points ? `+${r.points}` : '—') },
    { title: '最后观看', key: 'modified_on', width: 160, render: (r) => formatTime(r.modified_on) },
];
const {
    list: watches,
    loading: watchesLoading,
    pagination: watchPagination,
    search: searchWatches,
} = usePagedTable<VideoWatch>((p) => listVideoWatches({ ...p, child_id: family.currentId }));

// ---------------------------------------------------------------- 页签与孩子切换
const onTab = async (v: string) => {
    if (!family.currentId) return;
    if (v === 'book') await loadBooks();
    if (v === 'english') await loadEnglish();
    if (v === 'story') {
        readsQuery.page = 1;
        await loadReads();
    }
    if (v === 'video') searchWatches();
};
watch(
    () => family.currentId,
    () => onTab(tab.value),
);
(async () => {
    await family.load().catch(() => undefined);
    await onTab(tab.value);
})();
</script>

<style scoped>
.works-title {
    margin: 22px 0 10px;
    font-size: 15px;
}
.toolbar {
    display: flex;
    gap: 8px 12px;
    flex-wrap: wrap;
    align-items: center;
    margin-bottom: 12px;
}
.spacer {
    flex: 1;
}
.small {
    font-size: 13px;
}
.stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 10px;
    margin-bottom: 14px;
}
.stat {
    background: var(--sb-fill-2);
    border-radius: 12px;
    padding: 10px 12px;
    display: grid;
    gap: 2px;
}
.stat b {
    font-size: 22px;
    color: var(--sb-primary-strong);
    line-height: 1.2;
}
.stat span {
    font-size: 12px;
    color: var(--sb-text-3);
}
.stat.warn b {
    color: var(--sb-accent, #e8590c);
}
.reads {
    display: grid;
    gap: 12px;
}
.read {
    border: 1px solid var(--sb-border);
    border-radius: 12px;
    padding: 12px 14px;
    display: grid;
    gap: 8px;
}
.read-head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.pill {
    font-size: 12px;
    background: var(--sb-fill);
    border-radius: 10px;
    padding: 2px 8px;
}
.pill.orange {
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
}
.thought {
    background: var(--sb-fill-2);
    border-radius: 10px;
    padding: 8px 12px;
    display: grid;
    gap: 4px;
    line-height: 1.6;
}
.t-q {
    font-weight: 600;
}
.t-a {
    color: #1864ab;
}
.t-r {
    color: var(--sb-text-2);
}
</style>
