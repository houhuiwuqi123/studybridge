<template>
    <div class="hall">
        <div class="head card-box">
            <div>
                <h2>📖 故事馆</h2>
                <div class="muted">把中国和世界的历史放在同一条时间线上：同一年，这边是什么朝代，那边在发生什么？每段历史里都藏着故事</div>
            </div>
            <div class="stats">
                <div class="stat">
                    <b>{{ hall?.stats.read ?? 0 }}<small> / {{ hall?.stats.total ?? 0 }}</small></b>
                    <span>读过的故事</span>
                </div>
                <div class="stat blue">
                    <b>{{ erasVisited }}<small> / {{ STORY_ERAS.length }}</small></b>
                    <span>走过的时代</span>
                </div>
                <div class="stat purple">
                    <b>{{ hall?.stats.creatures ?? 0 }}<small> / {{ hall?.stats.creature_total ?? 0 }}</small></b>
                    <span>异兽图鉴</span>
                </div>
            </div>
        </div>

        <div v-if="!family.currentId" class="card-box empty">请先在顶部选择一个孩子</div>

        <template v-else>
            <!-- 今日推荐 -->
            <button v-if="hall?.today && tab !== 'creature'" type="button" class="today" :style="{ background: STORY_CATEGORIES[hall.today.category].bg }" @click="open(hall.today.id)">
                <span class="today-cover">{{ hall.today.cover }}</span>
                <span class="today-body">
                    <span class="today-tag">⭐ 今日推荐 · {{ STORY_CATEGORIES[hall.today.category].label }}</span>
                    <b>{{ hall.today.title }}</b>
                    <span>{{ hall.today.summary }}</span>
                    <span class="today-when">📍 {{ STORY_REGIONS[hall.today.region].emoji }} {{ hall.today.year_label || eraName(hall.today.era, hall.today.region) }}</span>
                    <span class="today-meta">约 {{ hall.today.minutes }} 分钟 · {{ hall.today.question_count }} 个思考题 · 读完 +{{ hall.today.points }} ⭐<template v-if="hall.today.creature"> · 解锁异兽</template></span>
                </span>
                <span class="today-go">开始读 →</span>
            </button>

            <div class="card-box">
                <div class="tabs" role="tablist">
                    <button v-for="t in tabs" :key="t.value" type="button" role="tab" class="tab" :class="{ on: tab === t.value }" :aria-selected="tab === t.value" @click="tab = t.value">{{ t.label }}</button>
                </div>

                <n-spin :show="loading">
                    <!-- 时间长河：历史地图是主视图；中西对照年表收在抽屉里，点条目回到地图 -->
                    <div v-if="tab === 'timeline'" class="timeline">
                        <div class="tl-bar">
                            <span class="muted">拖动下方时间轴或点 ▶ 播放，看看同一时间中国和世界各发生了什么</span>
                            <n-button size="small" round secondary @click="tableShow = true">📜 中西对照年表</n-button>
                        </div>
                        <HistoryAtlas v-if="hall" ref="atlas" :stories="hall.list" :events="hall.events" :start-year="hall.today?.year ?? -250" @open="open" />
                    </div>

                    <!-- 异兽图鉴 -->
                    <div v-else-if="tab === 'creature'" class="creatures">
                        <div v-for="c in creatures" :key="c.story_id" class="creature" :class="{ locked: !c.unlocked }">
                            <span class="c-emoji">{{ c.unlocked ? c.emoji : '❓' }}</span>
                            <b>{{ c.unlocked ? c.name : '？？？' }}</b>
                            <span class="c-trait">{{ c.unlocked ? c.trait : `读《${c.story_title}》解锁` }}</span>
                            <p v-if="c.unlocked">{{ c.desc }}</p>
                            <n-button v-else size="tiny" round secondary @click="open(c.story_id)">去读故事</n-button>
                        </div>
                    </div>

                    <!-- 故事列表 -->
                    <div v-else class="grid">
                        <button v-for="s in shown" :key="s.id" type="button" class="story" @click="open(s.id)">
                            <span class="s-cover" :style="{ background: STORY_CATEGORIES[s.category].bg }">
                                {{ s.cover }}
                                <span v-if="s.read" class="read-mark">✓ 读过</span>
                            </span>
                            <span class="s-body">
                                <b>{{ s.title }}</b>
                                <span class="s-sum">{{ s.summary }}</span>
                                <span class="s-meta">
                                    <span :style="{ color: STORY_CATEGORIES[s.category].color }">{{ STORY_CATEGORIES[s.category].label }}</span>
                                    · {{ STORY_REGIONS[s.region].emoji }} {{ eraName(s.era, s.region) }} · {{ s.minutes }} 分钟<template v-if="s.creature"> · 🐾</template>
                                </span>
                            </span>
                        </button>
                        <n-empty v-if="!shown.length && !loading" description="这个分类还没有故事" class="grid-empty" />
                    </div>
                </n-spin>
            </div>
        </template>

        <n-drawer v-model:show="tableShow" :width="drawerWidth" placement="right">
            <n-drawer-content title="📜 中西对照年表" closable :native-scrollbar="false">
                <div class="tl-tools">
                    <div class="regions" role="group" aria-label="看哪条线">
                        <button v-for="r in regionTabs" :key="r.value" type="button" class="chip" :class="{ on: region === r.value }" :aria-pressed="region === r.value" @click="region = r.value">{{ r.label }}</button>
                        <button type="button" class="chip" :class="{ on: onlyStory }" :aria-pressed="onlyStory" @click="onlyStory = !onlyStory">📖 只看故事</button>
                    </div>
                    <span class="muted">{{ itemCount.events }} 件大事 · {{ itemCount.stories }} 个故事 · 点条目在地图上看</span>
                </div>
                <section v-for="e in eraRows" :key="e.key" class="era">
                    <header class="era-head" :class="'only-' + region">
                        <div v-if="region !== 'world'" class="eh cn">
                            <span class="eh-tag">🏮 中国</span>
                            <b>{{ e.cn.name }}</b>
                            <p>{{ e.cn.fact }}</p>
                        </div>
                        <div class="eh-mid">
                            <span class="dot" :class="{ lit: e.read > 0 }">{{ e.emoji }}</span>
                            <span class="range">{{ e.range }}</span>
                        </div>
                        <div v-if="region !== 'cn'" class="eh world">
                            <span class="eh-tag">🌍 世界</span>
                            <b>{{ e.world.name }}</b>
                            <p>{{ e.world.fact }}</p>
                        </div>
                    </header>
                    <div v-for="it in e.items" :key="it.key" class="row" :class="'only-' + region">
                        <div v-if="region !== 'world'" class="cell cn">
                            <TimelineItem v-if="it.region === 'cn'" :item="it" @open="open" @locate="locate" />
                        </div>
                        <div class="when">
                            <span>{{ it.yearShort }}</span>
                        </div>
                        <div v-if="region !== 'cn'" class="cell world">
                            <TimelineItem v-if="it.region === 'world'" :item="it" @open="open" @locate="locate" />
                        </div>
                    </div>
                    <div v-if="!e.items.length" class="lane-empty">这个时期暂时没有内容</div>
                </section>
            </n-drawer-content>
        </n-drawer>

        <n-modal v-model:show="readerShow" :mask-closable="false" :close-on-esc="false">
            <div class="reader-box">
                <n-spin :show="!story">
                    <StoryReader v-if="story" :story="story" :child-id="family.currentId" @close="readerShow = false" @finished="reload" />
                    <div v-else class="reader-loading" />
                </n-spin>
            </div>
        </n-modal>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import StoryReader from '@/components/story/StoryReader.vue';
import HistoryAtlas from '@/components/story/HistoryAtlas.vue';
import TimelineItem, { type TimelineEntry } from '@/components/story/TimelineItem.vue';
import { storyCreatures, storyDetail, storyHall, type CreatureCard, type Story, type StoryHall, type StoryRegion } from '@/api/story';
import { useCurrentChild } from '@/utils/child';
import { STORY_CATEGORIES, STORY_ERAS, STORY_REGIONS, eraName } from '@/utils/story';

const route = useRoute();
const router = useRouter();
const hall = ref<StoryHall | null>(null);
const creatures = ref<CreatureCard[]>([]);
const loading = ref(false);
const tab = ref<string>('timeline');
const tabs = [
    { label: '🕰️ 时间长河', value: 'timeline' },
    { label: '全部', value: 'all' },
    ...Object.entries(STORY_CATEGORIES).map(([value, c]) => ({ label: `${c.emoji} ${c.label}`, value })),
    { label: '🐾 异兽图鉴', value: 'creature' },
];
const shown = computed(() => (hall.value?.list ?? []).filter((s) => tab.value === 'all' || s.category === tab.value));

// 时间长河：历史大事和故事按年份混排，故事是历史的一部分
const region = ref<'all' | StoryRegion>('all');
const onlyStory = ref(false);
// 中西对照年表抽屉：点条目 → 关掉抽屉，在地图上定位
const tableShow = ref(false);
const atlas = ref<InstanceType<typeof HistoryAtlas> | null>(null);
const locate = (key: string) => {
    tableShow.value = false;
    atlas.value?.locate(key);
};
const vw = ref(typeof window === 'undefined' ? 1200 : window.innerWidth);
const onResize = () => (vw.value = window.innerWidth);
onMounted(() => window.addEventListener('resize', onResize));
onBeforeUnmount(() => window.removeEventListener('resize', onResize));
const drawerWidth = computed(() => Math.min(880, vw.value));
const regionTabs = [
    { label: '中国 + 世界', value: 'all' as const },
    { label: '🏮 只看中国', value: 'cn' as const },
    { label: '🌍 只看世界', value: 'world' as const },
];
const yearShort = (y: number | null) => (y === null ? '神话' : y < 0 ? `前${-y}` : `${y}`);
const entries = computed<(TimelineEntry & { era: string })[]>(() => {
    const stories = (hall.value?.list ?? []).map((st) => ({ key: 's' + st.id, era: st.era, region: st.region, year: st.year, yearShort: yearShort(st.year), year_label: st.year_label, emoji: st.cover, title: st.title, desc: st.summary, story: st }));
    const events = onlyStory.value ? [] : (hall.value?.events ?? []).map((ev) => ({ key: 'e' + ev.id, era: ev.era, region: ev.region, year: ev.year, yearShort: yearShort(ev.year), year_label: ev.year_label, emoji: ev.emoji, title: ev.title, desc: ev.desc }));
    // 神话没有年份：先放大事（盘古、女娲），再放故事
    return [...events, ...stories]
        .filter((x) => region.value === 'all' || x.region === region.value)
        .sort((a, b) => (a.year ?? -99999) - (b.year ?? -99999));
});
const itemCount = computed(() => ({ events: entries.value.filter((x) => !x.story).length, stories: entries.value.filter((x) => x.story).length }));
const eraRows = computed(() =>
    STORY_ERAS.map((e) => {
        const items = entries.value.filter((x) => x.era === e.key);
        const st = items.filter((x) => x.story);
        return { ...e, items, total: st.length, read: st.filter((x) => x.story!.read).length };
    }),
);
const erasVisited = computed(() => new Set((hall.value?.list ?? []).filter((s) => s.read).map((s) => s.era)).size);

const { family, reload } = useCurrentChild(async (id) => {
    loading.value = true;
    try {
        [hall.value, creatures.value] = await Promise.all([storyHall(id), storyCreatures(id)]);
    } finally {
        loading.value = false;
    }
});

const readerShow = ref(false);
const story = ref<Story | null>(null);
const open = async (id: number) => {
    story.value = null;
    readerShow.value = true;
    story.value = await storyDetail(id);
};

// 从学习空间“今日故事”进来：#/story/hall?open=3
watch(
    () => route.query.open,
    (v) => {
        if (!v) return;
        open(Number(v));
        router.replace({ query: {} });
    },
    { immediate: true },
);
</script>

<style scoped>
.hall {
    display: flex;
    flex-direction: column;
    gap: 16px;
}
.card-box {
    background: var(--sb-surface);
    border-radius: 16px;
    padding: 18px 20px;
}
.head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
}
.head h2 {
    margin: 0 0 4px;
}
.stats {
    display: flex;
    gap: 12px;
}
.stat {
    background: var(--sb-primary-soft);
    border-radius: 14px;
    padding: 10px 18px;
    display: flex;
    flex-direction: column;
    align-items: center;
}
.stat b {
    font-size: 26px;
    color: var(--sb-primary-strong);
}
.stat small {
    font-size: 14px;
    color: var(--sb-text-4);
}
.stat span {
    font-size: 13px;
    color: var(--sb-text-3);
    white-space: nowrap;
}
.stat.blue {
    background: #e7f5ff;
}
.stat.blue b {
    color: #1971c2;
}
.stat.purple {
    background: #f3f0ff;
}
.stat.purple b {
    color: #7048e8;
}
.empty {
    text-align: center;
    color: var(--sb-text-3);
}
.today {
    display: flex;
    align-items: center;
    gap: 18px;
    border: none;
    border-radius: 20px;
    padding: 18px 22px;
    text-align: left;
    cursor: pointer;
    color: var(--sb-text);
    transition: transform 0.15s;
}
.today:hover {
    transform: translateY(-2px);
}
.today-cover {
    font-size: 72px;
}
.today-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.today-body b {
    font-size: 24px;
}
.today-tag {
    font-size: 13px;
    font-weight: 600;
    opacity: 0.75;
}
.today-when {
    font-size: 13px;
    font-weight: 600;
}
.today-meta {
    font-size: 13px;
    opacity: 0.7;
}
.today-go {
    background: var(--sb-surface);
    border-radius: 20px;
    padding: 8px 18px;
    font-weight: 700;
    color: var(--sb-primary-strong);
    white-space: nowrap;
}
.tabs {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 14px;
}
.tab {
    border: 2px solid var(--sb-fill);
    background: var(--sb-surface);
    border-radius: 18px;
    padding: 6px 14px;
    font-size: 14px;
    cursor: pointer;
    color: var(--sb-text-2);
}
.tab.on {
    border-color: var(--sb-primary);
    background: var(--sb-primary-soft);
    color: var(--sb-primary-strong);
    font-weight: 600;
}

/* ---------------- 时间长河 */
.tl-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 10px;
}
.tl-bar .muted {
    font-size: 12px;
}
.tl-tools {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 10px;
}
.tl-tools .muted {
    font-size: 12px;
}
.regions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
}
.chip {
    border: 1px solid var(--sb-border-strong);
    background: var(--sb-surface);
    border-radius: 14px;
    padding: 3px 12px;
    font-size: 13px;
    cursor: pointer;
    color: var(--sb-text-2);
}
.chip.on {
    background: var(--sb-text);
    border-color: var(--sb-text);
    color: #fff;
}
.era {
    padding: 14px 0 6px;
    scroll-margin-top: 16px;
    border-top: 1px dashed var(--sb-fill);
}
.era-head,
.row {
    display: grid;
    grid-template-columns: 1fr 76px 1fr;
    gap: 10px;
}
.era-head.only-cn,
.row.only-cn {
    grid-template-columns: 1fr 76px;
}
.era-head.only-world,
.row.only-world {
    grid-template-columns: 76px 1fr;
}
.era-head {
    margin-bottom: 8px;
    align-items: stretch;
}
.eh {
    border-radius: 14px;
    padding: 10px 14px;
}
.eh.cn {
    background: #fff0f0;
    border-left: 4px solid #e03131;
}
.eh.world {
    background: #eaf4ff;
    border-left: 4px solid #1c7ed6;
}
.eh b {
    font-size: 16px;
    margin-left: 6px;
}
.eh p {
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.7;
    color: var(--sb-text-2);
}
.eh-tag {
    font-size: 12px;
    color: var(--sb-text-3);
}
.eh-mid {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    text-align: center;
}
.dot {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 22px;
    background: var(--sb-fill);
    border: 3px solid #fff;
    box-shadow: 0 0 0 2px var(--sb-border);
}
.dot.lit {
    background: #fff3bf;
    box-shadow: 0 0 0 2px #fab005;
}
.range {
    font-size: 11px;
    color: var(--sb-text-3);
    line-height: 1.4;
}
.row {
    align-items: center;
    margin-bottom: 6px;
}
.cell {
    min-width: 0;
}
.when {
    position: relative;
    align-self: stretch;
    display: flex;
    align-items: center;
    justify-content: center;
}
/* 中轴线 */
.when::before {
    content: '';
    position: absolute;
    top: -6px;
    bottom: -6px;
    left: 50%;
    border-left: 3px solid var(--sb-primary-soft);
}
.when span {
    position: relative;
    background: var(--sb-surface);
    border: 1px solid var(--sb-primary-border);
    border-radius: 10px;
    padding: 1px 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--sb-primary-strong);
    white-space: nowrap;
}
.lane-empty {
    font-size: 12px;
    color: var(--sb-text-4);
    text-align: center;
}

/* ---------------- 分类列表 */
.grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 14px;
}
.grid-empty {
    grid-column: 1 / -1;
    padding: 30px 0;
}
.story {
    display: flex;
    flex-direction: column;
    border: 2px solid var(--sb-fill);
    border-radius: 18px;
    background: var(--sb-surface);
    padding: 0;
    overflow: hidden;
    text-align: left;
    cursor: pointer;
    transition: transform 0.15s, box-shadow 0.15s;
    color: var(--sb-text);
}
.story:hover {
    transform: translateY(-3px);
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.06);
}
.s-cover {
    position: relative;
    height: 110px;
    font-size: 56px;
    display: flex;
    align-items: center;
    justify-content: center;
}
.read-mark {
    position: absolute;
    top: 8px;
    right: 8px;
    font-size: 12px;
    background: var(--sb-surface);
    color: #2b8a3e;
    border-radius: 10px;
    padding: 2px 8px;
    font-weight: 600;
}
.s-body {
    padding: 12px 14px 14px;
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.s-body b {
    font-size: 17px;
}
.s-sum {
    font-size: 13px;
    color: var(--sb-text-2);
    line-height: 1.6;
}
.s-meta {
    font-size: 12px;
    color: var(--sb-text-3);
}
.creatures {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 14px;
}
.creature {
    border-radius: 18px;
    padding: 16px;
    background: linear-gradient(160deg, #fff9db, #e5dbff);
    border: 3px solid #d0bfff;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    text-align: center;
}
.creature.locked {
    background: var(--sb-fill-2);
    border: 3px dashed var(--sb-border-strong);
}
.c-emoji {
    font-size: 54px;
}
.creature.locked .c-emoji {
    filter: grayscale(1);
    opacity: 0.5;
}
.creature b {
    font-size: 19px;
}
.c-trait {
    font-size: 12px;
    color: #7048e8;
}
.creature.locked .c-trait {
    color: var(--sb-text-3);
}
.creature p {
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--sb-text-2);
}
.reader-box {
    width: 720px;
    max-width: calc(100vw - 24px);
    border-radius: 20px;
    overflow: hidden;
    border: 3px solid var(--sb-primary-border);
    background: var(--sb-paper);
}
.reader-loading {
    height: 400px;
}
@media (max-width: 640px) {
    .card-box {
        padding: 14px;
    }
    .stats {
        width: 100%;
        gap: 8px;
    }
    .stat {
        flex: 1;
        padding: 8px 6px;
    }
    .stat b {
        font-size: 22px;
    }
    .today {
        flex-direction: column;
        text-align: center;
        gap: 8px;
    }
    .today-cover {
        font-size: 56px;
    }
    .era-head,
    .era-head.only-cn,
    .era-head.only-world {
        grid-template-columns: 1fr;
    }
    .eh-mid {
        order: -1;
        flex-direction: row;
        justify-content: flex-start;
        gap: 8px;
    }
    .dot {
        width: 36px;
        height: 36px;
        font-size: 18px;
    }
    .range {
        font-size: 13px;
        font-weight: 600;
        color: var(--sb-text-2);
    }
    .row,
    .row.only-cn,
    .row.only-world {
        grid-template-columns: 52px 1fr;
        gap: 8px;
    }
    .row .when {
        order: -1;
    }
    .row .cell:empty {
        display: none;
    }
    .grid {
        grid-template-columns: 1fr 1fr;
        gap: 10px;
    }
    .s-cover {
        height: 80px;
        font-size: 40px;
    }
    .s-sum {
        display: none;
    }
}
@media (prefers-reduced-motion: reduce) {
    .today,
    .story {
        transition: none;
    }
}
</style>
